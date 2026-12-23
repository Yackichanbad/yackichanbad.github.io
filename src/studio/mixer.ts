import dynamicsUrl from './dynamics.worklet.js?url'
import { isAudible, type Project, type Track } from './model'

const SMOOTHING = 0.015
const REVERB_SECONDS = 2.2

interface Strip {
  input: GainNode
  apply: (p: Project, t: Track, smooth: boolean) => void
  meter: AnalyserNode
  nodes: AudioNode[]
}

/** Builds the same signal path for live playback and for export, so both sound identical. */
export class Mixer {
  private strips = new Map<string, Strip>()
  private readonly bus: GainNode
  private readonly reverb: ConvolverNode
  private readonly meterNode: AnalyserNode
  private readonly samples = new Float32Array(1024)

  static async create(ctx: BaseAudioContext, destination: AudioNode = ctx.destination): Promise<Mixer> {
    await ctx.audioWorklet.addModule(dynamicsUrl)
    return new Mixer(ctx, destination)
  }

  private constructor(readonly ctx: BaseAudioContext, destination: AudioNode) {
    this.bus = ctx.createGain()
    this.reverb = ctx.createConvolver()
    this.reverb.buffer = makeImpulse(ctx)
    this.reverb.connect(this.bus)
    // Safety net at the very end: the mix can never clip.
    const limiter = this.dynamics({ on: 1, threshold: -1, ratio: 1000, knee: 0, attack: 0, release: 0.08 })
    this.meterNode = this.analyser()
    this.bus.connect(limiter).connect(destination)
    limiter.connect(this.meterNode)
  }

  /** Where the clips of a track must be connected. */
  input(trackId: string): AudioNode {
    return this.strips.get(trackId)!.input
  }

  /** Brings the mixer in line with the project. Safe to call on every change, even while playing. */
  update(p: Project, smooth = true) {
    this.set(this.bus.gain, p.masterGain, smooth)
    for (const [id, strip] of this.strips) {
      if (p.tracks.some((t) => t.id === id)) continue
      strip.nodes.forEach((n) => n.disconnect())
      this.strips.delete(id)
    }
    for (const track of p.tracks) {
      const existing = this.strips.get(track.id)
      const strip = existing ?? this.createStrip()
      this.strips.set(track.id, strip)
      strip.apply(p, track, smooth && existing !== undefined)
    }
  }

  /** Current peak of a track after its fader, or of the whole mix. Linear, 1 is full scale. */
  level(trackId?: string): number {
    const node = trackId === undefined ? this.meterNode : this.strips.get(trackId)?.meter
    if (!node) return 0
    node.getFloatTimeDomainData(this.samples)
    let peak = 0
    for (const v of this.samples) peak = Math.max(peak, Math.abs(v))
    return peak
  }

  private createStrip(): Strip {
    const { ctx } = this
    const input = ctx.createGain()
    // Mono and stereo sources then follow exactly the same path and keep their level.
    input.channelCount = 2
    input.channelCountMode = 'explicit'
    const lowCut = ctx.createBiquadFilter()
    const low = ctx.createBiquadFilter()
    const mid = ctx.createBiquadFilter()
    const high = ctx.createBiquadFilter()
    lowCut.type = 'highpass'
    low.type = 'lowshelf'
    low.frequency.value = 120
    mid.type = 'peaking'
    high.type = 'highshelf'
    high.frequency.value = 7000
    const compressor = this.dynamics()
    const split = ctx.createChannelSplitter(2)
    const left = ctx.createGain()
    const right = ctx.createGain()
    const merge = ctx.createChannelMerger(2)
    const fader = ctx.createGain()
    const send = ctx.createGain()
    const meter = this.analyser()
    const echo = ctx.createDelay(2)
    const feedback = ctx.createGain()
    const echoMix = ctx.createGain()

    input.connect(lowCut).connect(low).connect(mid).connect(high).connect(compressor).connect(split)
    split.connect(left, 0).connect(merge, 0, 0)
    split.connect(right, 1).connect(merge, 0, 1)
    merge.connect(fader).connect(this.bus)
    merge.connect(echo).connect(echoMix).connect(fader)
    echo.connect(feedback).connect(echo)
    fader.connect(send).connect(this.reverb)
    fader.connect(meter)

    const apply = (p: Project, t: Track, smooth: boolean) => {
      const { eq, compressor: c, reverb, gate, deEsser, delay } = t.effects
      const param = (name: string) => compressor.parameters.get(name)!
      this.set(fader.gain, isAudible(p, t) ? t.gain : 0, smooth)
      this.set(left.gain, t.pan > 0 ? Math.cos((t.pan * Math.PI) / 2) : 1, smooth)
      this.set(right.gain, t.pan < 0 ? Math.cos((t.pan * Math.PI) / 2) : 1, smooth)
      this.set(send.gain, reverb, smooth)
      this.set(lowCut.frequency, eq.on ? eq.lowCutHz : 0, smooth)
      this.set(low.gain, eq.on ? eq.lowDb : 0, smooth)
      this.set(mid.gain, eq.on ? eq.midDb : 0, smooth)
      this.set(mid.frequency, eq.midHz, smooth)
      this.set(high.gain, eq.on ? eq.highDb : 0, smooth)
      param('on').value = c.on ? 1 : 0
      param('threshold').value = c.thresholdDb
      param('ratio').value = c.ratio
      param('attack').value = c.attackMs / 1000
      param('release').value = c.releaseMs / 1000
      param('makeup').value = c.makeupDb
      param('gateOn').value = gate.on ? 1 : 0
      param('gateThreshold').value = gate.thresholdDb
      param('gateRelease').value = gate.releaseMs / 1000
      param('deEss').value = deEsser.on ? deEsser.amount : 0
      this.set(echo.delayTime, delay.seconds, smooth)
      this.set(feedback.gain, delay.on ? delay.feedback : 0, smooth)
      this.set(echoMix.gain, delay.on ? delay.mix : 0, smooth)
    }
    return {
      input, apply, meter,
      nodes: [input, lowCut, low, mid, high, compressor, split, left, right, merge, fader, send, echo, feedback, echoMix],
    }
  }

  private dynamics(parameterData?: Record<string, number>): AudioWorkletNode {
    return new AudioWorkletNode(this.ctx, 'melo-dynamics', {
      channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [2], parameterData,
    })
  }

  private analyser(): AnalyserNode {
    const node = this.ctx.createAnalyser()
    node.fftSize = 1024
    return node
  }

  private set(param: AudioParam, value: number, smooth: boolean) {
    if (!smooth) {
      param.cancelScheduledValues(0)
      param.value = value
      return
    }
    const now = this.ctx.currentTime
    param.cancelScheduledValues(now)
    param.setTargetAtTime(value, now, SMOOTHING)
  }
}

/** Time for echoes and reverb to die away after the last clip. */
export function effectsTail(p: Project): number {
  const tails = p.tracks.map(({ effects: { delay, reverb } }) => {
    const repeats = delay.feedback > 0 ? Math.ceil(Math.log(0.001) / Math.log(delay.feedback)) : 1
    return (delay.on && delay.mix > 0 ? Math.min(10, delay.seconds * repeats) : 0) + (reverb > 0 ? REVERB_SECONDS : 0)
  })
  return Math.max(0, ...tails)
}

/** Synthetic room: decaying noise that gets darker with time. Seeded, so exports are repeatable. */
function makeImpulse(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate
  const buffer = ctx.createBuffer(2, Math.round(REVERB_SECONDS * sr), sr)
  let seed = 1
  const noise = () => {
    seed = (seed * 48271) % 2147483647
    return (seed / 2147483647) * 2 - 1
  }
  const preDelay = Math.round(0.012 * sr)
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    let smooth = 0
    for (let i = preDelay; i < data.length; i++) {
      const t = (i - preDelay) / data.length
      smooth += (noise() - smooth) * (0.7 - 0.6 * t)
      data[i] = smooth * Math.exp(-6.9 * t) * (1 - t)
    }
  }
  return buffer
}
