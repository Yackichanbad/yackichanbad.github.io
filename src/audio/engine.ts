import workletUrl from './recorder.worklet.js?url'
import { alignTake, findProbe, makeProbe, median } from './dsp'

const PROBE_SPACING_S = 0.75
const MAX_LATENCY_S = 0.6
const MIN_CONFIDENCE = 0.4
/** Alignment target from the scoping note. */
export const TARGET_MS = 10

export interface Measurement {
  latencyMs: number
  /** Gap between the earliest and latest probe: how stable the latency is. */
  spreadMs: number
  detected: number
  sent: number
}

export interface Verification {
  meanErrorMs: number
  maxErrorMs: number
  detected: number
  sent: number
  passed: boolean
}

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

interface Capture {
  chunks: Float32Array[]
  resolve: (r: { samples: Float32Array; missing: number }) => void
}

export type LatencyMode = 'interactive' | 'minimal'

export class Engine {
  onLevel: (peak: number) => void = () => {}
  private capture: Capture | null = null
  private playing: AudioScheduledSourceNode[] = []

  private constructor(
    readonly ctx: AudioContext,
    private readonly stream: MediaStream,
    private readonly recorder: AudioWorkletNode,
    // Kept referenced: some browsers collect an unreferenced microphone node.
    readonly source: MediaStreamAudioSourceNode,
    readonly mode: LatencyMode,
  ) {
    recorder.port.onmessage = ({ data }) => {
      if (data.type === 'level') this.onLevel(data.peak)
      else if (data.type === 'chunk') this.capture?.chunks.push(data.chunk)
      else if (data.type === 'done') this.finishCapture(data.missing)
    }
  }

  static async open(mode: LatencyMode, deviceId?: string): Promise<Engine> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('The microphone is only available on localhost or over HTTPS.')
    }
    const ctx = new AudioContext({ latencyHint: mode === 'minimal' ? 0 : 'interactive' })
    let stream: MediaStream | undefined
    try {
      // Voice-call processing delays and alters music: it must be off.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      })
      await ctx.audioWorklet.addModule(workletUrl)
      await ctx.resume()
      const source = ctx.createMediaStreamSource(stream)
      const recorder = new AudioWorkletNode(ctx, 'melo-recorder', {
        channelCount: 1,
        channelCountMode: 'explicit',
        outputChannelCount: [1],
      })
      // The recorder outputs silence; it is connected only so that it keeps running.
      source.connect(recorder).connect(ctx.destination)
      return new Engine(ctx, stream, recorder, source, mode)
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop())
      await ctx.close()
      throw e
    }
  }

  async close() {
    this.stopPlayback()
    this.stream.getTracks().forEach((t) => t.stop())
    if (this.capture) this.finishCapture(0)
    await this.ctx.close()
  }

  get track() {
    return this.stream.getAudioTracks()[0]
  }

  /** What the browser claims, used only until the device has been calibrated. */
  get reportedLatencyMs(): number {
    const input = (this.track.getSettings() as { latency?: number }).latency ?? 0
    return 1000 * (this.ctx.baseLatency + (this.ctx.outputLatency || 0) + input)
  }

  /** Identifies a setup: a calibration is only valid for the same one. */
  get setupKey(): string {
    return [this.track.label, this.ctx.sampleRate, this.mode].join('|')
  }

  private finishCapture(missing: number) {
    const capture = this.capture
    if (!capture) return
    this.capture = null
    const samples = new Float32Array(capture.chunks.reduce((n, c) => n + c.length, 0))
    let at = 0
    for (const c of capture.chunks) {
      samples.set(c, at)
      at += c.length
    }
    capture.resolve({ samples, missing })
  }

  private record(startFrame: number, endFrame?: number) {
    if (this.capture) throw new Error('A recording is already in progress.')
    return new Promise<{ samples: Float32Array; missing: number }>((resolve) => {
      this.capture = { chunks: [], resolve }
      this.recorder.port.postMessage({ type: 'start', startFrame, endFrame })
    })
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

  /** Plays test sweeps and returns the delay of each one that came back through the microphone. */
  private async measureLags(count: number): Promise<number[]> {
    const sr = this.ctx.sampleRate
    const probe = makeProbe(sr)
    const spacing = Math.round(PROBE_SPACING_S * sr)
    const maxLag = Math.round(MAX_LATENCY_S * sr)
    const buffer = this.ctx.createBuffer(1, count * spacing, sr)
    for (let i = 0; i < count; i++) buffer.getChannelData(0).set(probe, i * spacing)

    const start = this.nextFrame()
    this.play(buffer, start, 0.7)
    const { samples } = await this.record(start, start + count * spacing + probe.length)
    const matches = Array.from({ length: count }, (_, i) => findProbe(samples, probe, i * spacing, maxLag))
    return matches.filter((m) => m.confidence >= MIN_CONFIDENCE).map((m) => (m.lag / sr) * 1000)
  }

  async calibrate(count = 8): Promise<Measurement> {
    const lags = await this.measureLags(count)
    if (lags.length < count * 0.75) {
      throw new Error(
        `Test signal not picked up clearly (${lags.length} of ${count}). Turn up the volume and move the headphones or speaker closer to the microphone.`,
      )
    }
    return {
      latencyMs: median(lags),
      spreadMs: Math.max(...lags) - Math.min(...lags),
      detected: lags.length,
      sent: count,
    }
  }

  /** Repeats the measurement and reports what is left once `latencyMs` is compensated. */
  async verify(latencyMs: number, count = 20): Promise<Verification> {
    const errors = (await this.measureLags(count)).map((l) => l - latencyMs)
    if (!errors.length) throw new Error('No test signal detected. Check the volume and the microphone.')
    const maxErrorMs = Math.max(...errors.map(Math.abs))
    return {
      meanErrorMs: errors.reduce((a, b) => a + b, 0) / errors.length,
      maxErrorMs,
      detected: errors.length,
      sent: count,
      passed: errors.length >= count * 0.75 && maxErrorMs < TARGET_MS,
    }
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
    const result = this.record(start, start + backing.length + tail)
    const stop = () => {
      const now = Math.max(start, this.nextFrame(0))
      this.recorder.port.postMessage({ type: 'stop', endFrame: now + tail })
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
