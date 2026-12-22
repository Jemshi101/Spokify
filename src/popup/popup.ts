import { PIPER_VOICES, SUPERTONIC_VOICES } from '../shared/settings';
import type { HostStatus, UiEvent } from '../shared/messages';
import { pageKeyText, withKey } from '../shared/shortcuts';
import { $, bindVoiceControls } from './voiceControls';
import { folderStatus, getFolder, requestAccess } from '../shared/folder';

const sw = (msg: object) => chrome.runtime.sendMessage({ target: 'sw', ...msg });
const host = (type: string) => sw({ type: 'host', payload: { type } });

function renderStatus(s: HostStatus | undefined) {
  const active = !!s?.active;
  $('controls').hidden = !active;
  const toggle = $('toggle');
  toggle.classList.toggle('paused', !!s?.paused);
  toggle.setAttribute('aria-label', s?.paused ? 'Resume' : 'Pause');
  if (active && s) {
    const rt = s.stats?.genMs ? ` · ${(s.stats.audioSec / (s.stats.genMs / 1000)).toFixed(1)}× realtime` : '';
    const piperLabel = PIPER_VOICES.find((v) => v.id === s.voice)?.label;
    const stLabel = SUPERTONIC_VOICES.find((v) => v.id === s.voice)?.label;
    const engine =
      s.engine === 'system'
        ? `Lite · ${s.voice ?? 'system voice'}`
        : s.engine === 'piper'
          ? `Piper · ${piperLabel ?? s.voice}`
          : s.engine === 'supertonic'
            ? `Supertonic · ${stLabel ?? s.voice}`
            : s.engine;
    $('msg').textContent = `Reading ${(s.sid ?? 0) + 1} of ${s.total}${engine ? ` · ${engine}` : ''}${rt}`;
  }
}

async function init() {
  await bindVoiceControls();

  const read = (mode: 'page' | 'selection') => async () => {
    const r = await sw({ type: 'extract', mode });
    $('msg').textContent = r?.error
      ? `Can't read this page: ${r.error}`
      : r?.pdf
        ? 'Opening the PDF reader…'
        : r?.docs
          ? 'Opening the Google Docs reader…'
        : r?.count
          ? r.startAt ? `Resuming at sentence ${r.startAt + 1} of ${r.count}…` : `Starting ${r.count} sentences…`
          : 'Nothing to read here';
    if (r?.count || r?.pdf || r?.docs) setTimeout(() => window.close(), 700);
  };
  $('readPage').onclick = read('page');
  $('readSel').onclick = read('selection');
  $('summarize').onclick = async () => {
    $('msg').textContent = 'Summarizing…';
    const r = await sw({ type: 'summarize', mode: 'auto' });
    // The summary (or why there isn't one) shows on the page itself.
    if (r?.error) $('msg').textContent = `Can't summarize this page: ${r.error}`;
    else window.close();
  };
  $('saveAudio').onclick = async () => {
    $('msg').textContent = 'Collecting the text…';
    const r = await sw({ type: 'saveAudio', mode: 'auto' });
    if (r?.error) $('msg').textContent = `Can't save this page: ${r.error}`;
    else if (r?.count === 0) $('msg').textContent = 'Nothing to save here';
    else window.close(); // the save dialog shows on the page (PDFs and Google Docs open in our reader first)
  };
  for (const a of ['prev', 'toggle', 'next', 'stop']) $(a).onclick = () => host(a);
  $('settings').onclick = $('settingsBtn').onclick = () => chrome.runtime.openOptionsPage();
  $('saved').onclick = () => sw({ type: 'openSettings', section: 'saved' }).then(() => window.close());
  $('diag').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('diag.html') });

  // Each button's tooltip shows its shortcut, as set now in the browser.
  const keys: Record<string, string> = Object.fromEntries((await chrome.commands.getAll()).map((c) => [c.name ?? '', c.shortcut ?? '']));
  const tips: [string, string, string | undefined][] = [
    ['readPage', 'Read the page (or the selected text)', keys['read-page']],
    ['summarize', "Summarize this page (or the selected text) with the browser's built-in AI", keys['summarize-page']],
    ['saveAudio', 'Save this page (or the selected text) as an audio file to listen to later', keys['save-audio']],
    ['prev', 'Previous sentence', keys['prev-sentence']],
    ['toggle', 'Pause / resume', keys['toggle-pause']],
    ['next', 'Next sentence', keys['next-sentence']],
    ['stop', 'Stop', keys['stop-reading'] || pageKeyText('stop')],
  ];
  for (const [id, label, key] of tips) $(id).title = withKey(label, key);

  // A storage folder (Settings → Storage) the browser no longer lets Spokify use.
  const folder = await folderStatus().catch(() => null);
  $('folderAlert').hidden = !(folder?.kind === 'folder' && !folder.allowed);
  $('folderAllow').onclick = async () => {
    const h = await getFolder();
    if (h && (await requestAccess(h).catch(() => false))) $('folderAlert').hidden = true;
    else sw({ type: 'openSettings', section: 'storage' }).then(() => window.close());
  };

  renderStatus(await host('status'));
  sw({ type: 'host', payload: { type: 'warmup' } }); // start loading the model while the user decides
}

chrome.runtime.onMessage.addListener((msg: UiEvent) => {
  if (msg.target !== 'ui') return;
  if (msg.type === 'progress' && msg.total > 5e6) {
    $('msg').textContent = `Downloading voice model: ${Math.round((msg.loaded / msg.total) * 100)}%`;
  }
  if (msg.type === 'status') renderStatus(msg.status);
});

init();
