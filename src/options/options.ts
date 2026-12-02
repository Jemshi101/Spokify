// The full settings page: voice and engine, reading options, AI summaries, shortcuts, storage, about.
import { loadSettings, saveSettings, type SummaryLength, type SummaryType } from '../shared/settings';
import { STARTING_MESSAGE, browserAi, downloadModel, stateMessage, summaryState } from '../shared/summarize';
import { MAX_PRONUNCIATIONS, cleanPronunciations, type Pronunciation } from '../shared/pronounce';
import { $, bindVoiceControls } from '../popup/voiceControls';

const sw = (msg: object) => chrome.runtime.sendMessage({ target: 'sw', ...msg });

const SAMPLE = 'Hello! This is how Spokify sounds with this voice, at this speed.';

async function voices() {
  await bindVoiceControls({ voicePrefix: false });
  $('sample').onclick = async () => {
    const btn = $<HTMLButtonElement>('sample');
    btn.disabled = true;
    $('sampleMsg').textContent = 'Preparing the voice…';
    const r = await sw({ type: 'host', payload: { type: 'speakSample', text: SAMPLE } }).catch((e) => ({ error: String(e) }));
    btn.disabled = false;
    $('sampleMsg').textContent = r?.error ? `Couldn't play the sample: ${r.error}` : '';
  };
}

async function summaries() {
  const s = await loadSettings();
  const type = $<HTMLSelectElement>('summaryType');
  const length = $<HTMLSelectElement>('summaryLength');
  type.value = s.summaryType;
  length.value = s.summaryLength;
  type.onchange = () => saveSettings({ summaryType: type.value as SummaryType });
  length.onchange = () => saveSettings({ summaryLength: length.value as SummaryLength });

  const status = $('aiStatus');
  const btn = $<HTMLButtonElement>('aiDownload');
  const bar = $('aiTrack');
  const render = async () => {
    const state = await summaryState(navigator.language, { onStarting: () => (status.textContent = STARTING_MESSAGE) });
    status.textContent = state === 'available' ? `Ready. Summaries are made on this computer by ${browserAi()}; pages are never sent anywhere.` : stateMessage(state);
    status.dataset.state = state;
    btn.hidden = state !== 'downloadable' && state !== 'downloading';
    btn.textContent = state === 'downloading' ? 'Show download progress' : 'Download the AI model';
  };
  btn.onclick = () => {
    btn.disabled = true;
    bar.hidden = false;
    // Called straight from the click: browsers only start the download from a user gesture.
    downloadModel((f) => {
      status.textContent = `Downloading ${browserAi()}… ${Math.round(f * 100)}%`;
      ($('aiBar') as HTMLElement).style.width = `${Math.round(f * 100)}%`;
    }, navigator.language)
      .then(render, (e) => (status.textContent = `The download didn't start: ${(e as Error).message}`))
      .finally(() => {
        btn.disabled = false;
        bar.hidden = true;
      });
  };
  await render();
}

async function shortcuts() {
  const ORDER = ['_execute_action', 'read-page', 'toggle-pause', 'next-sentence', 'prev-sentence', 'summarize-page'];
  const rank = (n?: string) => (ORDER.indexOf(n ?? '') + ORDER.length + 1) % (ORDER.length + 1);
  const cmds = (await chrome.commands.getAll()).sort((a, b) => rank(a.name) - rank(b.name));
  const names: Record<string, string> = { _execute_action: 'Open the Spokify popup' };
  $('shortcutList').innerHTML = '';
  for (const c of cmds) {
    const row = document.createElement('tr');
    row.appendChild(document.createElement('td')).textContent = names[c.name ?? ''] ?? c.description ?? c.name ?? '';
    const key = row.appendChild(document.createElement('td'));
    if (c.shortcut) key.appendChild(document.createElement('kbd')).textContent = c.shortcut;
    else key.textContent = 'Not set';
    $('shortcutList').appendChild(row);
  }
  $('changeShortcuts').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
}

async function storage() {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const mb = est?.usage ? Math.round(est.usage / 1e6) : 0;
  $('storageMsg').textContent = mb
    ? `Voices downloaded on this computer take about ${mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`}. They stay until you remove Spokify.`
    : 'No voices downloaded yet. The first time you read, Spokify downloads the voice it needs.';
}

function about() {
  $('version').textContent = chrome.runtime.getManifest().version;
  $('diag').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('diag.html') });
  $('welcome').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
}

async function pronunciation() {
  const word = $<HTMLInputElement>('fixWord');
  const say = $<HTMLInputElement>('fixSay');
  const msg = (text: string) => ($('fixMsg').textContent = text);
  const play = (text: string) =>
    sw({ type: 'host', payload: { type: 'speakSample', text, asIs: true } }).then((r) => r?.error && msg(`Couldn't play it: ${r.error}`));

  const save = async (list: Pronunciation[]) => {
    try {
      await saveSettings({ pronunciations: cleanPronunciations(list) });
      return true;
    } catch (e) {
      // storage.sync keeps each item under 8 KB.
      msg(`Couldn't save: ${(e as Error).message}. Remove a few fixes, then try again.`);
      return false;
    }
  };

  const render = async () => {
    const { pronunciations } = await loadSettings();
    const body = $('fixList');
    body.replaceChildren();
    for (const p of pronunciations) {
      const row = body.appendChild(document.createElement('tr'));
      row.appendChild(document.createElement('td')).textContent = p.word;
      const sayCell = row.appendChild(document.createElement('td'));
      sayCell.className = 'say';
      sayCell.textContent = `→ ${p.say}`;
      const act = row.appendChild(document.createElement('td'));
      act.className = 'act';
      const btn = (label: string, title: string, fn: () => void) => {
        const b = act.appendChild(document.createElement('button'));
        b.type = 'button';
        b.textContent = label;
        b.title = title;
        b.onclick = fn;
      };
      btn('▶', `Hear “${p.say}”`, () => play(p.say));
      btn('Edit', 'Change this fix', async () => {
        word.value = p.word;
        say.value = p.say;
        say.focus();
      });
      btn('Remove', 'Remove this fix', async () => {
        if (await save((await loadSettings()).pronunciations.filter((q) => q.word !== p.word))) render();
      });
    }
  };

  $('fixPlay').onclick = () => (say.value.trim() ? play(say.value) : say.focus());
  $<HTMLFormElement>('fixForm').onsubmit = async (e) => {
    e.preventDefault();
    const w = word.value.trim().replace(/\s+/g, ' ');
    const s = say.value.trim();
    if (!w || !s) return;
    const list = (await loadSettings()).pronunciations.filter((q) => q.word !== w);
    if (list.length >= MAX_PRONUNCIATIONS) return msg(`You can keep up to ${MAX_PRONUNCIATIONS} fixes. Remove one first.`);
    if (await save([...list, { word: w, say: s }])) {
      msg(`Saved: “${w}” is now said “${s}”.`);
      word.value = say.value = '';
      word.focus();
      render();
    }
  };

  // Opened from the right-click menu ("Fix how Spokify says…"): start with the selected word.
  const fix = new URLSearchParams(location.search).get('fix');
  if (fix) {
    const existing = (await loadSettings()).pronunciations.find((q) => q.word === fix);
    word.value = fix;
    say.value = existing?.say ?? '';
    setTimeout(() => say.focus(), 300);
  }
  await render();
}

async function init() {
  about();
  await Promise.all([voices(), pronunciation(), summaries(), shortcuts(), storage()]);
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (target) {
    target.scrollIntoView({ block: 'start' });
    target.classList.add('flash');
  }
}

init();
