// Writes speech to a compressed audio file, sentence by sentence (so a long page never sits in memory
// as raw samples). AAC in .m4a plays everywhere (phones, Windows, Mac); browsers without a usable AAC
// encoder (e.g. Chromium on Linux) get Opus in .webm.
import { AudioSample, AudioSampleSource, BufferTarget, Mp4OutputFormat, Output, WebMOutputFormat, canEncodeAudio } from 'mediabunny';

/** Encoders on every platform accept 48 kHz; each engine's own rate (22–44 kHz) is resampled to it. */
const RATE = 48000;

/**
 * Tried in order. Mono speech is clear at 64 kbps AAC, but Windows' AAC encoder only takes 96, 128,
 * 160 or 192 kbps, so 96 kbps is next. Opus everywhere else.
 */
export const ENCODINGS = [
  { codec: 'aac', bitrate: 64_000, ext: 'm4a', type: 'audio/mp4' },
  { codec: 'aac', bitrate: 96_000, ext: 'm4a', type: 'audio/mp4' },
  { codec: 'opus', bitrate: 48_000, ext: 'webm', type: 'audio/webm' },
] as const;

export type Encoding = (typeof ENCODINGS)[number];

export async function pickEncoding(supported = (e: Encoding) => canEncodeAudio(e.codec, { numberOfChannels: 1, sampleRate: RATE, bitrate: e.bitrate })) {
  for (const e of ENCODINGS) if (await supported(e).catch(() => false)) return e;
  throw new Error("this browser can't encode audio files (no AAC or Opus encoder)");
}

export interface AudioFile {
  blob: Blob;
  ext: string;
  seconds: number;
}

export async function createAudioFile(title: string) {
  const enc = await pickEncoding();
  const output = new Output({
    format: enc.codec === 'aac' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  });
  const source = new AudioSampleSource({ codec: enc.codec, bitrate: enc.bitrate, transform: { sampleRate: RATE } });
  output.addAudioTrack(source);
  output.setMetadataTags({ title, artist: 'Spokify' });
  await output.start();
  let seconds = 0;

  return {
    /** Appends mono samples (any sample rate). */
    async add(samples: Float32Array, sampleRate: number) {
      const sample = new AudioSample({ data: samples, format: 'f32', numberOfChannels: 1, sampleRate, timestamp: seconds });
      seconds += samples.length / sampleRate;
      try {
        await source.add(sample);
      } finally {
        sample.close();
      }
    },
    async finish(): Promise<AudioFile> {
      source.close();
      await output.finalize();
      return { blob: new Blob([output.target.buffer!], { type: enc.type }), ext: enc.ext, seconds };
    },
    cancel: () => output.cancel(),
  };
}
