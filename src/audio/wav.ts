/** Encodes channels as a WAV file: 16-bit (dithered), 24-bit, or 32-bit float (lossless). */
export function encodeWav(channels: Float32Array[], sampleRate: number, depth: 16 | 24 | 32 = 24): ArrayBuffer {
  const count = channels.length
  const frames = channels[0].length
  const bytes = depth / 8
  const dataSize = frames * count * bytes
  if (dataSize > 0xffffffff - 44) throw new Error('This audio is too long for a WAV file.')
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))

  text(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, depth === 32 ? 3 : 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * bytes, true)
  view.setUint16(32, count * bytes, true)
  view.setUint16(34, depth, true)
  text(36, 'data')
  view.setUint32(40, dataSize, true)

  let at = 44
  for (let i = 0; i < frames; i++) {
    for (const channel of channels) {
      if (depth === 32) {
        view.setFloat32(at, channel[i], true)
      } else if (depth === 24) {
        const v = Math.round(clamp(channel[i]) * 0x7fffff)
        view.setInt16(at, v & 0xffff, true)
        view.setInt8(at + 2, v >> 16)
      } else {
        const dither = channel[i] === 0 ? 0 : Math.random() - Math.random()
        view.setInt16(at, Math.max(-32768, Math.min(32767, Math.round(clamp(channel[i]) * 0x7fff + dither))), true)
      }
      at += bytes
    }
  }
  return buffer
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v))
