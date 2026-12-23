import type { Tune } from './model'
import { analyse, correct, type Analysis } from './tune'

export interface TuneRequest {
  assetId: string
  channels: Float32Array<ArrayBuffer>[]
  sampleRate: number
  tune: Tune
}

export type TuneReply = { channels: Float32Array<ArrayBuffer>[] } | { error: string }

// Finding the pitch takes most of the time and does not depend on the settings: keep the latest ones.
const known = new Map<string, Analysis>()
const KEPT = 40

self.onmessage = ({ data }: MessageEvent<TuneRequest>) => {
  const { assetId, channels, sampleRate, tune } = data
  try {
    let analysis = known.get(assetId)
    if (!analysis) {
      const mono = channels.length === 1 ? channels[0] : channels[0].map((v, i) => (v + channels[1][i]) / 2)
      analysis = analyse(mono, sampleRate)
      known.set(assetId, analysis)
      if (known.size > KEPT) known.delete(known.keys().next().value!)
    }
    const corrected = correct(channels, sampleRate, analysis, tune)
    reply({ channels: corrected }, corrected.map((c) => c.buffer))
  } catch (e) {
    reply({ error: (e as Error).message }, [])
  }
}

const reply = (message: TuneReply, transfer: Transferable[]) => self.postMessage(message, { transfer })
