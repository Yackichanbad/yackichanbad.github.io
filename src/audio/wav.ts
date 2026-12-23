/** Encodes channels as a 24-bit PCM WAV file. */
export function encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const count = channels.length
  const frames = channels[0].length
  const dataSize = frames * count * 3
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))

  text(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * 3, true)
  view.setUint16(32, count * 3, true)
  view.setUint16(34, 24, true)
  text(36, 'data')
  view.setUint32(40, dataSize, true)

  let at = 44
  for (let i = 0; i < frames; i++) {
    for (const channel of channels) {
      const v = Math.round(Math.max(-1, Math.min(1, channel[i])) * 0x7fffff)
      view.setInt16(at, v & 0xffff, true)
      view.setInt8(at + 2, v >> 16)
      at += 3
    }
  }
  return buffer
}
