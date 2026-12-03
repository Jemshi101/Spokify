// The save-as-audio dialog: an extension page shown in a corner of the web page (an iframe the content
// script adds), or in its own tab where a page won't take the iframe. It starts the export in the audio
// host, shows its progress, then plays and downloads the file from the saved-audio library.
import { MAX_MODEL_SPEED, loadSettings } from '../shared/settings';
import type { ExportUpdate, SpeechSegment, UiEvent } from '../shared/messages';
import { clock, downloadAudio, getAudio, sizeLabel, type SavedAudioInfo } from '../shared/library';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const sw = (msg: object) => chrome.runtime.sendMessage({ target: 'sw', ...msg });
const host = (payload: object) => sw({ type: 'host', payload });

const params = new URLSearchParams(location.search);
const job = params.get('job') ?? '';
/** In its own tab rather than inside the page. */
const standalone = window.top === window;
let finished = false;

/** Tells the page how tall the dialog is, or to remove it. */
const toPage = (msg: object) => !standalone && parent.postMessage({ spokify: 'audio-panel', job, ...msg }, '*');

function status(text: string, state = '') {
  $('status').textContent = text;
  $('status').dataset.state = state;
}

function end() {
  finished = true;
  $('cancel').hidden = true;
  $('track').hidden = true;
  $('hint').hidden = true;
}

async function done(info: SavedAudioInfo) {
  end();
  const file = await getAudio(info.id);
  if (!file) return status('Saved, but the file is missing. Look under Settings → Saved audio.', 'error');
  const player = $<HTMLAudioElement>('player');
  player.src = URL.createObjectURL(file.blob);
  player.hidden = false;
  $('download').hidden = false;
  $('download').onclick = () => downloadAudio(file);
  $('download').focus();
  status(`Saved · ${clock(info.seconds)} · ${sizeLabel(info.bytes)}`); // last: the player and Download are ready
}

function update(u: ExportUpdate) {
  if (finished) return;
  if (u.state === 'progress') {
    $('bar').style.width = `${Math.round((u.done / u.total) * 100)}%`;
    $('voice').textContent = u.voice;
    status(`Sentence ${u.done} of ${u.total} · ${clock(u.seconds)} of audio`);
  } else if (u.state === 'done') {
    done(u.file).catch((e) => status(`Couldn't open the file: ${e.message}`, 'error'));
  } else if (u.state === 'cancelled') {
    end();
    status('Cancelled.');
  } else if (u.state === 'error') {
    end();
    status(`Couldn't save the audio: ${u.message}`, 'error');
  }
}

async function main() {
  document.body.classList.toggle('tab', standalone);
  $('close').hidden = standalone;
  $('close').onclick = () => toPage({ close: true });
  $('library').onclick = () => sw({ type: 'openSettings', section: 'saved' });
  $('cancel').onclick = () => {
    status('Cancelling…');
    host({ type: 'exportCancel', job });
  };
  new ResizeObserver(() => toPage({ height: Math.ceil(document.querySelector('.card')!.getBoundingClientRect().height) })).observe(document.body);

  chrome.runtime.onMessage.addListener((msg: UiEvent) => {
    if (msg.target === 'ui' && msg.type === 'export' && msg.job === job) update(msg);
  });

  const data = (await chrome.storage.session.get(job))[job] as { segments: SpeechSegment[]; title: string; pageUrl?: string } | undefined;
  if (!data?.segments?.length) {
    // Already started (the dialog was opened again): follow it if it is still running.
    const running = (await host({ type: 'exportStatus' }).catch(() => null)) as { job: string; last: ExportUpdate | null } | null;
    if (running?.job === job) {
      if (running.last) update(running.last);
      return;
    }
    end();
    status('This save has finished or expired. Your saved files are under Settings → Saved audio.', 'error');
    return;
  }
  await chrome.storage.session.remove(job);
  $('title').textContent = data.title || 'Untitled page';
  if (standalone) document.title = `Saving · ${data.title || 'Spokify'}`;

  const settings = await loadSettings();
  const notes: string[] = [];
  if (settings.engine === 'system') notes.push("The browser's Lite voices can't be recorded, so this uses a natural voice.");
  if (settings.speed > MAX_MODEL_SPEED) notes.push(`Saved at ${MAX_MODEL_SPEED}× (you read at ${settings.speed}×); most players can play it faster.`);
  else if (settings.speed !== 1) notes.push(`Saved at your reading speed, ${settings.speed}×.`);
  if (settings.pronunciations.length) notes.push('Your pronunciation fixes are applied.');
  $('notes').textContent = notes.join(' ');
  $('notes').hidden = !notes.length;

  status(`Preparing the voice… (${data.segments.length} sentences)`);
  const r = await host({ type: 'export', job, segments: data.segments, title: data.title, pageUrl: data.pageUrl });
  if (r?.error) {
    end();
    status(`Couldn't start: ${r.error}`, 'error');
  }
}

main();
