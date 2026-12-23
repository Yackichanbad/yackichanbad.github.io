import { describe, expect, it } from 'vitest'
import { defaultTune } from '../src/studio/model'
import { analyse, correct, findPitch, plan } from '../src/studio/tune'

const SR = 44100
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** Something like a sung vowel: many harmonics, louder around 700 and 1200 Hz. `pitch` gives the MIDI note at a time. */
function sing(seconds: number, pitch: (t: number) => number): Float32Array {
  const out = new Float32Array(seconds * SR)
  let phase = 0
  for (let i = 0; i < out.length; i++) {
    const f = hz(pitch(i / SR))
    phase += (2 * Math.PI * f) / SR
    for (let h = 1; h * f < 5000; h++) {
      const at = h * f
      const level = 0.15 / h + 0.5 * Math.exp(-(((at - 700) / 150) ** 2)) + 0.3 * Math.exp(-(((at - 1200) / 200) ** 2))
      out[i] += 0.12 * level * Math.sin(h * phase + h * h)
    }
  }
  return out
}
function noise(seconds: number): Float32Array {
  let seed = 3
  return Float32Array.from({ length: seconds * SR }, () => ((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5) * 0.2)
}
const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((p) => [...p]))
const settled = (pitch: Float32Array, from: number, to: number) => [...pitch.subarray(from * 200, to * 200)].filter((p) => p > 0)
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
const tune = { ...defaultTune(), on: true }

describe('finding the pitch', () => {
  it('is precise from a low to a high voice', () => {
    for (const midi of [40.2, 48, 57.37, 69, 76.8, 81]) {
      const found = settled(findPitch(sing(0.6, () => midi), SR), 0.1, 0.5)
      expect(found.length).toBeGreaterThan(75)
      for (const p of found) expect(Math.abs(p - midi)).toBeLessThan(0.05)
    }
  })

  it('hears no note in noise or silence', () => {
    expect(settled(findPitch(noise(1), SR), 0, 1)).toHaveLength(0)
    expect(settled(findPitch(new Float32Array(SR), SR), 0, 1)).toHaveLength(0)
  })
})

describe('correcting the pitch', () => {
  const run = (voice: Float32Array, change = {}) => correct([voice], SR, analyse(voice, SR), { ...tune, ...change })[0]

  it('brings a note into the key, at the same length and level', () => {
    // A little under A, then a little over E.
    const voice = join(sing(1, () => 56.7), sing(1, () => 64.35))
    const out = run(voice)
    expect(out.length).toBe(voice.length)
    const pitch = findPitch(out, SR)
    expect(mean(settled(pitch, 0.4, 0.9))).toBeCloseTo(57, 1)
    expect(mean(settled(pitch, 1.4, 1.9))).toBeCloseTo(64, 1)
    const power = (v: Float32Array) => mean([...v.subarray(0.4 * SR, 0.9 * SR)].map((x) => x * x))
    expect(Math.abs(10 * Math.log10(power(out) / power(voice)))).toBeLessThan(1.5)
  })

  it('leaves a voice that needs nothing untouched', () => {
    const voice = join(noise(0.3), sing(1, () => 60.4), noise(0.3))
    const out = run(voice, { amount: 0 })
    expect(Math.max(...out.map((v, i) => Math.abs(v - voice[i])))).toBeLessThan(1e-5)
  })

  it('does not touch breath and consonants, nor move the notes in time', () => {
    const voice = join(noise(0.5), sing(0.7, () => 60.4), new Float32Array(0.4 * SR))
    const out = run(voice)
    for (let i = 0; i < 0.45 * SR; i++) expect(Math.abs(out[i] - voice[i])).toBeLessThan(1e-5)
    for (let i = 1.25 * SR; i < voice.length; i++) expect(Math.abs(out[i])).toBeLessThan(1e-5)
  })

  it('keeps the vibrato when slow, flattens it when immediate', () => {
    const voice = sing(2, (t) => 57.3 + 0.35 * Math.sin(2 * Math.PI * 5.5 * t))
    const swing = (v: Float32Array) => {
      const p = settled(findPitch(v, SR), 0.8, 1.8)
      return { swing: Math.max(...p) - Math.min(...p), mean: mean(p) }
    }
    const natural = swing(run(voice, { speedMs: 150 }))
    const robot = swing(run(voice, { speedMs: 0 }))
    expect(natural.swing).toBeGreaterThan(0.5)
    expect(Math.abs(natural.mean - 57)).toBeLessThan(0.1)
    expect(robot.swing).toBeLessThan(0.2)
  })

  it('sings a harmony in the key', () => {
    const third = (midi: number, steps: number) => mean(settled(findPitch(run(sing(1, () => midi), { harmony: steps }), SR), 0.4, 0.9))
    expect(Math.abs(third(60.2, 2) - 64)).toBeLessThan(0.1) // C, a major third up: E.
    expect(Math.abs(third(62.2, 2) - 65)).toBeLessThan(0.1) // D, a minor third up: F.
    expect(Math.abs(third(60.2, -3) - 55)).toBeLessThan(0.1)
    expect(Math.abs(third(60.2, 7) - 72)).toBeLessThan(0.1)
  })

  it('follows the key, and does not flicker between two notes', () => {
    const at = (p: number, change = {}) => plan(new Float32Array(100).fill(p), { ...tune, speedMs: 0, ...change })[99] + p
    expect(at(61.2)).toBeCloseTo(62) // C sharp is not in C major.
    expect(at(61.2, { key: 2 })).toBeCloseTo(61) // It is in D major.
    expect(at(63.4, { scale: 'minor' })).toBeCloseTo(63)
    const wobble = Float32Array.from({ length: 200 }, (_, i) => 60.5 + 0.12 * Math.sin(i / 3))
    const notes = plan(wobble, { ...tune, scale: 'chromatic', speedMs: 0 }).map((s, i) => Math.round(s + wobble[i]))
    expect(new Set(notes).size).toBe(1)
  })
})
