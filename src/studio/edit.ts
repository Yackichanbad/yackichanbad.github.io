import {
  clipEnd, fitFades, MAX_TRACKS, MIN_CLIP, newId, newTrack,
  type Asset, type Clip, type Project, type Take, type Track,
} from './model'

/** Every function returns a new project and leaves its input untouched, which makes undo trivial. */

const byStart = (a: Clip, b: Clip) => a.start - b.start

function mapTrack(p: Project, trackId: string, change: (t: Track) => Track): Project {
  if (!p.tracks.some((t) => t.id === trackId)) throw new Error('Unknown track.')
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? change(t) : t)) }
}

export function findClip(p: Project, clipId: string): { track: Track; clip: Clip } {
  for (const track of p.tracks) {
    const clip = track.clips.find((c) => c.id === clipId)
    if (clip) return { track, clip }
  }
  throw new Error('Unknown clip.')
}

/** Frees a stretch of a track, shortening or splitting the clips that cross it. */
export function carve(clips: Clip[], from: number, to: number): Clip[] {
  return clips.flatMap((c) => {
    if (clipEnd(c) <= from || c.start >= to) return [c]
    const parts: Clip[] = []
    if (from - c.start >= MIN_CLIP) parts.push(fitFades({ ...c, duration: from - c.start, fadeOut: 0 }))
    if (clipEnd(c) - to >= MIN_CLIP) {
      const cut = to - c.start
      parts.push(
        fitFades({
          ...c,
          id: parts.length ? newId() : c.id,
          start: to,
          offset: c.offset + cut,
          duration: c.duration - cut,
          fadeIn: 0,
        }),
      )
    }
    return parts
  })
}

const place = (clips: Clip[], clip: Clip) => [...carve(clips, clip.start, clipEnd(clip)), clip].sort(byStart)

export function addTrack(p: Project, track: Track = newTrack(`Track ${p.tracks.length + 1}`, p.tracks.length)): Project {
  if (p.tracks.length >= MAX_TRACKS) throw new Error(`A project can hold ${MAX_TRACKS} tracks at most.`)
  return { ...p, tracks: [...p.tracks, track] }
}

export function removeTrack(p: Project, trackId: string): Project {
  return { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) }
}

export function reorderTrack(p: Project, trackId: string, index: number): Project {
  const track = p.tracks.find((t) => t.id === trackId)
  if (!track) throw new Error('Unknown track.')
  const tracks = p.tracks.filter((t) => t !== track)
  tracks.splice(Math.max(0, Math.min(tracks.length, index)), 0, track)
  return { ...p, tracks }
}

export function updateTrack(
  p: Project,
  trackId: string,
  change: Partial<Pick<Track, 'name' | 'color' | 'icon' | 'gain' | 'pan' | 'muted' | 'solo' | 'effects' | 'tune'>>,
): Project {
  return mapTrack(p, trackId, (t) => ({ ...t, ...change }))
}

export function addAsset(p: Project, asset: Asset): Project {
  return { ...p, assets: { ...p.assets, [asset.id]: asset } }
}

/** Puts a clip on a track. Whatever was underneath is replaced. */
export function addClip(
  p: Project,
  trackId: string,
  clip: Pick<Clip, 'assetId' | 'start'> & Partial<Clip>,
): Project {
  const asset = p.assets[clip.assetId]
  if (!asset) throw new Error('Unknown audio.')
  const offset = clip.offset ?? 0
  const duration = Math.min(clip.duration ?? Infinity, asset.duration - offset)
  if (duration < MIN_CLIP) throw new Error('This clip is too short.')
  const full = fitFades({
    id: newId(), gain: 1, fadeIn: 0, fadeOut: 0, ...clip, start: Math.max(0, clip.start), offset, duration,
  })
  return mapTrack(p, trackId, (t) => ({ ...t, clips: place(t.clips, full) }))
}

export function removeClips(p: Project, clipIds: string[]): Project {
  const ids = new Set(clipIds)
  return {
    ...p,
    tracks: p.tracks.map((t) => (t.clips.some((c) => ids.has(c.id)) ? { ...t, clips: t.clips.filter((c) => !ids.has(c.id)) } : t)),
  }
}

/** Moves clips together by `delta` seconds, and optionally down or up by whole tracks. */
export function moveClips(p: Project, clipIds: string[], delta: number, trackDelta = 0): Project {
  const moving = p.tracks.flatMap((t, index) =>
    t.clips.filter((c) => clipIds.includes(c.id)).map((clip) => ({ clip, index })),
  )
  if (!moving.length) return p
  const time = Math.max(delta, -Math.min(...moving.map((m) => m.clip.start)))
  const lanes = Math.max(
    -Math.min(...moving.map((m) => m.index)),
    Math.min(trackDelta, p.tracks.length - 1 - Math.max(...moving.map((m) => m.index))),
  )
  if (time === 0 && lanes === 0) return p
  const tracks = removeClips(p, clipIds).tracks.slice()
  for (const { clip, index } of moving) {
    const t = tracks[index + lanes]
    tracks[index + lanes] = { ...t, clips: place(t.clips, { ...clip, start: clip.start + time }) }
  }
  return { ...p, tracks }
}

/** Drags one edge of a clip to `time`, revealing or hiding audio. */
export function trimClip(p: Project, clipId: string, edge: 'start' | 'end', time: number): Project {
  const { track, clip } = findClip(p, clipId)
  let next: Clip
  if (edge === 'start') {
    const start = Math.min(Math.max(time, clip.start - clip.offset, 0), clipEnd(clip) - MIN_CLIP)
    const cut = start - clip.start
    next = { ...clip, start, offset: Math.max(0, clip.offset + cut), duration: clip.duration - cut }
  } else {
    const longest = p.assets[clip.assetId].duration - clip.offset
    next = { ...clip, duration: Math.min(Math.max(time - clip.start, MIN_CLIP), longest) }
  }
  const others = track.clips.filter((c) => c !== clip)
  return mapTrack(p, track.id, (t) => ({ ...t, clips: place(others, fitFades(next)) }))
}

/** Cuts every given clip that crosses `time` in two. */
export function splitClips(p: Project, clipIds: string[], time: number): Project {
  const ids = new Set(clipIds)
  const split = (c: Clip): Clip[] => {
    const cut = time - c.start
    if (!ids.has(c.id) || cut < MIN_CLIP || c.duration - cut < MIN_CLIP) return [c]
    return [
      fitFades({ ...c, duration: cut, fadeOut: 0 }),
      fitFades({ ...c, id: newId(), start: time, offset: c.offset + cut, duration: c.duration - cut, fadeIn: 0 }),
    ]
  }
  return { ...p, tracks: p.tracks.map((t) => (t.clips.some((c) => ids.has(c.id)) ? { ...t, clips: t.clips.flatMap(split) } : t)) }
}

/** Repeats clips right after themselves, keeping their relative spacing. */
export function duplicateClips(p: Project, clipIds: string[]): Project {
  const found = clipIds.map((id) => findClip(p, id))
  if (!found.length) return p
  const shift = Math.max(...found.map((f) => clipEnd(f.clip))) - Math.min(...found.map((f) => f.clip.start))
  return found.reduce(
    (next, { track, clip }) => addClip(next, track.id, { ...clip, id: newId(), start: clip.start + shift }),
    p,
  )
}

export function updateClip(p: Project, clipId: string, change: Partial<Pick<Clip, 'gain' | 'fadeIn' | 'fadeOut'>>): Project {
  const { track, clip } = findClip(p, clipId)
  const next = { ...clip, ...change }
  // The fade being edited gives way to the other one.
  next.fadeIn = Math.min(Math.max(0, next.fadeIn), clip.duration - (change.fadeOut === undefined ? clip.fadeOut : 0))
  next.fadeOut = Math.min(Math.max(0, next.fadeOut), clip.duration - next.fadeIn)
  return mapTrack(p, track.id, (t) => ({ ...t, clips: t.clips.map((c) => (c === clip ? next : c)) }))
}

/** Just long enough to avoid a click where two takes meet. */
const SEAM = 0.004

/** Keeps new takes on a track and plays one of them, the last by default. */
export function addTakes(p: Project, trackId: string, takes: Omit<Take, 'id' | 'name'>[], play = takes.length - 1): Project {
  const existing = p.tracks.find((t) => t.id === trackId)?.takes ?? []
  const used = Math.max(0, ...existing.map((t) => Number(/^Take (\d+)$/.exec(t.name)?.[1] ?? 0)))
  const added = takes.map((t, i): Take => ({ ...t, id: newId(), name: `Take ${used + i + 1}` }))
  const next = mapTrack(p, trackId, (t) => ({ ...t, takes: [...t.takes, ...added] }))
  const chosen = added[play]
  return chosen ? useTake(next, trackId, chosen.id) : next
}

/** Plays a take on the track, entirely or between two points: this is how a best-of is built. */
export function useTake(p: Project, trackId: string, takeId: string, from = 0, to = Infinity): Project {
  const take = p.tracks.find((t) => t.id === trackId)?.takes.find((t) => t.id === takeId)
  if (!take) throw new Error('Unknown take.')
  const start = Math.max(from, take.start)
  const end = Math.min(to, take.start + take.duration)
  if (end - start < MIN_CLIP) return p
  return addClip(p, trackId, {
    assetId: take.assetId,
    start,
    offset: take.offset + (start - take.start),
    duration: end - start,
    fadeIn: start > take.start ? SEAM : 0,
    fadeOut: end < take.start + take.duration ? SEAM : 0,
  })
}

export function renameTake(p: Project, trackId: string, takeId: string, name: string): Project {
  return mapTrack(p, trackId, (t) => ({ ...t, takes: t.takes.map((k) => (k.id === takeId ? { ...k, name } : k)) }))
}

/** Forgets a take. Parts of it already used on the track stay there. */
export function removeTake(p: Project, trackId: string, takeId: string): Project {
  return mapTrack(p, trackId, (t) => ({ ...t, takes: t.takes.filter((k) => k.id !== takeId) }))
}

/**
 * Adds a backing voice that sings along `steps` notes away in the scale of the track. It uses the
 * same recordings, and is an ordinary track: it can be moved, muted or edited on its own.
 */
export function addHarmony(p: Project, trackId: string, steps: number, name: string): Project {
  const lead = p.tracks.find((t) => t.id === trackId)
  if (!lead) throw new Error('Unknown track.')
  const voice: Track = {
    ...lead,
    id: newId(),
    name,
    gain: lead.gain * 0.5,
    // Alternate sides, so that several voices surround the lead.
    pan: p.tracks.length % 2 ? 0.4 : -0.4,
    solo: false,
    tune: { ...lead.tune, on: true, harmony: steps },
    clips: lead.clips.map((c) => ({ ...c, id: newId() })),
    takes: [],
  }
  const next = addTrack(p, voice)
  return reorderTrack(next, voice.id, p.tracks.indexOf(lead) + 1)
}
