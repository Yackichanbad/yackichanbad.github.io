import { clipEnd, type Clip, type Track } from './model'

/** A stretch of the song, [from, to), that starts playing at `at` on the audio clock. */
export interface Segment {
  at: number
  from: number
  to: number
}

export interface Voice {
  source: AudioBufferSourceNode
  envelope: GainNode
}

function levelAt(c: Clip, time: number): number {
  const t = Math.max(0, time)
  if (t < c.fadeIn) return (c.gain * t) / c.fadeIn
  const left = c.duration - t
  if (left < c.fadeOut) return (c.gain * Math.max(0, left)) / c.fadeOut
  return c.gain
}

/** Schedules the clips of a track for one segment, ignoring what falls before `notBefore`. */
export function scheduleTrack(
  ctx: BaseAudioContext,
  destination: AudioNode,
  track: Track,
  buffers: (assetId: string, track: Track) => AudioBuffer | undefined,
  segment: Segment,
  notBefore = segment.at,
): Voice[] {
  // Whole frames only: a fractional start would make the browser interpolate and blur the audio.
  const q = (t: number) => Math.round(t * ctx.sampleRate) / ctx.sampleRate
  const voices: Voice[] = []
  const origin = segment.at - segment.from
  const first = Math.max(segment.from, notBefore - origin)

  for (const clip of track.clips) {
    const from = q(Math.max(clip.start, first))
    const to = q(Math.min(clipEnd(clip), segment.to))
    const buffer = buffers(clip.assetId, track)
    if (!buffer || to <= from) continue

    const source = ctx.createBufferSource()
    const envelope = ctx.createGain()
    source.buffer = buffer
    source.connect(envelope).connect(destination)

    const local = (t: number) => t - clip.start
    const at = (t: number) => q(origin + t)
    envelope.gain.setValueAtTime(levelAt(clip, local(from)), at(from))
    for (const corner of [clip.start + clip.fadeIn, clipEnd(clip) - clip.fadeOut, clipEnd(clip)]) {
      if (corner > from) envelope.gain.linearRampToValueAtTime(levelAt(clip, local(corner)), origin + corner)
    }
    source.start(at(from), q(clip.offset) + (from - q(clip.start)), to - from)
    voices.push({ source, envelope })
  }
  return voices
}
