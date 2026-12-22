// Supertonic (Supertone Inc.): a flow-matching TTS that reads plain characters (no phonemizer).
// Pipeline ported from the MIT-licensed browser example in supertone-inc/supertonic (web/helper.js);
// model weights are OpenRAIL-M. Files come from the supertone-oss-archive Hugging Face mirror.
import { ModelCache } from '../shared/folder';
import * as ort from 'onnxruntime-web';
import { leadingSilence } from './lead';

/**
 * Some renders open with a long silence or a faint mumble and then squeeze the words into the time
 * left, losing the first word ("When to use it" → "to use it"). It depends on the starting noise, so
 * such a clip is rendered again with fresh noise (up to RENDERS times in all) and the clip that starts
 * speaking soonest is kept. Good clips start within 0.1 s.
 */
const LATE_START_SEC = 0.25;
const RENDERS = 3;

/**
 * Supertonic is unstable on very short texts: titles come out slurred or lose a word ("Generative
 * fallback" → "Fall back.", "Data store agents" → "Take it. Store agents."), worst with voices F2
 * and F4. Spoken after a lead-in sentence, the title lands mid-speech, where the model is steady;
 * the lead-in is then cut off at the pause after it.
 */
export const LEAD_IN = 'This is the next part.';
/** Texts shorter than this (characters) get the lead-in. */
export const SHORT_TEXT = 40;

/**
 * Where the title starts in a clip that opens with LEAD_IN: the pause (120 ms or more, 40 dB under the
 * peak; the gaps inside words are shorter) nearest `leadInSec`, the lead-in's expected length, keeping
 * 50 ms of it. -1 if there's no such pause within 0.8–1.25× of the expected length.
 */
export function leadInCut(samples: Float32Array, sampleRate: number, leadInSec: number): number {
  const hop = Math.round(sampleRate * 0.01);
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  if (!peak) return -1;
  const quiet: boolean[] = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let e = 0;
    for (let j = i; j < i + hop; j++) e += samples[j] ** 2;
    quiet.push(10 * Math.log10(e / hop + 1e-12) - 20 * Math.log10(peak) < -40);
  }
  const mid = leadInSec * 100;
  const lo = Math.round(mid * 0.8);
  const hi = Math.min(quiet.length - 10, Math.round(mid * 1.25));
  let best: [number, number] | null = null;
  for (let i = lo; i < hi; ) {
    if (!quiet[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < quiet.length && quiet[j]) j++;
    const centre = (a: number, b: number) => Math.abs((a + b) / 2 - mid);
    if (j - i >= 12 && (!best || centre(i, j) < centre(...best))) best = [i, j];
    i = j;
  }
  return best ? Math.max(best[0], best[1] - 5) * hop : -1;
}

export const SUPERTONIC_REPOS = {
  3: { repo: 'supertone-oss-archive/supertonic-3', rev: 'aafc6e32416a594460b32413efc49d7fe4ce6d46' },
  2: { repo: 'supertone-oss-archive/supertonic-2', rev: '7edbcd0bba8cd579100a353a9e0b2b49cad7c875' },
} as const;
export type SupertonicVersion = keyof typeof SUPERTONIC_REPOS;

const fileUrl = (v: SupertonicVersion, path: string) => `https://huggingface.co/${SUPERTONIC_REPOS[v].repo}/resolve/${SUPERTONIC_REPOS[v].rev}/${path}`;

interface Config {
  ae: { sample_rate: number; base_chunk_size: number };
  ttl: { chunk_compress_factor: number; latent_dim: number };
}

/** Text clean-up from the reference implementation, then the language tag the model expects. */
export function preprocess(text: string, lang = 'en'): string {
  let t = text.normalize('NFKD');
  t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu, '');
  const map: Record<string, string> = {
    '–': '-', '‑': '-', '—': '-', _: ' ', '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'", '`': "'",
    '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' ',
  };
  for (const [k, v] of Object.entries(map)) t = t.replaceAll(k, v);
  t = t.replace(/[♥☆♡©\\]/g, '');
  t = t.replaceAll('@', ' at ').replaceAll('e.g.,', 'for example, ').replaceAll('i.e.,', 'that is, ');
  t = t.replace(/ ([,.!?;:'])/g, '$1');
  t = t.replace(/"{2,}/g, '"').replace(/'{2,}/g, "'");
  t = t.replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'"')\]}…。」』】〉》›»]$/.test(t)) t += '.';
  return `<${lang}>${t}</${lang}>`;
}

/** Start offset of each word in `text`, found in order (-1 if a word can't be found). */
export function wordOffsets(text: string, words: string[]): number[] {
  const out: number[] = [];
  let from = 0;
  for (const w of words) {
    const i = text.indexOf(w, from);
    out.push(i);
    if (i >= 0) from = i + w.length;
  }
  return out;
}

/**
 * The predicted duration, capped for short texts. On a title like "Step one" the duration predictor
 * allows about twice the time speech needs, and the model fills it with a quiet mumble in place of the
 * first word. Sentences come out at about 14 characters a second, under the cap.
 */
export function maxDuration(text: string, predicted: number): number {
  return Math.min(predicted, 0.3 + text.trim().length / 13);
}

type Progress = (file: string, loaded: number, total: number) => void;

async function cachedFetch(url: string, onProgress?: Progress): Promise<ArrayBuffer> {
  const cache = new ModelCache('spokify-supertonic');
  const hit = await cache.match(url);
  if (hit) return hit.arrayBuffer();
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`Couldn't download the Supertonic voice (${r.status})`);
  const total = Number(r.headers.get('content-length')) || 0;
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.(url.split('/').pop()!, loaded, total);
  }
  const blob = new Blob(chunks as BlobPart[]);
  await cache.put(url, new Response(blob));
  return blob.arrayBuffer();
}

const json = async (url: string) => JSON.parse(new TextDecoder().decode(await cachedFetch(url)));

/** Standard normal samples (Box–Muller). */
function gaussian(n: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    const u1 = Math.max(1e-4, Math.random());
    const u2 = Math.random();
    const r = Math.sqrt(-2 * Math.log(u1));
    out[i] = r * Math.cos(2 * Math.PI * u2);
    if (i + 1 < n) out[i + 1] = r * Math.sin(2 * Math.PI * u2);
  }
  return out;
}

export class SupertonicVoice {
  private styles = new Map<string, { ttl: ort.Tensor; dp: ort.Tensor }>();

  private constructor(
    readonly version: SupertonicVersion,
    private cfg: Config,
    private indexer: number[],
    private dp: ort.InferenceSession,
    private enc: ort.InferenceSession,
    private est: ort.InferenceSession,
    private voc: ort.InferenceSession,
  ) {}

  get sampleRate() {
    return this.cfg.ae.sample_rate;
  }

  static async load(version: SupertonicVersion, onProgress?: Progress): Promise<SupertonicVoice> {
    const cfg = (await json(fileUrl(version, 'onnx/tts.json'))) as Config;
    const indexer = (await json(fileUrl(version, 'onnx/unicode_indexer.json'))) as number[];
    const opts: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'] };
    const session = async (name: string) =>
      ort.InferenceSession.create(new Uint8Array(await cachedFetch(fileUrl(version, `onnx/${name}.onnx`), onProgress)), opts);
    const dp = await session('duration_predictor');
    const enc = await session('text_encoder');
    const est = await session('vector_estimator');
    const voc = await session('vocoder');
    return new SupertonicVoice(version, cfg, indexer, dp, enc, est, voc);
  }

  private async style(name: string) {
    let s = this.styles.get(name);
    if (!s) {
      const v = (await json(fileUrl(this.version, `voice_styles/${name}.json`))) as {
        style_ttl: { dims: number[]; data: unknown[] };
        style_dp: { dims: number[]; data: unknown[] };
      };
      s = {
        ttl: new ort.Tensor('float32', Float32Array.from(v.style_ttl.data.flat(Infinity) as number[]), v.style_ttl.dims),
        dp: new ort.Tensor('float32', Float32Array.from(v.style_dp.data.flat(Infinity) as number[]), v.style_dp.dims),
      };
      this.styles.set(name, s);
    }
    return s;
  }

  /**
   * Text → audio. `steps` trades speed for quality (reference default 8); `speed` > 1 is faster.
   * Short texts are spoken after a lead-in sentence, which is cut off (see LEAD_IN).
   */
  async synthesize(text: string, voice: string, speed = 1, steps = 8): Promise<{ samples: Float32Array; sampleRate: number }> {
    const sampleRate = this.cfg.ae.sample_rate;
    if (text.trim().length < SHORT_TEXT) {
      const both = `${LEAD_IN} ${text.trim()}`;
      // Where the lead-in should end, from the model's own duration predictions.
      const share = (await this.predict(LEAD_IN, voice)) / (await this.predict(both, voice));
      // When the voice doesn't pause where expected, render again; after that, render the text alone.
      for (let i = 0; i < RENDERS; i++) {
        // Uncapped: lead-in and title together are a sentence, and the cap for short texts squeezed it.
        const samples = await this.render(both, voice, speed, steps, false);
        const cut = leadInCut(samples, sampleRate, (samples.length / sampleRate) * share);
        if (cut > 0) return { samples: samples.slice(cut), sampleRate };
      }
    }
    return { samples: await this.render(text, voice, speed, steps), sampleRate };
  }

  private async inputs(text: string, voice: string) {
    const style = await this.style(voice);
    const processed = preprocess(text);
    const n = processed.length;
    const ids = new BigInt64Array(n);
    for (let i = 0; i < n; i++) {
      const cp = processed.codePointAt(i)!;
      ids[i] = BigInt(cp < this.indexer.length ? this.indexer[cp] : -1);
    }
    const textIds = new ort.Tensor('int64', ids, [1, n]);
    const textMask = new ort.Tensor('float32', new Float32Array(n).fill(1), [1, 1, n]);
    return { style, textIds, textMask };
  }

  /** The model's predicted duration of `text` (seconds, before any cap). */
  private async predict(text: string, voice: string): Promise<number> {
    const { style, textIds, textMask } = await this.inputs(text, voice);
    return ((await this.dp.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask })).duration.data as Float32Array)[0];
  }

  private async render(text: string, voice: string, speed: number, steps: number, cap = true): Promise<Float32Array> {
    const { style, textIds, textMask } = await this.inputs(text, voice);
    const dur = (await this.dp.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask })).duration.data as Float32Array;
    // The reference default speaks at 1.05×; keep that as Spokify's 1×.
    const seconds = (cap ? maxDuration(text, dur[0]) : dur[0]) / (speed * 1.05);
    const textEmb = (await this.enc.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask })).text_emb;

    const { sample_rate, base_chunk_size } = this.cfg.ae;
    const chunk = base_chunk_size * this.cfg.ttl.chunk_compress_factor;
    const latentDim = this.cfg.ttl.latent_dim * this.cfg.ttl.chunk_compress_factor;
    const wavLen = Math.floor(seconds * sample_rate);
    const latentLen = Math.floor((wavLen + chunk - 1) / chunk);
    const latentMask = new ort.Tensor('float32', new Float32Array(latentLen).fill(1), [1, 1, latentLen]);
    const total = new ort.Tensor('float32', Float32Array.of(steps), [1]);
    const render = async () => {
      let xt = gaussian(latentDim * latentLen);
      for (let step = 0; step < steps; step++) {
        const out = await this.est.run({
          noisy_latent: new ort.Tensor('float32', xt, [1, latentDim, latentLen]),
          text_emb: textEmb,
          style_ttl: style.ttl,
          latent_mask: latentMask,
          text_mask: textMask,
          current_step: new ort.Tensor('float32', Float32Array.of(step), [1]),
          total_step: total,
        });
        xt = Float32Array.from(out.denoised_latent.data as Float32Array);
      }
      const wav = (await this.voc.run({ latent: new ort.Tensor('float32', xt, [1, latentDim, latentLen]) })).wav_tts.data as Float32Array;
      // The vocoder pads to whole latent chunks; trim to the predicted length.
      return Float32Array.from(wav.subarray(0, Math.min(wav.length, wavLen)));
    };
    let best: { samples: Float32Array; lead: number } | null = null;
    for (let i = 0; i < RENDERS && !(best && best.lead <= LATE_START_SEC); i++) {
      const samples = await render();
      const lead = leadingSilence(samples, sample_rate);
      if (!best || lead < best.lead) best = { samples, lead };
    }
    return best!.samples;
  }

  async dispose() {
    for (const s of [this.dp, this.enc, this.est, this.voc]) await s.release().catch(() => {});
  }
}
