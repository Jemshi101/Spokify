// The WebGPU adapter Kokoro runs on. Laptops with two GPUs (integrated + NVIDIA/AMD) hand out the
// integrated one unless asked, so Spokify asks for high performance first. Some browsers (Chrome on
// some Windows laptops with two GPUs) return no adapter at all for that request although WebGPU works,
// so it then takes the browser's default adapter rather than giving up on WebGPU.

export type GpuAdapter = { info?: { vendor?: string; architecture?: string; description?: string; device?: string } };
type Gpu = { requestAdapter(o?: object): Promise<GpuAdapter | null> };

/** Which request got the adapter: 'high-performance', or 'default' after the first returned nothing. */
export type GpuPick = { adapter: GpuAdapter; via: 'high-performance' | 'default' };

export async function pickGpu(gpu: Gpu | undefined = (navigator as Navigator & { gpu?: Gpu }).gpu): Promise<GpuPick | null> {
  if (!gpu) return null;
  const ask = async (o?: object) => {
    try {
      return (await gpu.requestAdapter(o)) ?? null;
    } catch {
      return null;
    }
  };
  const fast = await ask({ powerPreference: 'high-performance' });
  if (fast) return { adapter: fast, via: 'high-performance' };
  const any = await ask();
  return any ? { adapter: any, via: 'default' } : null;
}

export async function requestGpu(): Promise<GpuAdapter | null> {
  return (await pickGpu())?.adapter ?? null;
}

/** e.g. "nvidia · ampere", for the diagnostics and the "too slow" notice. */
export const gpuName = (a: GpuAdapter | null | undefined) =>
  a ? [a.info?.vendor, a.info?.architecture, a.info?.description].filter(Boolean).join(' · ') || 'unknown GPU' : undefined;
