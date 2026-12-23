import { defaultEffects, type Effects } from '../studio/model'

const sound = (
  [lowCutHz, lowDb, midHz, midDb, highDb]: [number, number, number, number, number],
  squeeze: number,
  reverb: number,
): Effects => ({
  ...defaultEffects(),
  eq: { on: true, lowCutHz, lowDb, midHz, midDb, highDb },
  compressor: { on: squeeze > 0, ...compression(squeeze) },
  reverb,
})

/** One knob for the compressor: the further it turns, the lower the threshold and the stronger the ratio. */
export function compression(amount: number): Omit<Effects['compressor'], 'on'> {
  return {
    thresholdDb: -amount * 0.36,
    ratio: 2 + amount * 0.04,
    attackMs: 8,
    releaseMs: 140,
    makeupDb: amount * 0.09,
  }
}

export const compressionAmount = (c: Effects['compressor']) => Math.round(Math.min(100, -c.thresholdDb / 0.36))

/** Starting points for a voice. Every value stays adjustable afterwards. */
export const STYLES: { name: string; hint: string; effects: Effects }[] = [
  { name: 'Natural', hint: 'Just you', effects: sound([70, 0, 1000, 0, 0], 0, 0) },
  { name: 'Studio', hint: 'Polished', effects: sound([90, -2, 420, -3, 4], 50, 0.14) },
  { name: 'Warm', hint: 'Close and round', effects: sound([60, 3, 2600, -2, -1.5], 45, 0.08) },
  { name: 'Bright', hint: 'Cuts through', effects: sound([120, -3, 3200, 4, 5], 60, 0.1) },
  { name: 'Dream', hint: 'Far away', effects: sound([160, -5, 500, -3, 5], 40, 0.6) },
  { name: 'Radio', hint: 'Lo-fi', effects: sound([520, -18, 1700, 9, -20], 85, 0) },
]

export function matchStyle(effects: Effects): string | undefined {
  const now = JSON.stringify(ordered(effects))
  return STYLES.find((s) => JSON.stringify(ordered(s.effects)) === now)?.name
}

const ordered = ({ eq, compressor: c, reverb }: Effects) => [
  eq.on, eq.lowCutHz, eq.lowDb, eq.midHz, eq.midDb, eq.highDb,
  c.on, c.thresholdDb, c.ratio, c.attackMs, c.releaseMs, c.makeupDb, reverb,
]
