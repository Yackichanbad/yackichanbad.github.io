import { defaultEffects, type Effects } from '../studio/model'

interface Recipe {
  eq: [lowCutHz: number, lowDb: number, midHz: number, midDb: number, highDb: number]
  squeeze?: number
  cleanUp?: number
  soften?: number
  echo?: number
  reverb?: number
}

const sound = ({ eq: [lowCutHz, lowDb, midHz, midDb, highDb], squeeze = 0, cleanUp = 0, soften = 0, echo = 0, reverb = 0 }: Recipe): Effects => ({
  ...defaultEffects(),
  gate: gate(cleanUp),
  eq: { on: true, lowCutHz, lowDb, midHz, midDb, highDb },
  deEsser: deEsser(soften),
  compressor: compressor(squeeze),
  delay: { ...defaultEffects().delay, seconds: 0.375, ...echoMix(echo) },
  reverb,
})

// One knob per effect, from 0 (off) to 100. Each pair converts the knob to engine settings and back.

export const gate = (amount: number): Effects['gate'] => ({ on: amount > 0, thresholdDb: -80 + amount * 0.5, releaseMs: 200 })
export const gateAmount = (g: Effects['gate']) => (g.on ? knob((g.thresholdDb + 80) / 0.5) : 0)

export const deEsser = (amount: number): Effects['deEsser'] => ({ on: amount > 0, amount: amount / 100 })
export const deEsserAmount = (d: Effects['deEsser']) => (d.on ? knob(d.amount * 100) : 0)

/** The further it turns, the lower the threshold and the stronger the ratio. */
export const compressor = (amount: number): Effects['compressor'] => ({
  on: amount > 0,
  thresholdDb: -amount * 0.36,
  ratio: 2 + amount * 0.04,
  attackMs: 8,
  releaseMs: 140,
  makeupDb: amount * 0.09,
})
export const compressorAmount = (c: Effects['compressor']) => (c.on ? knob(-c.thresholdDb / 0.36) : 0)

/** Past 60 % the echo would be as loud as the voice. */
export const echoMix = (amount: number) => ({ on: amount > 0, mix: amount * 0.006 })
export const echoAmount = (d: Effects['delay']) => (d.on ? knob(d.mix / 0.006) : 0)

const knob = (value: number) => Math.round(Math.min(100, Math.max(0, value)))

export const KEYS = ['C', 'C♯ / D♭', 'D', 'D♯ / E♭', 'E', 'F', 'F♯ / G♭', 'G', 'G♯ / A♭', 'A', 'A♯ / B♭', 'B']

/** How strongly the voice is pulled to the notes. */
export const TUNE_STYLES: { name: string; amount: number; speedMs: number }[] = [
  { name: 'Gentle', amount: 0.6, speedMs: 100 },
  { name: 'Natural', amount: 1, speedMs: 60 },
  { name: 'Tight', amount: 1, speedMs: 20 },
  { name: 'Robot', amount: 1, speedMs: 0 },
]

/** Echo times that follow the tempo, in beats. */
export const ECHO_BEATS: [label: string, beats: number][] = [['Short', 0.5], ['Bouncing', 0.75], ['On the beat', 1], ['Long', 1.5]]

/** Starting points for a voice. Every value stays adjustable afterwards. */
export const STYLES: { name: string; hint: string; effects: Effects }[] = [
  { name: 'Natural', hint: 'Just you', effects: sound({ eq: [70, 0, 1000, 0, 0] }) },
  { name: 'Studio', hint: 'Polished', effects: sound({ eq: [90, -2, 420, -3, 4], cleanUp: 50, soften: 50, squeeze: 50, reverb: 0.14 }) },
  { name: 'Warm', hint: 'Close and round', effects: sound({ eq: [60, 3, 2600, -2, -1.5], soften: 40, squeeze: 45, reverb: 0.08 }) },
  { name: 'Bright', hint: 'Cuts through', effects: sound({ eq: [120, -3, 3200, 4, 5], cleanUp: 50, soften: 65, squeeze: 60, reverb: 0.1 }) },
  { name: 'Dream', hint: 'Far away', effects: sound({ eq: [160, -5, 500, -3, 5], soften: 50, squeeze: 40, echo: 40, reverb: 0.6 }) },
  { name: 'Radio', hint: 'Lo-fi', effects: sound({ eq: [520, -18, 1700, 9, -20], squeeze: 85 }) },
]

export const matchStyle = (effects: Effects) => STYLES.find((style) => same(style.effects, effects))?.name

function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return a === b
  return Object.keys(a).every((key) => same(a[key as never], b[key as never]))
}
