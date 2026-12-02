// Save-as-audio page: starts the export in the audio host, shows its progress, then downloads the file.
import { ENGINES, MAX_MODEL_SPEED, PIPER_VOICES, SUPERTONIC_VOICES, VOICES, loadSettings, type Settings } from '../shared/settings';
import type { ExportUpdate, SpeechSegment, UiEvent } from '../shared/messages';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const sw = (msg: object) => chrome.runtime.sendMessage({ target: 'sw', ...msg });
const host = (payload: object) => sw({ type: 'host', payload });

const job = new URLSearchParams(location.search).get('job') ?? '';
let running = false;
let file: { url: string; name: string } | null = null;

/** "12:05" or "1:02:05". */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  const hms = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  return (hms[0] ? `${hms[0]}:${String(hms[1]).padStart(2, '0')}` : `${hms[1]}`) + `:${String(hms[2]).padStart(2, '0')}`;
}

/** A file name from the page title: no characters file systems reject, not too long. */
export function fileName(title: string, ext: string): string {
  const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).trim();
  return `${base || 'Spokify audio'}.${ext}`;
}

const mb = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

function voiceLabel(s: Settings, engine?: string): string {
  const e = engine ?? '';
  if (e === 'piper') return `Piper · ${PIPER_VOICES.find((v) => v.id === s.piperVoice)?.label ?? s.piperVoice}`;
  if (e === 'supertonic') return `Supertonic · ${SUPERTONIC_VOICES.find((v) => v.id === s.supertonicVoice)?.label ?? s.supertonicVoice}`;
  if (e in ENGINES) return `Kokoro · ${VOICES.find((v) => v.id === s.voice)?.label ?? s.voice}`;
  return '';
}

function status(text: string, state = '') {
  $('status').textContent = text;
  $('status').dataset.state = state;
}

function end() {
  running = false;
  $('cancel').hidden = true;
  $('track').hidden = true;
}

async function done(u: Extract<ExportUpdate, { state: 'done' }>, title: string) {
  // The host's blob: URL is short-lived: copy the file into this page.
  const blob = await (await fetch(u.url)).blob();
  file = { url: URL.createObjectURL(blob), name: fileName(title, u.ext) };
  end();
  status(`Saved “${file.name}” · ${clock(u.seconds)} · ${mb(u.bytes)}`);
  document.title = `Saved · ${title || 'Spokify'}`;
  const player = $<HTMLAudioElement>('player');
  player.src = file.url;
  player.hidden = false;
  $('download').hidden = false;
  download();
}

function download() {
  if (!file) return;
  const a = document.createElement('a');
  a.href = file.url;
  a.download = file.name;
  a.click();
}

async function main() {
  const data = (await chrome.storage.session.get(job))[job] as { segments: SpeechSegment[]; title: string } | undefined;
  if (!data?.segments?.length) {
    end();
    status('This save has finished or expired. Start it again from the Spokify popup or the right-click menu.', 'error');
    return;
  }
  await chrome.storage.session.remove(job);
  const settings = await loadSettings();
  const total = data.segments.length;
  $('title').textContent = data.title || 'Untitled page';
  document.title = `Saving · ${data.title || 'Spokify'}`;

  const notes: string[] = [];
  if (settings.engine === 'system') notes.push("The browser's Lite voices can't be recorded, so this uses a natural voice.");
  if (settings.speed > MAX_MODEL_SPEED) notes.push(`Saved at ${MAX_MODEL_SPEED}× (your reading speed is ${settings.speed}×). Most players can play it faster.`);
  else if (settings.speed !== 1) notes.push(`Saved at your reading speed, ${settings.speed}×.`);
  if (settings.pronunciations.length) notes.push('Your pronunciation fixes are applied.');
  $('notes').textContent = notes.join(' ');
  $('notes').hidden = !notes.length;

  chrome.runtime.onMessage.addListener((msg: UiEvent) => {
    if (msg.target !== 'ui' || msg.type !== 'export' || msg.job !== job || !running) return;
    if (msg.state === 'progress') {
      $('bar').style.width = `${Math.round((msg.done / msg.total) * 100)}%`;
      $('voice').textContent = voiceLabel(settings, msg.engine);
      status(`Sentence ${msg.done} of ${msg.total} · ${clock(msg.seconds)} of audio`);
    } else if (msg.state === 'done') {
      done(msg, data.title).catch((e) => (end(), status(`Couldn't save the file: ${e.message}`, 'error')));
    } else if (msg.state === 'cancelled') {
      end();
      status('Cancelled.');
    } else if (msg.state === 'error') {
      end();
      status(`Couldn't save the audio: ${msg.message}`, 'error');
    }
  });

  $('cancel').onclick = () => {
    status('Cancelling…');
    host({ type: 'exportCancel', job });
  };
  $('download').onclick = download;
  // Closing the tab cancels: nothing would be left to save the file.
  addEventListener('pagehide', () => running && host({ type: 'exportCancel', job }));

  running = true;
  status(`Preparing the voice… (${total} sentences)`);
  const r = await host({ type: 'export', job, segments: data.segments, title: data.title });
  if (r?.error) {
    end();
    status(`Couldn't start: ${r.error}`, 'error');
  }
}

main();
