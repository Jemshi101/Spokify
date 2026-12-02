// Writes speech to a compressed audio file, sentence by sentence (so a long page never sits in memory
// as raw samples). AAC in .m4a plays everywhere (phones, Windows, Mac); browsers without an AAC encoder
// (e.g. Chromium on Linux) get Opus in .webm.
import { AudioSample, AudioSampleSource, BufferTarget, Mp4OutputFormat, Output, WebMOutputFormat, canEncodeAudio } from 'mediabunny';

/** Encoders on every platform accept 48 kHz; each engine's own rate (22–44 kHz) is resampled to it. */
const RATE = 48000;

export interface AudioFile {
  blob: Blob;
  ext: 'm4a' | 'webm';
  seconds: number;
}

export async function createAudioFile(title: string) {
  const aac = await canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: RATE });
  const output = new Output({
    format: aac ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  });
  // Mono speech: 64 kbps AAC (48 kbps Opus) is clear, and an hour of audio is under 30 MB.
  const source = new AudioSampleSource({ codec: aac ? 'aac' : 'opus', bitrate: aac ? 64_000 : 48_000, transform: { sampleRate: RATE } });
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
      const ext = aac ? 'm4a' : 'webm';
      return { blob: new Blob([output.target.buffer!], { type: aac ? 'audio/mp4' : 'audio/webm' }), ext, seconds };
    },
    cancel: () => output.cancel(),
  };
}
