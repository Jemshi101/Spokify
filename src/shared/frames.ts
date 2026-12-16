// Which frame of a tab a read / summarize / save command goes to. Course sites (Google Skills, LMSs
// showing Rise or Storyline lessons) put the lesson in an iframe, often from another site; the page
// around it is only menus and buttons.

export type FrameMode = 'auto' | 'page' | 'selection' | 'restart';

/** What a frame reports about itself (see probeFrame). chars is filled in only for large frames. */
export interface FrameProbe {
  frameId: number;
  top: boolean;
  focused: boolean;
  /** Characters selected in this frame. */
  selection: number;
  width: number;
  height: number;
  /** Characters Spokify would read on this frame's page; -1 when not measured. */
  chars: number;
}

/** Runs inside each frame (chrome.scripting.executeScript); must not use anything from outside. */
export function probeFrame(): Omit<FrameProbe, 'frameId' | 'chars'> {
  return {
    top: window === window.top,
    focused: document.hasFocus(),
    selection: getSelection()?.toString().trim().length ?? 0,
    width: innerWidth,
    height: innerHeight,
  };
}

const MIN_SELECTION = 3;

/** A frame big enough on screen to hold the main content: a quarter of the window, at least 40% wide. */
export function isLargeFrame(f: FrameProbe, top: FrameProbe): boolean {
  return !f.top && f.width >= top.width * 0.4 && f.width * f.height >= top.width * top.height * 0.25;
}

/**
 * The frame to send the command to, and the mode to send (never 'auto': it is decided here, since
 * only one frame holds the selection).
 * - Selection: the frame with a selection, the focused one first.
 * - Page: the top page, unless a large frame has clearly more to read than the page around it.
 */
export function chooseFrame(frames: FrameProbe[], mode: FrameMode): { frameId: number; mode: Exclude<FrameMode, 'auto'> } {
  const top = frames.find((f) => f.top) ?? { frameId: 0, top: true, focused: false, selection: 0, width: 0, height: 0, chars: -1 };
  if (mode === 'auto' || mode === 'selection') {
    const selected = frames.filter((f) => f.selection >= MIN_SELECTION);
    const pick = selected.find((f) => f.focused) ?? selected.find((f) => f.top) ?? selected[0];
    if (pick) return { frameId: pick.frameId, mode: 'selection' };
    if (mode === 'selection') return { frameId: top.frameId, mode: 'selection' };
  }
  const pageMode = mode === 'restart' ? 'restart' : 'page';
  const topChars = Math.max(top.chars, 0);
  const lesson = frames
    .filter((f) => isLargeFrame(f, top) && f.chars > Math.max(topChars, 200) && (topChars < 2000 || f.chars > topChars * 3))
    .sort((a, b) => b.chars - a.chars)[0];
  return { frameId: (lesson ?? top).frameId, mode: pageMode };
}
