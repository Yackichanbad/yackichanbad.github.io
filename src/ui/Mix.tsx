import { useLayoutEffect, useRef, useState } from 'react'
import * as edit from '../studio/edit'
import { arrowSteps, drag, Fader, MuteSoloArm, PanSlider } from './controls'
import { clamp, dbToGain, dbToTravel, formatDb, formatPan, gainToDb, MAX_DB } from './format'
import { TrackIcon, trackIcon } from './icons'
import { trackColor, withColor } from './look'
import { useFrame, useSession } from './session'

export function Mix() {
  const { state, appearance, track: current, select } = useSession()
  return (
    <section id="mix" aria-label="Mix">
      {state.project.tracks.map((track) => (
        <div
          key={track.id} className={current?.id === track.id ? 'strip selected' : 'strip'}
          style={withColor(trackColor(appearance, track.color))}
        >
          <button className="track-icon" aria-label={`Select ${track.name}`} onClick={() => select(track.id)}>
            <TrackIcon name={trackIcon(track)} style={appearance.icons} />
          </button>
          <button className="track-name" onClick={() => select(track.id)}>{track.name}</button>
          <PanSlider track={track} />
          <Fader track={track} vertical />
          <span className="value">{formatDb(track.gain)}</span>
          <MuteSoloArm track={track} />
        </div>
      ))}
      <Master />
    </section>
  )
}

function Master() {
  const { studio, state, appearance } = useSession()
  const label = useRef<HTMLElement>(null)
  const peak = useRef(0)
  useFrame(() => {
    if (!state.playing) return
    peak.current = Math.max(studio.level(), peak.current * 0.995)
    if (label.current) label.current.textContent = formatDb(peak.current)
  })
  return (
    <div className="strip master">
      <span className="track-icon"><TrackIcon name="audio" style={appearance.icons} /></span>
      <span className="track-name">Master</span>
      <span className="value" title="Highest recent level">Peak <b ref={label}>−∞</b></span>
      <Fader vertical />
      <span className="value">{formatDb(state.project.masterGain)}</span>
    </div>
  )
}

const FLOOR_DB = -30

/** Tracks placed like musicians in a room: left to right is pan, back to front is volume. */
export function Stage() {
  const { studio, state, appearance, track: current, select } = useSession()
  const room = useRef<HTMLElement>(null)
  const [size, setSize] = useState({ width: 800, height: 500 })
  useLayoutEffect(() => {
    const el = room.current!
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const reach = size.width * 0.4
  const depth = Math.max(80, size.height - 230)
  const toTop = (db: number) => 70 + ((Math.max(FLOOR_DB, db) - FLOOR_DB) / (MAX_DB - FLOOR_DB)) * depth

  const move = (id: string, pan: number, db: number, group?: string) =>
    studio.edit((p) => edit.updateTrack(p, id, {
      pan: Math.abs(pan) < 0.04 ? 0 : clamp(Math.round(pan * 100) / 100, -1, 1),
      gain: dbToGain(clamp(Math.round(db * 2) / 2, FLOOR_DB, MAX_DB)),
    }), group)

  return (
    <section id="stage" aria-label="Stage" ref={room}>
      <svg className="floor" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <ellipse key={n} cx={size.width / 2} cy={size.height - 70} rx={(size.width * 0.56 * n) / 5} ry={((size.height - 110) * n) / 5} />
        ))}
      </svg>
      <span className="axis left">Left</span>
      <span className="axis right">Right</span>
      <span className="axis back">Further back</span>
      <span className="axis front">Closer</span>
      {state.project.tracks.map((track, index) => {
        // Tracks at the same spot stand side by side instead of hiding each other.
        const twins = state.project.tracks.slice(0, index).filter((t) => t.pan === track.pan && t.gain === track.gain).length
        const aside = Math.ceil(twins / 2) * (twins % 2 ? 104 : -104)
        const db = Math.max(FLOOR_DB, gainToDb(track.gain))
        return (
          <button
            key={track.id} title={`${formatDb(track.gain)} dB, ${formatPan(track.pan)}`}
            className={`musician ${current?.id === track.id ? 'selected' : ''} ${track.muted ? 'muted' : ''}`}
            style={{ ...withColor(trackColor(appearance, track.color)), left: size.width / 2 + track.pan * reach + aside, top: toTop(db) }}
            aria-label={`${track.name}: ${formatDb(track.gain)} dB, ${formatPan(track.pan)}. Use the arrow keys to move.`}
            onClick={() => select(track.id)}
            onPointerDown={(e) => {
              if (e.button) return
              select(track.id)
              drag(e, (at) => {
                const dx = at.clientX - e.clientX
                const dy = at.clientY - e.clientY
                if (Math.hypot(dx, dy) < 3) return
                move(track.id, track.pan + dx / reach, db + (dy / depth) * (MAX_DB - FLOOR_DB), 'stage')
              }, () => studio.endGesture())
            }}
            onKeyDown={(e) => {
              const step = arrowSteps(e)
              if (step) move(track.id, track.pan + step.x * 0.05, db - step.y)
            }}
          >
            <Pulse trackId={track.id} />
            {track.name}
          </button>
        )
      })}
    </section>
  )
}

function Pulse({ trackId }: { trackId: string }) {
  const { studio } = useSession()
  const halo = useRef<HTMLElement>(null)
  const shown = useRef(0)
  useFrame(() => {
    shown.current = Math.max(dbToTravel(gainToDb(studio.level(trackId))), shown.current * 0.88)
    if (halo.current) halo.current.style.transform = `scale(${1 + shown.current * 0.7})`
  })
  return <i ref={halo} />
}
