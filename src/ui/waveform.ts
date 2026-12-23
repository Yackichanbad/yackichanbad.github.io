import type { Peaks } from '../studio/peaks'

/** Sizes a canvas for the screen and returns a context measured in CSS pixels. */
export function prepare(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  const ratio = Math.min(devicePixelRatio || 1, 2)
  canvas.width = Math.max(1, Math.round(width * ratio))
  canvas.height = Math.max(1, Math.round(height * ratio))
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`
  const g = canvas.getContext('2d')!
  g.scale(ratio, ratio)
  return g
}

/** Draws the pairs from index `from` to `to` across the whole canvas. */
export function drawWaveform(
  canvas: HTMLCanvasElement, width: number, height: number,
  data: Peaks['data'] | readonly number[], from: number, to: number, color: string,
) {
  const g = prepare(canvas, width, height)
  const middle = height / 2
  const pairs = data.length / 2
  g.fillStyle = color
  for (let x = 0; x < width; x++) {
    const start = Math.floor(from + ((to - from) * x) / width)
    const end = Math.max(start + 1, Math.floor(from + ((to - from) * (x + 1)) / width))
    let peak = 0
    for (let i = Math.max(0, start); i < end && i < pairs; i++) peak = Math.max(peak, -data[2 * i], data[2 * i + 1])
    // Quiet passages stay visible.
    const half = Math.max(0.6, Math.min(1, peak) ** 0.8 * middle)
    g.fillRect(x, middle - half, 1, 2 * half)
  }
}
