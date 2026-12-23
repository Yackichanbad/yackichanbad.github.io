/** Original drum and bass loop, synthesised so the project ships no third-party samples. */
export function makeBacking(ctx: BaseAudioContext, bpm = 100, bars = 8): AudioBuffer {
  const sr = ctx.sampleRate
  const beat = 60 / bpm
  const buffer = ctx.createBuffer(1, Math.round(bars * 4 * beat * sr), sr)
  const out = buffer.getChannelData(0)

  const add = (at: number, duration: number, voice: (t: number) => number) => {
    const start = Math.round(at * sr)
    const n = Math.min(Math.round(duration * sr), out.length - start)
    for (let i = 0; i < n; i++) out[start + i] += voice(i / sr)
  }
  const noise = () => Math.random() * 2 - 1
  const bass = [55, 55, 43.65, 49]

  for (let bar = 0; bar < bars; bar++) {
    for (let b = 0; b < 4; b++) {
      const at = (bar * 4 + b) * beat
      if (b % 2 === 0) {
        add(at, 0.25, (t) => 0.7 * Math.exp(-t * 14) * Math.sin(2 * Math.PI * (50 * t + 5 * (1 - Math.exp(-t * 30)))))
      } else {
        add(at, 0.18, (t) => 0.3 * Math.exp(-t * 22) * (noise() + Math.sin(2 * Math.PI * 190 * t)))
      }
      for (const half of [0, 0.5]) add(at + half * beat, 0.05, (t) => 0.12 * Math.exp(-t * 90) * noise())
      const f = bass[bar % 4]
      add(at, beat * 0.9, (t) => {
        const envelope = Math.min(1, t * 200) * Math.exp(-t * 3)
        return 0.22 * envelope * (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t))
      })
    }
  }
  return buffer
}
