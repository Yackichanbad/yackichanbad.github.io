// Captures the microphone on the audio thread, stamped with the audio clock, so that
// a take starts on an exact frame whatever the main thread is doing.
const BATCH = 4096

// When the microphone delivers late, the browser inserts a few milliseconds of pure zeros, and
// everything that follows stays late by that much. The noise of a live microphone is never at
// exactly zero for that long, so such a gap can be recognised and compensated. This cannot work
// with a source that has true silences, such as a noise gate or a virtual device: while silences are
// common, no gap is trusted.
const SHORTEST_SLIP = 0.005 * sampleRate
const LONGEST_SLIP = 0.06 * sampleRate
const BLOCK = 128 // The browser inserts whole blocks.
const SILENCE = 16 // Fewer zeros in a row are ordinary noise.
const RARE = 0.01
const MEMORY = 5 * sampleRate

class Recorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.reset()
    this.peak = 0
    this.blocks = 0
    this.zeros = 0
    this.silenceShare = 0
    this.heard = false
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

  watchForSlips(input) {
    for (let i = 0; i < input.length; i++) {
      if (input[i] === 0) {
        this.zeros++
        continue
      }
      const { zeros } = this
      this.zeros = 0
      this.silenceShare *= 1 - 1 / MEMORY
      if (zeros >= SILENCE && this.heard) {
        // One sample on either side of the gap may happen to be zero too.
        const inserted = zeros >= SHORTEST_SLIP && zeros <= LONGEST_SLIP && zeros % BLOCK <= 2
        if (inserted && this.silenceShare < RARE) {
          this.port.postMessage({ type: 'slip', frame: currentFrame + i - zeros, frames: zeros })
        } else this.silenceShare = 1 - (1 - this.silenceShare) * Math.exp(-zeros / MEMORY)
      }
      this.heard = true
    }
  }

  process(inputs) {
    const input = inputs[0][0]
    const frames = input ? input.length : 128

    if (input) this.watchForSlips(input)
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
