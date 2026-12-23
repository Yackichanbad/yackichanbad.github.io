import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Track } from '../studio/model'
import * as edit from '../studio/edit'
import { clamp, dbToGain, dbToTravel, formatDb, formatPan, gainToDb, MAX_DB, MIN_DB, travelToDb } from './format'
import { Icon, type IconName } from './icons'
import { useFrame, useSession } from './session'

/** Follows a pointer from press to release, wherever it goes. */
export function drag(
  event: PointerEvent,
  onMove: (e: globalThis.PointerEvent) => void,
  onEnd: (cancelled: boolean) => void = () => {},
) {
  const finish = (e: globalThis.PointerEvent) => {
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', finish)
    removeEventListener('pointercancel', finish)
    onEnd(e.type === 'pointercancel')
  }
  const move = (e: globalThis.PointerEvent) => {
    if (e.pointerId === event.pointerId) onMove(e)
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', finish)
  addEventListener('pointercancel', finish)
}

/** Arrow keys on a custom control. Shift takes bigger steps. */
export function arrowSteps(event: KeyboardEvent): { x: number; y: number } | null {
  const steps: Record<string, [number, number]> = {
    ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
  }
  const step = steps[event.key]
  if (!step) return null
  event.preventDefault()
  event.stopPropagation()
  const size = event.shiftKey ? 5 : 1
  return { x: step[0] * size, y: step[1] * size }
}

export function IconButton(props: {
  icon: IconName
  label: string
  shortcut?: string
  pressed?: boolean
  disabled?: boolean
  className?: string
  onClick: () => void
}) {
  return (
    <button
      className={`icon-button ${props.className ?? ''}`}
      aria-label={props.label}
      aria-pressed={props.pressed}
      title={props.shortcut ? `${props.label} (${props.shortcut})` : props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
    </button>
  )
}

/** Smooths a level so that a meter falls gently instead of flickering. */
function useMeter(read: () => number, show: (travel: number) => void) {
  const shown = useRef(0)
  useFrame(() => {
    const travel = dbToTravel(gainToDb(read()))
    const next = Math.max(travel, shown.current * 0.88 - 0.001, 0)
    if (next === 0 && shown.current === 0) return
    shown.current = next
    show(next)
  })
}

/** Volume and level share one bar: what you set and what you hear are read together. */
export function Fader({ track, vertical }: { track?: Track; vertical?: boolean }) {
  const { studio, state } = useSession()
  const bar = useRef<HTMLElement>(null)
  const gain = track ? track.gain : state.project.masterGain
  const name = track ? track.name : 'Master'
  useMeter(
    () => studio.level(track?.id),
    (level) => {
      if (bar.current) bar.current.style.transform = vertical ? `scaleY(${level})` : `scaleX(${level})`
    },
  )

  const set = (db: number, group?: string) => {
    const rounded = Math.abs(db) < 0.6 ? 0 : Math.round(db * 2) / 2
    const next = dbToGain(clamp(rounded, MIN_DB, MAX_DB))
    studio.edit((p) => (track ? edit.updateTrack(p, track.id, { gain: next }) : { ...p, masterGain: next }), group)
  }
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return
    e.stopPropagation()
    const box = e.currentTarget.getBoundingClientRect()
    const follow = (at: { clientX: number; clientY: number }) =>
      set(travelToDb(vertical ? (box.bottom - at.clientY) / box.height : (at.clientX - box.left) / box.width), 'gain')
    follow(e)
    drag(e, follow, () => studio.endGesture())
  }

  const travel = `${dbToTravel(gainToDb(gain)) * 100}%`
  return (
    <div
      className={vertical ? 'fader vertical' : 'fader'}
      role="slider"
      tabIndex={0}
      aria-label={`${name} volume`}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={MIN_DB}
      aria-valuemax={MAX_DB}
      aria-valuenow={Math.max(MIN_DB, Math.round(gainToDb(gain) * 10) / 10)}
      aria-valuetext={`${formatDb(gain)} dB`}
      title={`${formatDb(gain)} dB. Double-click to reset.`}
      onPointerDown={onPointerDown}
      onDoubleClick={() => set(0)}
      onKeyDown={(e) => {
        const step = arrowSteps(e)
        if (step) set(Math.max(MIN_DB, gainToDb(gain)) + step.x + step.y)
      }}
    >
      <i ref={bar} />
      <b style={vertical ? { bottom: travel } : { left: travel }} />
    </div>
  )
}

export function PanSlider({ track }: { track: Track }) {
  const { studio } = useSession()
  const set = (pan: number, group?: string) => {
    const next = Math.abs(pan) < 0.05 ? 0 : clamp(Math.round(pan * 100) / 100, -1, 1)
    studio.edit((p) => edit.updateTrack(p, track.id, { pan: next }), group)
  }
  return (
    <div
      className="fader pan"
      role="slider"
      tabIndex={0}
      aria-label={`${track.name} pan`}
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(track.pan * 100)}
      aria-valuetext={formatPan(track.pan)}
      title={`${formatPan(track.pan)}. Double-click to center.`}
      onPointerDown={(e) => {
        if (e.button) return
        const box = e.currentTarget.getBoundingClientRect()
        const follow = (at: { clientX: number }) => set(((at.clientX - box.left) / box.width) * 2 - 1, 'pan')
        follow(e)
        drag(e, follow, () => studio.endGesture())
      }}
      onDoubleClick={() => set(0)}
      onKeyDown={(e) => {
        const step = arrowSteps(e)
        if (step) set(track.pan + (step.x + step.y) * 0.05)
      }}
    >
      <b style={{ left: `${(track.pan + 1) * 50}%` }} />
    </div>
  )
}

const arc = (from: number, to: number) => {
  const point = (t: number) => {
    const angle = ((135 + 270 * t) * Math.PI) / 180
    return `${(50 + 40 * Math.cos(angle)).toFixed(2)} ${(50 + 40 * Math.sin(angle)).toFixed(2)}`
  }
  return `M${point(from)}A40 40 0 ${(to - from) * 270 > 180 ? 1 : 0} 1 ${point(to)}`
}

/** A 0 to 100 knob, turned by dragging up or down. */
export function Knob(props: {
  label: string
  value: number
  onChange: (value: number, group?: string) => void
  onEnd: () => void
}) {
  const { label, value, onChange, onEnd } = props
  const set = (v: number, group?: string) => onChange(Math.round(clamp(v, 0, 100)), group)
  const angle = ((135 + 2.7 * value) * Math.PI) / 180
  return (
    <div
      className="knob"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      title="Drag up or down"
      onPointerDown={(e) => {
        if (e.button) return
        const from = e.clientY
        drag(e, (at) => set(value + (from - at.clientY) * 0.6, label), onEnd)
      }}
      onKeyDown={(e) => {
        const step = arrowSteps(e)
        if (step) set(value + step.x + step.y)
      }}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path className="knob-track" d={arc(0, 1)} />
        {value > 0 && <path className="knob-value" d={arc(0, value / 100)} />}
        <circle className="knob-cap" cx="50" cy="50" r="27" />
        <line
          className="knob-hand"
          x1={50 + 12 * Math.cos(angle)} y1={50 + 12 * Math.sin(angle)}
          x2={50 + 21 * Math.cos(angle)} y2={50 + 21 * Math.sin(angle)}
        />
      </svg>
      <output>{value} %</output>
    </div>
  )
}

export function Switch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return <button className="switch" disabled={disabled} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />
}

export function MuteSoloArm({ track }: { track: Track }) {
  const { studio, armedId, arm, state } = useSession()
  const set = (change: Partial<Track>) => studio.edit((p) => edit.updateTrack(p, track.id, change))
  return (
    <div className="mute-solo">
      <button
        className="mute" aria-pressed={track.muted} aria-label={`Mute ${track.name}`} title="Mute"
        onClick={() => set({ muted: !track.muted })}
      >
        M
      </button>
      <button
        className="solo" aria-pressed={track.solo} aria-label={`Solo ${track.name}`} title="Solo"
        onClick={() => set({ solo: !track.solo })}
      >
        S
      </button>
      <button
        className="arm" aria-pressed={armedId === track.id} aria-label={`Record on ${track.name}`} title="Record on this track"
        disabled={state.recordingTrackId !== null} onClick={() => arm(track.id)}
      >
        R
      </button>
    </div>
  )
}

export function Segments<T extends string>(props: {
  label: string
  value: T
  options: [T, string][]
  onChange: (value: T) => void
}) {
  return (
    <div className="segments" role="group" aria-label={props.label}>
      {props.options.map(([value, label]) => (
        <button key={value} aria-pressed={props.value === value} onClick={() => props.onChange(value)}>{label}</button>
      ))}
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}
