import { SCALES, type Scale } from './tune'

/** The song, as plain immutable data. Times are in seconds, gains are linear. */
export const FORMAT_VERSION = 1
export const MIN_CLIP = 0.01
/** With EQ, compressor and reverb on, 32 tracks take about half of a 4-core machine (`npm run bench`). */
export const MAX_TRACKS = 32
export const MAX_DURATION = 60 * 60

export interface Asset {
  id: string
  name: string
  /** MIME type of the stored file. */
  type: string
  duration: number
}

export interface Clip {
  id: string
  assetId: string
  /** Position on the timeline. */
  start: number
  /** Where the clip begins inside its asset. */
  offset: number
  duration: number
  gain: number
  fadeIn: number
  fadeOut: number
}

/** Every pass recorded on a track is kept here, so that the best moments can be combined later. */
export interface Take {
  id: string
  name: string
  assetId: string
  start: number
  offset: number
  duration: number
}

export interface Effects {
  gate: { on: boolean; thresholdDb: number; releaseMs: number }
  /** Tames harsh "s" sounds; `amount` goes from 0 to 1. */
  deEsser: { on: boolean; amount: number }
  /** Warmth, then grit: `drive` goes from 0 to 1. */
  saturation: { on: boolean; drive: number }
  /** Two slightly late, slightly detuned copies, left and right. */
  double: { on: boolean; amount: number }
  chorus: { on: boolean; amount: number }
  delay: { on: boolean; seconds: number; feedback: number; mix: number }
  eq: { on: boolean; lowCutHz: number; lowDb: number; midDb: number; midHz: number; highDb: number }
  compressor: { on: boolean; thresholdDb: number; ratio: number; attackMs: number; releaseMs: number; makeupDb: number }
  /** Amount sent to the shared reverb, 0 to 1. */
  reverb: number
}

/** Pitch correction. Apart from the effects, so that a voice preset never changes the key. */
export interface Tune {
  on: boolean
  /** 0 is C, 1 is C sharp, up to 11 for B. */
  key: number
  scale: Scale
  /** 0 leaves the voice as it is, 1 goes all the way to the note. */
  amount: number
  /** Time to reach the note: 0 sounds robotic, 100 keeps a natural vibrato. */
  speedMs: number
  /** Sings another note of the scale: 2 is a third above, -3 a fourth below, 7 an octave up in a scale of 7 notes. */
  harmony: number
}

export interface Track {
  id: string
  name: string
  color: number
  /** Name of the icon picked for the track, or undefined to let the interface choose. */
  icon?: string
  gain: number
  /** -1 (left) to 1 (right). */
  pan: number
  muted: boolean
  solo: boolean
  effects: Effects
  tune: Tune
  /** Sorted by start, never overlapping. */
  clips: Clip[]
  takes: Take[]
}

export interface Project {
  version: typeof FORMAT_VERSION
  id: string
  name: string
  tempo: number
  beatsPerBar: number
  masterGain: number
  loop: { on: boolean; start: number; end: number }
  tracks: Track[]
  assets: Record<string, Asset>
}

export const defaultTune = (): Tune => ({ on: false, key: 0, scale: 'major', amount: 1, speedMs: 40, harmony: 0 })

export const newId = () => crypto.randomUUID()

export function defaultEffects(): Effects {
  return {
    gate: { on: false, thresholdDb: -50, releaseMs: 150 },
    deEsser: { on: false, amount: 0.5 },
    saturation: { on: false, drive: 0.3 },
    double: { on: false, amount: 0.5 },
    chorus: { on: false, amount: 0.4 },
    delay: { on: false, seconds: 0.25, feedback: 0.3, mix: 0.2 },
    eq: { on: false, lowCutHz: 0, lowDb: 0, midDb: 0, midHz: 1000, highDb: 0 },
    compressor: { on: false, thresholdDb: -18, ratio: 3, attackMs: 10, releaseMs: 150, makeupDb: 0 },
    reverb: 0,
  }
}

export function newTrack(name: string, color = 0): Track {
  return { id: newId(), name, color, gain: 1, pan: 0, muted: false, solo: false, effects: defaultEffects(), tune: defaultTune(), clips: [], takes: [] }
}

export function newProject(name = 'Untitled'): Project {
  return {
    version: FORMAT_VERSION,
    id: newId(),
    name,
    tempo: 120,
    beatsPerBar: 4,
    masterGain: 1,
    loop: { on: false, start: 0, end: 8 },
    tracks: [],
    assets: {},
  }
}

export const clipEnd = (c: Clip) => c.start + c.duration

export function projectDuration(p: Project): number {
  return Math.max(0, ...p.tracks.flatMap((t) => t.clips.map(clipEnd)))
}

export function isAudible(p: Project, track: Track): boolean {
  return !track.muted && (track.solo || !p.tracks.some((t) => t.solo))
}

/** Rounds a time to the nearest grid line; `division` is a number of steps per beat. */
export function snapTime(p: Project, time: number, division = 1): number {
  const step = 60 / p.tempo / division
  return Math.max(0, Math.round(time / step) * step)
}

/**
 * Rebuilds a project from untrusted JSON (a shared file, or older saved data). Unknown fields are
 * dropped, numbers are clamped, and clips that make no sense are refused.
 */
export function parseProject(data: unknown): Project {
  const p = object(data, 'project')
  if (p.version !== FORMAT_VERSION) {
    throw new Error(
      typeof p.version === 'number' && p.version > FORMAT_VERSION
        ? 'This project was made with a newer version of Melo Studios.'
        : 'This is not a Melo Studios project.',
    )
  }
  const assets: Record<string, Asset> = Object.create(null)
  for (const raw of Object.values(object(p.assets, 'assets'))) {
    const a = object(raw, 'asset')
    const id = identifier(a.id)
    assets[id] = {
      id,
      name: text(a.name, 'Audio'),
      type: typeof a.type === 'string' && /^audio\/[\w.+-]{1,60}$/.test(a.type) ? a.type : 'audio/wav',
      duration: number(a.duration, 0, MAX_DURATION, 0),
    }
  }
  if (list(p.tracks).length > MAX_TRACKS) throw new Error(`A project can hold ${MAX_TRACKS} tracks at most.`)

  const seen = new Set<string>()
  const unique = (value: unknown) => {
    const id = identifier(value)
    if (seen.has(id)) throw new Error('The project file is damaged: duplicate identifier.')
    seen.add(id)
    return id
  }
  const loop = object(p.loop ?? {}, 'loop')
  const loopStart = number(loop.start, 0, MAX_DURATION, 0)

  return {
    version: FORMAT_VERSION,
    id: identifier(p.id),
    name: text(p.name, 'Untitled'),
    tempo: number(p.tempo, 20, 300, 120),
    beatsPerBar: Math.round(number(p.beatsPerBar, 1, 16, 4)),
    masterGain: number(p.masterGain, 0, 4, 1),
    loop: { on: loop.on === true, start: loopStart, end: number(loop.end, loopStart, MAX_DURATION, loopStart + 8) },
    assets: { ...assets },
    tracks: list(p.tracks).map((raw) => {
      const t = object(raw, 'track')
      const clips = list(t.clips).map((rawClip): Clip => {
        const c = object(rawClip, 'clip')
        const where = placement(c, assets)
        const { duration } = where
        const fadeIn = number(c.fadeIn, 0, duration, 0)
        return {
          id: unique(c.id),
          ...where,
          gain: number(c.gain, 0, 4, 1),
          fadeIn,
          fadeOut: number(c.fadeOut, 0, duration - fadeIn, 0),
        }
      })
      const sorted = clips.filter((c) => c.duration > 0).sort((a, b) => a.start - b.start)
      return {
        id: unique(t.id),
        name: text(t.name, 'Track'),
        color: Math.round(number(t.color, 0, 1000, 0)),
        ...(typeof t.icon === 'string' && /^[a-z-]{1,30}$/.test(t.icon) ? { icon: t.icon } : {}),
        gain: number(t.gain, 0, 4, 1),
        pan: number(t.pan, -1, 1, 0),
        muted: t.muted === true,
        solo: t.solo === true,
        effects: parseEffects(t.effects),
        tune: parseTune(t.tune),
        takes: list(t.takes).map((rawTake): Take => {
          const k = object(rawTake, 'take')
          return { id: unique(k.id), name: text(k.name, 'Take'), ...placement(k, assets) }
        }),
        // Guarantee the no-overlap rule even if the file breaks it.
        clips: sorted.flatMap((c, i) => {
          const next = sorted[i + 1]
          if (!next || clipEnd(c) <= next.start) return [c]
          const duration = next.start - c.start
          return duration >= MIN_CLIP ? [fitFades({ ...c, duration })] : []
        }),
      }
    }),
  }
}

/** Shortens fades that no longer fit in the clip. */
export function fitFades(c: Clip): Clip {
  const total = c.fadeIn + c.fadeOut
  if (total <= c.duration) return c
  const k = c.duration / total
  return { ...c, fadeIn: c.fadeIn * k, fadeOut: c.fadeOut * k }
}

function placement(raw: Record<string, unknown>, assets: Record<string, Asset>) {
  const assetId = identifier(raw.assetId)
  const asset = assets[assetId]
  if (!asset) throw new Error('The project file is damaged: a clip refers to missing audio.')
  const offset = number(raw.offset, 0, asset.duration, 0)
  return {
    assetId,
    start: number(raw.start, 0, MAX_DURATION, 0),
    offset,
    duration: number(raw.duration, 0, asset.duration - offset, 0),
  }
}

function parseTune(raw: unknown): Tune {
  const t = object(raw ?? {}, 'pitch correction')
  const d = defaultTune()
  return {
    on: t.on === true,
    key: Math.round(number(t.key, 0, 11, d.key)),
    scale: typeof t.scale === 'string' && Object.hasOwn(SCALES, t.scale) ? (t.scale as Scale) : d.scale,
    amount: number(t.amount, 0, 1, d.amount),
    speedMs: number(t.speedMs, 0, 500, d.speedMs),
    harmony: Math.round(number(t.harmony, -7, 7, d.harmony)),
  }
}

function parseEffects(raw: unknown): Effects {
  const d = defaultEffects()
  const e = object(raw ?? {}, 'effects')
  const eq = object(e.eq ?? {}, 'eq')
  const c = object(e.compressor ?? {}, 'compressor')
  const gate = object(e.gate ?? {}, 'gate')
  const deEsser = object(e.deEsser ?? {}, 'de-esser')
  const saturation = object(e.saturation ?? {}, 'saturation')
  const double = object(e.double ?? {}, 'double')
  const chorus = object(e.chorus ?? {}, 'chorus')
  const delay = object(e.delay ?? {}, 'delay')
  return {
    gate: {
      on: gate.on === true,
      thresholdDb: number(gate.thresholdDb, -90, 0, d.gate.thresholdDb),
      releaseMs: number(gate.releaseMs, 5, 2000, d.gate.releaseMs),
    },
    deEsser: { on: deEsser.on === true, amount: number(deEsser.amount, 0, 1, d.deEsser.amount) },
    saturation: { on: saturation.on === true, drive: number(saturation.drive, 0, 1, d.saturation.drive) },
    double: { on: double.on === true, amount: number(double.amount, 0, 1, d.double.amount) },
    chorus: { on: chorus.on === true, amount: number(chorus.amount, 0, 1, d.chorus.amount) },
    delay: {
      on: delay.on === true,
      seconds: number(delay.seconds, 0.02, 2, d.delay.seconds),
      feedback: number(delay.feedback, 0, 0.9, d.delay.feedback),
      mix: number(delay.mix, 0, 1, d.delay.mix),
    },
    eq: {
      on: eq.on === true,
      lowCutHz: number(eq.lowCutHz, 0, 1000, d.eq.lowCutHz),
      lowDb: number(eq.lowDb, -24, 24, 0),
      midDb: number(eq.midDb, -24, 24, 0),
      midHz: number(eq.midHz, 100, 10000, d.eq.midHz),
      highDb: number(eq.highDb, -24, 24, 0),
    },
    compressor: {
      on: c.on === true,
      thresholdDb: number(c.thresholdDb, -60, 0, d.compressor.thresholdDb),
      ratio: number(c.ratio, 1, 20, d.compressor.ratio),
      attackMs: number(c.attackMs, 0, 200, d.compressor.attackMs),
      releaseMs: number(c.releaseMs, 5, 2000, d.compressor.releaseMs),
      makeupDb: number(c.makeupDb, 0, 24, 0),
    },
    reverb: number(e.reverb, 0, 1, 0),
  }
}

function object(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`The project file is damaged: ${what}.`)
  return v as Record<string, unknown>
}
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.slice(0, 200) : fallback)
const number = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
export const isIdentifier = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v) && v !== '__proto__'

function identifier(v: unknown): string {
  if (!isIdentifier(v)) {
    throw new Error('The project file is damaged: bad identifier.')
  }
  return v
}
