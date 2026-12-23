import { describe, expect, it } from 'vitest'
import { newProject, newTrack, parseProject } from '../src/studio/model'
import { dbToGain, dbToTravel, formatBar, formatDb, formatPan, formatTime, gainToDb, MIN_DB, travelToDb } from '../src/ui/format'
import { trackIcon } from '../src/ui/icons'
import {
  compressor, compressorAmount, deEsser, deEsserAmount, echoAmount, echoMix, gate, gateAmount, matchStyle, STYLES,
} from '../src/ui/presets'

describe('faders', () => {
  it('converts between travel and level both ways', () => {
    for (const db of [-40, -12, 0, 6]) expect(travelToDb(dbToTravel(db))).toBeCloseTo(db)
  })
  it('is silent at the bottom', () => {
    expect(dbToGain(MIN_DB)).toBe(0)
    expect(formatDb(0)).toBe('−∞')
    expect(dbToTravel(gainToDb(0))).toBe(0)
  })
  it('writes levels and pan in plain words', () => {
    expect(formatDb(1)).toBe('0.0')
    expect(formatDb(2)).toBe('+6.0')
    expect(formatPan(-0.5)).toBe('50 % left')
    expect(formatPan(0)).toBe('Center')
  })
})

describe('clock', () => {
  it('shows minutes and tenths', () => {
    expect(formatTime(0)).toBe('0:00.0')
    expect(formatTime(59.96)).toBe('0:59.9')
    expect(formatTime(75.3)).toBe('1:15.3')
  })
  it('counts bars and beats from one', () => {
    expect(formatBar(0, 120, 4)).toBe('1.1')
    expect(formatBar(2.5, 120, 4)).toBe('2.2')
    expect(formatBar(1.5, 120, 3)).toBe('2.1')
  })
})

describe('voice styles', () => {
  it('recognizes an untouched style, even after saving', () => {
    for (const style of STYLES) {
      const track = { ...newTrack('Voice'), effects: style.effects }
      const [saved] = parseProject(JSON.parse(JSON.stringify({ ...newProject(), tracks: [track] }))).tracks
      expect(matchStyle(saved.effects)).toBe(style.name)
    }
  })
  it('tells apart two sounds that differ by a single effect', () => {
    const [style] = STYLES
    expect(matchStyle({ ...style.effects, delay: { ...style.effects.delay, on: true } })).toBeUndefined()
  })
  it('reads every knob back, and switches the effect off at zero', () => {
    for (const amount of [0, 33, 100]) {
      expect(compressorAmount(compressor(amount))).toBe(amount)
      expect(gateAmount(gate(amount))).toBe(amount)
      expect(deEsserAmount(deEsser(amount))).toBe(amount)
      expect(echoAmount({ seconds: 0.3, feedback: 0.3, ...echoMix(amount) })).toBe(amount)
    }
    expect(gate(0).on || compressor(0).on || deEsser(0).on || echoMix(0).on).toBe(false)
  })
})

describe('track icons', () => {
  it('guesses from the name until somebody picks one', () => {
    expect(trackIcon({ name: 'Lead vocal' })).toBe('voice')
    expect(trackIcon({ name: 'Bass' })).toBe('bass')
    expect(trackIcon({ name: 'My song' })).toBe('audio')
    expect(trackIcon({ name: 'Bass', icon: 'keys' })).toBe('keys')
    expect(trackIcon({ name: 'Bass', icon: 'constructor' })).toBe('bass')
  })
  it('keeps the choice in the project and refuses anything odd', () => {
    const load = (icon: unknown) =>
      parseProject(JSON.parse(JSON.stringify({ ...newProject(), tracks: [{ ...newTrack('A'), icon }] }))).tracks[0].icon
    expect(load('guitar')).toBe('guitar')
    expect(load('<b>')).toBeUndefined()
  })
})
