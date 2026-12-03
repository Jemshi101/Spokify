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

export function pageKeyAction(e: Pick<KeyboardEvent, 'code' | 'altKey' | 'shiftKey' | 'ctrlKey' | 'metaKey'>): PageKeyAction | null {
  if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return null;
  return PAGE_KEYS.find((k) => k.codes.includes(e.code))?.action ?? null;
}
