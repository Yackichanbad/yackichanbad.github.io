import { defaultEffects, type Effects } from './model'

type Change = { [K in keyof Effects]?: Effects[K] extends number ? number : Partial<Effects[K]> }

/** Starting points for a voice. Each one replaces all the effects of the track. */
export const VOICE_PRESETS: { id: string; name: string; effects: Effects }[] = [
  preset('clean', 'Clean', {
    eq: { on: true, lowCutHz: 80 },
    compressor: { on: true, thresholdDb: -20, ratio: 2, attackMs: 15, releaseMs: 180, makeupDb: 2 },
  }),
  preset('up-front', 'Up front', {
    gate: { on: true, thresholdDb: -52, releaseMs: 200 },
    eq: { on: true, lowCutHz: 100, lowDb: -1.5, midHz: 3000, midDb: 2.5, highDb: 2 },
    deEsser: { on: true, amount: 0.5 },
    compressor: { on: true, thresholdDb: -24, ratio: 4, attackMs: 5, releaseMs: 120, makeupDb: 5 },
    reverb: 0.08,
  }),
  preset('close', 'Close and warm', {
    eq: { on: true, lowCutHz: 60, lowDb: 2.5, midHz: 450, midDb: -2, highDb: 1.5 },
    deEsser: { on: true, amount: 0.6 },
    compressor: { on: true, thresholdDb: -26, ratio: 3, attackMs: 8, releaseMs: 200, makeupDb: 5 },
    reverb: 0.05,
  }),
  preset('wide-room', 'Wide room', {
    eq: { on: true, lowCutHz: 110, highDb: 2 },
    deEsser: { on: true, amount: 0.5 },
    compressor: { on: true, thresholdDb: -20, ratio: 2.5, attackMs: 12, releaseMs: 200, makeupDb: 3 },
    delay: { on: true, seconds: 0.32, feedback: 0.35, mix: 0.16 },
    reverb: 0.35,
  }),
  preset('spoken', 'Spoken word', {
    gate: { on: true, thresholdDb: -48, releaseMs: 250 },
    eq: { on: true, lowCutHz: 90, midHz: 2500, midDb: 2 },
    deEsser: { on: true, amount: 0.6 },
    compressor: { on: true, thresholdDb: -24, ratio: 4, attackMs: 5, releaseMs: 150, makeupDb: 6 },
  }),
  preset('old-phone', 'Old phone', {
    eq: { on: true, lowCutHz: 500, lowDb: -12, midHz: 1700, midDb: 9, highDb: -24 },
    compressor: { on: true, thresholdDb: -30, ratio: 10, attackMs: 1, releaseMs: 80, makeupDb: 6 },
  }),
]

function preset(id: string, name: string, change: Change) {
  const effects = defaultEffects()
  for (const [key, value] of Object.entries(change)) {
    const k = key as 'eq'
    effects[k] = (typeof value === 'number' ? value : { ...effects[k], ...value }) as Effects['eq']
  }
  return { id, name, effects }
}
