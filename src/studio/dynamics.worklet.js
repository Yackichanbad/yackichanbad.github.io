// Compressor and limiter. The browser's own compressor delays the signal by about 6 ms, which
// would put a compressed track out of time with the others: this one adds no delay.
class Dynamics extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const p = (name, defaultValue, minValue, maxValue) => ({ name, defaultValue, minValue, maxValue, automationRate: 'k-rate' })
    return [
      p('on', 0, 0, 1),
      p('threshold', -18, -60, 0),
      p('ratio', 3, 1, 1000),
      p('knee', 6, 0, 24),
      p('attack', 0.01, 0, 1),
      p('release', 0.15, 0.001, 5),
      p('makeup', 0, 0, 24),
    ]
  }

  constructor() {
    super()
    this.envelope = 0
  }

  process([input], [output], params) {
    if (!input.length) return true
    const [left, right = left] = input
    if (params.on[0] < 0.5) {
      output[0].set(left)
      output[1].set(right)
      return true
    }
    const threshold = params.threshold[0]
    const slope = 1 - 1 / params.ratio[0]
    const knee = params.knee[0]
    const attack = params.attack[0] > 0 ? Math.exp(-1 / (params.attack[0] * sampleRate)) : 0
    const release = Math.exp(-1 / (params.release[0] * sampleRate))
    const makeup = params.makeup[0]

    for (let i = 0; i < left.length; i++) {
      const peak = Math.max(Math.abs(left[i]), Math.abs(right[i]))
      const k = peak > this.envelope ? attack : release
      this.envelope = peak + k * (this.envelope - peak)
      const over = 20 * Math.log10(this.envelope + 1e-9) - threshold
      let reduction = 0
      if (2 * over >= knee) reduction = slope * over
      else if (2 * over > -knee) reduction = (slope * (over + knee / 2) ** 2) / (2 * knee)
      const gain = 10 ** ((makeup - reduction) / 20)
      output[0][i] = left[i] * gain
      output[1][i] = right[i] * gain
    }
    return true
  }
}

registerProcessor('melo-dynamics', Dynamics)
