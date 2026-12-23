import workletUrl from './recorder.worklet.js?url'

export interface Capture {
  samples: Float32Array
  /** Frames for which the browser delivered no signal. */
  missing: number
}

interface Pending {
  chunks: Float32Array[]
  onChunk?: (chunk: Float32Array) => void
  resolve: (capture: Capture) => void
}

/** A microphone attached to an audio context, recording on exact frames of its clock. */
export class Microphone {
  onLevel: (peak: number) => void = () => {}
  private pending: Pending | null = null

  private constructor(
    readonly ctx: AudioContext,
    private readonly stream: MediaStream,
    private readonly source: MediaStreamAudioSourceNode,
    private readonly recorder: AudioWorkletNode,
  ) {
    recorder.port.onmessage = ({ data }) => {
      if (data.type === 'level') this.onLevel(data.peak)
      else if (data.type === 'chunk') {
        this.pending?.chunks.push(data.chunk)
        this.pending?.onChunk?.(data.chunk)
      } else if (data.type === 'done') this.finish(data.missing)
    }
  }

  static async open(ctx: AudioContext, deviceId?: string): Promise<Microphone> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('The microphone is only available on localhost or over HTTPS.')
    }
    // Voice-call processing delays and alters music: it must be off.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
    try {
      await ctx.audioWorklet.addModule(workletUrl)
      const source = ctx.createMediaStreamSource(stream)
      const recorder = new AudioWorkletNode(ctx, 'melo-recorder', {
        channelCount: 1,
        channelCountMode: 'explicit',
        outputChannelCount: [1],
      })
      // The recorder outputs silence; it is connected only so that it keeps running.
      source.connect(recorder).connect(ctx.destination)
      return new Microphone(ctx, stream, source, recorder)
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop())
      throw e
    }
  }

  get track() {
    return this.stream.getAudioTracks()[0]
  }

  /** What the browser claims, used only until the device has been calibrated. */
  get reportedLatencyMs(): number {
    const input = (this.track.getSettings() as { latency?: number }).latency ?? 0
    return 1000 * (this.ctx.baseLatency + (this.ctx.outputLatency || 0) + input)
  }

  /** Records from one frame of the audio clock to another, or until `stop`. */
  record(startFrame: number, endFrame?: number, onChunk?: (chunk: Float32Array) => void): Promise<Capture> {
    if (this.pending) throw new Error('A recording is already in progress.')
    return new Promise((resolve) => {
      this.pending = { chunks: [], onChunk, resolve }
      this.recorder.port.postMessage({ type: 'start', startFrame, endFrame })
    })
  }

  stop(endFrame: number) {
    this.recorder.port.postMessage({ type: 'stop', endFrame })
  }

  close() {
    this.finish(0)
    this.source.disconnect()
    this.recorder.disconnect()
    this.stream.getTracks().forEach((t) => t.stop())
  }

  private finish(missing: number) {
    const pending = this.pending
    if (!pending) return
    this.pending = null
    pending.resolve({ samples: concat(pending.chunks), missing })
  }
}

export function concat(chunks: Float32Array[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}
