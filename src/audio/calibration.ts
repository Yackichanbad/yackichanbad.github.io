import { findProbe, makeProbe, median } from './dsp'
import type { Microphone } from './microphone'

const PROBE_SPACING_S = 0.75
const MAX_LATENCY_S = 0.6
const MIN_CONFIDENCE = 0.4
const ROUND = 4
const MAX_ROUNDS = 6
const STABLE_MS = 2
/** Largest acceptable gap between a take and the music. */
export const TARGET_MS = 10

export interface Measurement {
  latencyMs: number
  /** Gap between the earliest and latest probe: how stable the latency is. */
  spreadMs: number
  detected: number
  sent: number
}

export interface Verification {
  meanErrorMs: number
  maxErrorMs: number
  detected: number
  sent: number
  passed: boolean
}

/**
 * Plays test sweeps and returns the delay of each one that came back through the microphone,
 * without the delay the browser has added since the microphone was opened (`mic.slipped`).
 */
async function measureLags(mic: Microphone, count: number): Promise<number[]> {
  const { ctx } = mic
  const sr = ctx.sampleRate
  const probe = makeProbe(sr)
  const spacing = Math.round(PROBE_SPACING_S * sr)
  const maxLag = Math.round(MAX_LATENCY_S * sr)
  const buffer = ctx.createBuffer(1, count * spacing, sr)
  for (let i = 0; i < count; i++) buffer.getChannelData(0).set(probe, i * spacing)

  const start = Math.ceil((ctx.currentTime + 0.25) * sr)
  const capture = mic.record(start, start + count * spacing + probe.length)
  const source = ctx.createBufferSource()
  const volume = ctx.createGain()
  volume.gain.value = 0.7
  source.buffer = buffer
  source.connect(volume).connect(ctx.destination)
  source.start(start / sr)
  const { samples, slippedBefore } = await capture
  const matches = Array.from({ length: count }, (_, i) => findProbe(samples, probe, i * spacing, maxLag))
  return matches.filter((m) => m.confidence >= MIN_CONFIDENCE).map((m) => ((m.lag - slippedBefore) / sr) * 1000)
}

/**
 * Right after a microphone opens, its delay can jump by 20 ms or more for a few seconds before it
 * settles for good. So measure in rounds until two in a row agree.
 */
export async function calibrate(mic: Microphone): Promise<Measurement> {
  let previous: number[] = []
  let lags: number[] = []
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const latest = await measureLags(mic, ROUND)
    lags = [...previous, ...latest]
    previous = latest
    if (lags.length === 2 * ROUND && spread(lags) < STABLE_MS) break
    // Nothing heard twice: no need to insist, the volume or the microphone is wrong.
    if (round === 1 && !lags.length) break
  }
  const sent = 2 * ROUND
  if (lags.length < sent * 0.75) {
    throw new Error(
      `Test signal not picked up clearly (${lags.length} of ${sent}). Turn up the volume and move the headphones or speaker closer to the microphone.`,
    )
  }
  return { latencyMs: median(lags) + slippedMs(mic), spreadMs: spread(lags), detected: lags.length, sent }
}

const slippedMs = (mic: Microphone) => (mic.slipped / mic.ctx.sampleRate) * 1000

const spread = (lags: number[]) => (lags.length ? Math.max(...lags) - Math.min(...lags) : 0)

/** Repeats the measurement and reports what is left once `latencyMs` is compensated. */
export async function verify(mic: Microphone, latencyMs: number, count = 20): Promise<Verification> {
  const expected = latencyMs - slippedMs(mic)
  const errors = (await measureLags(mic, count)).map((l) => l - expected)
  if (!errors.length) throw new Error('No test signal detected. Check the volume and the microphone.')
  const maxErrorMs = Math.max(...errors.map(Math.abs))
  return {
    meanErrorMs: errors.reduce((a, b) => a + b, 0) / errors.length,
    maxErrorMs,
    detected: errors.length,
    sent: count,
    passed: errors.length >= count * 0.75 && maxErrorMs < TARGET_MS,
  }
}
