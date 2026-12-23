/** Conversions between what the engine stores (seconds, linear gain) and what people read. */
export const MIN_DB = -48
export const MAX_DB = 6

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export const gainToDb = (gain: number) => (gain > 0 ? 20 * Math.log10(gain) : -Infinity)
/** The bottom of a fader is silence, not -48 dB. */
export const dbToGain = (db: number) => (db <= MIN_DB ? 0 : 10 ** (db / 20))

/** Fader travel, 0 to 1: most of it is spent on the levels used while mixing. */
export const dbToTravel = (db: number) => ((clamp(db, MIN_DB, MAX_DB) - MIN_DB) / (MAX_DB - MIN_DB)) ** 1.6
export const travelToDb = (x: number) => clamp(x, 0, 1) ** (1 / 1.6) * (MAX_DB - MIN_DB) + MIN_DB

export function formatDb(gain: number): string {
  const db = gainToDb(gain)
  if (db <= MIN_DB) return '−∞'
  const text = Math.abs(db).toFixed(1)
  return text === '0.0' ? '0.0' : `${db > 0 ? '+' : '−'}${text}`
}

export function formatPan(pan: number): string {
  const amount = Math.round(Math.abs(pan) * 100)
  return amount === 0 ? 'Center' : `${amount} % ${pan < 0 ? 'left' : 'right'}`
}

export function formatTime(seconds: number): string {
  const tenths = Math.floor(seconds * 10 + 1e-6)
  const minutes = Math.floor(tenths / 600)
  return `${minutes}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`
}

/** Musical position, counted from 1.1. */
export function formatBar(seconds: number, tempo: number, beatsPerBar: number): string {
  const beat = Math.floor((seconds * tempo) / 60 + 1e-6)
  return `${Math.floor(beat / beatsPerBar) + 1}.${(beat % beatsPerBar) + 1}`
}

export function formatDate(time: number): string {
  return new Date(time).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })
}
