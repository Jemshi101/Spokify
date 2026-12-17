// The full settings page: voice and engine, reading options, AI summaries, shortcuts, storage, about.
import { loadSettings, saveSettings, type CodeBlocks, type SummaryLength, type SummaryType } from '../shared/settings';
import { STARTING_MESSAGE, browserAi, downloadModel, stateMessage, summaryState } from '../shared/summarize';
import { MAX_PRONUNCIATIONS, cleanPronunciations, type Pronunciation } from '../shared/pronounce';
import { clock, deleteAudio, downloadAudio, getAudio, listAudio, sizeLabel } from '../shared/library';
import { PAGE_KEYS, pageKeyText } from '../shared/shortcuts';
import { HIGHLIGHT_PRESETS, SENTENCE_ALPHA, WORD_ALPHA, highlightColors, rgba, type HighlightColors } from '../shared/highlight';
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

async function codeBlocks() {
  const select = $<HTMLSelectElement>('codeBlocks');
  select.value = (await loadSettings()).codeBlocks;
  select.onchange = () => saveSettings({ codeBlocks: select.value as CodeBlocks });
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
  const ORDER = [
    '_execute_action', 'read-page', 'toggle-pause', 'next-sentence', 'prev-sentence', 'stop-reading', 'restart-reading',
    'speed-up', 'speed-down', 'save-audio', 'summarize-page',
  ];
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
  const pageKeys = (spacePause: boolean) => {
    $('pageKeyList').innerHTML = '';
    const add = (label: string, key: string, note = '') => {
      const row = $('pageKeyList').appendChild(document.createElement('tr'));
      row.appendChild(document.createElement('td')).textContent = label;
      const cell = row.appendChild(document.createElement('td'));
      cell.appendChild(document.createElement('kbd')).textContent = key;
      if (note) cell.append(` ${note}`);
    };
    add('Pause / resume', 'Space', spacePause ? '' : '(off: turn it on under Reading)');
    for (const k of PAGE_KEYS) add(k.label, pageKeyText(k.action));
  };
  // The Space setting lives under Reading; the list here follows it.
  const space = $<HTMLInputElement>('spaceKey');
  space.checked = (await loadSettings()).spacePause;
  pageKeys(space.checked);
  space.onchange = () => {
    saveSettings({ spacePause: space.checked });
    pageKeys(space.checked);
  };
}

async function storage() {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const mb = est?.usage ? Math.round(est.usage / 1e6) : 0;
  $('storageMsg').textContent = mb
    ? `Downloaded voices and saved audio take about ${mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`} on this computer. Voices stay until you remove Spokify; delete saved audio above.`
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

async function saved() {
  const player = $<HTMLAudioElement>('savedPlayer');
  let playingId = '';
  const render = async () => {
    const files = await listAudio().catch(() => []);
    $('savedEmpty').hidden = files.length > 0;
    const body = $('savedList');
    body.replaceChildren();
    for (const f of files) {
      const row = body.appendChild(document.createElement('tr'));
      row.classList.toggle('playing', f.id === playingId);
      const info = row.appendChild(document.createElement('td'));
      const t = info.appendChild(document.createElement('div'));
      t.className = 't';
      if (/^https?:/.test(f.pageUrl)) {
        const a = t.appendChild(document.createElement('a'));
        a.href = f.pageUrl;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = f.title;
      } else t.textContent = f.title;
      const m = info.appendChild(document.createElement('div'));
      m.className = 'm';
      const when = new Date(f.created).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      m.textContent = [clock(f.seconds), sizeLabel(f.bytes), f.voice, when].filter(Boolean).join(' · ');
      const act = row.appendChild(document.createElement('td'));
      act.className = 'act';
      const btn = (label: string, title: string, fn: () => void) => {
        const b = act.appendChild(document.createElement('button'));
        b.type = 'button';
        b.textContent = label;
        b.title = title;
        b.onclick = fn;
      };
      btn('▶', 'Play', async () => {
        const file = await getAudio(f.id);
        if (!file) return render();
        if (player.src) URL.revokeObjectURL(player.src);
        player.src = URL.createObjectURL(file.blob);
        player.hidden = false;
        playingId = f.id;
        player.play().catch(() => {});
        render();
      });
      btn('Download', `Download ${f.title}`, async () => {
        const file = await getAudio(f.id);
        if (file) downloadAudio(file);
      });
      btn('Delete', 'Delete this file', async () => {
        if (!confirm(`Delete “${f.title}”?`)) return;
        if (playingId === f.id) {
          player.pause();
          player.hidden = true;
          playingId = '';
        }
        await deleteAudio(f.id);
        render();
        storage();
      });
    }
  };
  // A file saved while this page is open shows up at once.
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.target === 'ui' && msg.type === 'export' && msg.state === 'done') render().then(storage);
  });
  await render();
}

/** Highlight colors: a ready-made combo or your own three colors, with a preview of a sentence being read. */
async function highlightColorsSection() {
  let s = await loadSettings();
  const options = [...HIGHLIGHT_PRESETS, { id: 'custom', label: 'Custom', colors: s.highlightCustom }];

  // A small sample: the sentence tint with one word highlighted, in the given colors.
  const sample = (c: HighlightColors, text: [string, string, string]) => {
    const wrap = document.createElement('span');
    const sentence = wrap.appendChild(document.createElement('span'));
    sentence.style.background = rgba(c.sentence, SENTENCE_ALPHA);
    sentence.append(text[0]);
    const word = sentence.appendChild(document.createElement('b'));
    word.style.background = rgba(c.word, WORD_ALPHA);
    word.style.color = c.text;
    word.textContent = text[1];
    sentence.append(text[2]);
    return wrap;
  };

  const render = () => {
    const colors = highlightColors(s.highlight, s.highlightCustom);
    $('hlPresets').innerHTML = '';
    for (const o of options) {
      const b = $('hlPresets').appendChild(document.createElement('button'));
      b.type = 'button';
      b.className = 'swatch';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(o.id === s.highlight));
      b.dataset.id = o.id;
      const chip = b.appendChild(document.createElement('span'));
      chip.className = 'chip';
      chip.appendChild(sample(o.id === 'custom' ? s.highlightCustom : o.colors, ['Read ', 'aloud', '']));
      b.append(o.label);
      b.onclick = () => choose(o.id);
    }
    $('hlCustom').hidden = s.highlight !== 'custom';
    $<HTMLInputElement>('hlSentence').value = s.highlightCustom.sentence;
    $<HTMLInputElement>('hlWord').value = s.highlightCustom.word;
    $<HTMLInputElement>('hlText').value = s.highlightCustom.text;
    $('hlPreview').innerHTML = '';
    $('hlPreview').append('Spokify reads the page aloud. ');
    $('hlPreview').appendChild(sample(colors, ['This sentence is being read, and this ', 'word', ' is being spoken.']));
    $('hlPreview').append(' The next sentence waits its turn.');
  };

  // The last ready-made combo picked, for "Start from the current combo" in Custom.
  let lastPreset = s.highlight === 'custom' ? HIGHLIGHT_PRESETS[0].id : s.highlight;
  const choose = async (id: string) => {
    if (id !== 'custom') lastPreset = id;
    s = await saveSettings({ highlight: id });
    render();
  };
  // The preview follows the picker at once; saving waits for a pause, since dragging a color picker
  // fires many changes a second and synced settings allow only so many writes a minute.
  let saveTimer = 0;
  const setCustom = (patch: Partial<HighlightColors>) => {
    s = { ...s, highlight: 'custom', highlightCustom: { ...s.highlightCustom, ...patch } };
    options[options.length - 1].colors = s.highlightCustom;
    render();
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => saveSettings({ highlight: 'custom', highlightCustom: s.highlightCustom }), 300);
  };
  // `input` fires while dragging in the color picker: update live.
  $('hlSentence').oninput = () => setCustom({ sentence: $<HTMLInputElement>('hlSentence').value });
  $('hlWord').oninput = () => setCustom({ word: $<HTMLInputElement>('hlWord').value });
  $('hlText').oninput = () => setCustom({ text: $<HTMLInputElement>('hlText').value });
  // Copy the last ready-made combo into Custom to tweak it.
  $('hlReset').onclick = () => setCustom(highlightColors(lastPreset));
  render();
}

async function init() {
  about();
  await Promise.all([voices(), pronunciation(), saved(), codeBlocks(), summaries(), shortcuts(), storage(), highlightColorsSection()]);
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (target) {
    target.scrollIntoView({ block: 'start' });
    target.classList.add('flash');
  }
}

init();
