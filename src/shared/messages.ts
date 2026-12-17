import type { EngineChoice, EngineId, Settings } from './settings';
import type { SavedAudioInfo } from './library';

/** One unit of speech: a sentence (or a chunk of a long one) plus the words to highlight. */
export interface SpeechSegment {
  text: string;
  words: string[];
  /** Pause once this is said (a code block), so the reader can read it; play goes on with the next sentence. */
  pauseAfter?: boolean;
}

/** Host → content script (relayed by the service worker). */
export type TabEvent =
  /** live = word positions arrive as 'word' events (system voices) instead of a timing table. */
  | { type: 'sentence'; sid: number; total: number; wordTimes: number[]; duration: number; rate: number; live?: boolean }
  | { type: 'word'; sid: number; wi: number }
  | { type: 'sync'; sid: number; pos: number; rate: number; paused: boolean }
  | { type: 'buffering'; sid: number; total: number }
  | { type: 'loading'; percent: number | null }
  | { type: 'ended' }
  | { type: 'stopped' }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string };

/** Commands the host understands. */
export type HostCommand =
  | { type: 'ping' }
  | {
      type: 'machine';
      gpuSlow?: { realtime: number; at: number } | null;
      stSlow?: { realtime: number; at: number } | null;
      testSlowRealtime?: number;
      testMute?: boolean;
    }
  | { type: 'warmup'; settings: Settings }
  | { type: 'read'; tabId: number; segments: SpeechSegment[]; settings: Settings; startAt?: number; title?: string }
  | { type: 'settings'; settings: Settings }
  | { type: 'toggle' | 'pause' | 'resume' | 'next' | 'prev' | 'stop' | 'status' | 'env' }
  | { type: 'jump'; sid: number }
  /** More sentences for the session reading this tab (text the page loaded while it was being read). */
  | { type: 'append'; tabId: number; segments: SpeechSegment[] }
  | { type: 'benchmark'; engine: EngineId }
  | { type: 'speakSample'; text: string; settings: Settings }
  /** Save these sentences as an audio file; progress and the result arrive as 'export' UiEvents. */
  | { type: 'export'; job: string; segments: SpeechSegment[]; settings: Settings; title: string; pageUrl?: string }
  | { type: 'exportCancel'; job?: string }
  | { type: 'exportStatus' };

export type PlayerAction = 'toggle' | 'next' | 'prev' | 'stop';

/** Where the host delivers TabEvents for viewer pages (extension pages can't receive tabs.sendMessage). */
export interface TabRelay {
  target: 'tab';
  tabId: number;
  payload: TabEvent | { type: 'extract'; mode: 'page' | 'selection' };
}

export interface HostStatus {
  active: boolean;
  paused: boolean;
  tabId: number | null;
  sid: number | null;
  total: number;
  engine: EngineId | 'system' | null;
  /** The voice actually speaking (Lite: the system voice's name). */
  voice: string | null;
  stats: ReadingStats | null;
}

export interface ReadingStats {
  generated: number;
  genMs: number;
  audioSec: number;
  exactWords: number;
  firstAudioMs: number | null;
}

export interface LoadInfo {
  engine: EngineId;
  /** Piper: the loaded voice id. */
  voice?: string;
  requested: EngineChoice;
  loadMs: number;
  cached: boolean;
  fallbackReason?: string;
  /** Audio seconds generated per second on a reference sentence (WebGPU only). */
  realtime?: number;
  /** WebGPU: the adapter Kokoro ran on, e.g. "nvidia · ampere". */
  gpu?: string;
}

/** Host/UI broadcast (popup, diagnostics page). */
export type UiEvent =
  | { target: 'ui'; type: 'progress'; file: string; loaded: number; total: number }
  | { target: 'ui'; type: 'status'; status: HostStatus }
  | ({ target: 'ui'; type: 'export'; job: string } & ExportUpdate);

/** How saving a page as audio is going. When done, the file is in the saved-audio library. */
export type ExportUpdate =
  | { state: 'progress'; done: number; total: number; seconds: number; voice: string }
  | { state: 'done'; file: SavedAudioInfo }
  | { state: 'cancelled' }
  | { state: 'error'; message: string };
