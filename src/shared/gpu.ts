// The WebGPU adapter Kokoro runs on. Laptops with two GPUs (integrated + NVIDIA/AMD) hand out the
// integrated one unless asked, so every check and ONNX Runtime itself ask for high performance.

export const GPU_PREFERENCE = { powerPreference: 'high-performance' } as const;

export type GpuAdapter = { info?: { vendor?: string; architecture?: string; description?: string; device?: string } };

export async function requestGpu(): Promise<GpuAdapter | null> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(o?: object): Promise<GpuAdapter | null> } }).gpu;
    return (await gpu?.requestAdapter(GPU_PREFERENCE)) ?? null;
  } catch {
    return null;
  }
}

/** e.g. "nvidia · ampere", for the diagnostics and the "too slow" notice. */
export const gpuName = (a: GpuAdapter | null | undefined) =>
  a ? [a.info?.vendor, a.info?.architecture, a.info?.description].filter(Boolean).join(' · ') || 'unknown GPU' : undefined;
