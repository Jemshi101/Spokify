import { describe, expect, it } from 'vitest';
import { gpuName, pickGpu } from '../../src/shared/gpu';

const nvidia = { info: { vendor: 'nvidia', architecture: 'ampere' } };
const intel = { info: { vendor: 'intel', architecture: 'gen-12lp' } };

/** A fake navigator.gpu that answers each kind of request as given (null = no adapter, Error = throws). */
const fakeGpu = (answers: { fast: unknown; plain: unknown }) => ({
  async requestAdapter(o?: { powerPreference?: string }) {
    const a = o?.powerPreference === 'high-performance' ? answers.fast : answers.plain;
    if (a instanceof Error) throw a;
    return a as never;
  },
});

describe('pickGpu', () => {
  it('takes the high-performance GPU when the browser offers it', async () => {
    expect(await pickGpu(fakeGpu({ fast: nvidia, plain: intel }))).toEqual({ adapter: nvidia, via: 'high-performance' });
  });
  it("falls back to the browser's default GPU when high performance returns nothing", async () => {
    expect(await pickGpu(fakeGpu({ fast: null, plain: intel }))).toEqual({ adapter: intel, via: 'default' });
  });
  it('falls back when the high-performance request throws', async () => {
    expect(await pickGpu(fakeGpu({ fast: new Error('nope'), plain: intel }))).toEqual({ adapter: intel, via: 'default' });
  });
  it('reports no GPU only when neither request gets one, or there is no WebGPU', async () => {
    expect(await pickGpu(fakeGpu({ fast: null, plain: null }))).toBeNull();
    expect(await pickGpu(undefined)).toBeNull();
  });
});

describe('gpuName', () => {
  it('names the adapter', () => {
    expect(gpuName(nvidia)).toBe('nvidia · ampere');
    expect(gpuName({})).toBe('unknown GPU');
    expect(gpuName(null)).toBeUndefined();
  });
});
