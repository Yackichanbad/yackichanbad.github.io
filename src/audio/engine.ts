import { alignTake } from './dsp'
import { calibrate, verify, type Measurement, type Verification } from './calibration'
import { Microphone } from './microphone'

export { TARGET_MS } from './calibration'
export type { Measurement, Verification }

export interface Take {
  id: number
  name: string
  raw: Float32Array
  compensationMs: number
  /** Manual correction added on top of the compensation. */
  nudgeMs: number
  gain: number
  muted: boolean
  /** Frames for which the browser delivered no microphone signal. */
  missing: number
}

export type LatencyMode = 'interactive' | 'minimal'

/** Engine of the recording prototype. The studio itself lives in `src/studio`. */
export class Engine {
  private playing: AudioScheduledSourceNode[] = []

  private constructor(
    readonly ctx: AudioContext,
    readonly mic: Microphone,
    readonly mode: LatencyMode,
  ) {}

  static async open(mode: LatencyMode, deviceId?: string): Promise<Engine> {
    const ctx = new AudioContext({ latencyHint: mode === 'minimal' ? 0 : 'interactive' })
    try {
      const mic = await Microphone.open(ctx, deviceId)
      await ctx.resume()
      return new Engine(ctx, mic, mode)
    } catch (e) {
      await ctx.close()
      throw e
    }
  }

  set onLevel(listener: (peak: number) => void) {
    this.mic.onLevel = listener
  }

  async close() {
    this.stopPlayback()
    this.mic.close()
    await this.ctx.close()
  }

  get track() {
    return this.mic.track
  }

  get reportedLatencyMs(): number {
    return this.mic.reportedLatencyMs
  }

  /** Identifies a setup: a calibration is only valid for the same one. */
  get setupKey(): string {
    return [this.track.label, this.ctx.sampleRate, this.mode].join('|')
  }

  calibrate(): Promise<Measurement> {
    return calibrate(this.mic)
  }

  verify(latencyMs: number): Promise<Verification> {
    return verify(this.mic, latencyMs)
  }

  /** A start point slightly ahead, on a whole frame. */
  private nextFrame(delayS = 0.25): number {
    return Math.ceil((this.ctx.currentTime + delayS) * this.ctx.sampleRate)
  }

  private play(buffer: AudioBuffer, frame: number, gain = 1): AudioBufferSourceNode {
    const node = this.ctx.createBufferSource()
    node.buffer = buffer
    const volume = this.ctx.createGain()
    volume.gain.value = gain
    node.connect(volume).connect(this.ctx.destination)
    node.start(frame / this.ctx.sampleRate)
    this.playing.push(node)
    node.addEventListener('ended', () => {
      this.playing = this.playing.filter((p) => p !== node)
    })
    return node
  }

  /**
   * Plays the backing and existing takes after a four-click count-in and records the microphone.
   * Resolves when `stop` is called or when the backing ends.
   */
  recordTake(backing: AudioBuffer, takes: Take[], latencyMs: number, bpm: number) {
    const sr = this.ctx.sampleRate
    const beat = Math.round((60 / bpm) * sr)
    const first = this.nextFrame()
    for (let i = 0; i < 4; i++) this.click(first + i * beat, i === 0)
    const start = first + 4 * beat
    this.playMix(backing, takes, start)

    const tail = Math.ceil((latencyMs / 1000) * sr)
    const result = this.mic.record(start, start + backing.length + tail)
    const stop = () => {
      const now = Math.max(start, this.nextFrame(0))
      this.mic.stop(now + tail)
      this.stopPlayback()
    }
    return { result, stop }
  }

  private click(frame: number, accent: boolean) {
    const at = frame / this.ctx.sampleRate
    const osc = this.ctx.createOscillator()
    const envelope = this.ctx.createGain()
    osc.frequency.value = accent ? 1600 : 1100
    envelope.gain.setValueAtTime(0.3, at)
    envelope.gain.exponentialRampToValueAtTime(0.001, at + 0.05)
    osc.connect(envelope).connect(this.ctx.destination)
    osc.start(at)
    osc.stop(at + 0.06)
    this.playing.push(osc)
  }

  takeBuffer(take: Take, ctx: BaseAudioContext = this.ctx): AudioBuffer {
    const shift = ((take.compensationMs + take.nudgeMs) / 1000) * this.ctx.sampleRate
    const length = Math.max(1, Math.round(take.raw.length - shift))
    const buffer = ctx.createBuffer(1, length, this.ctx.sampleRate)
    buffer.getChannelData(0).set(alignTake(take.raw, shift, length))
    return buffer
  }

  private playMix(backing: AudioBuffer | null, takes: Take[], frame: number) {
    if (backing) this.play(backing, frame)
    for (const take of takes) if (!take.muted) this.play(this.takeBuffer(take), frame, take.gain)
  }

  playAll(backing: AudioBuffer | null, takes: Take[], onEnd: () => void) {
    this.stopPlayback()
    this.playMix(backing, takes, this.nextFrame(0.1))
    let left = this.playing.length
    for (const node of this.playing) node.addEventListener('ended', () => --left === 0 && onEnd())
  }

  stopPlayback() {
    for (const node of this.playing) node.stop()
    this.playing = []
  }

  async renderMix(backing: AudioBuffer | null, takes: Take[]): Promise<AudioBuffer> {
    const audible = takes.filter((t) => !t.muted)
    const buffers = audible.map((t) => ({ buffer: this.takeBuffer(t), gain: t.gain }))
    if (backing) buffers.unshift({ buffer: backing, gain: 1 })
    if (!buffers.length) throw new Error('Nothing to export: every track is muted.')
    const length = Math.max(...buffers.map((b) => b.buffer.length))
    const offline = new OfflineAudioContext(2, length, this.ctx.sampleRate)
    for (const { buffer, gain } of buffers) {
      const node = offline.createBufferSource()
      const volume = offline.createGain()
      node.buffer = buffer
      volume.gain.value = gain
      node.connect(volume).connect(offline.destination)
      node.start(0)
    }
    return offline.startRendering()
  }
}
