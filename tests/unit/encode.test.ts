import { describe, expect, it } from 'vitest';
import { pickEncoding, type Encoding } from '../../src/host/encode';
import { clock, fileName } from '../../src/shared/library';

describe('pickEncoding', () => {
  it('uses 64 kbps AAC when the encoder takes it', async () => {
    expect(await pickEncoding(async () => true)).toMatchObject({ codec: 'aac', bitrate: 64_000, ext: 'm4a' });
  });

  it("uses 96 kbps AAC where 64 kbps isn't accepted (Windows)", async () => {
    const windows = async (e: Encoding) => e.codec === 'aac' && e.bitrate >= 96_000;
    expect(await pickEncoding(windows)).toMatchObject({ codec: 'aac', bitrate: 96_000 });
  });

  it('falls back to Opus without AAC, and fails clearly with neither', async () => {
    expect(await pickEncoding(async (e) => e.codec === 'opus')).toMatchObject({ codec: 'opus', ext: 'webm' });
    await expect(pickEncoding(async () => false)).rejects.toThrow(/can't encode audio/);
    await expect(pickEncoding(async () => Promise.reject(new Error('boom')))).rejects.toThrow(/can't encode audio/);
  });
});

describe('saved audio helpers', () => {
  it('formats durations', () => {
    expect(clock(5)).toBe('0:05');
    expect(clock(725)).toBe('12:05');
    expect(clock(3725)).toBe('1:02:05');
  });

  it('makes safe file names from page titles', () => {
    expect(fileName('Intro: CX Agent Studio / v1.2?', 'm4a')).toBe('Intro CX Agent Studio v1.2 .m4a'.replace(' .', '.'));
    expect(fileName('   ', 'webm')).toBe('Spokify audio.webm');
  });
});
