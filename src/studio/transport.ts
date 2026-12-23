import type { Mixer } from './mixer'
import { projectDuration, type Project, type Track } from './model'
import { scheduleTrack, type Segment, type Voice } from './schedule'

export const MIN_LOOP = 0.25
/** Background tabs only get about one timer per second, so plan well ahead of it. */
const LOOKAHEAD = 2.5
const TICK_MS = 200

export interface PlayOptions {
  metronome: boolean
  loop: boolean
  /** Beats to click before the song starts. */
  countIn?: number
  /** Keep running after the last clip, for recording. */
  openEnded?: boolean
  /** Track to leave silent, because it is being recorded again. */
  silentTrackId?: string
}

/** Plays the project and follows edits made while it runs. */
export class Transport {
  onEnd: () => void = () => {}
  private segments: Segment[] = []
  private voices = new Map<string, Set<Voice>>()
  private clicks = new Set<OscillatorNode>()
  private timer: ReturnType<typeof setInterval> | undefined
  private options: PlayOptions = { metronome: false, loop: false }
  private clickedUntil = 0
  private loop = { start: 0, end: 0 }
  private project!: Project
  /** Position while stopped. */
  private parked = 0

  constructor(
    private readonly ctx: AudioContext,
    private readonly mixer: Mixer,
    private readonly buffers: (assetId: string, track: Track) => AudioBuffer | undefined,
  ) {}

  get playing() {
    return this.segments.length > 0
  }

  /** Song position at a given moment of the audio clock. Before the start, it is the start. */
  positionAt(time: number): number {
    if (!this.playing) return this.parked
    const segment = [...this.segments].reverse().find((s) => s.at <= time) ?? this.segments[0]
    return Math.min(segment.to, segment.from + Math.max(0, time - segment.at))
  }

  /** What the listener hears right now, for drawing the playhead. */
  get position(): number {
    return this.positionAt(this.ctx.currentTime - (this.ctx.outputLatency || 0))
  }

  /** Starts playback and returns the moment, on the audio clock, when `position` sounds. */
  play(project: Project, position: number, options: PlayOptions): number {
    this.stop()
    this.project = project
    this.options = options
    const sr = this.ctx.sampleRate
    const beat = 60 / project.tempo
    const lead = Math.ceil((this.ctx.currentTime + 0.08) * sr) / sr
    const countIn = options.countIn ?? 0
    for (let i = 0; i < countIn; i++) this.click(lead + i * beat, i % project.beatsPerBar === 0)
    const at = Math.round((lead + countIn * beat) * sr) / sr

    const { loop } = project
    this.loop = loop
    const looping = options.loop && loop.end - loop.start >= MIN_LOOP && position < loop.end
    this.clickedUntil = at
    this.addSegment({ at, from: position, to: looping ? loop.end : Infinity })
    this.timer = setInterval(() => this.tick(), TICK_MS)
    this.tick()
    return at
  }

  /** Stops and returns the position reached. */
  stop(): number {
    if (!this.playing) return this.parked
    this.parked = this.positionAt(this.ctx.currentTime)
    clearInterval(this.timer)
    this.segments = []
    for (const id of [...this.voices.keys()]) this.silence(id, this.ctx.currentTime)
    for (const osc of this.clicks) osc.stop()
    this.clicks.clear()
    return this.parked
  }

  seek(position: number) {
    this.parked = Math.max(0, position)
    if (this.playing) {
      const { countIn: _, ...options } = this.options
      this.play(this.project, this.parked, options)
    }
  }

  /** Applies an edited project without interrupting tracks whose clips did not change. */
  update(next: Project) {
    const previous = this.project
    this.project = next
    if (!this.playing) return
    const { loop: a } = previous
    const { loop: b } = next
    if (a.on !== b.on || (this.options.loop && (a.start !== b.start || a.end !== b.end))) {
      if (!this.options.openEnded) {
        this.options = { ...this.options, loop: b.on }
        this.seek(this.positionAt(this.ctx.currentTime))
        return
      }
    }
    const now = this.soon()
    for (const id of [...this.voices.keys()]) {
      if (!next.tracks.some((t) => t.id === id)) this.silence(id, now)
    }
    for (const track of next.tracks) {
      const before = previous.tracks.find((t) => t.id === track.id)
      if (before?.clips !== track.clips || before.tune.on !== track.tune.on) this.restartTrack(track.id, now)
    }
  }

  /** Plays a track again from here, after its audio has changed. */
  refresh(trackId: string) {
    if (this.playing && this.project.tracks.some((t) => t.id === trackId)) this.restartTrack(trackId, this.soon())
  }

  private soon() {
    const sr = this.ctx.sampleRate
    return Math.ceil((this.ctx.currentTime + 0.02) * sr) / sr
  }

  private restartTrack(trackId: string, at: number) {
    this.silence(trackId, at)
    for (const s of this.segments) this.startTrack(trackId, s, Math.max(at, s.at))
  }

  private addSegment(segment: Segment) {
    this.segments.push(segment)
    for (const track of this.project.tracks) this.startTrack(track.id, segment, segment.at)
  }

  private startTrack(trackId: string, segment: Segment, notBefore: number) {
    if (trackId === this.options.silentTrackId) return
    const track = this.project.tracks.find((t) => t.id === trackId)!
    const active = this.voices.get(trackId) ?? new Set<Voice>()
    this.voices.set(trackId, active)
    for (const voice of scheduleTrack(this.ctx, this.mixer.input(trackId), track, this.buffers, segment, notBefore)) {
      active.add(voice)
      voice.source.addEventListener('ended', () => {
        voice.envelope.disconnect()
        active.delete(voice)
      })
    }
  }

  private silence(trackId: string, at: number) {
    for (const { source } of this.voices.get(trackId) ?? []) source.stop(at)
    this.voices.delete(trackId)
  }

  private tick() {
    const now = this.ctx.currentTime
    const horizon = now + LOOKAHEAD
    const { loop } = this
    let last = this.segments[this.segments.length - 1]
    while (last.to !== Infinity && last.at + (last.to - last.from) < horizon) {
      last = { at: last.at + (last.to - last.from), from: loop.start, to: loop.end }
      this.addSegment(last)
    }
    // Keep one finished segment: the playhead may still be showing it.
    while (this.segments.length > 1 && this.segments[1].at < now - 1) this.segments.shift()
    if (this.options.metronome) this.scheduleClicks(horizon)

    const heard = this.positionAt(now - (this.ctx.outputLatency || 0))
    if (last.to === Infinity && !this.options.openEnded && heard >= Math.max(projectDuration(this.project), last.from + 0.05)) {
      this.stop()
      this.onEnd()
    }
  }

  private scheduleClicks(horizon: number) {
    const { tempo, beatsPerBar } = this.project
    const beat = 60 / tempo
    for (const s of this.segments) {
      const start = Math.max(this.clickedUntil, s.at)
      const end = Math.min(horizon, s.at + (s.to - s.from))
      for (let n = Math.ceil((s.from + start - s.at) / beat - 1e-6); ; n++) {
        const at = s.at + n * beat - s.from
        if (at >= end - 1e-6) break
        this.click(Math.max(at, 0), n % beatsPerBar === 0)
      }
    }
    this.clickedUntil = Math.max(this.clickedUntil, horizon)
  }

  /** The click goes straight to the output: it never passes through the mix or the export. */
  private click(at: number, accent: boolean) {
    const osc = this.ctx.createOscillator()
    const envelope = this.ctx.createGain()
    osc.frequency.value = accent ? 1600 : 1100
    envelope.gain.setValueAtTime(0.25, at)
    envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.05)
    osc.connect(envelope).connect(this.ctx.destination)
    osc.start(at)
    osc.stop(at + 0.06)
    this.clicks.add(osc)
    osc.addEventListener('ended', () => {
      envelope.disconnect()
      this.clicks.delete(osc)
    })
  }
}
