/** Short windowed sine sweep, easy to locate precisely even through a phone speaker. */
export function makeProbe(sampleRate: number, durationS = 0.03, f0 = 1000, f1 = 6000): Float32Array {
  const n = Math.round(sampleRate * durationS)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))
    out[i] = window * Math.sin(2 * Math.PI * (f0 * t + ((f1 - f0) * t * t) / (2 * durationS)))
  }
  return out
}

export interface Match {
  /** Offset of the best match, in samples from `from`. */
  lag: number
  /** Normalised correlation, 0 to 1. */
  confidence: number
}

/** Finds where `probe` best matches `signal`, for lags 0..maxLag after `from`. */
export function findProbe(signal: Float32Array, probe: Float32Array, from: number, maxLag: number): Match {
  const n = probe.length
  const last = Math.min(maxLag, signal.length - n - from)
  if (last < 0) return { lag: 0, confidence: 0 }

  let probeEnergy = 0
  for (const v of probe) probeEnergy += v * v
  let energy = 0
  for (let i = 0; i < n; i++) energy += signal[from + i] ** 2

  let lag = 0
  let confidence = 0
  for (let l = 0; l <= last; l++) {
    const base = from + l
    if (l > 0) energy += signal[base + n - 1] ** 2 - signal[base - 1] ** 2
    if (energy < 1e-7) continue
    let dot = 0
    for (let i = 0; i < n; i++) dot += signal[base + i] * probe[i]
    // Absolute value: some devices invert the polarity of the microphone.
    const c = Math.abs(dot) / Math.sqrt(energy * probeEnergy)
    if (c > confidence) {
      confidence = c
      lag = l
    }
  }
  return { lag, confidence: Math.min(1, confidence) }
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** Shifts a recording earlier by `latency` samples, so it lines up with what was heard. */
export function alignTake(raw: Float32Array, latency: number, length: number): Float32Array {
  const out = new Float32Array(length)
  const start = Math.round(latency)
  const from = Math.max(0, start)
  const to = Math.min(raw.length, start + length)
  if (to > from) out.set(raw.subarray(from, to), from - start)
  return out
}
