import { afterEach, describe, expect, it, vi } from 'vitest';
import { stepSpeed } from '../../src/shared/settings';
import { pageKeyAction, pageKeyText, withKey } from '../../src/shared/shortcuts';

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
