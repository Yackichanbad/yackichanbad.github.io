import { memo, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import * as edit from '../studio/edit'
import { clipEnd, projectDuration, snapTime, type Clip, type Track } from '../studio/model'
import { arrowSteps, drag, Fader, IconButton, MuteSoloArm } from './controls'
import { clamp } from './format'
import { TrackIcon, trackIcon } from './icons'
import { trackColor, withColor } from './look'
import { useFrame, useSession } from './session'
import { drawWaveform, prepare } from './waveform'

const MAX_SCALE = 240 // pixels per second
const WAVE_HEIGHT = 30
const MARGIN = 600 // pixels drawn on each side of the visible part

/** The part of the timeline worth drawing, in pixels. Long songs would not fit in one canvas. */
interface Window {
  from: number
  to: number
}

export function Arrange() {
  const session = useSession()
  const { studio, state, appearance, select, addTrack } = session
  const { project, recordingTrackId } = state
  const scroller = useRef<HTMLElement>(null)
  const playhead = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(0)
  const [lane, setLane] = useState({ width: 800, header: 236 })
  const [scroll, setScroll] = useState(0)
  const [recordedTo, setRecordedTo] = useState(0)

  const bar = (60 / project.tempo) * project.beatsPerBar
  const seconds = Math.max(32 * bar, projectDuration(project) * 1.02 + bar, recordedTo + 8 * bar)
  const fit = lane.width / seconds
  const scale = fit * Math.max(1, MAX_SCALE / fit) ** (zoom / 100)
  const width = seconds * scale
  const visible: Window = { from: Math.max(0, scroll - MARGIN), to: scroll + lane.width + MARGIN }

  // Snap to beats when they are far enough apart on screen, otherwise to bars.
  const snap = (time: number, free: boolean) =>
    free ? Math.max(0, time) : snapTime(project, time, (scale * bar) / project.beatsPerBar >= 14 ? 1 : 1 / project.beatsPerBar)

  useLayoutEffect(() => {
    const el = scroller.current!
    const measure = () => {
      const header = parseFloat(getComputedStyle(el).getPropertyValue('--header'))
      setLane({ width: Math.max(100, el.clientWidth - header), header })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Keep the same moment under the pointer while zooming.
  const anchor = useRef<{ time: number; x: number } | null>(null)
  useLayoutEffect(() => {
    if (anchor.current) scroller.current!.scrollLeft = anchor.current.time * scale - anchor.current.x
    anchor.current = null
  }, [scale])
  const zoomAround = (next: number, x: number) => {
    anchor.current = { time: (scroller.current!.scrollLeft + x) / scale, x }
    setZoom(clamp(next, 0, 100))
  }
  const zoomRef = useRef(zoomAround)
  zoomRef.current = zoomAround
  const zoomValue = useRef(zoom)
  zoomValue.current = zoom
  useEffect(() => {
    // Pinching on a trackpad arrives as a wheel event with the Control key.
    const el = scroller.current!
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const x = e.clientX - el.getBoundingClientRect().left - lane.header
      zoomRef.current(zoomValue.current - e.deltaY * 0.25, Math.max(0, x))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [lane.header])

  useFrame(() => {
    const el = scroller.current
    if (!el || !playhead.current) return
    const { position } = studio
    const x = position * scale
    playhead.current.style.transform = `translateX(${lane.header + x}px)`
    playhead.current.classList.toggle('hidden', x < el.scrollLeft - 1)
    if (state.playing && (x > el.scrollLeft + lane.width - 30 || x < el.scrollLeft)) el.scrollLeft = x - 60
    if (recordingTrackId && position > recordedTo + 4 * bar) setRecordedTo(position)
  })
  useEffect(() => {
    if (!recordingTrackId) setRecordedTo(0)
  }, [recordingTrackId])

  const timeAt = (clientX: number, el: Element) => Math.max(0, (clientX - el.getBoundingClientRect().left) / scale)

  function dragLoop(e: PointerEvent<HTMLDivElement>) {
    if (e.button) return
    const el = e.currentTarget
    const from = snap(timeAt(e.clientX, el), e.altKey)
    let moved = false
    drag(e, (at) => {
      const to = snap(timeAt(at.clientX, el), at.altKey)
      if (Math.abs(to - from) < 0.25) return
      moved = true
      studio.edit((p) => ({ ...p, loop: { on: true, start: Math.min(from, to), end: Math.max(from, to) } }), 'loop')
    }, () => {
      studio.endGesture()
      if (!moved) studio.seek(from)
    })
  }

  // A bar every few pixels would turn the grid into a gray surface.
  const step = [1, 2, 4, 8, 16, 32, 64].find((n) => n * bar * scale >= 24) ?? 128
  const grid = { width, backgroundSize: `${bar * step * scale}px 100%` }

  return (
    <section
      id="arrange" aria-label="Arrange" ref={scroller}
      onScroll={(e) => {
        const next = Math.floor(e.currentTarget.scrollLeft / 200) * 200
        if (next !== scroll) setScroll(next)
      }}
    >
      <div className="timeline" style={{ width: `calc(var(--header) + ${width}px)` }}>
        <div className="ruler-row">
          <div className="corner">
            <IconButton icon="plus" label="Add track" onClick={addTrack} />
            <input
              type="range" min="0" max="100" value={zoom} aria-label="Zoom"
              onChange={(e) => zoomAround(+e.target.value, clamp(studio.position * scale - scroller.current!.scrollLeft, 0, lane.width))}
            />
          </div>
          <div className="ruler" style={{ width }}>
            <div className="loop-lane" title="Drag to loop a section" onPointerDown={dragLoop}>
              <div
                className={project.loop.on ? 'loop on' : 'loop'}
                style={{ left: project.loop.start * scale, width: (project.loop.end - project.loop.start) * scale }}
              />
            </div>
            <div
              className="seek-lane" title="Click to move the playhead"
              onPointerDown={(e) => {
                if (e.button) return
                const el = e.currentTarget
                studio.seek(timeAt(e.clientX, el))
                drag(e, (at) => studio.seek(timeAt(at.clientX, el)))
              }}
            >
              <Ruler bar={bar} scale={scale} visible={visible} width={width} appearance={`${appearance.look}${appearance.theme}`} />
            </div>
          </div>
        </div>

        {project.tracks.map((track) => (
          <div
            key={track.id} data-track={track.id} style={withColor(trackColor(appearance, track.color))}
            className={`row ${session.track?.id === track.id ? 'selected' : ''} ${track.muted ? 'muted' : ''}`}
          >
            <TrackHeader track={track} />
            <div
              className="lane" style={grid}
              onPointerDown={(e) => {
                if (e.button || e.target !== e.currentTarget) return
                select(track.id)
                studio.seek(snap(timeAt(e.clientX, e.currentTarget), e.altKey))
              }}
            >
              {track.clips.map((clip) => (
                <ClipView
                  key={clip.id} clip={clip} trackId={track.id} scale={scale} visible={visible} snap={snap}
                  selected={session.clipIds.includes(clip.id)}
                  color={trackColor(appearance, track.color)}
                  name={project.assets[clip.assetId].name}
                />
              ))}
              {recordingTrackId === track.id && <LiveTake scale={scale} />}
            </div>
          </div>
        ))}
        <div className="playhead" ref={playhead}><i /></div>
      </div>
    </section>
  )
}

function TrackHeader({ track }: { track: Track }) {
  const { studio, select, setDialog, appearance } = useSession()
  const [renaming, setRenaming] = useState(false)
  return (
    <div className="track-header">
      <button
        className="track-icon" aria-label={`Icon and color of ${track.name}`} title="Change the icon and color"
        onClick={() => { select(track.id); setDialog('track') }}
      >
        <TrackIcon name={trackIcon(track)} style={appearance.icons} />
      </button>
      {renaming ? (
        <input
          className="track-name" autoFocus defaultValue={track.name} aria-label="Track name" maxLength={200}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.value = track.name
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const name = e.target.value.trim()
            setRenaming(false)
            if (name && name !== track.name) studio.edit((p) => edit.updateTrack(p, track.id, { name }))
          }}
        />
      ) : (
        <button
          className="track-name" title="Double-click to rename"
          onClick={() => select(track.id)} onDoubleClick={() => setRenaming(true)}
        >
          {track.name}
        </button>
      )}
      <MuteSoloArm track={track} />
      <Fader track={track} />
    </div>
  )
}

const Ruler = memo(function Ruler(props: { bar: number; scale: number; visible: Window; width: number; appearance: string }) {
  const { bar, scale, visible, width, appearance } = props
  const canvas = useRef<HTMLCanvasElement>(null)
  const from = visible.from
  const to = Math.min(visible.to, width)
  useEffect(() => {
    const el = canvas.current!
    const g = prepare(el, Math.max(1, to - from), 26)
    const style = getComputedStyle(el)
    g.font = `500 13px ${style.fontFamily}`
    g.fillStyle = style.color
    const barWidth = bar * scale
    const step = [1, 2, 4, 8, 16, 32, 64].find((n) => n * barWidth > 40) ?? 128
    for (let n = Math.floor(from / barWidth); n * barWidth < to; n++) {
      const x = n * barWidth - from
      const labelled = n % step === 0
      if (labelled) g.fillText(String(n + 1), x + 5, 16)
      if (labelled || barWidth > 6) g.fillRect(x, labelled ? 8 : 20, 1, labelled ? 18 : 6)
    }
  }, [bar, scale, from, to, appearance])
  return <canvas ref={canvas} style={{ left: from }} />
})

interface ClipProps {
  clip: Clip
  trackId: string
  name: string
  color: string
  scale: number
  visible: Window
  selected: boolean
  snap: (time: number, free: boolean) => number
}

function ClipView({ clip, trackId, name, color, scale, visible, selected, snap }: ClipProps) {
  const { studio, state, select, clipIds } = useSession()
  const canvas = useRef<HTMLCanvasElement>(null)
  const left = clip.start * scale
  const width = Math.max(3, clip.duration * scale - 1)
  // Only the visible part of the waveform is drawn.
  const from = clamp(visible.from - left, 0, width)
  const to = clamp(visible.to - left, 0, width)
  const peaks = studio.peaks(clip.assetId)
  const { offset } = clip

  useEffect(() => {
    if (!canvas.current || !peaks || to - from < 1) return
    const pair = (x: number) => (offset + x / scale) * peaks.rate
    drawWaveform(canvas.current, to - from, WAVE_HEIGHT, peaks.data, pair(from), pair(to), selected ? '#17151c' : color)
  }, [peaks, offset, scale, from, to, selected, color])

  function onPointerDown(e: PointerEvent<HTMLElement>) {
    if (e.button) return
    e.stopPropagation()
    const edge = (e.target as HTMLElement).dataset.edge
    const adding = e.shiftKey
    const ids = adding ? [...new Set([...clipIds, clip.id])] : selected ? clipIds : [clip.id]
    select(trackId, ids)
    const { tracks } = state.project
    const row = tracks.findIndex((t) => t.id === trackId)
    let moved = false
    let landedOn = trackId
    drag(e, (at) => {
      const delta = (at.clientX - e.clientX) / scale
      if (!moved && Math.abs(at.clientX - e.clientX) < 4 && Math.abs(at.clientY - e.clientY) < 12) return
      moved = true
      if (edge === 'start') studio.edit((p) => edit.trimClip(p, clip.id, 'start', snap(clip.start + delta, at.altKey)), 'trim')
      else if (edge === 'end') studio.edit((p) => edit.trimClip(p, clip.id, 'end', snap(clipEnd(clip) + delta, at.altKey)), 'trim')
      else if (edge === 'fade-in') studio.edit((p) => edit.updateClip(p, clip.id, { fadeIn: clip.fadeIn + delta }), 'fade')
      else if (edge === 'fade-out') studio.edit((p) => edit.updateClip(p, clip.id, { fadeOut: clip.fadeOut - delta }), 'fade')
      else {
        const under = document.elementFromPoint(at.clientX, at.clientY)?.closest<HTMLElement>('[data-track]')
        const target = tracks.findIndex((t) => t.id === under?.dataset.track)
        if (target >= 0) landedOn = tracks[target].id
        const lanes = tracks.findIndex((t) => t.id === landedOn) - row
        studio.edit((p) => edit.moveClips(p, ids, snap(clip.start + delta, at.altKey) - clip.start, lanes), 'move')
      }
    }, () => {
      studio.endGesture()
      if (moved) select(landedOn, ids)
    })
  }

  return (
    <div
      className={selected ? 'clip selected' : 'clip'} role="button" tabIndex={0} aria-pressed={selected}
      aria-label={`${name}, starts at ${clip.start.toFixed(1)} seconds`}
      style={{ left, width }} onPointerDown={onPointerDown}
      onFocus={(e) => {
        if (!selected && e.currentTarget.matches(':focus-visible')) select(trackId, [clip.id])
      }}
      onKeyDown={(e) => {
        const step = arrowSteps(e)
        if (!step?.x) return
        const beat = 60 / state.project.tempo
        studio.edit((p) => edit.moveClips(p, selected ? clipIds : [clip.id], step.x * beat))
      }}
    >
      <canvas ref={canvas} style={{ left: from }} />
      <svg className="fades" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {clip.fadeIn > 0 && <path d={`M0 0H${(100 * clip.fadeIn) / clip.duration}L0 100Z`} />}
        {clip.fadeOut > 0 && <path d={`M100 0H${100 - (100 * clip.fadeOut) / clip.duration}L100 100Z`} />}
      </svg>
      <span>{name}</span>
      <u className="edge start" data-edge="start" />
      <u className="edge end" data-edge="end" />
      {selected && width > 60 && (
        <>
          <u className="fade" data-edge="fade-in" title="Drag to fade in" style={{ left: `max(12px, ${(100 * clip.fadeIn) / clip.duration}%)` }} />
          <u className="fade" data-edge="fade-out" title="Drag to fade out" style={{ right: `max(12px, ${(100 * clip.fadeOut) / clip.duration}%)` }} />
        </>
      )}
    </div>
  )
}

/** The take being recorded, growing with the playhead. */
function LiveTake({ scale }: { scale: number }) {
  const { studio } = useSession()
  const start = useRef(studio.position)
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  useFrame(() => {
    if (!box.current || !canvas.current) return
    const width = (studio.position - start.current) * scale
    box.current.style.width = `${Math.max(3, width)}px`
    const peaks = studio.recordingPeaks
    const pairs = peaks.length / 2
    if (width < 2 || !pairs) return
    // Long takes only redraw their last part.
    const shown = Math.min(width, 1600)
    canvas.current.style.left = `${width - shown}px`
    const color = getComputedStyle(box.current).getPropertyValue('--record')
    drawWaveform(canvas.current, shown, WAVE_HEIGHT, peaks, pairs * (1 - shown / width), pairs, color)
  })
  return (
    <div className="clip live" ref={box} style={{ left: start.current * scale }}>
      <canvas ref={canvas} />
      <span>Recording</span>
    </div>
  )
}
