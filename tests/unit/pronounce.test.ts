import { describe, expect, it } from 'vitest';
import { cleanPronunciations, respell, respellText } from '../../src/shared/pronounce';

const words = (s: string) => [...new Intl.Segmenter('en', { granularity: 'word' }).segment(s)].filter((w) => w.isWordLike).map((w) => w.segment);
const seg = (text: string) => ({ text, words: words(text) });

describe('respell', () => {
  it('replaces a word and keeps one entry per written word', () => {
    const r = respell(seg('Usage limits apply to GCP projects.'), [{ word: 'GCP', say: 'G C P' }]);
    expect(r.text).toBe('Usage limits apply to G C P projects.');
    expect(r.words).toEqual(['Usage', 'limits', 'apply', 'to', 'G C P', 'projects']);
  });

  it('matches any case when the fix is all lowercase, only the same case otherwise', () => {
    expect(respell(seg('Usage and usage.'), [{ word: 'usage', say: 'use age' }]).text).toBe('use age and use age.');
    expect(respell(seg('US forces and us.'), [{ word: 'US', say: 'U S' }]).text).toBe('U S forces and us.');
  });

  it('only replaces whole words', () => {
    const s = seg('An API and APIs and rapid.');
    expect(respell(s, [{ word: 'API', say: 'A P I' }]).text).toBe('An A P I and APIs and rapid.');
  });

  it("keeps a possessive 's", () => {
    expect(respell(seg("GCP's console."), [{ word: 'GCP', say: 'G C P' }]).text).toBe("G C P's console.");
    expect(respell(seg('GCP’s console.'), [{ word: 'GCP', say: 'G C P' }]).words[0]).toBe('G C P’s');
  });

  it('replaces phrases, longest first, and blanks the other words of the phrase', () => {
    const r = respell(seg('Try Vertex AI today, or AI alone.'), [
      { word: 'AI', say: 'A I' },
      { word: 'Vertex AI', say: 'Ver tex A I' },
    ]);
    expect(r.text).toBe('Try Ver tex A I today, or A I alone.');
    expect(r.words).toEqual(['Try', 'Ver tex A I', '', 'today', 'or', 'A I', 'alone']);
  });

  it('returns the same segment when nothing matches', () => {
    const s = seg('Nothing to fix here.');
    expect(respell(s, [{ word: 'GCP', say: 'G C P' }])).toBe(s);
    expect(respell(s, [])).toBe(s);
    expect(respell(s, undefined)).toBe(s);
  });

  it('fixes plain text (samples, saved audio)', () => {
    expect(respellText('Usage limits, usage.', [{ word: 'usage', say: 'use age' }])).toBe('use age limits, use age.');
  });
});

describe('cleanPronunciations', () => {
  it('trims, drops blanks and duplicates, and ignores junk', () => {
    expect(
      cleanPronunciations([
        { word: ' GCP ', say: ' G C P ' },
        { word: 'GCP', say: 'again' },
        { word: '', say: 'x' },
        { word: 'x', say: '' },
        { word: 'Vertex   AI', say: 'Ver tex A I' },
        null,
        42,
      ]),
    ).toEqual([
      { word: 'GCP', say: 'G C P' },
      { word: 'Vertex AI', say: 'Ver tex A I' },
    ]);
    expect(cleanPronunciations('nope')).toEqual([]);
  });
});
