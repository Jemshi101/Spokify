// The user's pronunciation fixes ("GCP" → "G C P", "Usage" → "use age"). Pure functions (unit tested).
//
// A fix replaces whole words in the text the voice is given. The segment keeps one entry per written
// word, so the word highlight still lands on the words on the page: a fixed word's entry becomes what
// is said for it, and the other words of a fixed phrase become empty (they light up with the next word).
import type { SpeechSegment } from './messages';

export interface Pronunciation {
  /** The word or phrase as written. All lowercase matches any case; otherwise the case must match. */
  word: string;
  /** What the voice says instead, spelled the way it sounds. */
  say: string;
}

/** Most fixes a user can keep (they're stored with the settings, which sync and have a size limit). */
export const MAX_PRONUNCIATIONS = 100;

interface Rule {
  tokens: string[];
  say: string;
  exact: boolean;
}

const POSSESSIVE = /['’]s$/;

function rules(list: Pronunciation[]): Rule[] {
  return list
    .map((p) => ({ tokens: p.word.trim().split(/\s+/).filter(Boolean), say: p.say.trim(), exact: /\p{Lu}/u.test(p.word) }))
    .filter((r) => r.tokens.length && r.say)
    .sort((a, b) => b.tokens.length - a.tokens.length); // longest phrase first
}

const same = (written: string, token: string, exact: boolean) => (exact ? written === token : written.toLowerCase() === token.toLowerCase());

/** Rewrites a segment with the fixes applied; the same object when nothing matched. */
export function respell(seg: SpeechSegment, list: Pronunciation[] | undefined): SpeechSegment {
  if (!list?.length || !seg.words.length) return seg;
  const rs = rules(list);
  if (!rs.length) return seg;

  // Where each written word sits in the text (-1: not found, never replaced).
  const at: number[] = [];
  let cursor = 0;
  for (const w of seg.words) {
    const i = w ? seg.text.indexOf(w, cursor) : -1;
    at.push(i);
    if (i >= 0) cursor = i + w.length;
  }

  const words = [...seg.words];
  let text = '';
  let copied = 0;
  let changed = false;
  for (let i = 0; i < words.length; i++) {
    if (at[i] < 0) continue;
    for (const r of rs) {
      const n = r.tokens.length;
      if (i + n > words.length || at.slice(i, i + n).some((p) => p < 0)) continue;
      const last = seg.words[i + n - 1];
      const suffix = POSSESSIVE.test(last) && !POSSESSIVE.test(r.tokens[n - 1]) ? last.slice(-2) : '';
      const ok = r.tokens.every((t, k) => same(k === n - 1 && suffix ? last.slice(0, -2) : seg.words[i + k], t, r.exact));
      if (!ok) continue;
      const end = at[i + n - 1] + last.length;
      text += seg.text.slice(copied, at[i]) + r.say + suffix;
      copied = end;
      words[i] = r.say + suffix;
      for (let k = 1; k < n; k++) words[i + k] = '';
      i += n - 1;
      changed = true;
      break;
    }
  }
  if (!changed) return seg;
  return { text: text + seg.text.slice(copied), words };
}

const wordSeg = new Intl.Segmenter('en', { granularity: 'word' });

/** The fixes applied to plain text (voice samples, saved audio). */
export function respellText(text: string, list: Pronunciation[] | undefined): string {
  if (!list?.length) return text;
  const words = [...wordSeg.segment(text)].filter((w) => w.isWordLike).map((w) => w.segment);
  return respell({ text, words }, list).text;
}

/** Cleans a list read from storage or typed in: trimmed, no blanks, no duplicate words, at most the limit. */
export function cleanPronunciations(list: unknown): Pronunciation[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: Pronunciation[] = [];
  for (const p of list) {
    const word = typeof p?.word === 'string' ? p.word.trim().replace(/\s+/g, ' ') : '';
    const say = typeof p?.say === 'string' ? p.say.trim().replace(/\s+/g, ' ') : '';
    if (!word || !say || seen.has(word)) continue;
    seen.add(word);
    out.push({ word, say });
  }
  return out.slice(0, MAX_PRONUNCIATIONS);
}
