// Floating in-page player, isolated from page CSS by a closed shadow root.
import { SPEED_STEPS } from '../shared/settings';
import type { PlayerAction } from '../shared/messages';
import { pageKeyText, withKey, type CommandKeys } from '../shared/shortcuts';

export interface VoiceMenu {
  options: { value: string; label: string }[];
  current: string;
  /** Shown above the list, e.g. "Natural voices" or "Lite · system voices". */
  title: string;
}

export interface PlayerCallbacks {
  onAction(a: PlayerAction): void;
  onSpeed(speed: number): void;
  /** Volume 0–1, from the volume pop-up's slider. */
  onVolume(volume: number): void;
  /** Scroll back to the sentence being read. */
  onLocate(): void;
  /** The voices to offer right now (natural or system, depending on what is speaking). */
  voiceMenu(): Promise<VoiceMenu>;
  onVoice(value: string): void;
  /** Continue reading from sentence `index` (the seek bar). */
  onSeek(index: number): void;
  /** The text of sentence `index`, previewed while hovering or dragging the seek bar. */
  sentenceText(index: number): string | undefined;
}

const ICONS = {
  prev: '<path d="M6 6h2v12H6zM9.5 12l8.5 6V6z"/>',
  next: '<path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  pause: '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>',
  stop: '<path d="M6 6h12v12H6z"/>',
  locate: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.94 3A9 9 0 0 0 13 3.06V1h-2v2.06A9 9 0 0 0 3.06 11H1v2h2.06A9 9 0 0 0 11 20.94V23h2v-2.06A9 9 0 0 0 20.94 13H23v-2h-2.06zM12 19a7 7 0 1 1 0-14 7 7 0 0 1 0 14z"/>',
  volHigh: '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06A9 9 0 0 0 14 3.23z"/>',
  volLow: '<path d="M5 9v6h4l5 5V4L9 9H5zm13.5 3A4.5 4.5 0 0 0 16 7.97v8.05A4.5 4.5 0 0 0 18.5 12z"/>',
  volMute: '<path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12a9 9 0 0 0-7-8.77v2.06A7 7 0 0 1 19 12zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a9 9 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/>',
  grip: '<path d="M9 5.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm0 6.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm-1.5 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM18 5.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM16.5 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm1.5 5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z"/>',
  orient: '<path fill-rule="evenodd" d="M2 13h11v7H2zm2 2v3h7v-3zM16 3h6v17h-6zm2 2v13h2V5z"/>',
  voice: '<path d="M9 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4zm6.08-7.95c.84 1.18.84 2.71 0 3.89l1.68 1.69c2.02-2.02 2.02-5.07 0-7.27l-1.68 1.69zM18.42 2l-1.63 1.63c2.77 3.02 2.77 7.56 0 10.74L18.42 16c3.9-3.89 3.91-9.95 0-14z"/>',
};
/** Where the player was moved to on each site: its distance from the window's right and bottom edges. */
const POS_KEY = 'playerPos';
const EDGE = 16;
type Spot = { right: number; bottom: number };
/** Saved per site: where the player was moved to (none: the corner), and whether it stands upright. */
type Saved = { right?: number; bottom?: number; vertical?: boolean };

const svg = (p: string) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">${p}</svg>`;

export class Player {
  private host: HTMLElement | null = null;
  private el!: {
    status: HTMLElement;
    toggle: HTMLButtonElement;
    speed: HTMLButtonElement;
    bar: HTMLElement;
    seek: HTMLElement;
    tip: HTMLElement;
    offer: HTMLButtonElement;
    locate: HTMLButtonElement;
    menu: HTMLElement;
    menuTitle: HTMLElement;
    voices: HTMLSelectElement;
    volume: HTMLButtonElement;
    volMenu: HTMLElement;
    volRange: HTMLInputElement;
    volVal: HTMLElement;
  };
  private offerAction: (() => void) | null = null;
  private offerTimer = 0;
  private hideTimer = 0;
  private speed = 1;
  private volume = 1;
  /** Sentence being read and how many there are (0 until reading starts: the bar can't seek yet). */
  private index = 0;
  private total = 0;
  /** The sentence the seek bar points at while dragging or stepping with the keys; null otherwise. */
  private pending: number | null = null;
  private dragging = false;
  private keyTimer = 0;

  constructor(private cb: PlayerCallbacks) {}

  private build() {
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .p { display:flex; flex-direction:column; gap:2px; padding:6px 10px 4px; border-radius:14px; background:#1d1d22; color:#f4f4f6;
             font:12px/1.3 system-ui,-apple-system,sans-serif; box-shadow:0 8px 28px rgba(0,0,0,.28); min-width:280px; max-width:min(380px, calc(100vw - 32px)); box-sizing:border-box }
        .controls { display:flex; align-items:center; gap:2px } .gap { flex:1 }
        .grip { min-width:18px; width:18px; margin-left:-6px; cursor:grab; opacity:.55; touch-action:none } .grip:hover { opacity:1 }
        .grip.moving { cursor:grabbing }
        /* In the top half of the window, pop-ups and the seek preview open below the player. */
        :host(.down) .menu { bottom:auto; top:calc(100% + 8px) }
        :host(.down) .tip { bottom:auto; top:calc(100% + 4px) }
        /* Upright: one column of buttons with the seek bar running down; pop-ups open to the side. */
        :host(.vert) .p { min-width:0; width:44px; padding:6px 4px; align-items:center }
        :host(.vert) .controls { flex-direction:column }
        :host(.vert) .gap { display:none }
        :host(.vert) .grip { margin:-4px 0 0; width:32px; min-width:32px; height:20px }
        :host(.vert) .row { flex-direction:column; padding:2px 0 }
        :host(.vert) .status { display:none }
        :host(.vert) .offer { white-space:normal; text-align:center; font-size:10px; padding:2px }
        :host(.vert) .seek { flex:0 0 auto; width:20px; height:90px; min-width:0; justify-content:center }
        :host(.vert) .track { width:3px; height:100% }
        :host(.vert) .seek:hover .track, :host(.vert) .seek:focus-visible .track, :host(.vert) .seek.drag .track { width:5px; height:100% }
        :host(.vert) .bar { width:100%; height:0; transition:height .3s }
        :host(.vert) .knob { left:50% !important; top:0 }
        :host(.vert) .tip { bottom:auto; top:0; left:auto !important; right:calc(100% + 8px) }
        :host(.vert.east) .tip { right:auto; left:calc(100% + 8px) !important }
        :host(.vert) .menu { bottom:0; top:auto; right:calc(100% + 8px) }
        :host(.vert.east) .menu { right:auto; left:calc(100% + 8px) }
        :host(.vert.down) .menu { bottom:auto; top:0 }
        button { all:unset; cursor:pointer; height:32px; min-width:32px; display:grid; place-items:center; border-radius:9px; color:inherit }
        button:hover { background:#34343c } button:focus-visible { outline:2px solid #7aa7ff }
        .toggle { background:#f4f4f6; color:#1d1d22; width:36px; height:36px; border-radius:50% } .toggle:hover { background:#fff }
        .speed { font-weight:600; padding:0 6px; font-variant-numeric:tabular-nums }
        .row { display:flex; align-items:center; gap:8px; min-width:0; padding:0 2px }
        .status { flex:0 1 auto; max-width:60%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; opacity:.85; font-variant-numeric:tabular-nums }
        .offer { height:auto; min-width:0; padding:1px 6px; border-radius:6px; background:#34343c; color:#ffd54f; font-weight:600; white-space:nowrap }
        .offer[hidden] { display:none }
        /* The seek bar: a thin track inside a taller hit area. */
        .seek { position:relative; flex:1 1 60px; min-width:60px; height:20px; display:flex; align-items:center; cursor:pointer; touch-action:none; outline:none }
        .seek[aria-disabled="true"] { cursor:default }
        .track { position:relative; width:100%; height:3px; background:#3a3a44; border-radius:2px; transition:height .15s }
        .seek:hover .track, .seek:focus-visible .track, .seek.drag .track { height:5px }
        .bar { height:100%; width:0; background:#ffb300; border-radius:2px; transition:width .3s }
        .seek.drag .bar { transition:none }
        .knob { position:absolute; top:50%; left:0; width:12px; height:12px; margin:-6px 0 0 -6px; border-radius:50%; background:#ffb300; opacity:0; transition:opacity .15s }
        .seek:hover .knob, .seek:focus-visible .knob, .seek.drag .knob { opacity:1 }
        .seek[aria-disabled="true"] .knob { display:none }
        .seek:focus-visible .track { outline:2px solid #7aa7ff; outline-offset:3px }
        .tip { position:absolute; bottom:calc(100% + 4px); left:0; max-width:240px; padding:4px 8px; border-radius:7px; background:#2a2a31; color:#f4f4f6;
               box-shadow:0 4px 14px rgba(0,0,0,.3); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none }
        .tip b { font-weight:600; color:#ffd54f; margin-right:6px; font-variant-numeric:tabular-nums }
        .tip[hidden] { display:none }
        .locate { color:#ffb300 } .locate[hidden], .menu[hidden] { display:none }
        .menu { position:absolute; right:0; bottom:calc(100% + 8px); width:min(300px, calc(100vw - 32px)); box-sizing:border-box; padding:10px;
                border-radius:12px; background:#1d1d22; color:#f4f4f6; box-shadow:0 8px 28px rgba(0,0,0,.28); font:12px/1.3 system-ui,-apple-system,sans-serif }
        .menu b { display:block; margin:0 0 6px; font-weight:600; opacity:.85 }
        .menu select { width:100%; box-sizing:border-box; font:13px system-ui,-apple-system,sans-serif; color:#f4f4f6; background:#2a2a31;
                       border:1px solid #44444e; border-radius:8px; padding:4px }
        .menu option { padding:4px 6px }
        .menu.vol { width:min(200px, calc(100vw - 32px)) }
        .vol b { display:flex; justify-content:space-between } .vol b span { font-variant-numeric:tabular-nums; color:#ffd54f }
        /* Drawn like the seek bar (pages and browsers style native sliders differently): amber fill up to the knob. */
        .vol input { -webkit-appearance:none; appearance:none; display:block; width:100%; height:20px; margin:4px 0 0; background:transparent; cursor:pointer; --f:100% }
        .vol input::-webkit-slider-runnable-track { height:4px; border-radius:2px; background:linear-gradient(to right, #ffb300 var(--f), #3a3a44 var(--f)) }
        .vol input::-webkit-slider-thumb { -webkit-appearance:none; appearance:none; width:14px; height:14px; margin-top:-5px; border-radius:50%; background:#ffb300; border:0 }
        .vol input::-moz-range-track { height:4px; border-radius:2px; background:#3a3a44 }
        .vol input::-moz-range-progress { height:4px; border-radius:2px; background:#ffb300 }
        .vol input::-moz-range-thumb { width:14px; height:14px; border-radius:50%; background:#ffb300; border:0 }
        .vol input:focus { outline:none } .vol input:focus-visible { outline:2px solid #7aa7ff; outline-offset:2px; border-radius:4px }
      </style>
      <div class="menu voices" role="dialog" aria-label="Voice" hidden><b></b><select size="8" aria-label="Voice"></select></div>
      <div class="menu vol" role="dialog" aria-label="Volume" hidden><b>Volume <span></span></b><input type="range" min="0" max="1" step="0.05" aria-label="Volume"></div>
      <div class="p" role="toolbar" aria-label="Read aloud">
        <div class="controls">
          <button data-a="grip" class="grip" aria-label="Move player" title="Drag to move · double-click to put it back in the corner">${svg(ICONS.grip)}</button>
          <button data-a="orient" class="orient" aria-label="Stand the player upright" title="Upright / flat">${svg(ICONS.orient)}</button>
          <button data-a="prev" aria-label="Previous sentence">${svg(ICONS.prev)}</button>
          <button data-a="toggle" class="toggle">${svg(ICONS.pause)}</button>
          <button data-a="next" aria-label="Next sentence">${svg(ICONS.next)}</button>
          <span class="gap"></span>
          <button data-a="locate" class="locate" aria-label="Jump to what's being read" hidden>${svg(ICONS.locate)}</button>
          <button data-a="voice" title="Voice" aria-label="Voice" aria-haspopup="dialog">${svg(ICONS.voice)}</button>
          <button data-a="volume" class="volume" aria-haspopup="dialog"></button>
          <button data-a="speed" class="speed" aria-label="Speed"></button>
          <button data-a="stop" aria-label="Stop">${svg(ICONS.stop)}</button>
        </div>
        <div class="row">
          <span class="status"></span><button class="offer" data-a="offer" hidden></button>
          <div class="seek" role="slider" tabindex="0" aria-label="Sentence" aria-valuemin="1" aria-disabled="true">
            <div class="track"><div class="bar"></div><div class="knob"></div></div>
            <div class="tip" hidden></div>
          </div>
        </div>
      </div>`;
    this.el = {
      status: root.querySelector('.status')!,
      toggle: root.querySelector('.toggle')!,
      speed: root.querySelector('.speed')!,
      bar: root.querySelector('.bar')!,
      seek: root.querySelector('.seek')!,
      tip: root.querySelector('.tip')!,
      offer: root.querySelector('.offer')!,
      locate: root.querySelector('.locate')!,
      menu: root.querySelector('.voices')!,
      menuTitle: root.querySelector('.voices b')!,
      voices: root.querySelector('.voices select')!,
      volume: root.querySelector('.volume')!,
      volMenu: root.querySelector('.vol')!,
      volRange: root.querySelector('.vol input')!,
      volVal: root.querySelector('.vol b span')!,
    };
    this.el.volRange.addEventListener('input', () => {
      const v = +this.el.volRange.value;
      this.setVolume(v);
      this.cb.onVolume(v);
    });
    this.el.volRange.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeMenu();
        this.el.volume.focus();
      }
      e.stopPropagation(); // arrow keys move the slider, not the page's reading shortcuts
    });
    this.el.voices.addEventListener('change', () => {
      this.cb.onVoice(this.el.voices.value);
      this.closeMenu();
    });
    this.el.voices.addEventListener('keydown', (e) => e.key === 'Escape' && this.closeMenu());
    // Close the voice menu on any click outside the player.
    document.addEventListener('mousedown', (e) => !e.composedPath().includes(host) && this.closeMenu(), true);
    root.addEventListener('click', (e) => {
      const a = (e.target as Element).closest('button')?.dataset.a;
      if (!a || a === 'grip') return;
      if (a === 'orient') {
        this.setVertical(!this.vertical);
        void this.saveSpot();
        return;
      }
      if (a === 'offer') {
        const fn = this.offerAction;
        this.clearOffer();
        fn?.();
      } else if (a === 'locate') {
        this.cb.onLocate();
      } else if (a === 'voice') {
        this.toggleMenu();
      } else if (a === 'volume') {
        this.toggleVolume();
      } else if (a === 'speed') {
        const next = SPEED_STEPS.find((s) => s > this.speed + 0.01) ?? SPEED_STEPS[0];
        this.setSpeed(next);
        this.cb.onSpeed(next);
      } else {
        this.cb.onAction(a as PlayerAction);
      }
    });
    this.bindSeek();
    document.documentElement.appendChild(host);
    this.host = host;
    this.bindGrip(root.querySelector<HTMLButtonElement>('.grip')!);
    window.addEventListener('resize', () => this.place(this.spot));
    void this.loadSpot();
    this.root = root;
    this.setSpeed(this.speed);
    this.setVolume(this.volume);
    this.setShortcuts(this.keys);
  }

  private root: ShadowRoot | null = null;
  private keys: CommandKeys = {};

  /** Puts each button's shortcuts in its tooltip: the global ones as set now, then the keys on the page. */
  setShortcuts(keys: CommandKeys) {
    this.keys = keys;
    if (!this.root) return;
    const titles: Record<string, string> = {
      prev: withKey('Previous sentence', keys['prev-sentence']),
      toggle: withKey('Pause / resume', keys['toggle-pause'], keys.space),
      next: withKey('Next sentence', keys['next-sentence']),
      locate: withKey("Jump to what's being read", pageKeyText('locate')),
      speed: withKey('Speed: click to change', `faster ${keys['speed-up'] || pageKeyText('faster')}`, `slower ${keys['speed-down'] || pageKeyText('slower')}`),
      stop: withKey('Stop', keys['stop-reading'] || pageKeyText('stop')),
    };
    for (const [a, title] of Object.entries(titles)) this.root.querySelector<HTMLElement>(`[data-a="${a}"]`)!.title = title;
  }

  get currentSpeed() {
    return this.speed;
  }

  /** The sentence under pointer position `x` on the seek bar. */
  private indexAt(x: number, y = 0) {
    const r = this.el.seek.getBoundingClientRect();
    const f = Math.min(Math.max(this.vertical ? (y - r.top) / r.height : (x - r.left) / r.width, 0), 1);
    return Math.min(Math.floor(f * this.total), this.total - 1);
  }

  /** Shows sentence `i` (number and first words) above the bar. */
  private showTip(i: number) {
    const { tip, seek } = this.el;
    tip.innerHTML = '';
    tip.appendChild(document.createElement('b')).textContent = `${i + 1} / ${this.total}`;
    tip.append(this.cb.sentenceText(i)?.replace(/\s+/g, ' ').trim() ?? '');
    tip.hidden = false;
    if (this.vertical) {
      // Beside the bar, level with the sentence's place along it (CSS puts it on the side facing the page).
      const y = ((i + 0.5) / this.total) * seek.clientHeight;
      tip.style.top = `${Math.max(y - tip.offsetHeight / 2, -40)}px`;
      return;
    }
    tip.style.top = '';
    // Centre it on the sentence's place along the bar, kept inside the player.
    const w = seek.clientWidth;
    const p = this.el.seek.parentElement!.parentElement!.getBoundingClientRect();
    const s = seek.getBoundingClientRect();
    const x = ((i + 0.5) / this.total) * w;
    const left = Math.min(Math.max(x - tip.offsetWidth / 2, p.left - s.left), p.right - s.left - tip.offsetWidth);
    tip.style.left = `${left}px`;
  }

  /** Moves the bar to sentence `i` (or back to the one being read when null). */
  private paint(i: number | null) {
    const at = i ?? this.index;
    const f = this.total ? (at + 1) / this.total : 0;
    const knob = this.el.seek.querySelector('.knob') as HTMLElement;
    const pct = `${f * 100}%`;
    // Flat: the bar fills to the right; upright: it fills downwards.
    this.el.bar.style.width = this.vertical ? '' : pct;
    this.el.bar.style.height = this.vertical ? pct : '';
    knob.style.left = this.vertical ? '' : pct;
    knob.style.top = this.vertical ? pct : '';
    if (this.total) {
      this.el.seek.setAttribute('aria-valuenow', String(at + 1));
      this.el.seek.setAttribute('aria-valuetext', `Sentence ${at + 1} of ${this.total}`);
    }
  }

  private commit(i: number) {
    this.pending = null;
    this.paint(i);
    this.index = i;
    this.cb.onSeek(i);
  }

  private bindSeek() {
    const { seek, tip } = this.el;
    seek.addEventListener('pointermove', (e) => {
      if (!this.total) return;
      const i = this.indexAt(e.clientX, e.clientY);
      if (this.dragging) {
        this.pending = i;
        this.paint(i);
      }
      this.showTip(i);
    });
    seek.addEventListener('pointerleave', () => !this.dragging && (tip.hidden = true));
    seek.addEventListener('pointerdown', (e) => {
      if (!this.total || e.button !== 0) return;
      e.preventDefault();
      seek.focus();
      seek.setPointerCapture(e.pointerId);
      this.dragging = true;
      seek.classList.add('drag');
      this.pending = this.indexAt(e.clientX, e.clientY);
      this.paint(this.pending);
      this.showTip(this.pending);
    });
    const end = (e: PointerEvent, cancel: boolean) => {
      if (!this.dragging) return;
      this.dragging = false;
      seek.classList.remove('drag');
      if (seek.hasPointerCapture(e.pointerId)) seek.releasePointerCapture(e.pointerId);
      tip.hidden = true;
      if (cancel || this.pending == null) {
        this.pending = null;
        this.paint(null);
      } else this.commit(this.pending);
    };
    seek.addEventListener('pointerup', (e) => end(e, false));
    seek.addEventListener('pointercancel', (e) => end(e, true));
    // Keys move the bar; reading jumps once you stop pressing (or at once with Enter).
    seek.addEventListener('keydown', (e) => {
      if (!this.total) return;
      const from = this.pending ?? this.index;
      const page = Math.max(1, Math.round(this.total / 10));
      const step: Record<string, number> = {
        // Upright, the bar runs down the page: down is further on.
        ArrowLeft: from - 1, ArrowRight: from + 1,
        ArrowDown: this.vertical ? from + 1 : from - 1, ArrowUp: this.vertical ? from - 1 : from + 1,
        PageDown: from - page, PageUp: from + page, Home: 0, End: this.total - 1,
      };
      if (e.key === 'Enter' && this.pending != null) {
        clearTimeout(this.keyTimer);
        this.commit(this.pending);
      } else if (e.key === 'Escape' && this.pending != null) {
        clearTimeout(this.keyTimer);
        this.pending = null;
        this.paint(null);
        tip.hidden = true;
      } else if (e.key in step) {
        const i = Math.min(Math.max(step[e.key], 0), this.total - 1);
        this.pending = i;
        this.paint(i);
        this.showTip(i);
        clearTimeout(this.keyTimer);
        this.keyTimer = window.setTimeout(() => {
          tip.hidden = true;
          if (this.pending != null) this.commit(this.pending);
        }, 700);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    });
    seek.addEventListener('blur', () => !this.dragging && this.pending == null && (tip.hidden = true));
  }

  // ---------- moving the player ----------

  /** Where the player sits now (distance from the right and bottom edges); null in the default corner. */
  private spot: Spot | null = null;
  /** Standing upright (a column of buttons) instead of flat. */
  private vertical = false;

  private setVertical(v: boolean) {
    this.vertical = v;
    if (!this.host) return;
    this.host.classList.toggle('vert', v);
    const btn = this.root!.querySelector<HTMLElement>('.orient')!;
    btn.setAttribute('aria-label', v ? 'Lay the player flat' : 'Stand the player upright');
    this.el.tip.hidden = true;
    this.closeMenu();
    this.paint(this.pending);
    this.setStatusTitle();
    this.place(this.spot); // the new shape must still fit in the window
  }

  /** Upright there's no room for the status line: it shows as the player's tooltip instead. */
  private setStatusTitle() {
    const p = this.root?.querySelector<HTMLElement>('.p');
    if (p) p.title = this.vertical ? this.el.status.textContent ?? '' : '';
  }

  /** Puts the player at `spot`, kept fully inside the window. */
  private place(spot: Spot | null) {
    const host = this.host;
    if (!host) return;
    const w = host.offsetWidth || 300;
    const h = host.offsetHeight || 70;
    const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), Math.max(max, 0));
    const right = spot ? clamp(spot.right, innerWidth - w) : EDGE;
    const bottom = spot ? clamp(spot.bottom, innerHeight - h) : EDGE;
    host.style.right = `${right}px`;
    host.style.bottom = `${bottom}px`;
    host.classList.toggle('down', innerHeight - bottom - h < innerHeight / 2 - h / 2);
    host.classList.toggle('east', innerWidth - right - w / 2 < innerWidth / 2); // in the left half: pop-ups open to the right
    this.spot = spot && { right, bottom };
  }

  private async loadSpot() {
    try {
      const all = ((await chrome.storage.local.get(POS_KEY))[POS_KEY] ?? {}) as Record<string, Saved>;
      const saved = all[location.hostname];
      this.spot = saved?.right != null && saved.bottom != null ? { right: saved.right, bottom: saved.bottom } : null;
      this.setVertical(!!saved?.vertical);
    } catch {
      // Storage isn't available (the extension was reloaded): stay in the corner.
    }
  }

  private async saveSpot() {
    try {
      const all = ((await chrome.storage.local.get(POS_KEY))[POS_KEY] ?? {}) as Record<string, Saved>;
      const saved: Saved = { ...(this.spot ?? {}), ...(this.vertical ? { vertical: true } : {}) };
      if (Object.keys(saved).length) all[location.hostname] = saved;
      else delete all[location.hostname];
      await chrome.storage.local.set({ [POS_KEY]: all });
    } catch {
      // As above: the new place just isn't remembered.
    }
  }

  /** Drag the grip to move the player; arrow keys move it too; double-click puts it back in the corner. */
  private bindGrip(grip: HTMLButtonElement) {
    let from: { x: number; y: number; spot: Spot } | null = null;
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      grip.classList.add('moving');
      this.closeMenu();
      const r = this.host!.getBoundingClientRect();
      from = { x: e.clientX, y: e.clientY, spot: { right: innerWidth - r.right, bottom: innerHeight - r.bottom } };
    });
    grip.addEventListener('pointermove', (e) => {
      if (!from) return;
      this.place({ right: from.spot.right - (e.clientX - from.x), bottom: from.spot.bottom - (e.clientY - from.y) });
    });
    const end = (e: PointerEvent) => {
      if (!from) return;
      const moved = Math.abs(e.clientX - from.x) + Math.abs(e.clientY - from.y) > 2;
      from = null;
      grip.classList.remove('moving');
      if (grip.hasPointerCapture(e.pointerId)) grip.releasePointerCapture(e.pointerId);
      if (moved) void this.saveSpot();
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    grip.addEventListener('dblclick', () => {
      this.place(null);
      void this.saveSpot();
    });
    grip.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 80 : 20;
      const d: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (e.key === 'Home' || e.key === 'Escape') {
        this.place(null);
      } else if (e.key in d) {
        const r = this.host!.getBoundingClientRect();
        const now = this.spot ?? { right: innerWidth - r.right, bottom: innerHeight - r.bottom };
        this.place({ right: now.right + d[e.key][0], bottom: now.bottom + d[e.key][1] });
      } else return;
      e.preventDefault();
      e.stopPropagation(); // arrow keys move the player, not the page's reading shortcuts
      void this.saveSpot();
    });
  }

  show() {
    if (!this.host) this.build();
    clearTimeout(this.hideTimer);
    const wasHidden = this.host!.style.display === 'none';
    this.host!.style.display = '';
    if (wasHidden) this.place(this.spot); // the window may have changed size while it was hidden
  }

  hideSoon(ms = 2500) {
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => this.host && (this.host.style.display = 'none'), ms);
  }

  status(text: string) {
    this.show();
    this.el.status.textContent = text;
    this.setStatusTitle();
  }

  progress(index: number, total: number) {
    this.show();
    this.index = index;
    this.total = total;
    this.el.seek.setAttribute('aria-disabled', String(!total));
    this.el.seek.setAttribute('aria-valuemax', String(total));
    // While the bar is being dragged or stepped, it shows where it points, not where reading is.
    if (this.pending == null) this.paint(null);
  }

  /** Shows a temporary action next to the status, e.g. "Restart" after resuming mid-article. */
  offer(label: string, action: () => void, ms = 10000) {
    this.show();
    this.offerAction = action;
    this.el.offer.textContent = label;
    this.el.offer.hidden = false;
    clearTimeout(this.offerTimer);
    this.offerTimer = window.setTimeout(() => this.clearOffer(), ms);
  }

  clearOffer() {
    this.offerAction = null;
    if (this.host) this.el.offer.hidden = true;
  }

  /** Shows the jump button while the sentence being read is off-screen. */
  setLocate(visible: boolean) {
    if (this.host) this.el.locate.hidden = !visible;
  }

  private toggleVolume() {
    if (!this.el.volMenu.hidden) return this.closeMenu();
    this.closeMenu();
    this.el.volMenu.hidden = false;
    this.el.volRange.focus();
  }

  private async toggleMenu() {
    if (!this.el.menu.hidden) return this.closeMenu();
    this.closeMenu();
    const m = await this.cb.voiceMenu();
    this.el.menuTitle.textContent = m.title;
    this.el.voices.innerHTML = '';
    for (const o of m.options) this.el.voices.add(new Option(o.label, o.value, false, o.value === m.current));
    this.el.menu.hidden = false;
    this.el.voices.focus();
  }

  /** Closes the voice and volume pop-ups. */
  closeMenu() {
    if (!this.host) return;
    this.el.menu.hidden = true;
    this.el.volMenu.hidden = true;
  }

  setPaused(paused: boolean) {
    if (!this.host) return;
    this.el.toggle.innerHTML = svg(paused ? ICONS.play : ICONS.pause);
    this.el.toggle.setAttribute('aria-label', paused ? 'Resume' : 'Pause');
  }

  setSpeed(speed: number) {
    this.speed = speed;
    if (this.host) this.el.speed.textContent = `${speed}×`;
  }

  setVolume(volume: number) {
    this.volume = volume;
    if (!this.host) return;
    const pct = `${Math.round(volume * 100)}%`;
    const { volume: btn, volRange, volVal } = this.el;
    btn.innerHTML = svg(volume === 0 ? ICONS.volMute : volume < 0.5 ? ICONS.volLow : ICONS.volHigh);
    btn.title = `Volume ${pct}`;
    btn.setAttribute('aria-label', `Volume ${pct}`);
    volVal.textContent = pct;
    // Leave the slider alone while it's being dragged: saved values echo back a moment later.
    if (this.root?.activeElement !== volRange) volRange.value = String(volume);
    volRange.setAttribute('aria-valuetext', pct);
    volRange.style.setProperty('--f', pct);
  }
}
