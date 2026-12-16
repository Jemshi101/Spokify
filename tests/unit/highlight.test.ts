import { describe, expect, it } from 'vitest';
import { DEFAULT_HIGHLIGHT_COLORS, HIGHLIGHT_PRESETS, cleanColors, highlightColors, highlightCss, rgba } from '../../src/shared/highlight';

describe('highlight colors', () => {
  it('turns #rrggbb into rgba()', () => {
    expect(rgba('#ffb300', 0.85)).toBe('rgba(255, 179, 0, 0.85)');
    expect(rgba('#000000', 0.3)).toBe('rgba(0, 0, 0, 0.3)');
  });

  it('keeps the colors Spokify always had as the default (Amber)', () => {
    const css = highlightCss(highlightColors('amber'));
    expect(css).toContain('::highlight(tts-sentence) { background-color: rgba(255, 213, 79, 0.3); }');
    expect(css).toContain('::highlight(tts-word) { background-color: rgba(255, 179, 0, 0.85); color: #111111; }');
  });

  it('uses a preset by id, and the default for an unknown id', () => {
    expect(highlightColors('sky')).toEqual(HIGHLIGHT_PRESETS.find((p) => p.id === 'sky')!.colors);
    expect(highlightColors('nope')).toEqual(DEFAULT_HIGHLIGHT_COLORS);
  });

  it('uses the custom colors for custom, repairing broken ones', () => {
    expect(highlightColors('custom', { sentence: '#123456', word: '#ABCDEF', text: '#ffffff' })).toEqual({
      sentence: '#123456',
      word: '#abcdef',
      text: '#ffffff',
    });
    expect(cleanColors({ sentence: 'red', word: '#12345', text: undefined })).toEqual(DEFAULT_HIGHLIGHT_COLORS);
    expect(cleanColors(undefined)).toEqual(DEFAULT_HIGHLIGHT_COLORS);
  });

  it('covers the sentence, the spoken word and the hovered sentence', () => {
    const css = highlightCss({ sentence: '#00ff00', word: '#0000ff', text: '#ffffff' });
    expect(css).toMatch(/tts-sentence\) \{ background-color: rgba\(0, 255, 0, 0\.3\)/);
    expect(css).toMatch(/tts-word\) \{ background-color: rgba\(0, 0, 255, 0\.85\); color: #ffffff/);
    expect(css).toMatch(/tts-hover\) \{ background-color: rgba\(0, 255, 0, 0\.18\); text-decoration: underline 2px rgba\(0, 0, 255, 0\.9\)/);
  });
});
