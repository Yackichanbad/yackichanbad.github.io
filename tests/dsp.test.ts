import { describe, expect, it } from 'vitest'
import { alignTake, findProbe, makeProbe, median } from '../src/audio/dsp'
import { encodeWav } from '../src/audio/wav'

const SR = 48000

describe('findProbe', () => {
  it('locates a quiet, inverted probe buried in noise', () => {
    const probe = makeProbe(SR)
    const signal = new Float32Array(SR).map(() => (Math.random() - 0.5) * 0.02)
    probe.forEach((v, i) => (signal[5000 + 1234 + i] -= v * 0.1))
    const match = findProbe(signal, probe, 5000, 20000)
    expect(Math.abs(match.lag - 1234)).toBeLessThanOrEqual(1)
    expect(match.confidence).toBeGreaterThan(0.8)
  })

  it('reports low confidence when nothing was played', () => {
    const noise = new Float32Array(SR).map(() => (Math.random() - 0.5) * 0.1)
    expect(findProbe(noise, makeProbe(SR), 0, 28800).confidence).toBeLessThan(0.4)
    expect(findProbe(new Float32Array(SR), makeProbe(SR), 0, 28800).confidence).toBe(0)
  })
})

describe('alignTake', () => {
  it('moves the take earlier by the latency', () => {
    expect([...alignTake(Float32Array.of(0, 0, 1, 2, 3), 2, 4)]).toEqual([1, 2, 3, 0])
  })
  it('delays the take for a negative shift', () => {
    expect([...alignTake(Float32Array.of(1, 2, 3), -2, 5)]).toEqual([0, 0, 1, 2, 3])
  })
})

it('median handles even and odd counts', () => {
  expect(median([3, 1, 2])).toBe(2)
  expect(median([4, 1, 2, 3])).toBe(2.5)
})

it('encodes 24-bit WAV, clipping out-of-range samples', () => {
  const view = new DataView(encodeWav([Float32Array.of(0, 1, -2)], SR))
  expect(view.byteLength).toBe(44 + 9)
  expect(view.getUint32(24, true)).toBe(SR)
  const sample = (i: number) => view.getUint16(44 + i * 3, true) | (view.getInt8(46 + i * 3) << 16)
  expect([sample(0), sample(1), sample(2)]).toEqual([0, 0x7fffff, -0x7fffff])
})
