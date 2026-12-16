// Read-along highlight colors: a few ready-made combos, or the user's own. Colors are stored as
// #rrggbb; the see-through amounts are fixed so any color keeps the page readable underneath.

export interface HighlightColors {
  /** Background of the sentence being read (drawn see-through). */
  sentence: string;
  /** Background of the word being spoken (nearly solid). */
  word: string;
  /** Text color of the word being spoken, chosen to read well on `word`. */
  text: string;
}

export const HIGHLIGHT_PRESETS: { id: string; label: string; colors: HighlightColors }[] = [
  { id: 'amber', label: 'Amber', colors: { sentence: '#ffd54f', word: '#ffb300', text: '#111111' } },
  { id: 'sky', label: 'Sky', colors: { sentence: '#90caf9', word: '#1e88e5', text: '#ffffff' } },
  { id: 'mint', label: 'Mint', colors: { sentence: '#a5d6a7', word: '#2e7d32', text: '#ffffff' } },
  { id: 'rose', label: 'Rose', colors: { sentence: '#f8bbd0', word: '#d81b60', text: '#ffffff' } },
  { id: 'lavender', label: 'Lavender', colors: { sentence: '#d1c4e9', word: '#5e35b1', text: '#ffffff' } },
  { id: 'contrast', label: 'High contrast', colors: { sentence: '#ffff00', word: '#000000', text: '#ffff00' } },
];

export const DEFAULT_HIGHLIGHT = 'amber';
export const DEFAULT_HIGHLIGHT_COLORS = HIGHLIGHT_PRESETS[0].colors;

/** How see-through each part is drawn. */
export const SENTENCE_ALPHA = 0.3;
export const WORD_ALPHA = 0.85;
const HOVER_ALPHA = 0.18;

const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** A stored custom combo with anything missing or broken replaced by the default's color. */
export function cleanColors(c: Partial<HighlightColors> | undefined): HighlightColors {
  const d = DEFAULT_HIGHLIGHT_COLORS;
  return {
    sentence: isHex(c?.sentence) ? c.sentence.toLowerCase() : d.sentence,
    word: isHex(c?.word) ? c.word.toLowerCase() : d.word,
    text: isHex(c?.text) ? c.text.toLowerCase() : d.text,
  };
}

/** The colors for a setting: a preset id, or 'custom' with the user's colors. Unknown ids get the default. */
export function highlightColors(id: string, custom?: Partial<HighlightColors>): HighlightColors {
  if (id === 'custom') return cleanColors(custom);
  return (HIGHLIGHT_PRESETS.find((p) => p.id === id) ?? HIGHLIGHT_PRESETS[0]).colors;
}

/** '#ffb300', 0.85 → 'rgba(255, 179, 0, 0.85)' */
export function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** The ::highlight rules for the sentence, the word and (while reading) the hovered sentence. */
export function highlightCss(c: HighlightColors): string {
  return [
    `::highlight(tts-sentence) { background-color: ${rgba(c.sentence, SENTENCE_ALPHA)}; }`,
    `::highlight(tts-word) { background-color: ${rgba(c.word, WORD_ALPHA)}; color: ${c.text}; }`,
    `::highlight(tts-hover) { background-color: ${rgba(c.sentence, HOVER_ALPHA)}; text-decoration: underline 2px ${rgba(c.word, 0.9)}; }`,
  ].join('\n');
}
