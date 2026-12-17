// Audio host (offscreen document, or a pinned tab where chrome.offscreen is missing).
// Owns speech generation and playback, so reading continues while the user switches tabs.
//
// Two playback paths behind one session:
//  - kokoro: the TTS worker renders sentences ahead of time; <audio> plays them.
//  - system: the browser's speechSynthesis (lite mode for machines without WebGPU);
//            word highlighting comes from its boundary events.
import { ENGINES, clampVolume, splitSpeed, voiceLabel, type EngineId, type Settings } from '../shared/settings';
import type { ExportUpdate, HostCommand, HostStatus, LoadInfo, ReadingStats, SpeechSegment, TabEvent } from '../shared/messages';
import { floatWav } from './wav';
import { requestGpu } from '../shared/gpu';
import { pickSystemVoice, systemVoices } from './voices';
import { chunkSentence } from '../shared/text';
import { respell, respellText } from '../shared/pronounce';
import { createAudioFile } from './encode';
import { saveAudio as saveToLibrary } from '../shared/library';

/** Browser speech can stall on long utterances, so Lite mode speaks a sentence in pieces this long. */
const SYSTEM_PIECE_CHARS = 160;
/** A system voice that hasn't started after this long is spoken again (once). */
const SYSTEM_START_TIMEOUT_MS = 10_000;

const LOOKAHEAD = 3;
/** Below this many seconds of audio per second of work, Auto uses Lite voices instead of the GPU. */
const SLOW_REALTIME = 1.3;

/**
 * Set when Auto found the GPU too slow; cleared by choosing Auto again in the popup. Offscreen
 * documents can't use chrome.storage, so the service worker stores it and sends updates ('machine').
 * `slowLimit` lets tests raise the bar on fast machines.
 */
let gpuSlow: { realtime: number; at: number } | null = null;
/** Same for Supertonic on the CPU: Auto then uses Piper, which is lighter still. */
let stSlow: { realtime: number; at: number } | null = null;
let slowLimit = SLOW_REALTIME;
/** Tests set this so runs stay silent (system voices bypass the browser's --mute-audio on macOS). */
let testMute = false;
function applyMachine(m: { gpuSlow?: typeof gpuSlow; stSlow?: typeof stSlow; testSlowRealtime?: number; testMute?: boolean }) {
  gpuSlow = m.gpuSlow ?? null;
  stSlow = m.stSlow ?? null;
  slowLimit = typeof m.testSlowRealtime === 'number' ? m.testSlowRealtime : SLOW_REALTIME;
  testMute = !!m.testMute;
}
const gpuSlowLoaded = chrome.runtime.sendMessage({ target: 'sw', type: 'machineState' }).then(applyMachine, () => {});

// ---------- worker RPC ----------

const worker = new Worker('worker.js', { type: 'module' });
const pending = new Map<number, { resolve(v: any): void; reject(e: Error): void }>();
let nextId = 1;
const downloads = new Map<string, { loaded: number; total: number }>();

function rpc<T = any>(method: string, params?: unknown): Promise<T> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, method, params });
  });
}

worker.onmessage = ({ data }) => {
  if (data.type === 'progress') {
    downloads.set(data.file, { loaded: data.loaded, total: data.total });
    chrome.runtime.sendMessage({ target: 'ui', ...data }).catch(() => {});
    if (session) {
      let loaded = 0, total = 0;
      for (const d of downloads.values()) { loaded += d.loaded; total += d.total; }
      toTab(session.tabId, { type: 'loading', percent: total ? Math.round((loaded / total) * 100) : null });
    }
    return;
  }
  const p = pending.get(data.id);
  if (!p) return;
  pending.delete(data.id);
  data.error ? p.reject(new Error(data.error)) : p.resolve(data.result);
};

let gpuCheck: Promise<boolean> | null = null;
function hasWebGPU(): Promise<boolean> {
  gpuCheck ??= (async () => {
    try {
      return !!(await requestGpu());
    } catch {
      return false;
    }
  })();
  return gpuCheck;
}

/** Set when Auto's natural voices failed outright (e.g. the voice couldn't download): use Lite voices. */
let neuralFailed = false;

async function resolveKind(settings: Settings): Promise<'kokoro' | 'system'> {
  if (settings.engine === 'system') return 'system';
  if (settings.engine === 'auto' && neuralFailed) return 'system';
  return 'kokoro'; // a neural engine: Kokoro or Piper (see neuralTarget)
}

/** The neural engine and voice to use: Kokoro on a fast GPU, else Supertonic on a fast CPU, else Piper. */
async function neuralTarget(settings: Settings): Promise<{ engine: EngineId; voice: string }> {
  await gpuSlowLoaded;
  const engine: EngineId =
    settings.engine in ENGINES
      ? (settings.engine as EngineId)
      : (await hasWebGPU()) && !gpuSlow
        ? 'webgpu-fp32'
        : !stSlow
          ? 'supertonic'
          : 'piper';
  const voice = engine === 'piper' ? settings.piperVoice : engine === 'supertonic' ? settings.supertonicVoice : settings.voice;
  return { engine, voice };
}

// ---------- session ----------

interface Clip {
  url: string;
  audioSec: number;
  wordTimes: number[];
  exact: boolean;
  modelSpeed: number;
}

interface Session {
  kind: 'kokoro' | 'system';
  /** Lite mode: name of the system voice in use. */
  voiceName?: string;
  tabId: number;
  title: string;
  segments: SpeechSegment[];
  settings: Settings;
  idx: number;
  paused: boolean;
  /** Paused after a code block: idx is the next sentence, not yet started; play starts it. */
  held?: boolean;
  t0: number;
  engine: HostStatus['engine'];
  stats: ReadingStats;
  // kokoro
  genIdx: number;
  epoch: number;
  clips: Map<number, Clip>;
  audio: HTMLAudioElement | null;
  waiting: boolean;
  pumping: boolean;
  // system
  utter: SpeechSynthesisUtterance | null;
  wordIdx: number;
  /** Bumped by every speakSystem call: only the latest one may speak. */
  speakToken?: number;
}

let session: Session | null = null;

function toTab(tabId: number, payload: TabEvent) {
  chrome.runtime.sendMessage({ target: 'sw', type: 'toTab', tabId, payload }).catch(() => {});
}

function status(): HostStatus {
  const s = session;
  return {
    active: !!s,
    paused: !!s?.paused,
    tabId: s?.tabId ?? null,
    sid: s?.idx ?? null,
    total: s?.segments.length ?? 0,
    engine: s?.engine ?? null,
    voice: s ? (s.voiceName ?? (s.kind === 'system' ? null : s.settings.voice)) : null,
    stats: s?.stats ?? null,
  };
}

function emit(s: Session, payload: TabEvent) {
  toTab(s.tabId, payload);
  if (payload.type !== 'word') chrome.runtime.sendMessage({ target: 'ui', type: 'status', status: status() }).catch(() => {});
}

async function read(m: { tabId: number; segments: SpeechSegment[]; settings: Settings; startAt?: number; title?: string }, restart = false) {
  // Same tab (restart, engine switch): replace silently. Another tab: tell the old one it stopped.
  if (session) restart || session.tabId === m.tabId ? teardown(session) : stop();
  const kind = await resolveKind(m.settings);
  const s: Session = {
    kind,
    tabId: m.tabId,
    title: m.title ?? '',
    segments: m.segments,
    settings: m.settings,
    idx: m.startAt ?? 0,
    paused: false,
    t0: performance.now(),
    engine: kind === 'system' ? 'system' : null,
    stats: { generated: 0, genMs: 0, audioSec: 0, exactWords: 0, firstAudioMs: null },
    genIdx: m.startAt ?? 0,
    epoch: 0,
    clips: new Map(),
    audio: null,
    waiting: true,
    pumping: false,
    utter: null,
    wordIdx: 0,
  };
  session = s;
  updateMediaSession(s);
  emit(s, { type: 'buffering', sid: s.idx, total: s.segments.length });
  if (kind === 'system') speakSystem(s, 0);
  else pump(s);
}

function finish(s: Session) {
  emit(s, { type: 'ended' });
  if (session === s) session = null;
  updateMediaSession(null);
}

// ---------- kokoro path ----------

function dropClip(s: Session, i: number) {
  const c = s.clips.get(i);
  if (c) URL.revokeObjectURL(c.url);
  s.clips.delete(i);
}

function sync(s: Session) {
  if (s.kind === 'system') {
    emit(s, { type: 'sync', sid: s.idx, pos: 0, rate: 1, paused: s.paused });
    return;
  }
  emit(s, { type: 'sync', sid: s.idx, pos: s.audio?.currentTime ?? 0, rate: s.audio?.playbackRate ?? 1, paused: s.paused });
}

async function pump(s: Session) {
  if (s.pumping) return;
  s.pumping = true;
  try {
    while (session === s && s.genIdx < s.segments.length && s.genIdx - s.idx < LOOKAHEAD) {
      const i = s.genIdx++;
      if (i < s.idx || s.clips.has(i)) continue;
      const epoch = s.epoch;
      const { modelSpeed } = splitSpeed(s.settings.speed);
      const seg = respell(s.segments[i], s.settings.pronunciations);
      const target = await neuralTarget(s.settings);
      const r = await rpc('generate', { text: seg.text, words: seg.words, voice: target.voice, speed: modelSpeed, engine: target.engine });
      if (session !== s) return;
      s.engine = r.engine;
      s.voiceName = r.voice ?? target.voice;
      if (await tooSlow(s.settings, r.engine, r.realtime)) return void switchEngine(s, r.engine, r.realtime, r.gpu);
      if (epoch !== s.epoch || i < s.idx) continue;
      s.clips.set(i, { url: URL.createObjectURL(floatWav(r.samples, r.sampleRate)), audioSec: r.audioSec, wordTimes: r.wordTimes, exact: r.exact, modelSpeed });
      s.stats.generated++;
      s.stats.genMs += r.genMs;
      s.stats.audioSec += r.audioSec;
      if (r.exact) s.stats.exactWords++;
      if (s.waiting && i === s.idx) playClip(s);
    }
  } catch (e) {
    if (session !== s) return;
    const message = String((e as Error).message ?? e);
    if (s.settings.engine === 'auto' && !neuralFailed) {
      // Auto: natural voices failed (e.g. offline before the voice was downloaded). Keep reading with Lite voices.
      neuralFailed = true;
      const { tabId, segments, idx, title, settings } = s;
      await read({ tabId, segments, settings, startAt: idx, title }, true);
      if (session) emit(session, { type: 'notice', message: `Natural voice unavailable (${message}). Using Lite voices.` });
      return;
    }
    emit(s, { type: 'error', message });
    teardown(s);
  } finally {
    s.pumping = false;
  }
}

/**
 * True (and remembered, and the model freed) when Auto measured this computer too slow for the
 * engine it just loaded: Kokoro on the GPU, or Supertonic on the CPU. Piper is the floor.
 */
async function tooSlow(settings: Settings, engine: EngineId | undefined, realtime: number | undefined): Promise<boolean> {
  await gpuSlowLoaded;
  if (settings.engine !== 'auto' || realtime == null || realtime >= slowLimit) return false;
  if (engine !== 'webgpu-fp32' && engine !== 'supertonic') return false;
  const flag = { realtime, at: Date.now() };
  if (engine === 'webgpu-fp32') gpuSlow = flag;
  else stSlow = flag;
  await chrome.runtime
    .sendMessage({ target: 'sw', type: 'saveMachine', patch: engine === 'webgpu-fp32' ? { gpuSlow } : { stSlow } })
    .then((r) => r?.error && console.warn('Saving the speed check failed:', r.error), (e) => console.warn('Saving the speed check failed:', e));
  rpc('unload').catch(() => {});
  return true;
}

/** Auto found this engine too slow here: continue this sentence with the next lighter one. */
async function switchEngine(s: Session, slowEngine: EngineId, realtime: number, gpu?: string) {
  if (session !== s) return;
  const { tabId, segments, idx, title, settings } = s;
  await read({ tabId, segments, settings, startAt: idx, title }, true);
  const next = (await neuralTarget(settings)).engine === 'supertonic' ? 'Supertonic' : 'Piper';
  // Naming the GPU shows when the browser used the integrated one on a laptop with two.
  const what = slowEngine === 'webgpu-fp32' ? `Graphics${gpu ? ` (${gpu})` : ''} too slow for Kokoro` : 'Processor too slow for Supertonic';
  if (session) emit(session, { type: 'notice', message: `${what} (${realtime}× real time). Using ${next} voices.` });
}

function playClip(s: Session) {
  if (session !== s) return;
  if (s.idx >= s.segments.length) return finish(s);
  const clip = s.clips.get(s.idx);
  if (!clip) {
    s.waiting = true;
    emit(s, { type: 'buffering', sid: s.idx, total: s.segments.length });
    if (s.genIdx > s.idx + LOOKAHEAD || s.genIdx < s.idx) s.genIdx = s.idx;
    pump(s);
    return;
  }
  s.waiting = false;
  const audio = new Audio(clip.url);
  audio.preservesPitch = true;
  audio.playbackRate = s.settings.speed / clip.modelSpeed;
  audio.volume = clampVolume(s.settings.volume);
  audio.onended = () => {
    if (session !== s || s.audio !== audio) return;
    dropClip(s, s.idx);
    const hold = !!s.segments[s.idx]?.pauseAfter;
    s.idx++;
    if (hold && s.idx < s.segments.length) return holdAfterCode(s);
    playClip(s);
  };
  s.audio = audio;
  const started = () => {
    if (session !== s || s.audio !== audio) return;
    s.stats.firstAudioMs ??= Math.round(performance.now() - s.t0);
    emit(s, { type: 'sentence', sid: s.idx, total: s.segments.length, wordTimes: clip.wordTimes, duration: clip.audioSec, rate: audio.playbackRate });
    if (s.paused) sync(s);
  };
  if (s.paused) started();
  else audio.play().then(started, (e) => emit(s, { type: 'error', message: `Playback failed: ${e.message}` }));
  pump(s);
}

/**
 * A code block was just announced: pause before the next sentence so it can be read, with its highlight
 * left on the code. Play (or the pause key) goes on with the next sentence.
 */
function holdAfterCode(s: Session) {
  if (s.kind === 'system') s.utter = null;
  else stopAudio(s);
  s.paused = true;
  s.held = true;
  sync(s);
  emit(s, { type: 'notice', message: 'Paused at the code · press play to go on' });
  updateMediaSession(s);
  if (s.kind !== 'system') pump(s); // have the next sentence ready
}

function stopAudio(s: Session) {
  if (!s.audio) return;
  s.audio.onended = null;
  s.audio.pause();
  s.audio = null;
}

// ---------- system path ----------

function wordCharStarts(seg: SpeechSegment): number[] {
  const starts: number[] = [];
  let cursor = 0;
  for (const w of seg.words) {
    const i = seg.text.indexOf(w, cursor);
    starts.push(i < 0 ? cursor : i);
    if (i >= 0) cursor = i + w.length;
  }
  return starts;
}

async function speakSystem(s: Session, fromWord: number) {
  if (session !== s) return;
  if (s.idx >= s.segments.length) return finish(s);
  const seg = respell(s.segments[s.idx], s.settings.pronunciations);
  const starts = wordCharStarts(seg);
  const from = fromWord > 0 ? (starts[fromWord] ?? 0) : 0;
  // A speed or voice change restarts the sentence, possibly while it is still starting. Without this,
  // both calls spoke in turn and the second cancelled the first mid-start, which can leave Chrome's
  // speech stuck ("speaking", but silent) until the browser restarts.
  const token = (s.speakToken = (s.speakToken ?? 0) + 1);
  const voice = await pickSystemVoice(s.settings.systemVoice);
  if (session !== s || token !== s.speakToken) return;
  s.voiceName = voice?.name ?? 'browser default';
  const pieces = chunkSentence(seg.text.slice(from), SYSTEM_PIECE_CHARS).map(([a, b]) => [from + a, from + b] as const);
  if (!pieces.length) {
    s.idx++;
    return speakSystem(s, 0);
  }
  speakSystemPiece(s, seg, fromWord, pieces, 0, starts, voice);
}

function speakSystemPiece(
  s: Session,
  /** The sentence as spoken (pronunciation fixes applied). */
  seg: SpeechSegment,
  fromWord: number,
  pieces: (readonly [number, number])[],
  k: number,
  starts: number[],
  voice: SpeechSynthesisVoice | null | undefined,
  attempt = 0,
) {
  const offset = pieces[k][0];
  const u = new SpeechSynthesisUtterance(seg.text.slice(offset, pieces[k][1]));
  if (voice) {
    u.voice = voice;
    u.lang = voice.lang;
  } else {
    u.lang = 'en-US';
  }
  u.rate = s.settings.speed;
  u.volume = testMute ? 0 : clampVolume(s.settings.volume);
  const stale = () => session !== s || s.utter !== u;
  let started = false;
  u.onstart = () => {
    started = true;
    if (stale() || k > 0) return;
    s.stats.firstAudioMs ??= Math.round(performance.now() - s.t0);
    if (fromWord === 0) emit(s, { type: 'sentence', sid: s.idx, total: s.segments.length, wordTimes: [], duration: 0, rate: 1, live: true });
    else sync(s);
    s.wordIdx = fromWord;
    emit(s, { type: 'word', sid: s.idx, wi: fromWord });
  };
  u.onboundary = (e) => {
    if (stale() || e.name !== 'word') return;
    const pos = offset + e.charIndex;
    let wi = s.wordIdx;
    while (wi + 1 < starts.length && starts[wi + 1] <= pos) wi++;
    if (wi !== s.wordIdx) {
      s.wordIdx = wi;
      emit(s, { type: 'word', sid: s.idx, wi });
    }
  };
  u.onend = () => {
    if (stale()) return;
    s.utter = null;
    if (k + 1 < pieces.length) return speakSystemPiece(s, seg, fromWord, pieces, k + 1, starts, voice);
    const hold = !!s.segments[s.idx]?.pauseAfter;
    s.idx++;
    if (hold && s.idx < s.segments.length) {
      s.wordIdx = 0;
      return holdAfterCode(s);
    }
    speakSystem(s, 0);
  };
  u.onerror = (e) => {
    if (stale() || e.error === 'interrupted' || e.error === 'canceled') return;
    emit(s, { type: 'error', message: `System voice error: ${e.error}` });
    teardown(s);
  };
  s.utter = u;
  // Chrome can drop a speak() that comes straight after cancel(), and then nothing plays: cancel only
  // what is still speaking, and if the utterance hasn't started after a long while, speak it again.
  const speak = () => {
    if (stale()) return;
    speechSynthesis.resume();
    speechSynthesis.speak(u);
  };
  if (speechSynthesis.speaking || speechSynthesis.pending) {
    speechSynthesis.cancel();
    setTimeout(speak, 100);
  } else speak();
  // Only a last resort: a voice the system has to load first can take seconds to start, and
  // cancelling it just as it starts is what leaves Chrome's speech stuck.
  setTimeout(() => {
    if (started || stale() || s.paused || attempt >= 1) return;
    s.utter = null;
    speechSynthesis.cancel();
    setTimeout(() => session === s && !s.utter && !s.paused && speakSystemPiece(s, seg, fromWord, pieces, k, starts, voice, attempt + 1), 150);
  }, SYSTEM_START_TIMEOUT_MS);
}

function silenceSystem(s: Session) {
  s.utter = null;
  speechSynthesis.cancel();
}

// ---------- controls ----------

function pause() {
  const s = session;
  if (!s || s.paused) return;
  s.paused = true;
  if (s.kind === 'system') silenceSystem(s); // speechSynthesis.pause() is unreliable; resume restarts at the current word
  else s.audio?.pause();
  sync(s);
  updateMediaSession(s);
}

function resume() {
  const s = session;
  if (!s || !s.paused) return;
  s.paused = false;
  if (s.held) {
    // Paused after a code block: start the next sentence.
    s.held = false;
    updateMediaSession(s);
    if (s.kind === 'system') speakSystem(s, 0);
    else playClip(s);
    return;
  }
  if (s.kind === 'system') speakSystem(s, s.wordIdx);
  else if (s.audio) s.audio.play().then(() => sync(s), () => {});
  else sync(s);
  updateMediaSession(s);
}

function jump(target: number) {
  const s = session;
  if (!s) return;
  target = Math.max(0, Math.min(s.segments.length - 1, target));
  s.idx = target;
  s.held = false;
  if (s.kind === 'system') {
    silenceSystem(s);
    s.wordIdx = 0;
    if (s.paused) emit(s, { type: 'sentence', sid: s.idx, total: s.segments.length, wordTimes: [], duration: 0, rate: 1, live: true });
    else speakSystem(s, 0);
    return;
  }
  stopAudio(s);
  for (const k of [...s.clips.keys()]) if (k < target || k > target + LOOKAHEAD) dropClip(s, k);
  s.genIdx = target;
  playClip(s);
}

/** Next/previous sentence. Paused after a code block counts as still on it, so next is the sentence after the code. */
function step(dir: 1 | -1) {
  const s = session;
  if (!s) return;
  jump((s.held ? s.idx - 1 : s.idx) + dir);
}

function teardown(s: Session) {
  if (session === s) session = null;
  stopAudio(s);
  if (s.kind === 'system') silenceSystem(s);
  for (const k of [...s.clips.keys()]) dropClip(s, k);
  updateMediaSession(null);
}

function stop() {
  const s = session;
  if (!s) return;
  teardown(s);
  emit(s, { type: 'stopped' });
}

async function applySettings(next: Settings) {
  const s = session;
  if (!s) return;
  const prev = s.settings;
  s.settings = next;

  if ((await resolveKind(next)) !== s.kind) {
    // Engine family changed: restart this sentence with the other engine.
    const { tabId, segments, idx, title, paused } = s;
    await read({ tabId, segments, settings: next, startAt: idx, title }, true);
    if (paused) pause();
    return;
  }

  const fixesChanged = JSON.stringify(prev.pronunciations) !== JSON.stringify(next.pronunciations);
  if (s.kind === 'system') {
    // A system voice can't change speed or volume mid-utterance: restart from the current word.
    if ((prev.speed !== next.speed || prev.volume !== next.volume || prev.systemVoice !== next.systemVoice || fixesChanged) && !s.paused) speakSystem(s, s.wordIdx);
    return;
  }

  const needsRegen =
    fixesChanged ||
    prev.voice !== next.voice ||
    prev.piperVoice !== next.piperVoice ||
    prev.supertonicVoice !== next.supertonicVoice ||
    prev.engine !== next.engine ||
    splitSpeed(prev.speed).modelSpeed !== splitSpeed(next.speed).modelSpeed;
  if (needsRegen) {
    // Keep the sentence that's playing; regenerate everything queued after it.
    s.epoch++;
    for (const k of [...s.clips.keys()]) if (k !== s.idx || !s.audio) dropClip(s, k);
    s.genIdx = s.clips.has(s.idx) ? s.idx + 1 : s.idx;
    pump(s);
  }
  if (s.audio) {
    const clip = s.clips.get(s.idx);
    if (clip) s.audio.playbackRate = next.speed / clip.modelSpeed;
    s.audio.volume = clampVolume(next.volume);
    sync(s);
  }
}

// ---------- media keys / OS media controls ----------

function updateMediaSession(s: Session | null) {
  const ms = navigator.mediaSession;
  if (!ms) return;
  if (!s) {
    ms.metadata = null;
    ms.playbackState = 'none';
    return;
  }
  ms.metadata = new MediaMetadata({ title: s.title || 'Reading aloud', artist: 'Spokify' });
  ms.playbackState = s.paused ? 'paused' : 'playing';
}

if (navigator.mediaSession) {
  const handlers: [MediaSessionAction, () => void][] = [
    ['play', resume],
    ['pause', pause],
    ['stop', stop],
    ['nexttrack', () => step(1)],
    ['previoustrack', () => step(-1)],
  ];
  for (const [action, fn] of handlers) {
    try { navigator.mediaSession.setActionHandler(action, fn); } catch {}
  }
}

// ---------- diagnostics / samples ----------

async function speakSample({ text, settings, asIs }: { text: string; settings: Settings; asIs?: boolean }): Promise<Record<string, unknown>> {
  stop();
  // asIs: the settings page plays a fix's spelling exactly as typed, before it is saved.
  if (!asIs) text = respellText(text, settings.pronunciations);
  if ((await resolveKind(settings)) === 'system') {
    const u = new SpeechSynthesisUtterance(text);
    const v = await pickSystemVoice(settings.systemVoice);
    if (v) u.voice = v;
    u.rate = settings.speed;
    u.volume = testMute ? 0 : clampVolume(settings.volume);
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
    return { engine: 'system', voice: v?.name ?? 'default' };
  }
  const { modelSpeed, rate } = splitSpeed(settings.speed);
  const target = await neuralTarget(settings);
  const r = await rpc('generate', { text, words: [], voice: target.voice, speed: modelSpeed, engine: target.engine });
  if (await tooSlow(settings, r.engine, r.realtime)) return { ...(await speakSample({ text, settings, asIs: true })), slow: gpuSlow };
  const audio = new Audio(URL.createObjectURL(floatWav(r.samples, r.sampleRate)));
  audio.playbackRate = rate;
  audio.volume = clampVolume(settings.volume);
  await audio.play();
  return { engine: r.engine, genMs: r.genMs, audioSec: +r.audioSec.toFixed(2), speedVsRealtime: +(r.audioSec / (r.genMs / 1000)).toFixed(2) };
}

// ---------- saving a page as audio ----------

/** The export in progress (one at a time), and how it was last going (for a dialog that opens late). */
interface ExportJob {
  job: string;
  cancelled: boolean;
  last: ExportUpdate | null;
}
let exporting: ExportJob | null = null;

/**
 * Voices the sentences one after another into an audio file, with a natural voice (Lite mode's system
 * voices can't be recorded), and keeps it in the saved-audio library. Runs alongside reading: the
 * worker takes one sentence at a time from either.
 */
async function exportAudio(m: { job: string; segments: SpeechSegment[]; settings: Settings; title: string; pageUrl?: string }) {
  if (exporting) throw new Error('Spokify is already saving a page as audio. Wait for it to finish, or cancel it.');
  const job: ExportJob = { job: m.job, cancelled: false, last: null };
  exporting = job;
  const exportUpdate = (u: ExportUpdate) => {
    job.last = u;
    chrome.runtime.sendMessage({ target: 'ui', type: 'export', job: m.job, ...u }).catch(() => {});
  };
  (async () => {
    let file: Awaited<ReturnType<typeof createAudioFile>> | null = null;
    try {
      const { modelSpeed } = splitSpeed(m.settings.speed);
      const target = await neuralTarget(m.settings);
      file = await createAudioFile(m.title);
      let voice = '';
      let seconds = 0;
      for (let i = 0; i < m.segments.length; i++) {
        if (job.cancelled) {
          await file.cancel().catch(() => {});
          return exportUpdate({ state: 'cancelled' });
        }
        const text = respell(m.segments[i], m.settings.pronunciations).text;
        const r = await rpc('generate', { text, words: [], voice: target.voice, speed: modelSpeed, engine: target.engine });
        voice = voiceLabel(r.engine, r.voice ?? target.voice);
        await file.add(r.samples, r.sampleRate);
        seconds += r.audioSec;
        exportUpdate({ state: 'progress', done: i + 1, total: m.segments.length, seconds, voice });
      }
      const out = await file.finish();
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const info = { id, title: m.title || 'Untitled page', pageUrl: m.pageUrl ?? '', ext: out.ext, bytes: out.blob.size, seconds: out.seconds, created: Date.now(), voice };
      await saveToLibrary({ ...info, blob: out.blob });
      exportUpdate({ state: 'done', file: info });
    } catch (e) {
      await file?.cancel().catch(() => {});
      exportUpdate({ state: 'error', message: String((e as Error)?.message ?? e) });
    } finally {
      if (exporting === job) exporting = null;
    }
  })();
  return { ok: true };
}

const actions: Record<HostCommand['type'], (m: any) => unknown> = {
  ping: () => ({ ok: true, kind: chrome.tabs ? 'tab' : 'offscreen' }),
  machine: (m) => applyMachine(m),
  warmup: async (m) => {
    if ((await resolveKind(m.settings)) === 'kokoro') {
      // Load (and download) the voice now. If Auto finds the GPU too slow, get Piper ready instead.
      const t = await neuralTarget(m.settings);
      // Each step down (Kokoro → Supertonic → Piper) loads the next engine and measures it too.
      const loadNext = async (t: { engine: EngineId; voice: string }): Promise<void> => {
        const info: LoadInfo | undefined = await rpc('load', t).catch(() => undefined);
        if (await tooSlow(m.settings, info?.engine, info?.realtime)) await loadNext(await neuralTarget(m.settings));
      };
      loadNext(t);
    }
    return { ok: true };
  },
  read: (m) => (read(m), { ok: true }),
  settings: (m) => applySettings(m.settings),
  pause,
  resume,
  toggle: () => (session?.paused ? resume() : pause()),
  next: () => step(1),
  prev: () => step(-1),
  jump: (m) => jump(m.sid),
  append: (m) => {
    const s = session;
    if (!s || s.tabId !== m.tabId) return { ok: false };
    s.segments.push(...m.segments);
    if (s.kind !== 'system') pump(s); // system voices pick up the next segment by themselves
    return { ok: true, total: s.segments.length };
  },
  stop,
  status,
  env: async () => ({
    host: {
      stSlow,
      crossOriginIsolated: self.crossOriginIsolated,
      webgpu: await hasWebGPU(),
      systemVoices: (await systemVoices()).length,
      // What Lite mode can use here (the hidden audio page can see a different list than the popup).
      voices: (await systemVoices()).map((v) => `${v.name} | ${v.lang}${v.localService ? '' : ' | online'}${v.default ? ' | default' : ''}`),
      gpuSlow,
    },
    worker: await rpc('envReport'),
  }),
  benchmark: (m) => rpc('benchmark', { engine: m.engine }),
  speakSample,
  export: exportAudio,
  exportCancel: (m) => {
    if (exporting && (!m.job || exporting.job === m.job)) exporting.cancelled = true;
  },
  exportStatus: () => (exporting ? { job: exporting.job, last: exporting.last } : null),
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'host') return;
  const fn = actions[msg.type as HostCommand['type']];
  if (!fn) return;
  Promise.resolve()
    .then(() => fn(msg))
    .then((r) => sendResponse(r ?? { ok: true }), (e) => sendResponse({ error: String(e?.message ?? e) }));
  return true;
});

export type { LoadInfo };
