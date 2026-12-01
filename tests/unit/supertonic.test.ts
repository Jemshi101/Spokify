import { describe, expect, it } from 'vitest';
import { leadInCut, maxDuration, preprocess, wordOffsets } from '../../src/engine/supertonic';
import { LEAD_SEC, leadingSilence, padLead } from '../../src/engine/lead';
import { SUPERTONIC_VOICES, DEFAULT_SUPERTONIC_VOICE } from '../../src/shared/settings';

describe('leadInCut', () => {
  const sr = 1000;
  /** Speech-like noise for `on` seconds, then silence for `off` seconds, repeated. */
  const clip = (...parts: [on: number, off: number][]) => {
    const out: number[] = [];
    for (const [on, off] of parts) {
      for (let i = 0; i < on * sr; i++) out.push(Math.sin(i * 1.3) * 0.5);
      for (let i = 0; i < off * sr; i++) out.push(0);
    }
    return Float32Array.from(out);
  };
  it('cuts at the pause after the lead-in, keeping 50 ms of it', () => {
    expect(leadInCut(clip([1, 0.2], [0.6, 0]), sr, 1.05)).toBe(1150);
  });
  it('takes the pause nearest the lead-in end, not one inside the lead-in', () => {
    // "This is | the next part." with a short pause after "This is", then the real one at 1.4 s.
    expect(leadInCut(clip([0.5, 0.1], [0.8, 0.2], [0.6, 0]), sr, 1.35)).toBe(1550);
  });
  it('gives up when there is no pause', () => {
    expect(leadInCut(clip([2, 0]), sr, 1)).toBe(-1);
  });
});

describe('maxDuration', () => {
  it('caps the time for a short title', () => {
    expect(maxDuration('Step one', 1.34)).toBeCloseTo(0.3 + 8 / 13);
  });
  it('keeps the prediction for a normal sentence', () => {
    const s = 'Google has tools that empower business experts to build AI Agents directly.';
    expect(maxDuration(s, 5.45)).toBe(5.45);
  });
});

describe('padLead', () => {
  const sr = 1000;
  const clip = (quiet: number) => {
    const samples = new Float32Array(quiet + 500);
    samples.fill(0.5, quiet);
    return { samples, sampleRate: sr, audioSec: samples.length / sr, wordTimes: [0, 0.2] };
  };
  it('adds silence before speech that starts right away, and shifts word times', () => {
    const out = padLead(clip(20));
    expect(leadingSilence(out.samples, sr)).toBeCloseTo(LEAD_SEC, 2);
    expect(out.wordTimes[1]).toBeCloseTo(0.2 + LEAD_SEC - 0.02, 3);
    expect(out.audioSec).toBeCloseTo(out.samples.length / sr, 3);
  });
  it('leaves a clip that already starts quietly alone', () => {
    const c = clip(300);
    expect(padLead(c)).toBe(c);
  });
});

describe('wordOffsets', () => {
  it('finds each word in order, even when a word repeats', () => {
    const text = 'The cat saw the other cat.';
    expect(wordOffsets(text, ['The', 'cat', 'saw', 'the', 'other', 'cat'])).toEqual([0, 4, 8, 12, 16, 22]);
  });
  it('marks words it cannot find', () => {
    expect(wordOffsets('Hello world.', ['Hello', 'there', 'world'])).toEqual([0, -1, 6]);
  });
});

describe('Supertonic text preprocessing', () => {
  it('wraps the text in the language tag and ends it with punctuation', () => {
    expect(preprocess('Hello world')).toBe('<en>Hello world.</en>');
  });
  it('normalizes quotes and dashes and expands e.g.', () => {
    expect(preprocess('It’s “fine” — e.g., today')).toBe(`<en>It's "fine" - for example, today.</en>`);
  });
});

describe('Supertonic voices', () => {
  it('offers ten styles including the default', () => {
    expect(SUPERTONIC_VOICES).toHaveLength(10);
    expect(SUPERTONIC_VOICES.some((v) => v.id === DEFAULT_SUPERTONIC_VOICE)).toBe(true);
  });
});
