import { useEffect, useRef, useState, type PointerEvent } from 'react'
import * as edit from '../studio/edit'
import type { Effects, Track, Tune } from '../studio/model'
import { SCALES, type Scale } from '../studio/tune'
import { arrowSteps, drag, Knob, PanSlider, Switch } from './controls'
import { clamp, formatPan } from './format'
import { Icon, TrackIcon, trackIcon } from './icons'
import { trackColor, withColor } from './look'
import {
  compressor, compressorAmount, deEsser, deEsserAmount, ECHO_BEATS, echoAmount, echoMix, gate, gateAmount, KEYS, matchStyle, STYLES, TUNE_STYLES,
} from './presets'
import { useSession } from './session'
import { prepare } from './waveform'

/** The bottom panel: everything about the selected track. */
export function Channel() {
  const { studio, state, track, appearance, clipIds, takesId, showTakes, removeTrack, splitClips, duplicateClips, removeClips } = useSession()
  const [adjusting, setAdjusting] = useState(false)
  if (!track) return null
  const { effects } = track
  const set = (change: Partial<Effects>, group?: string) =>
    studio.edit((p) => edit.updateTrack(p, track.id, { effects: { ...effects, ...change } }), group)
  const end = () => studio.endGesture()
  const style = matchStyle(effects)
  const { delay } = effects
  const beat = 60 / state.project.tempo
  const echoTime = ECHO_BEATS.find(([, beats]) => Math.abs(beats * beat - delay.seconds) < 0.001)?.[1] ?? ''
  const knobs: [label: string, value: number, change: (v: number) => Partial<Effects>][] = [
    ['Clean up', gateAmount(effects.gate), (v) => ({ gate: gate(v) })],
    ['Soften S', deEsserAmount(effects.deEsser), (v) => ({ deEsser: deEsser(v) })],
    ['Compressor', compressorAmount(effects.compressor), (v) => ({ compressor: compressor(v) })],
    ['Reverb', Math.round(effects.reverb * 100), (v) => ({ reverb: v / 100 })],
  ]
  const index = state.project.tracks.findIndex((t) => t.id === track.id)
  const reorder = (to: number) => studio.edit((p) => edit.reorderTrack(p, track.id, to))

  return (
    <section id="channel" aria-label="Selected track" className={adjusting ? 'open' : ''} style={withColor(trackColor(appearance, track.color))}>
      <div className="channel-row">
        <h2><TrackIcon name={trackIcon(track)} style={appearance.icons} /><span className="track-name">{track.name}</span></h2>
        {clipIds.length ? (
          <div className="buttons">
            <button className="button small" onClick={splitClips} title="Split at the playhead (T)">Split</button>
            <button className="button small" onClick={duplicateClips} title="Duplicate (⌘D)">Duplicate</button>
            <button className="button small" onClick={removeClips} title="Delete (⌫)">Delete</button>
          </div>
        ) : (
          <div className="styles" role="group" aria-label="Voice style">
            {STYLES.map((s) => (
              <button key={s.name} title={s.hint} aria-pressed={style === s.name} onClick={() => set(s.effects)}>{s.name}</button>
            ))}
          </div>
        )}
        {track.takes.length > 1 && (
          <button className="button small takes-button" aria-expanded={takesId === track.id} onClick={() => showTakes(takesId === track.id ? null : track.id)}>
            {takesId === track.id ? 'Hide takes' : `${track.takes.length} takes`}
          </button>
        )}
        <button className="button small adjust" aria-expanded={adjusting} onClick={() => setAdjusting(!adjusting)}>
          {adjusting ? 'Close' : 'Adjust'}
        </button>
      </div>

      {adjusting && (
        <div className="panels">
          <div className="panel equalizer">
            <h3>EQ<Switch label="EQ" on={effects.eq.on} onChange={(on) => set({ eq: { ...effects.eq, on } })} /></h3>
            <Equalizer track={track} onChange={(eq, group) => set({ eq: { ...effects.eq, ...eq, on: true } }, group)} onEnd={end} />
          </div>
          <TunePanel track={track} />
          {knobs.map(([label, value, change]) => (
            <div className="panel effect" key={label}>
              <h3>{label}</h3>
              <Knob label={`${label} amount`} value={value} onEnd={end} onChange={(v, group) => set(change(v), group)} />
            </div>
          ))}
          <div className="panel effect">
            <h3>Echo</h3>
            <Knob
              label="Echo amount" value={echoAmount(delay)} onEnd={end}
              onChange={(v, group) => set({ delay: { ...delay, ...echoMix(v) } }, group)}
            />
            <select
              aria-label="Echo time" value={echoTime} disabled={!delay.on}
              onChange={(e) => set({ delay: { ...delay, seconds: +e.target.value * beat } })}
            >
              {echoTime === '' && <option value="">Free</option>}
              {ECHO_BEATS.map(([label, beats]) => <option key={beats} value={beats}>{label}</option>)}
            </select>
          </div>
          <div className="panel output">
            <h3>Pan</h3>
            <PanSlider track={track} />
            <span className="quiet">{formatPan(track.pan)}</span>
            <div className="buttons">
              <button className="button small" disabled={index === 0} aria-label="Move track up" title="Move track up" onClick={() => reorder(index - 1)}><Icon name="up" /></button>
              <button className="button small" disabled={index === state.project.tracks.length - 1} aria-label="Move track down" title="Move track down" onClick={() => reorder(index + 1)}><Icon name="down" /></button>
              <button className="button small" disabled={state.recordingTrackId === track.id} onClick={() => removeTrack(track.id)}>Delete track</button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function TunePanel({ track }: { track: Track }) {
  const { studio, state } = useSession()
  const { tune } = track
  const set = (change: Partial<Tune>) => studio.edit((p) => edit.updateTrack(p, track.id, { tune: { ...tune, ...change } }))
  const style = TUNE_STYLES.findIndex((s) => s.amount === tune.amount && s.speedMs === tune.speedMs)
  const toggle = (on: boolean) => {
    // The song has one key: start from the one already chosen for another voice.
    const other = state.project.tracks.find((t) => t.id !== track.id && t.tune.on)?.tune
    set(on ? { on, ...(other && { key: other.key, scale: other.scale }), ...(style < 0 && { amount: 1, speedMs: 60 }) } : { on })
  }
  return (
    <div className="panel tune">
      <h3>Tune<Switch label="Tune" on={tune.on} onChange={toggle} /></h3>
      <select aria-label="Key" value={tune.key} disabled={!tune.on} onChange={(e) => set({ key: +e.target.value })}>
        {KEYS.map((name, i) => <option key={name} value={i}>{name}</option>)}
      </select>
      <select aria-label="Scale" value={tune.scale} disabled={!tune.on} onChange={(e) => set({ scale: e.target.value as Scale })}>
        {Object.keys(SCALES).map((name) => <option key={name} value={name}>{name[0].toUpperCase() + name.slice(1)}</option>)}
      </select>
      <select aria-label="Tuning style" value={style} disabled={!tune.on} onChange={(e) => { const { amount, speedMs } = TUNE_STYLES[+e.target.value]; set({ amount, speedMs }) }}>
        {style < 0 && <option value={-1}>Custom</option>}
        {TUNE_STYLES.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
      </select>
      <span className="quiet" role="status">{tune.on && state.tuning ? 'Preparing…' : ''}</span>
    </div>
  )
}

const LOW_HZ = 120 // Same corner frequencies as the engine's filters.
const HIGH_HZ = 7000
const RANGE_DB = 20
const hzToX = (hz: number) => Math.log(clamp(hz, 20, 20000) / 20) / Math.log(1000)
const xToHz = (x: number) => 20 * 1000 ** clamp(x, 0, 1)

/** Real filters, never heard, used to draw the exact curve of the engine. */
let filters: BiquadFilterNode[] | undefined
function response(eq: Effects['eq'], points: number): Float32Array {
  if (!filters) {
    const ctx = new OfflineAudioContext(1, 1, 48000)
    filters = (['highpass', 'lowshelf', 'peaking', 'highshelf'] as const).map((type) => {
      const filter = ctx.createBiquadFilter()
      filter.type = type
      return filter
    })
  }
  const [cut, low, mid, high] = filters
  cut.frequency.value = eq.lowCutHz
  low.frequency.value = LOW_HZ
  low.gain.value = eq.lowDb
  mid.frequency.value = eq.midHz
  mid.gain.value = eq.midDb
  high.frequency.value = HIGH_HZ
  high.gain.value = eq.highDb
  const hz = Float32Array.from({ length: points }, (_, i) => xToHz(i / (points - 1)))
  const total = new Float32Array(points)
  const magnitude = new Float32Array(points)
  const phase = new Float32Array(points)
  for (const filter of filters) {
    filter.getFrequencyResponse(hz, magnitude, phase)
    magnitude.forEach((m, i) => (total[i] += 20 * Math.log10(Math.max(1e-6, m))))
  }
  return total
}

type Band = { label: string; x: number; db: number; move: (hz: number, db: number) => Partial<Effects['eq']> }

function Equalizer({ track, onChange, onEnd }: {
  track: Track
  onChange: (eq: Partial<Effects['eq']>, group?: string) => void
  onEnd: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { appearance } = useSession()
  const { eq } = track.effects
  const color = trackColor(appearance, track.color)

  useEffect(() => {
    const el = canvas.current!
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = el.parentElement!
      if (!width) return
      const g = prepare(el, width, height)
      const y = (db: number) => height / 2 - (db / RANGE_DB) * (height / 2 - 6)
      g.strokeStyle = getComputedStyle(el).getPropertyValue('--line')
      g.beginPath()
      for (const hz of [100, 1000, 10000]) {
        g.moveTo(hzToX(hz) * width, 0)
        g.lineTo(hzToX(hz) * width, height)
      }
      g.moveTo(0, y(0))
      g.lineTo(width, y(0))
      g.stroke()
      const curve = eq.on ? response(eq, 160) : new Float32Array(160)
      g.beginPath()
      curve.forEach((db, i) => g.lineTo((i / 159) * width, y(clamp(db, -40, 40))))
      g.strokeStyle = color
      g.lineWidth = 2
      g.globalAlpha = eq.on ? 1 : 0.4
      g.stroke()
      g.lineTo(width, y(0))
      g.lineTo(0, y(0))
      g.fillStyle = color
      g.globalAlpha = 0.14
      g.fill()
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(el.parentElement!)
    return () => observer.disconnect()
  }, [eq, color, appearance])

  const gain = (db: number) => clamp(Math.round(db * 2) / 2, -RANGE_DB, RANGE_DB)
  const bands: Band[] = [
    { label: 'Low cut', x: hzToX(eq.lowCutHz), db: 0, move: (hz) => ({ lowCutHz: hz <= 22 ? 0 : Math.round(Math.min(hz, 1000)) }) },
    { label: 'Low', x: hzToX(LOW_HZ), db: eq.lowDb, move: (_, db) => ({ lowDb: gain(db) }) },
    { label: 'Mid', x: hzToX(eq.midHz), db: eq.midDb, move: (hz, db) => ({ midHz: Math.round(clamp(hz, 100, 10000)), midDb: gain(db) }) },
    { label: 'High', x: hzToX(HIGH_HZ), db: eq.highDb, move: (_, db) => ({ highDb: gain(db) }) },
  ]

  function follow(e: PointerEvent, band: Band) {
    if (e.button) return
    const box = canvas.current!.parentElement!.getBoundingClientRect()
    drag(e, (at) => {
      const db = ((box.top + box.height / 2 - at.clientY) / (box.height / 2 - 6)) * RANGE_DB
      onChange(band.move(xToHz((at.clientX - box.left) / box.width), db), 'eq')
    }, onEnd)
  }

  return (
    <div className="curve">
      <canvas ref={canvas} />
      {bands.map((band) => (
        <button
          key={band.label} aria-label={`EQ ${band.label.toLowerCase()} band`}
          title={band.label} className={band.label === 'Low cut' ? 'cut' : ''}
          style={{ left: `${clamp(band.x, 0.03, 0.97) * 100}%`, top: `calc(50% - (50% - 6px) * ${band.db / RANGE_DB})` }}
          onPointerDown={(e) => follow(e, band)}
          onKeyDown={(e) => {
            const step = arrowSteps(e)
            if (step) onChange(band.move(xToHz(band.x + step.x * 0.01), band.db + step.y))
          }}
        />
      ))}
    </div>
  )
}
