// Service worker: starts the audio host, relays messages, owns menus, shortcuts and tab lifecycle.
import { loadSettings, olderThan, saveSettings, stepSpeed } from '../shared/settings';
import { parseDocUrl } from '../docs/gdoc';
import { chooseFrame, isLargeFrame, probeFrame, type FrameMode, type FrameProbe } from '../shared/frames';
import type { HostCommand, SpeechSegment } from '../shared/messages';

const HOST_URL = 'host.html';
const PDF_VIEWER = 'pdf.html';
const DOCS_VIEWER = 'docs.html';
/** Per-computer state the audio host needs (it can't read chrome.storage itself). */
const MACHINE_KEYS = ['gpuSlow', 'stSlow', 'testSlowRealtime', 'testMute'];
/** How long a page may take to collect its text before Read reports it as unresponsive. */
const EXTRACT_TIMEOUT_MS = 15000;
let creating: Promise<unknown> | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pingHost(): Promise<{ ok: boolean; kind: string } | null> {
  try {
    const r = await chrome.runtime.sendMessage({ target: 'host', type: 'ping' });
    return r?.ok ? r : null;
  } catch {
    return null;
  }
}

async function createHost() {
  if (chrome.offscreen?.createDocument) {
    if (!(await chrome.offscreen.hasDocument())) {
      await chrome.offscreen.createDocument({
        url: HOST_URL,
        reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK, chrome.offscreen.Reason.WORKERS],
        justification: 'Generate speech with a local model and keep playing while the user browses.',
      });
    }
  } else {
    // Browsers without chrome.offscreen: host the engine in a pinned background tab.
    const url = chrome.runtime.getURL(HOST_URL);
    const tabs = await chrome.tabs.query({ url });
    if (!tabs.length) await chrome.tabs.create({ url, pinned: true, active: false });
  }
  for (let i = 0; i < 100; i++) {
    const r = await pingHost();
    if (r) return r;
    await sleep(100);
  }
  throw new Error('Audio host did not start');
}

async function ensureHost() {
  const r = await pingHost();
  if (r) return r;
  creating ??= createHost().finally(() => (creating = null));
  return creating;
}

async function toHost(cmd: HostCommand) {
  await ensureHost();
  return chrome.runtime.sendMessage({ target: 'host', ...cmd });
}

/** Sends to the host only if it is already running (never starts it). */
async function toHostIfRunning(cmd: HostCommand) {
  if (await pingHost()) return chrome.runtime.sendMessage({ target: 'host', ...cmd });
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(message)), ms)))]).finally(() =>
    clearTimeout(timer),
  );
}

/** Sends to the content script in one frame of a tab (every frame has one: 0 is the page itself). */
async function sendToTab(tabId: number, payload: unknown, frameId = 0) {
  try {
    return await chrome.tabs.sendMessage(tabId, payload, { frameId });
  } catch {
    // Tab was open before the extension loaded: inject the content script, then retry.
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: ['content.js'] });
    return chrome.tabs.sendMessage(tabId, payload, { frameId });
  }
}

/**
 * The frame a command should go to: the one with the selection, or a large frame holding the page's
 * main text (a course lesson in an iframe). Pages Spokify can't script keep the top frame.
 */
async function pickFrame(tabId: number, mode: FrameMode): Promise<{ frameId: number; mode: FrameMode }> {
  // One frame, or none we may script: the page itself decides, as before frames were read.
  const asBefore = { frameId: 0, mode };
  let frames: FrameProbe[];
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: probeFrame });
    frames = results.filter((r) => r.result).map((r) => ({ frameId: r.frameId, chars: -1, ...(r.result as ReturnType<typeof probeFrame>) }));
  } catch {
    return asBefore;
  }
  const top = frames.find((f) => f.top);
  if (!top || frames.length === 1) return asBefore;
  // Measure the text only where it can matter: the top page and frames large enough to be the lesson.
  const large = frames.filter((f) => isLargeFrame(f, top));
  if (large.length && mode !== 'selection') {
    await Promise.all(
      [top, ...large].map(async (f) => {
        const r = (await withTimeout(sendToTab(tabId, { type: 'probe' }, f.frameId), 3000, 'probe').catch(() => null)) as { chars?: number } | null;
        f.chars = r?.chars ?? -1;
      }),
    );
  }
  return chooseFrame(frames, mode);
}

async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.id == null) throw new Error('No active tab');
  return tab.id;
}

const stripHash = (u?: string) => (u ?? '').split('#')[0];

/** Sends to the content script in one frame of a tab and to extension pages in that tab (the PDF viewer). */
function deliverToTab(tabId: number, payload: unknown, frameId = 0) {
  chrome.tabs.sendMessage(tabId, payload, { frameId }).catch(() => {});
  chrome.runtime.sendMessage({ target: 'tab', tabId, payload }).catch(() => {});
}

function isViewer(url?: string) {
  return !!url && [PDF_VIEWER, DOCS_VIEWER].some((v) => url.startsWith(chrome.runtime.getURL(v)));
}

/** What a viewer opened for a tab should do once it has loaded. */
type ViewerStart = 'read' | 'summarize' | 'save';
const startParam = (start: ViewerStart) => (start === 'read' ? 'autoplay' : start);

/** Google Docs draws on a canvas: read its export in our reader, in a new tab next to the editor. */
async function openDoc(tab: chrome.tabs.Tab, start: ViewerStart = 'read') {
  const p = new URLSearchParams({ doc: tab.url!, title: tab.title ?? '', [startParam(start)]: '1' });
  await chrome.tabs.create({ url: `${chrome.runtime.getURL(DOCS_VIEWER)}?${p}`, index: tab.index + 1, openerTabId: tab.id });
}

async function looksLikePdf(url: string): Promise<boolean> {
  if (!/^(https?|file):/.test(url)) return false;
  if (/\.pdf($|[?#])/i.test(url)) return true;
  try {
    const r = await fetch(url, { method: 'HEAD' });
    return (r.headers.get('content-type') ?? '').includes('application/pdf');
  } catch {
    return false;
  }
}

async function openPdf(tabId: number | undefined, url: string, start: ViewerStart = 'read') {
  const viewer = `${chrome.runtime.getURL(PDF_VIEWER)}?file=${encodeURIComponent(url)}&${startParam(start)}=1`;
  if (tabId == null) await chrome.tabs.create({ url: viewer });
  else await chrome.tabs.update(tabId, { url: viewer });
}

/** The tab being read, its top page's URL (to notice navigation) and the frame being read in it. */
interface Reading {
  tabId: number;
  url: string;
  frameId: number;
}

async function setReadingTab(tabId: number | null, url?: string, frameId = 0) {
  await chrome.storage.session.set({ reading: tabId == null ? null : { tabId, url: stripHash(url), frameId } });
}

async function readingTab(): Promise<Reading | null> {
  const r = (await chrome.storage.session.get('reading')).reading as Reading | null;
  return r ? { ...r, frameId: r.frameId ?? 0 } : null;
}

/** Sends a read or summarize command to the tab's reader, opening our PDF / Google Docs reader when needed. */
async function toReader(msg: { tabId?: number; frameId?: number; mode: FrameMode }, start: ViewerStart) {
  const tabId: number = msg.tabId ?? (await activeTabId());
  const tab = await chrome.tabs.get(tabId);
  const type = start === 'summarize' ? 'summarize' : start === 'save' ? 'collect' : 'extract';
  if (isViewer(tab.url)) return chrome.runtime.sendMessage({ target: 'tab', tabId, payload: { type, mode: msg.mode } });
  if (parseDocUrl(tab.url)) {
    await openDoc(tab, start);
    return { ok: true, docs: true };
  }
  if (tab.url && /\.pdf($|[?#])/i.test(tab.url) && (await looksLikePdf(tab.url))) {
    await openPdf(tabId, tab.url, start);
    return { ok: true, pdf: true };
  }
  try {
    // A right-click names its frame; otherwise find the frame with the selection or the lesson.
    const target = msg.frameId != null ? { frameId: msg.frameId, mode: msg.mode } : await pickFrame(tabId, msg.mode);
    return await withTimeout(sendToTab(tabId, { type, mode: target.mode }, target.frameId), EXTRACT_TIMEOUT_MS, "the page didn't respond. Reload it and try again.");
  } catch (e) {
    // Chrome's built-in PDF viewer can't be scripted: reopen the PDF in ours.
    if (tab.url && (await looksLikePdf(tab.url))) {
      await openPdf(tabId, tab.url, start);
      return { ok: true, pdf: true };
    }
    throw e;
  }
}

const handlers: Record<string, (msg: any, sender: chrome.runtime.MessageSender) => Promise<unknown>> = {
  // From the content script: start reading these segments.
  async read(msg, sender) {
    const tabId = sender.tab?.id;
    if (tabId == null) throw new Error('read must come from a tab');
    const frameId = sender.frameId ?? 0;
    // Reading moves to another frame of the same tab: the old frame won't hear the host stop it.
    const before = await readingTab();
    if (before?.tabId === tabId && before.frameId !== frameId) deliverToTab(tabId, { type: 'stopped' }, before.frameId);
    await setReadingTab(tabId, sender.tab?.url, frameId);
    return toHost({ type: 'read', tabId, segments: msg.segments, startAt: msg.startAt, title: msg.title, settings: await loadSettings() });
  },
  // From the content script: text the page loaded while being read.
  async append(msg, sender) {
    const tabId = sender.tab?.id;
    if (tabId == null) throw new Error('append must come from a tab');
    return toHost({ type: 'append', tabId, segments: msg.segments });
  },
  // From popup / shortcuts: ask a tab to extract its text and start reading.
  extract: (msg) => toReader(msg, 'read'),
  // From popup / menu / shortcut: summarize the tab's page (or selection) in its summary panel.
  summarize: (msg) => toReader(msg, 'summarize'),
  // From popup / menu / a viewer opened to save: collect the tab's sentences and show the save dialog
  // on the page (it starts the export). Pages that won't show it get the dialog in a tab of its own.
  async saveAudio(msg) {
    const tabId: number = msg.tabId ?? (await activeTabId());
    const r = (await toReader({ tabId, frameId: msg.frameId, mode: msg.mode }, 'save')) as { segments?: SpeechSegment[]; title?: string; mode?: string; pdf?: boolean; docs?: boolean };
    if (!r?.segments) return r; // a PDF or Google Doc opens in our reader first, which then asks again
    if (!r.segments.length) return { ok: false, count: 0 };
    const tab = await chrome.tabs.get(tabId);
    const job = `export-${Date.now()}`;
    await chrome.storage.session.set({ [job]: { segments: r.segments, title: r.title ?? '', pageUrl: isViewer(tab.url) ? '' : (tab.url ?? '') } });
    const panel = { type: 'audioPanel', job };
    // The dialog goes on the top page, even when the text came from a frame in it.
    const shown = await (isViewer(tab.url) ? chrome.runtime.sendMessage({ target: 'tab', tabId, payload: panel }) : chrome.tabs.sendMessage(tabId, panel, { frameId: 0 })).catch(() => null);
    if (!shown?.ok) await chrome.tabs.create({ url: chrome.runtime.getURL(`audio-panel.html?job=${job}`), index: tab.index + 1, openerTabId: tabId });
    return { ok: true, count: r.segments.length };
  },
  async openSettings(msg) {
    await chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${msg.section ? `#${msg.section}` : ''}`) });
  },
  async toTab(msg) {
    // Only the frame being read gets the reading events.
    const r = await readingTab();
    const frameId = r && r.tabId === msg.tabId ? r.frameId : 0;
    if (msg.payload.type === 'ended' || msg.payload.type === 'stopped') {
      if (r?.tabId === msg.tabId) await setReadingTab(null);
    }
    deliverToTab(msg.tabId, msg.payload, frameId);
  },
  // The player's tooltips: the global shortcuts as set now (content scripts can't read chrome.commands).
  async shortcuts() {
    return Object.fromEntries((await chrome.commands.getAll()).map((c) => [c.name ?? '', c.shortcut ?? '']));
  },
  // Player controls and diagnostics: pass through to the host.
  async host(msg) {
    const cmd = msg.payload as HostCommand;
    if (cmd.type === 'speakSample' || cmd.type === 'warmup' || cmd.type === 'export') (cmd as any).settings = await loadSettings();
    if (cmd.type === 'status' || cmd.type === 'toggle' || cmd.type === 'next' || cmd.type === 'prev' || cmd.type === 'stop') {
      return (await toHostIfRunning(cmd)) ?? { active: false };
    }
    return toHost(cmd);
  },
  // The audio host can't use chrome.storage (offscreen document): it reads and saves the
  // per-computer "GPU too slow" flag through these.
  async machineState() {
    return chrome.storage.local.get(MACHINE_KEYS);
  },
  async saveMachine(msg) {
    // Only the speed flags may be written from the host.
    const patch = Object.fromEntries(Object.entries(msg.patch ?? {}).filter(([k]) => k === 'gpuSlow' || k === 'stSlow'));
    await chrome.storage.local.set(patch);
  },
  async hostInfo() {
    return { offscreenApi: !!chrome.offscreen?.createDocument, host: await ensureHost() };
  },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.target !== 'sw') return;
  const fn = handlers[msg.type];
  if (!fn) return;
  fn(msg, sender).then(
    (r) => sendResponse(r ?? { ok: true }),
    (e) => sendResponse({ error: String(e?.message ?? e) }),
  );
  return true;
});

// Settings changed in the popup or floating player: apply to the running session.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'sync' && changes.settings) toHostIfRunning({ type: 'settings', settings: await loadSettings() });
  if (area === 'local' && MACHINE_KEYS.some((k) => changes[k])) {
    toHostIfRunning({ type: 'machine', ...((await chrome.storage.local.get(MACHINE_KEYS)) as object) } as HostCommand);
  }
});

// Stop when the reading tab closes or navigates to another page.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  if ((await readingTab())?.tabId === tabId) {
    await setReadingTab(null);
    toHostIfRunning({ type: 'stop' });
  }
});
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.url) return;
  const r = await readingTab();
  if (r?.tabId === tabId && stripHash(info.url) !== r.url) {
    await setReadingTab(null);
    toHostIfRunning({ type: 'stop' });
  }
});

chrome.commands.onCommand.addListener((command) => {
  const run = (p: Promise<unknown>) => p.catch((e) => console.warn(command, e));
  // The shortcut reads the selection when there is one, else the page.
  if (command === 'read-page') run(handlers.extract({ mode: 'auto' }, {}));
  if (command === 'summarize-page') run(handlers.summarize({ mode: 'auto' }, {}));
  if (command === 'toggle-pause') run(toHostIfRunning({ type: 'toggle' }));
  if (command === 'next-sentence') run(toHostIfRunning({ type: 'next' }));
  if (command === 'prev-sentence') run(toHostIfRunning({ type: 'prev' }));
  if (command === 'stop-reading') run(toHostIfRunning({ type: 'stop' }));
  if (command === 'restart-reading') run(handlers.extract({ mode: 'restart' }, {}));
  if (command === 'save-audio') run(handlers.saveAudio({ mode: 'auto' }, {}));
  // Speed is a setting: saving it reaches the audio host (storage.onChanged) and every open player.
  if (command === 'speed-up' || command === 'speed-down') {
    run(loadSettings().then((s) => saveSettings({ speed: stepSpeed(s.speed, command === 'speed-up' ? 1 : -1) })));
  }
});

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'read-selection', title: 'Read selection aloud', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'read-page', title: 'Read this page aloud', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'summarize-selection', title: 'Summarize selection', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'summarize-page', title: 'Summarize this page', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'save-selection', title: 'Save selection as audio', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'save-page', title: 'Save this page as audio', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'fix-pronunciation', title: 'Fix how Spokify says “%s”', contexts: ['selection'] });
    chrome.contextMenus.create({
      id: 'read-pdf-link',
      title: 'Read PDF aloud',
      contexts: ['link'],
      targetUrlPatterns: ['*://*/*.pdf', '*://*/*.pdf?*', '*://*/*.PDF', 'file:///*.pdf'],
    });
  });
  if (details.reason === chrome.runtime.OnInstalledReason.INSTALL) chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  // Before 0.14.2 Kokoro could run on a laptop's integrated GPU instead of its NVIDIA/AMD one, and before
  // 0.14.3 the speed check also timed one-off GPU setup, so a "graphics too slow" result from then may
  // be wrong: forget it, and Auto times the GPU again.
  if (details.reason === chrome.runtime.OnInstalledReason.UPDATE && olderThan(details.previousVersion, '0.14.3')) {
    chrome.storage.local.remove('gpuSlow').catch(console.warn);
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'read-pdf-link' && info.linkUrl) {
    openPdf(undefined, info.linkUrl).catch(console.warn);
    return;
  }
  if (info.menuItemId === 'fix-pronunciation') {
    const word = (info.selectionText ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
    chrome.tabs.create({ url: chrome.runtime.getURL(`options.html?fix=${encodeURIComponent(word)}#pronunciation`) }).catch(console.warn);
    return;
  }
  if (tab?.id == null) return;
  const id = String(info.menuItemId);
  const mode = id.endsWith('selection') ? 'selection' : 'page';
  const handler = id.startsWith('summarize') ? handlers.summarize : id.startsWith('save') ? handlers.saveAudio : handlers.extract;
  // Read the frame that was right-clicked (a lesson in an iframe), not always the page around it.
  handler({ mode, tabId: tab.id, frameId: info.frameId ?? 0 }, {}).catch(console.warn);
});
