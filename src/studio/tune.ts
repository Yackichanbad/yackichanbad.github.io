import type { Tune } from './model'

/**
 * Pitch correction for a single voice. Works on a whole recording at once rather than live, which
 * lets it look ahead, stay exactly in time and keep the character (formants) of the voice.
 *
 * 1. `analyse` finds the pitch every 5 ms, then a mark for every vibration of the voice (YIN).
 * 2. `correct` moves these vibrations closer or further apart to reach the right note (PSOLA).
 */

const HOP_S = 0.005
const LOWEST_HZ = 65
const HIGHEST_HZ = 1100
/** Below this, the signal repeats itself clearly enough to be a sung note. */
const VOICED = 0.15
const SHORTEST_NOTE_S = 0.04
const STICKINESS = 0.3

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  'major pentatonic': [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
} as const
export type Scale = keyof typeof SCALES

export interface Analysis {
  /** Pitch every 5 ms, as a MIDI note with decimals, or 0 where there is no clear note. */
  pitch: Float32Array
  /** Centre of each slice of sound, in frames. */
  marks: Int32Array
  /** 1 where the slice is one vibration of a note, 0 for breath, consonants and silence. */
  voiced: Uint8Array
}

const toMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440)
const toHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

export function analyse(samples: Float32Array, sampleRate: number): Analysis {
  const pitch = findPitch(samples, sampleRate)
  return { pitch, ...placeMarks(samples, sampleRate, pitch) }
}

export function findPitch(samples: Float32Array, sampleRate: number): Float32Array {
  // A rough search at a low rate, then a precise one around the result.
  const factor = Math.max(1, Math.floor(sampleRate / 11000))
  const low = decimate(samples, factor)
  const lowRate = sampleRate / factor
  const shortest = Math.floor(lowRate / HIGHEST_HZ)
  const longest = Math.ceil(lowRate / LOWEST_HZ)
  const size = longest * 2
  const hop = HOP_S * sampleRate
  const pitch = new Float32Array(Math.ceil(samples.length / hop))
  const difference = new Float32Array(longest + 2)

  for (let n = 0; n < pitch.length; n++) {
    const start = Math.round((n * hop) / factor - (size + longest) / 2)
    if (start < 0 || start + size + longest + 1 >= low.length) continue
    let energy = 0
    for (let i = 0; i < size; i++) energy += low[start + i] ** 2
    if (energy / size < 1e-7) continue // Quieter than -70 dB.

    let sum = 0
    let best = 0
    for (let lag = 1; lag <= longest + 1; lag++) {
      let d = 0
      for (let i = 0; i < size; i++) d += (low[start + i] - low[start + i + lag]) ** 2
      sum += d
      difference[lag] = sum > 0 ? (d * lag) / sum : 1
    }
    for (let lag = shortest; lag <= longest; lag++) {
      if (difference[lag] < VOICED && difference[lag] <= difference[lag + 1]) {
        best = lag
        break
      }
    }
    if (!best) continue
    pitch[n] = toMidi(sampleRate / refine(samples, start * factor, size * factor, best * factor, factor))
  }
  return clean(pitch)
}

/** Finds the period to a fraction of a frame, near a rough value. */
function refine(samples: Float32Array, start: number, size: number, rough: number, margin: number): number {
  const at = (lag: number) => {
    let d = 0
    for (let i = 0; i < size; i += 2) d += (samples[start + i] - (samples[start + i + lag] ?? 0)) ** 2
    return d
  }
  let best = rough
  let least = Infinity
  for (let lag = rough - margin; lag <= rough + margin; lag++) {
    const d = at(lag)
    if (d < least) [least, best] = [d, lag]
  }
  const before = at(best - 1)
  const after = at(best + 1)
  const curve = before - 2 * least + after
  return curve > 0 ? best + Math.max(-0.5, Math.min(0.5, (before - after) / (2 * curve))) : best
}

/** Removes octave jumps and notes too short to be sung. */
function clean(pitch: Float32Array): Float32Array {
  const out = pitch.slice()
  for (let i = 0; i < pitch.length; i++) {
    if (!pitch[i]) continue
    const near = [...pitch.subarray(Math.max(0, i - 4), i + 5)].filter((p) => p > 0).sort((a, b) => a - b)
    const middle = near[near.length >> 1]
    if (Math.abs(pitch[i] - middle) > 5) out[i] = middle
  }
  const shortest = SHORTEST_NOTE_S / HOP_S
  for (let i = 0; i < out.length; ) {
    let end = i
    while (end < out.length && out[end] > 0) end++
    if (end - i < shortest) out.fill(0, i, end)
    i = end + 1
  }
  return out
}

function decimate(samples: Float32Array, factor: number): Float32Array {
  if (factor === 1) return samples
  // Averaging twice is a gentle low-pass filter, enough to look for a pitch.
  const width = factor * 2 - 1
  const out = new Float32Array(Math.floor(samples.length / factor))
  for (let i = 0; i < out.length; i++) {
    let sum = 0
    for (let k = 0; k < width; k++) sum += (samples[i * factor + k - factor + 1] ?? 0) * (factor - Math.abs(k - factor + 1))
    out[i] = sum / factor ** 2
  }
  return out
}

function placeMarks(samples: Float32Array, sampleRate: number, pitch: Float32Array) {
  const hop = HOP_S * sampleRate
  const still = Math.round(hop)
  const marks: number[] = [0]
  const voiced: number[] = [0]
  const periodAt = (frame: number) => {
    const p = pitch[Math.round(frame / hop)]
    return p > 0 ? sampleRate / toHz(p) : 0
  }
  while (true) {
    const last = marks[marks.length - 1]
    const period = periodAt(last)
    let next = last + still
    let sung = 0
    if (period && voiced[voiced.length - 1]) {
      next = last + mostSimilar(samples, last, period)
      sung = periodAt(next) ? 1 : 0
    } else {
      const starting = periodAt(next)
      if (starting) {
        // First vibration of a note: centre it on its peak.
        let peak = next
        for (let i = next; i < next + starting && i < samples.length; i++) if (Math.abs(samples[i]) > Math.abs(samples[peak])) peak = i
        next = peak
        sung = 1
      }
    }
    if (next >= samples.length) break
    marks.push(next)
    voiced.push(sung)
  }
  return { marks: Int32Array.from(marks), voiced: Uint8Array.from(voiced) }
}

/** Distance to the next vibration: where the wave looks most like the current one. */
function mostSimilar(samples: Float32Array, mark: number, period: number): number {
  const half = Math.round(period / 2)
  let best = Math.round(period)
  let most = -Infinity
  for (let d = Math.round(period * 0.85); d <= Math.round(period * 1.15); d++) {
    let dot = 0
    let energy = 1e-9
    for (let i = -half; i <= half; i++) {
      const v = samples[mark + d + i] ?? 0
      dot += (samples[mark + i] ?? 0) * v
      energy += v * v
    }
    const likeness = dot / Math.sqrt(energy)
    if (likeness > most) [most, best] = [likeness, d]
  }
  return best
}

/** Whether these settings change anything at all. */
export const isActive = ({ on, amount, harmony }: Tune) => on && (amount > 0 || harmony !== 0)

/** Time for a harmony to glide to its next note. */
const GLIDE_MS = 25

/** How far to move the pitch every 5 ms, in semitones. */
export function plan(pitch: Float32Array, { key, scale, amount, speedMs, harmony }: Tune): Float32Array {
  const allowed = SCALES[scale].map((s) => (s + key) % 12)
  const nearest = (p: number) => {
    let best = Infinity
    for (let n = Math.floor(p) - 3; n <= p + 4; n++) {
      if (allowed.includes(((n % 12) + 12) % 12) && Math.abs(n - p) < Math.abs(best - p)) best = n
    }
    return best
  }
  /** Distance from a note of the scale to the one `harmony` steps away. */
  const interval = (note: number) => {
    let n = note
    for (let left = Math.abs(harmony); left > 0; ) {
      n += Math.sign(harmony)
      if (allowed.includes(((n % 12) + 12) % 12)) left--
    }
    return n - note
  }
  const pace = (ms: number) => (ms > 0 ? 1 - Math.exp((-HOP_S * 1000) / ms) : 1)
  const follow = pace(speedMs)
  const glide = pace(GLIDE_MS)
  const shift = new Float32Array(pitch.length)
  let note = 0
  let moved = 0
  let apart = 0
  for (let i = 0; i < pitch.length; i++) {
    const p = pitch[i]
    if (!p) {
      note = 0
      moved = 0
      continue
    }
    const candidate = nearest(p)
    // Stay on a note until another one is clearly closer, or vibrato would flicker between the two.
    if (!note || Math.abs(p - note) > Math.abs(p - candidate) + STICKINESS) {
      const first = !note
      note = candidate
      if (first) apart = interval(note)
    }
    apart += glide * (interval(note) - apart)
    moved += follow * (note - p - moved)
    shift[i] = moved * amount + apart
  }
  return shift
}

/** Returns corrected copies of the channels, of exactly the same length. */
export function correct(channels: Float32Array[], sampleRate: number, { pitch, marks, voiced }: Analysis, tune: Tune): Float32Array<ArrayBuffer>[] {
  const hop = HOP_S * sampleRate
  const shift = plan(pitch, tune)
  const { length } = channels[0]
  const out = channels.map(() => new Float32Array(length))
  const weight = new Float32Array(length)

  let source = 0
  for (let at = 0; at < length; ) {
    while (source + 1 < marks.length && Math.abs(marks[source + 1] - at) <= Math.abs(marks[source] - at)) source++
    const mark = marks[source]
    // Breath and consonants stay exactly where they were.
    if (!voiced[source]) at = Math.max(at, mark)
    const before = mark - (marks[source - 1] ?? mark - 1)
    const after = (marks[source + 1] ?? length) - mark
    const place = Math.round(at)
    for (let i = -before + 1; i < after; i++) {
      const to = place + i
      const from = mark + i
      if (to < 0 || to >= length || from < 0 || from >= length) continue
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / (i < 0 ? before : after))
      weight[to] += w
      for (let c = 0; c < out.length; c++) out[c][to] += w * channels[c][from]
    }
    if (voiced[source]) {
      const n = Math.min(shift.length - 1, Math.round(at / hop))
      // The measured pitch is finer than the distance between marks, which are whole frames.
      at += shift[n] ? sampleRate / toHz(pitch[n] + shift[n]) : after
    } else {
      if (source + 1 >= marks.length) break
      at = marks[source + 1]
    }
  }
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < out.length; c++) out[c][i] = weight[i] > 1e-3 ? out[c][i] / weight[i] : channels[c][i]
  }
  return out
}
