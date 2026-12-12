import { afterEach, describe, expect, it, vi } from 'vitest';
import { clampVolume, olderThan, stepSpeed } from '../../src/shared/settings';
import { isPlainSpace, pageKeyAction, pageKeyText, spaceIsTaken, withKey } from '../../src/shared/shortcuts';

describe('olderThan', () => {
  it('compares versions part by part', () => {
    expect(olderThan('0.14.1', '0.14.2')).toBe(true);
    expect(olderThan('0.9.0', '0.14.2')).toBe(true);
    expect(olderThan('0.14.2', '0.14.2')).toBe(false);
    expect(olderThan('0.15.0', '0.14.2')).toBe(false);
    expect(olderThan('1.0', '0.14.2')).toBe(false);
    expect(olderThan(undefined, '0.14.2')).toBe(true);
  });
});

describe('stepSpeed', () => {
  it('moves one step up or down', () => {
    expect(stepSpeed(1, 1)).toBe(1.25);
    expect(stepSpeed(1, -1)).toBe(0.75);
    expect(stepSpeed(2, 1)).toBe(2.5);
  });
  it('goes to the nearest step from a speed between steps', () => {
    expect(stepSpeed(1.1, 1)).toBe(1.25);
    expect(stepSpeed(1.1, -1)).toBe(1);
  });
  it('stops at the ends instead of wrapping', () => {
    expect(stepSpeed(3, 1)).toBe(3);
    expect(stepSpeed(0.75, -1)).toBe(0.75);
    expect(stepSpeed(0.5, -1)).toBe(0.75);
  });
});

describe('clampVolume', () => {
  it('keeps 0–1 in steps of 5%', () => {
    expect(clampVolume(0)).toBe(0);
    expect(clampVolume(0.5)).toBe(0.5);
    expect(clampVolume(0.42)).toBe(0.4);
    expect(clampVolume(1)).toBe(1);
  });
  it('limits out-of-range values', () => {
    expect(clampVolume(-0.3)).toBe(0);
    expect(clampVolume(1.7)).toBe(1);
  });
  it('treats a missing or broken value as full volume (settings saved before volume existed)', () => {
    expect(clampVolume(undefined as unknown as number)).toBe(1);
    expect(clampVolume(NaN)).toBe(1);
    expect(clampVolume('loud' as unknown as number)).toBe(1);
  });
});

describe('pageKeyText', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each([
    ['MacIntel', '⌥⇧S'],
    ['Win32', 'Alt+Shift+S'],
    ['Linux x86_64', 'Alt+Shift+S'],
  ])('writes the stop key for %s as %s', (platform, text) => {
    vi.stubGlobal('navigator', { platform });
    expect(pageKeyText('stop')).toBe(text);
  });
  it('joins a label with its keys, or leaves it alone without one', () => {
    expect(withKey('Stop', 'Alt+Shift+S')).toBe('Stop (Alt+Shift+S)');
    expect(withKey('Stop', '', undefined)).toBe('Stop');
  });
});

describe('Space to pause', () => {
  const body = { isContentEditable: false };
  const html = {};
  const doc = (over: object = {}) => ({ body, documentElement: html, designMode: 'off', ...over }) as unknown as Document;
  const space = (mods: Partial<KeyboardEvent> = {}) => ({ code: 'Space', altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, ...mods });

  it('is plain Space only', () => {
    expect(isPlainSpace(space())).toBe(true);
    expect(isPlainSpace(space({ shiftKey: true }))).toBe(false); // Shift+Space scrolls up
    expect(isPlainSpace(space({ ctrlKey: true }))).toBe(false);
    expect(isPlainSpace({ ...space(), code: 'KeyP' })).toBe(false);
  });
  it('pauses only when nothing on the page has focus', () => {
    expect(spaceIsTaken({ target: body as any }, doc())).toBe(false);
    expect(spaceIsTaken({ target: html as any }, doc())).toBe(false);
    expect(spaceIsTaken({ target: { tagName: 'INPUT' } as any }, doc())).toBe(true);
    expect(spaceIsTaken({ target: { tagName: 'BUTTON' } as any }, doc())).toBe(true);
    expect(spaceIsTaken({ target: { tagName: 'VIDEO' } as any }, doc())).toBe(true);
  });
  it('leaves pages being edited alone', () => {
    expect(spaceIsTaken({ target: body as any }, doc({ designMode: 'on' }))).toBe(true);
    const editable = { isContentEditable: true };
    expect(spaceIsTaken({ target: editable as any }, doc({ body: editable }))).toBe(true);
  });
});

describe('pageKeyAction', () => {
  const key = (code: string, mods: Partial<KeyboardEvent> = {}) => ({ code, altKey: true, shiftKey: true, ctrlKey: false, metaKey: false, ...mods });
  it('maps Alt+Shift keys by code', () => {
    expect(pageKeyAction(key('KeyS'))).toBe('stop');
    expect(pageKeyAction(key('Equal'))).toBe('faster');
    expect(pageKeyAction(key('Minus'))).toBe('slower');
    expect(pageKeyAction(key('KeyJ'))).toBe('locate');
    expect(pageKeyAction(key('NumpadAdd'))).toBe('faster');
    expect(pageKeyAction(key('NumpadSubtract'))).toBe('slower');
  });
  it('ignores other keys and modifiers', () => {
    expect(pageKeyAction(key('KeyQ'))).toBeNull();
    expect(pageKeyAction(key('KeyS', { shiftKey: false }))).toBeNull();
    expect(pageKeyAction(key('KeyS', { ctrlKey: true }))).toBeNull();
    expect(pageKeyAction(key('KeyS', { metaKey: true }))).toBeNull();
  });
});
