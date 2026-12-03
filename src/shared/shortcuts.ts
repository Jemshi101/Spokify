// Keys that work on a page while Spokify is reading it. The browser gives an extension at most four
// default global shortcuts, so these are handled by the page itself and need no setup.

export type PageKeyAction = 'stop' | 'faster' | 'slower' | 'locate';

/**
 * Alt+Shift (Option+Shift on a Mac) + a physical key. Matched by KeyboardEvent.code, so it works on any
 * keyboard layout and on Windows, Linux and macOS alike (on a Mac, Option changes e.key into a symbol).
 * The numpad + and − also work, for layouts where = and - sit elsewhere.
 */
export const PAGE_KEYS: { codes: string[]; key: string; action: PageKeyAction; label: string }[] = [
  { codes: ['KeyS'], key: 'S', action: 'stop', label: 'Stop reading' },
  { codes: ['Equal', 'NumpadAdd'], key: '=', action: 'faster', label: 'Faster' },
  { codes: ['Minus', 'NumpadSubtract'], key: '-', action: 'slower', label: 'Slower' },
  { codes: ['KeyJ'], key: 'J', action: 'locate', label: "Jump to what's being read" },
];

const isMac = () => /Mac/i.test((navigator as any).userAgentData?.platform ?? navigator.platform ?? '');

/** How a page key is written on this computer: ⌥⇧S on a Mac, Alt+Shift+S on Windows, Linux and ChromeOS. */
export function pageKeyText(action: PageKeyAction): string {
  const mod = isMac() ? '⌥⇧' : 'Alt+Shift+';
  return mod + PAGE_KEYS.find((k) => k.action === action)!.key;
}

/** A button tooltip: "Stop (⌥⇧S)", or just the label when there's no key. */
export const withKey = (label: string, ...keys: (string | undefined)[]) => {
  const set = keys.filter(Boolean);
  return set.length ? `${label} (${set.join(', ')})` : label;
};

/** Global shortcuts by command name ('' when not set), from chrome.commands. */
export type CommandKeys = Record<string, string>;

/** Space with no modifier keys. */
export const isPlainSpace = (e: Pick<KeyboardEvent, 'code' | 'altKey' | 'shiftKey' | 'ctrlKey' | 'metaKey'>) =>
  e.code === 'Space' && !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey;

/**
 * Whether Space already does something where it was pressed, so pausing must leave it alone. Keys go to
 * the focused element: anything focused (a text field, button, checkbox, video, a page's own widget or
 * Spokify's player) keeps Space. Only with nothing focused (the event targets the page itself) does
 * Space pause, and not on pages that are being edited.
 */
export function spaceIsTaken(e: { target: EventTarget | null }, doc: Document = document): boolean {
  const t = e.target;
  if (t !== doc.body && t !== doc.documentElement && t !== doc) return true;
  return !!doc.body?.isContentEditable || doc.designMode === 'on';
}

export function pageKeyAction(e: Pick<KeyboardEvent, 'code' | 'altKey' | 'shiftKey' | 'ctrlKey' | 'metaKey'>): PageKeyAction | null {
  if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return null;
  return PAGE_KEYS.find((k) => k.codes.includes(e.code))?.action ?? null;
}
