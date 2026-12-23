/** Waveform overview: one [min, max] pair for every `SAMPLES_PER_PEAK` samples. */
export const SAMPLES_PER_PEAK = 256

export interface Peaks {
  /** Pairs per second. */
  rate: number
  data: Float32Array
}

export function appendPeaks(out: number[], samples: Float32Array) {
  for (let at = 0; at < samples.length; at += SAMPLES_PER_PEAK) {
    let min = 0
    let max = 0
    const end = Math.min(samples.length, at + SAMPLES_PER_PEAK)
    for (let i = at; i < end; i++) {
      if (samples[i] < min) min = samples[i]
      else if (samples[i] > max) max = samples[i]
    }
    out.push(min, max)
  }
}

export function computePeaks(buffer: AudioBuffer): Peaks {
  const pairs: number[] = []
  appendPeaks(pairs, buffer.getChannelData(0))
  const data = Float32Array.from(pairs)
  if (buffer.numberOfChannels > 1) {
    const other: number[] = []
    appendPeaks(other, buffer.getChannelData(1))
    for (let i = 0; i < data.length; i += 2) {
      data[i] = Math.min(data[i], other[i])
      data[i + 1] = Math.max(data[i + 1], other[i + 1])
    }
  }
  return { rate: buffer.sampleRate / SAMPLES_PER_PEAK, data }
}
