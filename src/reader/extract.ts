// Finds readable text on the live page and splits it into sentences and words with DOM ranges.
import { chunkSentence, mergeAbbreviationBreaks } from '../shared/text';

export interface Word {
  text: string;
  range: Range;
  /** Offset within the sentence text, used when exact timings are unavailable. */
  charStart: number;
}

export interface Sentence {
  text: string;
  range: Range;
  words: Word[];
  /** "Code example." said for a code block. */
  code?: boolean;
  /**
   * The name of a tab whose panel is only built when the tab is opened (Angular tabs on Google Skills).
   * The reader opens the tab to read its panel: see expandLazy.
   */
  lazyTab?: HTMLElement;
  /**
   * A marker on a picture that opens a pop-up built only when it's clicked (Google Skills hotspots).
   * Has no text: expandLazy replaces it with the pop-up's sentences.
   */
  lazyPopup?: HTMLElement;
  /** A sentence of such a panel or pop-up: the tab or marker that opens it, and its place among its sentences. */
  inLazy?: { opener: HTMLElement; i: number };
}

/** Never read these elements (or anything inside them). */
const SKIP_HARD = [
  'script', 'style', 'noscript', 'template', 'svg', 'math', 'canvas', 'video', 'audio', 'iframe',
  'nav', 'footer', 'aside', 'button', 'select', 'textarea', 'input', 'form', 'dialog', 'sup',
  'header:not(article header):not(main header)',
  '[role=navigation]', '[role=banner]', '[role=contentinfo]', '[role=complementary]', '[role=dialog]',
  '[contenteditable=true]', '[data-nosnippet]', '.nocontent', '[role=tooltip]',
  // Collapsed sections: their content isn't on screen (e.g. GitHub's "Assets … Loading").
  'details:not([open])',
];
const SKIP_SELECTOR = [...SKIP_HARD, '[aria-hidden=true]', '[hidden]'].join(',');
const SKIP_HARD_SELECTOR = [...SKIP_HARD, '[hidden]'].join(',');
/** Inside the back of a flip card, which is hidden from everyone until it's turned over. */
const SKIP_ON_CARD_BACK = [...SKIP_HARD, '[class*="tooltip" i]'].join(',');

/** Readability-style class/id hints for boilerplate inside an article. */
const UNLIKELY = /\b(comment|share|social|related|promo|advert|ads?|sponsor|sidebar|newsletter|subscribe|signup|footnote|references|reflist|navbox|infobox|metadata|breadcrumb|toc|editsection|noprint|cookie|banner|popup|modal|tooltip|byline-tools|skip-link)\b/i;

const sentSeg = new Intl.Segmenter('en', { granularity: 'sentence' });
const wordSeg = new Intl.Segmenter('en', { granularity: 'word' });

/**
 * Screen-reader-only text ("sr-only", "visually-hidden"): positioned out of flow and clipped to
 * nothing or 1px. It isn't on screen, and it says things like "(opens in a new tab)" mid-sentence.
 */
function visuallyHidden(cs: CSSStyleDeclaration): boolean {
  if (cs.position !== 'absolute' && cs.position !== 'fixed') return false;
  if (/^inset\(50%/.test(cs.clipPath) || /^rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)$/.test(cs.clip) || /^rect\(1px,? 1px,? 1px,? 1px\)$/.test(cs.clip)) return true;
  return cs.overflow === 'hidden' && parseFloat(cs.width) <= 1 && parseFloat(cs.height) <= 1;
}

function isUnlikely(el: Element): boolean {
  const hint = `${typeof el.className === 'string' ? el.className : ''} ${el.id}`;
  return UNLIKELY.test(hint) && !/\b(article|body|content|main|post)\b/i.test(el.tagName);
}

function innerTextLen(el: Element): number {
  return (el as HTMLElement).innerText?.length ?? el.textContent?.length ?? 0;
}

function linkDensity(el: Element): number {
  const total = innerTextLen(el) || 1;
  let links = 0;
  el.querySelectorAll('a').forEach((a) => (links += innerTextLen(a)));
  return links / total;
}

/**
 * A section whose text shows only on a click, so it scores nothing until then: markers that open a
 * pop-up, tabs, or an accordion built as a custom element (Google Skills video transcripts).
 */
function revealsText(el: Element): boolean {
  if (el.querySelector('[aria-haspopup=dialog][aria-controls],[aria-haspopup=dialog][aria-owns],[role=tab]')) return true;
  for (const e of el.querySelectorAll('*')) if (e.shadowRoot && shadowDisclosureFor(e)) return true;
  return false;
}

/**
 * Readability-style scoring on the live DOM: text containers give points to their parent and
 * half to the grandparent. If the winner has strong siblings (e.g. Wikipedia's per-section
 * <section> wrappers), their common parent is used instead.
 */
export function findArticleRoot(doc: Document = document): Element {
  const scores = new Map<Element, number>();
  for (const el of doc.body.querySelectorAll('p,pre,td,blockquote,div,section,article')) {
    if (el.closest(SKIP_SELECTOR)) continue;
    // Text that isn't rendered (closed accordions, inactive tabs) must not decide what gets read.
    if (!el.checkVisibility({ visibilityProperty: true })) continue;
    // Only score elements that hold text directly (not just through child containers).
    let own = '';
    for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE || (n as Element).matches?.('a,b,i,em,strong,span,code,font,br,small,abbr,q,cite,mark,u,s,sub')) own += n.textContent;
    own = own.trim();
    if (own.length < 25) continue;
    const score = 1 + own.split(',').length + Math.min(Math.floor(own.length / 100), 3);
    const parent = el.parentElement;
    const grand = parent?.parentElement;
    if (parent) scores.set(parent, (scores.get(parent) ?? 0) + score);
    if (grand) scores.set(grand, (scores.get(grand) ?? 0) + score / 2);
  }
  const adjusted = (el: Element) => (scores.get(el) ?? 0) * (1 - linkDensity(el));
  let best: Element | null = null;
  let bestScore = 0;
  for (const el of scores.keys()) {
    const s = adjusted(el);
    if (s > bestScore) {
      best = el;
      bestScore = s;
    }
  }
  if (!best) return doc.querySelector('article,main,[role=main]') ?? doc.body;

  // Pages of repeated entries (release notes, blog indexes, forum threads): the best block is just
  // one entry. If an ancestor has siblings shaped like it (same tag and classes) that also hold real
  // text, read the whole list. Otherwise only the longest entry would be read.
  // Classes with digits are left out: course builders give each section its own ID class and a numbered
  // style (Google Skills: "ev-article ev-article-style-12 6aa92…418"), so alike sections never match.
  const signature = (el: Element) => {
    const named = [...el.classList].filter((c) => !/\d/.test(c));
    return `${el.tagName}.${(named.length ? named : [...el.classList]).sort().join('.')}`;
  };
  const weight = (el: Element) => {
    let w = 0;
    for (const [k, v] of scores) if (el.contains(k)) w += v;
    return w;
  };
  // Lists nest: the best text can sit in one tab of a tabs section that is one of the lesson's sections.
  // Keep climbing and read the outermost list.
  // Deep enough for course builders (Articulate Rise nests a tab's text 13 levels below its lesson block).
  let list: Element | null = null;
  for (let entry: Element = best, level = 0; level < 16; level++) {
    const parent: Element | null = entry.parentElement;
    if (!parent || parent === doc.body || parent === doc.documentElement) break;
    const sig = signature(entry);
    const min = weight(entry) * 0.1;
    const current = entry;
    const alike = [...parent.children].filter((c) => c !== current && signature(c) === sig && (weight(c) > Math.max(min, 3) || revealsText(c)));
    if (alike.length) list = parent;
    entry = parent;
  }
  if (list) return list;

  let root: Element = best;
  // Other text nearly as strong elsewhere in the main content (a course page's description next to its
  // badge text): read from the container they share, not only the winner. Never wider than the page's
  // main/article, and never the whole body.
  const landmark = best.closest('main,article,[role=main]');
  const bestRaw = scores.get(best) ?? 0;
  for (const peer of scores.keys()) {
    if (best.contains(peer)) continue;
    // An ancestor counts only for its own text: the winner's parent also gets half of the winner's score.
    const own = (scores.get(peer) ?? 0) - (peer === best.parentElement ? bestRaw / 2 : 0);
    if (own < bestRaw * 0.5 || adjusted(peer) < bestScore * 0.5) continue;
    if (landmark ? !landmark.contains(peer) : false) continue;
    let shared: Element | null = root;
    while (shared && !shared.contains(peer)) shared = shared.parentElement;
    if (!shared || shared === doc.body || shared === doc.documentElement || (landmark && !landmark.contains(shared) && shared !== landmark)) continue;
    root = shared;
  }
  for (let level = 0; level < 2; level++) {
    const parent: Element | null = root.parentElement;
    if (!parent || parent === doc.body || parent === doc.documentElement) break;
    const current = root;
    const strongSiblings = [...parent.children].filter((c) => c !== current && adjusted(c) >= bestScore * 0.2).length;
    if (strongSiblings === 0) break;
    root = parent;
  }
  return root;
}

// ---------- text collection ----------

interface Part {
  node: Text;
  start: number;
  from: number;
}

export interface TextMap {
  text: string;
  parts: Part[];
}

interface Paragraph extends TextMap {
  block: Element;
  lazyTab?: HTMLElement;
  lazyPopup?: HTMLElement;
  /** A code block: said as "Code example." instead of read out symbol by symbol. */
  code?: boolean;
  /** The title of a tab or expandable section, read before its panel. */
  label?: boolean;
}

/** Text compared for repeats: letters and digits only, case ignored. */
const sameText = (a: string, b: string) => {
  const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return norm(a) === norm(b);
};

/** What is said for a code block. */
export const CODE_EXAMPLE = 'Code example.';
/** Whether code blocks are said as "Code example." (true) or read out like other text (Settings → Reading). */
let sayCodeExample = true;
export function setCodeBlocksRead(readOut: boolean) {
  sayCodeExample = !readOut;
}
const CODE_CLASS = /highlight|code|brush|lang(uage)?-|hljs|prettyprint|syntax/i;

/** A block of code: a <pre> holding <code>, or marked as code by its or its wrapper's classes. Plain <pre> text (poems, output) is read. */
function isCodeBlock(el: Element): boolean {
  if (el.tagName !== 'PRE') return false;
  return !!el.querySelector('code') || CODE_CLASS.test(el.className) || CODE_CLASS.test(el.parentElement?.className ?? '');
}

export interface CollectOptions {
  /** Overrides block detection (the PDF viewer treats each page's text layer as one block). */
  blockOf?: (el: Element) => Element;
  /** Text inserted for a <br> (default newline = sentence break). The PDF viewer decides per element. */
  brText?: string | ((br: Element) => string);
}

// ---------- tabs, expandable sections and carousels ----------

/** The tab button that shows this panel (ARIA tabs: aria-controls on the tab, or aria-labelledby on the panel). */
export function tabFor(panel: Element): HTMLElement | null {
  const doc = panel.ownerDocument;
  const byControls = panel.id ? doc.querySelector<HTMLElement>(`[role=tab][aria-controls="${CSS.escape(panel.id)}"]`) : null;
  if (byControls) return byControls;
  const by = panel.getAttribute('aria-labelledby');
  const tab = by ? doc.getElementById(by.split(/\s+/)[0]) : null;
  return tab?.getAttribute('role') === 'tab' ? tab : null;
}

/** The tabs of a tab list (not those of tab lists nested in its tabs). */
const tabsOf = (list: Element) => [...list.querySelectorAll<HTMLElement>('[role=tab]')].filter((t) => t.closest('[role=tablist]') === list);

/**
 * A tab list whose panels are built only when their tab is opened: some tab names a panel that isn't in
 * the page. Its tabs are read as headings, and the reader opens each one to read its panel.
 */
function isLazyTablist(list: Element): boolean {
  if (list.getAttribute('role') !== 'tablist') return false;
  const tabs = tabsOf(list);
  return tabs.length > 1 && tabs.some((t) => {
    const id = t.getAttribute('aria-controls');
    return !!id && !t.ownerDocument.getElementById(id.split(/\s+/)[0]);
  });
}

/** The panel a tab shows, once it is in the page. */
export function panelOf(tab: Element): HTMLElement | null {
  const id = tab.getAttribute('aria-controls')?.split(/\s+/)[0];
  const byId = id ? tab.ownerDocument.getElementById(id) : null;
  if (byId) return byId;
  return tab.ownerDocument.querySelector<HTMLElement>(`[role=tabpanel][aria-labelledby~="${CSS.escape(tab.id)}"]`);
}

// ---------- markers on a picture that open a pop-up (hotspots) ----------

const POPUP_OPENER = '[aria-haspopup=dialog][aria-controls],[aria-haspopup=dialog][aria-owns]';

/** The pop-up a marker opens, while it's open. */
export function popupOf(btn: Element): HTMLElement | null {
  const id = (btn.getAttribute('aria-controls') ?? btn.getAttribute('aria-owns'))?.split(/\s+/)[0];
  return id ? btn.ownerDocument.getElementById(id) : null;
}

/**
 * A marker on a picture whose pop-up is built only when it's clicked: a dialog button, placed over the
 * picture, next to other such markers, whose pop-up isn't in the page yet. Share or sign-in buttons
 * aren't placed over a picture, so they're never opened.
 */
function isLazyPopup(el: Element): boolean {
  if (!el.matches(POPUP_OPENER) || popupOf(el)) return false;
  const pos = getComputedStyle(el).position;
  if (pos !== 'absolute' && pos !== 'fixed') return false;
  let box: Element | null = el.parentElement;
  for (let level = 0; box && level < 3; level++, box = box.parentElement) {
    if (box.querySelectorAll(POPUP_OPENER).length > 1) return !!box.querySelector('img, svg, canvas, picture, pre');
  }
  return false;
}

// ---------- reading what tabs and markers build only when opened ----------

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hasText = (el: Element | null) => !!el && /[\p{L}\p{N}]/u.test(el.textContent ?? '');

/** Opens a tab or marker and waits (up to 2 s) for its panel or pop-up to be built, with text in it. */
export async function openLazy(opener: HTMLElement): Promise<HTMLElement | null> {
  const isTab = opener.getAttribute('role') === 'tab';
  const shown = () => (isTab ? (opener.getAttribute('aria-selected') === 'true' ? panelOf(opener) : null) : popupOf(opener));
  if (!shown()) opener.click();
  for (let t = 0; t < 40 && !hasText(shown()); t++) await wait(50);
  return shown();
}

/** Closes a marker's pop-up: its marker toggles it, or Escape. */
export async function closeLazyPopup(btn: HTMLElement) {
  if (!popupOf(btn)) return;
  btn.click();
  for (let t = 0; t < 10 && popupOf(btn); t++) await wait(30);
  if (popupOf(btn)) btn.ownerDocument.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
}

/** The sentences of the panel or pop-up a tab or marker shows, opening it to build it. */
export async function lazySentences(opener: HTMLElement): Promise<Sentence[]> {
  const shown = await openLazy(opener);
  if (!shown) return [];
  return extractPage(undefined, { root: shown }).map((s, i) => ({ ...s, inLazy: { opener, i } }));
}

/**
 * Adds what tabs and markers build only when opened: each tab's panel after its name, each marker's
 * pop-up in its place. Opens them in turn, then goes back to the tabs that were open and closes the pop-ups.
 */
export async function expandLazy(found: Sentence[]): Promise<Sentence[]> {
  if (!found.some((s) => s.lazyTab || s.lazyPopup)) return found;
  const list = [...found];
  const open = new Set<HTMLElement>();
  const popups = new Set<HTMLElement>();
  for (let i = 0; i < list.length; i++) {
    const { lazyTab: tab, lazyPopup: popup } = list[i];
    if (popup) {
      popups.add(popup);
      list.splice(i, 1, ...(await lazySentences(popup)));
      i--;
      continue;
    }
    if (!tab || list[i + 1]?.lazyTab === tab) continue; // after the last sentence of the tab's name
    const tabs = tabsOf(tab.closest('[role=tablist]')!);
    if (tab === tabs[0]) for (const t of tabs) if (t.getAttribute('aria-selected') === 'true') open.add(t);
    list.splice(i + 1, 0, ...(await lazySentences(tab)));
  }
  for (const p of popups) await closeLazyPopup(p);
  for (const t of open) await openLazy(t);
  return list;
}

const isTabPanel = (el: Element) => el.getAttribute('role') === 'tabpanel' && !!tabFor(el);

/**
 * The button that expands this section (WAI-ARIA disclosure / accordion: aria-expanded + aria-controls).
 * Pop-up menus and lists are not sections.
 */
export function disclosureFor(panel: Element): HTMLElement | null {
  if (!panel.id || panel.matches('[role=menu],[role=listbox],[role=dialog],[role=tooltip],[role=tree],[role=grid]')) return null;
  const btn = panel.ownerDocument.querySelector<HTMLElement>(`[aria-expanded][aria-controls~="${CSS.escape(panel.id)}"]:not([role=tab]):not([role=combobox])`);
  const popup = btn?.getAttribute('aria-haspopup');
  return btn && (popup == null || popup === 'false') ? btn : null;
}

/** The control that names this panel and opens it: its tab, or its expand button. */
const labelFor = (el: Element) => (el.getAttribute('role') === 'tabpanel' ? tabFor(el) : null) ?? disclosureFor(el) ?? shadowDisclosureFor(el);

/**
 * A custom element that is an expandable section (Google Skills accordions): inside it (its shadow DOM),
 * an expand button controls the region that shows the element's own content. The title is that button,
 * and the content stays hidden while it's collapsed.
 */
export function shadowDisclosureFor(el: Element): HTMLElement | null {
  const shadow = el.shadowRoot;
  if (!shadow) return null;
  const btn = shadow.querySelector<HTMLElement>('[aria-expanded][aria-controls]');
  const region = btn && shadow.getElementById(btn.getAttribute('aria-controls')!.split(/\s+/)[0]);
  return region?.querySelector('slot') ? btn : null;
}

/** Accessible carousels (WAI-ARIA pattern): slides marked aria-roledescription="slide" inside a "carousel". */
const SLIDE = '[aria-roledescription="slide" i]';
const CAROUSEL = '[aria-roledescription="carousel" i]';
const isSlide = (el: Element) => el.matches(SLIDE) && !!el.parentElement?.closest(CAROUSEL);
const slideShown = (el: Element) => !(el as HTMLElement).hidden && !(el as HTMLElement).inert && el.getAttribute('aria-hidden') !== 'true';

/**
 * Flip cards: a "Front of card" / "Back of card" pair of labelled groups (Articulate Rise and similar).
 * The back is hidden (and its text aria-hidden) until the card is turned over.
 */
function cardFrontOf(back: Element): HTMLElement | null {
  const siblings = [...(back.parentElement?.children ?? [])].filter((c) => c !== back);
  if (/^back\b/i.test(back.getAttribute('aria-label') ?? '')) {
    return (siblings.find((c) => /^front\b/i.test(c.getAttribute('aria-label') ?? '')) as HTMLElement | undefined) ?? null;
  }
  // Sides named by class instead (Adapt-style builders, Google Skills: "ev-flip-card-item-back" next to "…-front").
  const cls = [...back.classList].find((c) => CARD_BACK_CLASS.test(c));
  if (!cls) return null;
  const front = cls.replace(/back$/i, (b) => (b === 'BACK' ? 'FRONT' : b[0] === 'B' ? 'Front' : 'front'));
  return (siblings.find((c) => c.classList.contains(front)) as HTMLElement | undefined) ?? null;
}
const CARD_BACK_CLASS = /card.*[-_]back$/i;
const CARD_BACK_SELECTOR = '[aria-label^="back" i], [class*="card" i][class*="back" i]';
const isCardBack = (el: Element) => !!cardFrontOf(el);
/** The flip card back that `el` is in, if any. */
function cardBackAround(el: Element): Element | null {
  for (let back = el.closest(CARD_BACK_SELECTOR); back; back = back.parentElement?.closest(CARD_BACK_SELECTOR) ?? null) {
    if (isCardBack(back)) return back;
  }
  return null;
}

/** Panels hidden by a widget that the reader can open: read them, and reveal them when reading gets there. */
const isRevealable = (el: Element) =>
  isTabPanel(el) || isSlide(el) || isCardBack(el) || (!!el.id && !!disclosureFor(el)) || !!shadowDisclosureFor(el);

function elementOf(range: Range): Element | null {
  const n = range.startContainer;
  return n instanceof Element ? n : n.parentElement;
}

/** Switches to the tab this range is in (or names). Returns true when it clicked a tab. */
function revealTab(el: Element): boolean {
  const tab = (el.closest('[role=tab]') as HTMLElement | null) ?? (() => {
    const panel = el.closest('[role=tabpanel]');
    return panel ? tabFor(panel) : null;
  })();
  if (!tab || tab.getAttribute('aria-selected') === 'true') return false;
  tab.click();
  return true;
}

/** Expands every collapsed section around `el` (outermost first), or the one whose title `el` is. */
function revealSections(el: Element): boolean {
  const toOpen: HTMLElement[] = [];
  // Reading a section's title: open it now so its content shows next.
  const own = el.closest<HTMLElement>('[aria-expanded=false][aria-controls]');
  const ownRoot = own?.getRootNode() as Document | ShadowRoot | undefined;
  const target = own && ownRoot?.getElementById(own.getAttribute('aria-controls')!.split(/\s+/)[0]);
  if (own && target && (disclosureFor(target) === own || (ownRoot instanceof ShadowRoot && shadowDisclosureFor(ownRoot.host) === own))) toOpen.push(own);
  for (let e: Element | null = el; e; e = e.parentElement) {
    const btn = (e.id ? disclosureFor(e) : null) ?? shadowDisclosureFor(e);
    if (btn?.getAttribute('aria-expanded') === 'false') toOpen.unshift(btn);
  }
  for (const btn of toOpen) if (btn.getAttribute('aria-expanded') === 'false') btn.click();
  return toOpen.length > 0;
}

/** Whether a 3D transform turns its element away from the viewer (rotated 180° about the Y or X axis). */
const facesAway = (transform: string) => transform !== 'none' && new DOMMatrix(transform).m33 < 0;

/**
 * A flip card made with CSS 3D only (Google Skills): the back side is turned 180° with its reverse face
 * hidden, next to a front side, and flipping turns the card around. Returns the back around `el`, its
 * front, and whether the back faces the viewer now.
 */
function cssCardAround(el: Element): { back: Element; front: HTMLElement; shown: boolean } | null {
  for (let back: Element | null = el, level = 0; back && level < 12; back = back.parentElement, level++) {
    const cs = getComputedStyle(back);
    if (cs.backfaceVisibility !== 'hidden' || !facesAway(cs.transform)) continue;
    const front = [...(back.parentElement?.children ?? [])].find((c) => {
      const fs = getComputedStyle(c);
      return c !== back && fs.backfaceVisibility === 'hidden' && !facesAway(fs.transform);
    }) as HTMLElement | undefined;
    if (!front) continue;
    // The back faces the viewer when the card around it is turned too: multiply the turns up to the card.
    let m = new DOMMatrix(cs.transform);
    for (let a = back.parentElement, k = 0; a && k < 4; a = a.parentElement, k++) {
      const t = getComputedStyle(a).transform;
      if (t !== 'none') m = new DOMMatrix(t).multiply(m);
    }
    return { back, front, shown: m.m33 > 0 };
  }
  return null;
}

/** Turns a flip card over when `el` is on its back. */
function revealCardBack(el: Element): boolean {
  const css = cardBackAround(el) ? null : cssCardAround(el);
  if (css) {
    if (css.shown) return false;
    (css.front.querySelector<HTMLElement>('button, [role=button]') ?? css.front).click();
    return true;
  }
  const back = cardBackAround(el);
  if (!back) return false;
  const shown = !(back as HTMLElement).inert && back.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  if (shown) return false;
  const front = cardFrontOf(back)!;
  (front.querySelector<HTMLElement>('button, [role=button]') ?? front).click();
  return true;
}

/** Steps a carousel with its next/previous buttons until the slide holding `el` is the one shown. */
async function revealSlide(el: Element): Promise<boolean> {
  const slide = el.closest(SLIDE);
  const carousel = slide?.parentElement?.closest(CAROUSEL);
  if (!slide || !carousel || slideShown(slide)) return false;
  const slides = [...carousel.querySelectorAll(SLIDE)].filter((s) => s.parentElement?.closest(CAROUSEL) === carousel);
  const button = (dir: 'next' | 'prev') =>
    carousel.querySelector<HTMLElement>(dir === 'next' ? 'button[aria-label*="next" i], [class*="next" i] button, button[class*="next" i]' : 'button[aria-label*="prev" i], [class*="prev" i] button, button[class*="prev" i]');
  for (let guard = slides.length; guard > 0 && !slideShown(slide); guard--) {
    const shown = slides.findIndex(slideShown);
    const btn = button(shown >= 0 && shown > slides.indexOf(slide) ? 'prev' : 'next');
    if (!btn) return false;
    btn.click();
    // Wait for the slide change (carousels animate before updating hidden/inert).
    for (let t = 0; t < 30 && slides.findIndex(slideShown) === shown; t++) await new Promise((r) => setTimeout(r, 50));
  }
  return slideShown(slide);
}

/**
 * If the range is in a closed tab or a carousel slide that isn't shown, switches to it so it can be
 * seen and highlighted. Resolves true when something was switched.
 */
export async function reveal(range: Range): Promise<boolean> {
  const el = elementOf(range);
  if (!el) return false;
  // Outer widgets first: a section, then a tab or slide inside it, then the card on that slide.
  const opened = revealSections(el);
  const tab = revealTab(el);
  const slide = await revealSlide(el);
  const card = revealCardBack(el);
  return opened || tab || slide || card;
}

const INLINE = new Set(['inline', 'inline-block', 'inline-flex', 'inline-grid', 'contents', 'ruby']);

/**
 * Walks visible text under `root` in document order and groups it into paragraphs:
 * a new paragraph starts whenever the nearest block-level ancestor changes. <br> becomes a newline,
 * which Intl.Segmenter treats as a sentence break.
 */
function collectParagraphs(root: Element, range?: Range, opts: CollectOptions = {}): Paragraph[] {
  const styles = new Map<Element, { display: string; hidden: boolean; invisible: boolean }>();
  const styleOf = (el: Element) => {
    let st = styles.get(el);
    if (!st) {
      const cs = getComputedStyle(el);
      st = { display: cs.display, hidden: cs.display === 'none' || visuallyHidden(cs), invisible: cs.visibility === 'hidden' };
      styles.set(el, st);
    }
    return st;
  };
  // Closed tabs, slides, sections and card backs being read anyway: their own hiding (e.g. an inherited
  // visibility:hidden on a stacked slide) doesn't count inside them.
  const opened: Element[] = [];
  const insideOpened = (el: Element) => opened.some((o) => o.contains(el));
  /** Inside a section whose expand button says it's collapsed. */
  const insideCollapsed = (el: Element) =>
    opened.some((o) => o.contains(el) && (disclosureFor(o) ?? shadowDisclosureFor(o))?.getAttribute('aria-expanded') === 'false');
  const blockOf = opts.blockOf ?? ((el: Element): Element => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      if (e === root || !INLINE.has(styleOf(e).display)) return e;
    }
    return root;
  });
  const brText = typeof opts.brText === 'function' ? opts.brText : () => (opts.brText as string | undefined) ?? '\n';

  const paragraphs: Paragraph[] = [];
  let cur: Paragraph | null = null;
  // Code blocks on a page being read are said as "Code example." (a selection is read as selected).
  const codeBlocks = new Set<Element>();
  const inCode = (t: Node) => {
    const pre = t.parentElement?.closest('pre');
    return !!pre && codeBlocks.has(pre);
  };
  // Tab lists whose panels are built on opening: their tabs become headings (in the loop below), the one
  // panel built is left out, and the reader reads each tab's panel by opening it.
  const lazyLists = new Map<Element, boolean>();
  const lazyPopups = new Set<Element>();
  const lazyList = (list: Element | null) => {
    if (!list) return false;
    let lazy = lazyLists.get(list);
    if (lazy === undefined) lazyLists.set(list, (lazy = isLazyTablist(list)));
    return lazy;
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.nodeType === Node.ELEMENT_NODE) {
        const el = n as Element;
        if (!range && el.getAttribute('role') === 'tablist' && lazyList(el)) return NodeFilter.FILTER_ACCEPT;
        if (!range && el.matches(POPUP_OPENER) && isLazyPopup(el)) {
          lazyPopups.add(el);
          return NodeFilter.FILTER_ACCEPT;
        }
        if (!range && el !== root && el.getAttribute('role') === 'tabpanel' && lazyList(tabFor(el)?.closest('[role=tablist]') ?? null)) {
          return NodeFilter.FILTER_REJECT;
        }
        // Closed tabs and hidden carousel slides are read too (the reader opens them as it reaches them).
        if (el !== root && !range && isRevealable(el)) {
          opened.push(el);
          return NodeFilter.FILTER_ACCEPT;
        }
        // On a flip card's back everything is marked hidden until it's turned over: read it anyway.
        if (!range && cardBackAround(el)) {
          if (el.matches(SKIP_ON_CARD_BACK) || isUnlikely(el) || styleOf(el).hidden) return NodeFilter.FILTER_REJECT;
          return el.tagName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
        const st = styleOf(el);
        const hidden = st.hidden || (st.invisible && !insideOpened(el));
        // In a collapsed section, text is often marked aria-hidden until it's expanded (Articulate Rise
        // marker pop-ups): read it, as the section is. Icons drawn from a font stay skipped.
        const hiddenTillOpened = !range && el.getAttribute('aria-hidden') === 'true' && insideCollapsed(el) && !el.matches(ICON_ONLY);
        // Buttons built as custom elements (<ql-button>Start challenge</ql-button>) are buttons too.
        const customButton = el.tagName.endsWith('-BUTTON');
        if (el !== root && ((el.matches(SKIP_SELECTOR) && !(hiddenTillOpened && !el.matches(SKIP_HARD_SELECTOR))) || customButton || isUnlikely(el) || hidden)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (!range && sayCodeExample && isCodeBlock(el)) {
          codeBlocks.add(el);
          return NodeFilter.FILTER_ACCEPT;
        }
        return el.tagName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
      if (!n.nodeValue) return NodeFilter.FILTER_SKIP;
      if (codeBlocks.size && inCode(n)) return NodeFilter.FILTER_SKIP;
      if (lazyLists.size && lazyList(n.parentElement?.closest('[role=tablist]') ?? null)) return NodeFilter.FILTER_SKIP;
      if (lazyPopups.size && [...lazyPopups].some((b) => b.contains(n))) return NodeFilter.FILTER_SKIP; // a marker's number
      if (range && !range.intersectsNode(n)) return NodeFilter.FILTER_SKIP;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.ELEMENT_NODE && lazyLists.get(n as Element)) {
      for (const tab of tabsOf(n as Element)) {
        const name = textMap(tab);
        if (/[\p{L}\p{N}]/u.test(name.text)) paragraphs.push({ block: tab, ...name, label: true, lazyTab: tab });
      }
      cur = null;
      continue;
    }
    if (n.nodeType === Node.ELEMENT_NODE && lazyPopups.has(n as Element)) {
      // No text: stands for the marker's pop-up until the reader opens it (expandLazy).
      paragraphs.push({ block: n as Element, text: '', parts: [], lazyPopup: n as HTMLElement });
      cur = null;
      continue;
    }
    if (n.nodeType === Node.ELEMENT_NODE && codeBlocks.has(n as Element)) {
      paragraphs.push({ block: n as Element, text: CODE_EXAMPLE, parts: [], code: true });
      cur = null;
      continue;
    }
    if (n.nodeType === Node.ELEMENT_NODE && (n as Element).tagName !== 'BR') {
      // A tab panel or expandable section: its tab or title comes first, as a heading. A slide: just a new paragraph.
      const control = labelFor(n as Element);
      const inRoot = control && (root.contains(control) || (control.getRootNode() as ShadowRoot).host === n);
      const label = control && !inRoot ? null : control && textMap(control);
      // Not when the title was just read as text (a title bar that isn't a <button>).
      const last = paragraphs.at(-1);
      if (control && label && /[\p{L}\p{N}]/u.test(label.text) && !(last && sameText(last.text, label.text))) {
        paragraphs.push({ block: control, ...label, label: true });
      }
      cur = null;
      continue;
    }
    if (n.nodeType === Node.ELEMENT_NODE) {
      const t = brText(n as Element); // <br>
      if (cur && t && !cur.text.endsWith(t)) cur.text = cur.text.replace(/ $/, '') + t;
      continue;
    }
    const t = n as Text;
    const block = blockOf(t.parentElement!);
    if (!cur || cur.block !== block) {
      // A different block that sits *inside* the current one (e.g. a quote in a table cell)
      // still starts a new paragraph; text after it resumes in yet another paragraph.
      if (cur && !/\S/.test(t.nodeValue!)) continue;
      cur = { block, text: '', parts: [] };
      paragraphs.push(cur);
    }
    let from = 0;
    let to = t.nodeValue!.length;
    if (range) {
      if (t === range.startContainer) from = range.startOffset;
      if (t === range.endContainer) to = range.endOffset;
    }
    appendText(cur, t, from, to);
  }
  // A section that repeats its title as a heading inside: the title is read once.
  return paragraphs
    .filter((p) => p.lazyPopup || /[\p{L}\p{N}]/u.test(p.text))
    .filter((p, i, all) => !(i > 0 && all[i - 1].label && !p.label && sameText(all[i - 1].text, p.text)));
}

/**
 * Appends node text [from, to) to the map with whitespace runs collapsed to one space. Each collapsed
 * run starts a new part, so positions after it still point at the right characters in the node
 * (otherwise "Gemini  functions" would shift every later highlight by a letter).
 */
export function appendText(map: TextMap, node: Text, from: number, to: number) {
  const raw = node.nodeValue!;
  const runs = /\s{2,}/g;
  runs.lastIndex = from;
  let i = from;
  map.parts.push({ node, start: map.text.length, from: i });
  for (let m = runs.exec(raw); m && m.index < to; m = runs.exec(raw)) {
    map.text += raw.slice(i, m.index).replace(/\s/g, ' ') + ' ';
    i = Math.min(m.index + m[0].length, to);
    if (i < to) map.parts.push({ node, start: map.text.length, from: i });
  }
  if (i < to) map.text += raw.slice(i, to).replace(/\s/g, ' ');
}

/** Icons drawn from a font by name ("keyboard_arrow_down"): the name isn't meant to be read. */
const ICON_ONLY = 'mat-icon, .material-icons, .google-symbols, .google-material-icons, [class*="material-symbols"]';
const ICON_FONT = `[aria-hidden=true], ${ICON_ONLY}`;

/** All text under an element as one paragraph's text map. */
function textMap(el: Element): TextMap {
  const map: TextMap = { text: '', parts: [] };
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode() as Text | null; t; t = w.nextNode() as Text | null) {
    if (!t.nodeValue?.trim() || t.parentElement?.closest(ICON_FONT)) continue;
    if (map.text && !map.text.endsWith(' ')) map.text += ' ';
    appendText(map, t, 0, t.nodeValue.length);
  }
  map.text = map.text.trim() ? map.text : '';
  return map;
}

function rangeFor(map: TextMap, start: number, end: number): Range {
  const locate = (pos: number, isEnd: boolean): [Text, number] => {
    for (let i = map.parts.length - 1; i >= 0; i--) {
      const p = map.parts[i];
      if (pos > p.start || (!isEnd && pos === p.start) || i === 0) {
        return [p.node, Math.min(p.from + Math.max(pos - p.start, 0), p.node.nodeValue!.length)];
      }
    }
    throw new Error('empty text map');
  };
  const r = document.createRange();
  r.setStart(...locate(start, false));
  r.setEnd(...locate(end, true));
  return r;
}

function segment(map: TextMap | Paragraph, out: Sentence[]) {
  if ('lazyPopup' in map && map.lazyPopup) {
    const range = document.createRange();
    range.selectNode(map.lazyPopup);
    out.push({ text: '', range, words: [], lazyPopup: map.lazyPopup });
    return;
  }
  if ('code' in map && map.code) {
    // The whole block is highlighted while "Code example." is said; there are no words to follow.
    const range = document.createRange();
    range.selectNodeContents(map.block);
    out.push({ text: CODE_EXAMPLE, range, words: [], code: true });
    return;
  }
  const spans = mergeAbbreviationBreaks(
    map.text,
    [...sentSeg.segment(map.text)].map((s): [number, number] => [s.index, s.index + s.segment.length]),
  );
  for (const [from, to] of spans) {
    const raw = map.text.slice(from, to);
    const lead = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (!/[\p{L}\p{N}]/u.test(body)) continue;
    if (/^(\d{1,4}|[ivxlc]{1,6})\.?$/i.test(body)) continue; // page numbers
    const base = from + lead;
    for (const [a, b] of chunkSentence(body)) {
      const text = body.slice(a, b).trim();
      if (!text) continue;
      const start = base + a + body.slice(a, b).indexOf(text);
      const words: Word[] = [];
      for (const w of wordSeg.segment(text)) {
        if (!w.isWordLike) continue;
        words.push({ text: w.segment, range: rangeFor(map, start + w.index, start + w.index + w.segment.length), charStart: w.index });
      }
      out.push({ text, range: rangeFor(map, start, start + text.length), words, ...('lazyTab' in map && map.lazyTab ? { lazyTab: map.lazyTab } : {}) });
    }
  }
}

const END_SECTIONS = /^(references|external links|see also|further reading|notes|footnotes|citations|sources|bibliography|works cited|related (articles|posts|stories)|comments?)$/i;

/** Headings, including wrappers like Wikipedia's <div class="mw-heading"><h2>…</h2></div>. */
function isHeading(el: Element): boolean {
  return /^H[1-6]$/.test(el.tagName) || el.matches('[role=heading]') || !!el.querySelector(':scope > :is(h1,h2,h3,h4,h5,h6)');
}

/** Drops trailing reference-style sections ("References", "External links", …) in the last part of the text. */
function dropEndSections(paragraphs: Paragraph[]): Paragraph[] {
  const cut = paragraphs.findIndex(
    (p, i) => i >= paragraphs.length * 0.3 && isHeading(p.block) && END_SECTIONS.test(p.text.trim().replace(/\[edit\]$/i, '').trim()),
  );
  return cut > 0 ? paragraphs.slice(0, cut) : paragraphs;
}

export interface ExtractOptions extends CollectOptions {
  /** Read this element instead of detecting the article. */
  root?: Element;
}

export function extractPage(fromEl?: Element | null, opts: ExtractOptions = {}): Sentence[] {
  let root = opts.root ?? findArticleRoot();
  if (fromEl && !root.contains(fromEl)) root = document.body;
  let paragraphs = collectParagraphs(root, undefined, opts);

  // Include the page title when it sits above the article container.
  const h1 = opts.root ? null : document.querySelector('h1');
  if (h1 && !root.contains(h1) && !h1.closest(SKIP_SELECTOR) && root.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_PRECEDING) {
    const title = collectParagraphs(h1);
    // Skip it when the article starts with the same heading (e.g. a course's top bar repeats the lesson title).
    const norm = (t?: string) => (t ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (title.length && norm(title[0].text) !== norm(paragraphs[0]?.text)) paragraphs = [...title, ...paragraphs];
  }
  paragraphs = dropEndSections(paragraphs);

  if (fromEl) {
    const i = paragraphs.findIndex((p) => p.parts.some((part) => fromEl.contains(part.node)) || p.block.contains(fromEl));
    if (i >= 0) paragraphs = paragraphs.slice(i);
  }
  const out: Sentence[] = [];
  for (const p of paragraphs) segment(p, out);
  return out;
}

export function extractSelection(opts: CollectOptions = {}): Sentence[] {
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return [];
  const range = sel.getRangeAt(0);
  const c = range.commonAncestorContainer;
  const root = (c.nodeType === Node.ELEMENT_NODE ? c : c.parentElement) as Element;
  const out: Sentence[] = [];
  for (const p of collectParagraphs(root, range, opts)) segment(p, out);
  return out;
}
