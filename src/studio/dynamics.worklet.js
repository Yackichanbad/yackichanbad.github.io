// Noise gate, de-esser, compressor, saturation and limiter. The browser's own compressor delays the signal by about 6 ms, which
// would put a compressed track out of time with the others: these add no delay.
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
      p('gateOn', 0, 0, 1),
      p('gateThreshold', -50, -90, 0),
      p('gateRelease', 0.15, 0.001, 5),
      p('deEss', 0, 0, 1),
      p('drive', 0, 0, 1),
    ]
  }

  constructor() {
    super()
    this.envelope = 0
    this.gateLevel = 0
    this.gateGain = 1
    this.gateHold = 0
    this.previous = [0, 0]
    this.sibilance = 0
    this.body = 0
    // High-pass at 5.5 kHz, one state per channel.
    const w = (2 * Math.PI * 5500) / sampleRate
    const alpha = Math.sin(w) / Math.SQRT2
    const cos = Math.cos(w)
    this.hp = [(1 + cos) / 2 / (1 + alpha), (-2 * cos) / (1 + alpha), (1 - alpha) / (1 + alpha)]
    this.shelfG = Math.tan(w / 2)
    this.shelfState = [new Float64Array(2), new Float64Array(2)]
    this.hpState = [new Float64Array(4), new Float64Array(4)]
  }

  highPass(channel, x) {
    const [b, a1, a2] = this.hp
    const s = this.hpState[channel]
    const y = b * (x - 2 * s[0] + s[1]) - a1 * s[2] - a2 * s[3]
    s[1] = s[0]
    s[0] = x
    s[3] = s[2]
    s[2] = y
    return y
  }

  // High shelf at 5.5 kHz whose gain can change on every sample (state-variable filter).
  shelf(channel, x, gain) {
    const s = this.shelfState[channel]
    const a = Math.sqrt(gain)
    const g = this.shelfG * Math.sqrt(a)
    const k = Math.SQRT2
    const v3 = x - s[1]
    const band = (s[0] + g * v3) / (1 + g * (g + k))
    const low = s[1] + g * band
    s[0] = 2 * band - s[0]
    s[1] = 2 * low - s[1]
    return gain * x + k * (1 - a) * a * band + (1 - gain) * low
  }

  gate(left, right, params) {
    const open = 10 ** (params.gateThreshold[0] / 20)
    const close = open * 0.5 // 6 dB lower, so that the gate does not flutter around the threshold.
    const fall = Math.exp(-1 / (0.02 * sampleRate))
    const attack = Math.exp(-1 / (0.0005 * sampleRate))
    const release = Math.exp(-1 / (params.gateRelease[0] * sampleRate))
    for (let i = 0; i < left.length; i++) {
      this.gateLevel = Math.max(Math.abs(left[i]), Math.abs(right[i]), this.gateLevel * fall)
      if (this.gateLevel > open) this.gateHold = 0.05 * sampleRate
      else if (this.gateLevel < close) this.gateHold--
      const target = this.gateHold > 0 ? 1 : 0
      this.gateGain = target + (target ? attack : release) * (this.gateGain - target)
      left[i] *= this.gateGain
      right[i] *= this.gateGain
    }
  }

  // Soft clipping, slightly uneven like a tube. Averaging the curve between two samples keeps most of
  // the harsh, false harmonics of digital distortion away, for a delay of half a sample.
  saturate(samples, channel, drive) {
    const push = 1 + 11 * drive * drive
    const bias = 0.15 * drive
    const rest = Math.tanh(bias)
    // Same loudness for a voice around -12 dB, whatever the drive.
    const level = 0.25 / (Math.tanh(0.25 * push + bias) - rest)
    // log(cosh(x)), the integral of tanh, without overflow.
    const integral = (x) => Math.abs(x) + Math.log1p(Math.exp(-2 * Math.abs(x))) - Math.LN2
    let last = this.previous[channel]
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i] * push + bias
      const curve = Math.abs(x - last) > 1e-4 ? (integral(x) - integral(last)) / (x - last) : Math.tanh((x + last) / 2)
      last = x
      samples[i] = (curve - rest) * level
    }
    this.previous[channel] = last
  }

  // Lowers only the high band, and only while it dominates the voice.
  deEss(left, right, amount) {
    const attack = Math.exp(-1 / (0.001 * sampleRate))
    const release = Math.exp(-1 / (0.06 * sampleRate))
    const limit = 0.7 - 0.5 * amount
    const floor = 1 - 0.85 * amount
    for (let i = 0; i < left.length; i++) {
      const hl = this.highPass(0, left[i])
      const hr = this.highPass(1, right[i])
      const high = Math.max(Math.abs(hl), Math.abs(hr))
      const full = Math.max(Math.abs(left[i]), Math.abs(right[i]))
      this.sibilance = high + (high > this.sibilance ? attack : release) * (this.sibilance - high)
      this.body = full + (full > this.body ? attack : release) * (this.body - full)
      const share = this.sibilance / (this.body + 1e-6)
      const keep = share > limit ? Math.max(floor, limit / share) : 1
      left[i] = this.shelf(0, left[i], keep)
      right[i] = this.shelf(1, right[i], keep)
    }
  }

  process([input], [output], params) {
    if (!input.length) return true
    const [left, right] = output
    left.set(input[0])
    right.set(input[1] ?? input[0])
    if (params.gateOn[0] > 0.5) this.gate(left, right, params)
    if (params.deEss[0] > 0) this.deEss(left, right, params.deEss[0])
    if (params.on[0] > 0.5) this.compress(left, right, params)
    if (params.drive[0] > 0) {
      this.saturate(left, 0, params.drive[0])
      this.saturate(right, 1, params.drive[0])
    }
    return true
  }

  compress(left, right, params) {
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
      left[i] *= gain
      right[i] *= gain
    }
  }
}

registerProcessor('melo-dynamics', Dynamics)
