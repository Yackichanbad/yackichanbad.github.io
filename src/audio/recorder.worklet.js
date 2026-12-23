// Captures the microphone on the audio thread, stamped with the audio clock, so that
// a take starts on an exact frame whatever the main thread is doing.
const BATCH = 4096

class Recorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.reset()
    this.peak = 0
    this.blocks = 0
    this.port.onmessage = ({ data }) => {
      if (data.type === 'start') {
        this.reset()
        this.start = data.startFrame
        this.end = data.endFrame ?? Infinity
        this.active = true
      } else if (data.type === 'stop' && this.active) {
        this.end = Math.min(this.end, data.endFrame)
      }
    }
  }

  reset() {
    this.active = false
    this.batch = new Float32Array(BATCH)
    this.filled = 0
    this.missing = 0
  }

  flush() {
    if (!this.filled) return
    const chunk = this.batch.slice(0, this.filled)
    this.port.postMessage({ type: 'chunk', chunk }, [chunk.buffer])
    this.filled = 0
  }

  process(inputs) {
    const input = inputs[0][0]
    const frames = input ? input.length : 128

    if (input) for (const v of input) this.peak = Math.max(this.peak, Math.abs(v))
    if (++this.blocks % 16 === 0) {
      this.port.postMessage({ type: 'level', peak: this.peak })
      this.peak = 0
    }

    if (this.active) {
      for (let i = 0; i < frames; i++) {
        const frame = currentFrame + i
        if (frame < this.start || frame >= this.end) continue
        if (!input) this.missing++
        this.batch[this.filled++] = input ? input[i] : 0
        if (this.filled === BATCH) this.flush()
      }
      if (currentFrame + frames >= this.end) {
        this.flush()
        this.port.postMessage({ type: 'done', missing: this.missing })
        this.active = false
      }
    }
    return true
  }
}

registerProcessor('melo-recorder', Recorder)
