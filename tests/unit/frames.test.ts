import { describe, expect, it } from 'vitest';
import { chooseFrame, type FrameProbe } from '../../src/shared/frames';

const frame = (f: Partial<FrameProbe>): FrameProbe => ({ frameId: 0, top: false, focused: false, selection: 0, width: 0, height: 0, chars: -1, ...f });
const top = (f: Partial<FrameProbe> = {}) => frame({ frameId: 0, top: true, width: 1400, height: 900, ...f });

describe('chooseFrame', () => {
  it('reads a selection made inside a frame', () => {
    const frames = [top(), frame({ frameId: 7, width: 1000, height: 700, selection: 120, focused: true })];
    expect(chooseFrame(frames, 'auto')).toEqual({ frameId: 7, mode: 'selection' });
    expect(chooseFrame(frames, 'selection')).toEqual({ frameId: 7, mode: 'selection' });
  });

  it('prefers the focused frame when two frames have a selection', () => {
    const frames = [top({ selection: 40 }), frame({ frameId: 3, width: 1000, height: 700, selection: 50, focused: true })];
    expect(chooseFrame(frames, 'auto').frameId).toBe(3);
  });

  it('reads the lesson frame when the page around it is only menus (Google Skills)', () => {
    const frames = [top({ chars: 150 }), frame({ frameId: 5, width: 1100, height: 750, chars: 1800 })];
    expect(chooseFrame(frames, 'auto')).toEqual({ frameId: 5, mode: 'page' });
    expect(chooseFrame(frames, 'restart')).toEqual({ frameId: 5, mode: 'restart' });
  });

  it('keeps reading an article page, not a large embed or comments frame in it', () => {
    expect(chooseFrame([top({ chars: 9000 }), frame({ frameId: 2, width: 800, height: 450, chars: 40 })], 'page').frameId).toBe(0);
    expect(chooseFrame([top({ chars: 9000 }), frame({ frameId: 2, width: 800, height: 3000, chars: 15000 })], 'page').frameId).toBe(0);
  });

  it('ignores small frames such as ads, however much text they have', () => {
    expect(chooseFrame([top({ chars: 100 }), frame({ frameId: 4, width: 300, height: 250, chars: 5000 })], 'page').frameId).toBe(0);
  });

  it('keeps the top page when there is no selection anywhere for a selection command', () => {
    expect(chooseFrame([top(), frame({ frameId: 9, width: 1000, height: 700 })], 'selection')).toEqual({ frameId: 0, mode: 'selection' });
  });
});
