import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { IMPORT_ACCEPT } from './studio/codecs'
import * as edit from './studio/edit'
import { newTrack } from './studio/model'
import { Studio } from './studio/studio'
import { Arrange } from './ui/Arrange'
import { Channel } from './ui/Channel'
import { IconButton, Segments } from './ui/controls'
import { CommandDialog, ExportDialog, MicrophoneDialog, TempoDialog, TrackDialog } from './ui/dialogs'
import { formatBar, formatTime } from './ui/format'
import { Home } from './ui/Home'
import { ICON_STYLES, TrackIcon, type IconStyle } from './ui/icons'
import { applyAppearance, loadAppearance, LOOKS, Mark, type Appearance, type LookName, type Theme } from './ui/look'
import { Mix, Stage } from './ui/Mix'
import { explain, SessionContext, useFrame, useSession, type DialogName, type Session, type View } from './ui/session'

const MICROPHONE_KEY = 'melo:microphone'

export function App() {
  const [studio, setStudio] = useState<Studio | null>(null)
  const [failure, setFailure] = useState('')
  const [home, setHome] = useState(true)
  const [appearance, setAppearance] = useState(loadAppearance)
  const [message, setMessage] = useState('')

  useEffect(() => applyAppearance(appearance), [appearance])
  useEffect(() => {
    let opened: Studio | undefined
    let gone = false
    Studio.create().then(
      (s) => {
        opened = s
        if (gone) void s.dispose()
        else setStudio(s)
      },
      (e: Error) => setFailure(e.message),
    )
    return () => {
      gone = true
      void opened?.dispose()
    }
  }, [])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 5000)
    return () => clearTimeout(timer)
  }, [message])
  const goHome = useCallback(() => {
    setMessage('') // It was about the studio.
    setHome(true)
  }, [])

  return (
    <>
      {failure && (
        <main className="home">
          <h1>The studio could not start</h1>
          <p>{failure}</p>
          <p>Use a recent version of Chrome or Edge, and check that the browser may store data for this site.</p>
        </main>
      )}
      {studio && home && <Home studio={studio} appearance={appearance} onOpen={() => setHome(false)} notify={setMessage} />}
      {studio && !home && (
        <Workspace studio={studio} appearance={appearance} setAppearance={setAppearance} notify={setMessage} goHome={goHome} />
      )}
      <div className={message ? 'toast shown' : 'toast'} role="status">{message}</div>
    </>
  )
}

function savedMicrophone(): string | undefined {
  try {
    return localStorage.getItem(MICROPHONE_KEY) ?? undefined
  } catch {
    return undefined
  }
}

interface WorkspaceProps {
  studio: Studio
  appearance: Appearance
  setAppearance: (appearance: Appearance) => void
  notify: (message: string) => void
  goHome: () => void
}

function Workspace({ studio, appearance, setAppearance, notify, goHome }: WorkspaceProps) {
  const state = useSyncExternalStore(studio.subscribe, () => studio.state)
  const { project, recordingTrackId } = state
  const [view, setView] = useState<View>('arrange')
  const [dialog, setDialog] = useState<DialogName | null>(null)
  const [selection, setSelection] = useState<{ trackId?: string; clipIds: string[] }>({ clipIds: [] })
  const [armed, setArmed] = useState<string>()
  const [takesId, showTakes] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const starting = useRef(false)

  const session = useMemo<Session>(() => {
    const track = project.tracks.find((t) => t.id === selection.trackId) ?? project.tracks[0]
    // Edits and undo can remove clips that were selected.
    const existing = new Set(project.tracks.flatMap((t) => t.clips.map((c) => c.id)))
    const clipIds = selection.clipIds.filter((id) => existing.has(id))
    const armedId = project.tracks.some((t) => t.id === armed) ? armed : undefined

    const select = (trackId: string | undefined, ids: string[] = []) => setSelection({ trackId, clipIds: ids })
    const attempt = (work: () => unknown) => {
      Promise.resolve().then(work).catch((e: unknown) => notify(explain(e)))
    }
    const openMicrophone = async (deviceId?: string) => {
      const wanted = deviceId ?? savedMicrophone()
      try {
        await studio.openMicrophone(wanted)
      } catch (e) {
        // The microphone used last time may be unplugged: fall back to the default one.
        if (deviceId || !wanted || !(e instanceof DOMException) || e.name === 'NotAllowedError') throw e
        await studio.openMicrophone()
      }
      if (deviceId) {
        try {
          localStorage.setItem(MICROPHONE_KEY, deviceId)
        } catch {
          // Private browsing: the choice lasts until the page closes.
        }
      }
    }
    const createTrack = (name: string) => {
      const added = newTrack(name, studio.project.tracks.length)
      studio.edit((p) => edit.addTrack(p, added))
      select(added.id)
      setArmed(added.id)
      return added.id
    }

    return {
      studio, state, appearance, view, track, armedId, clipIds, takesId, showTakes,
      setView, setDialog, setAppearance, select, notify, attempt, openMicrophone, goHome,
      arm: (id) => {
        setArmed(armedId === id ? undefined : id)
        select(id)
      },
      togglePlay: () => attempt(() => (studio.state.playing ? studio.stop() : studio.play())),
      record: () => attempt(async () => {
        if (studio.state.recordingTrackId) return studio.stop()
        // The browser may be asking for permission: a second click must not start a second take.
        if (starting.current) return
        starting.current = true
        try {
          const target = armedId ?? track?.id ?? createTrack('Voice')
          setArmed(target)
          select(target)
          if (!studio.state.microphone) await openMicrophone()
          // The singer hears the track being recorded, whichever was open when they turned this on.
          if (studio.state.monitoringTrackId) studio.setMonitoring(target)
          await studio.record(target, { countInBars: 1 })
          if (!studio.state.calibration) notify('Recording. For exact timing, measure the delay in the microphone settings.')
        } finally {
          starting.current = false
        }
      }),
      addTrack: () => attempt(() => createTrack(studio.project.tracks.length ? `Track ${studio.project.tracks.length + 1}` : 'Voice')),
      removeTrack: (id) => studio.edit((p) => edit.removeTrack(p, id)),
      pickFiles: () => picker.current!.click(),
      importFiles: (files) => attempt(async () => {
        if (!files.length) return
        const empty = studio.project.tracks.length === 0
        const { imported, failed } = await studio.importFiles(files)
        if (empty && imported === 1) {
          // One song in an empty project: get ready to sing over it.
          const id = createTrack('Voice')
          studio.edit((p) => edit.reorderTrack(p, id, 0))
          notify('Your song is ready. Press Record to sing over it.')
        } else if (imported) {
          notify(imported === 1 ? '1 file imported.' : `${imported} files imported.`)
        }
        if (failed.length) notify(`${failed[0].name}: ${failed[0].reason}${failed.length > 1 ? ` (${failed.length - 1} more failed)` : ''}`)
      }),
      splitClips: () => {
        const at = studio.position
        const ids = clipIds.length ? clipIds : (track?.clips.map((c) => c.id) ?? [])
        studio.edit((p) => edit.splitClips(p, ids, at))
      },
      duplicateClips: () => attempt(() => studio.edit((p) => edit.duplicateClips(p, clipIds))),
      removeClips: () => studio.edit((p) => (clipIds.length ? edit.removeClips(p, clipIds) : p)),
      toggleLoop: () => studio.edit((p) => ({ ...p, loop: { ...p.loop, on: !p.loop.on } })),
    }
  }, [studio, state, project, appearance, view, selection, armed, takesId, setAppearance, notify, goHome])

  useEffect(() => {
    if (state.recovered) notify('A take from an interrupted session was recovered.')
  }, [state.recovered, notify])

  // Several takes just came in: unfold them, so that the best parts can be picked.
  const recorded = useRef<{ id: string; takes: number } | null>(null)
  useEffect(() => {
    const takesOf = (id: string) => studio.project.tracks.find((t) => t.id === id)?.takes.length ?? 0
    if (recordingTrackId) recorded.current = { id: recordingTrackId, takes: takesOf(recordingTrackId) }
    else if (recorded.current) {
      const { id, takes } = recorded.current
      recorded.current = null
      if (takesOf(id) > Math.max(1, takes)) {
        showTakes(id)
        notify('Drag across a take to use that part. Click it to use all of it.')
      }
    }
  }, [studio, recordingTrackId, notify])

  const shortcuts = useRef<(e: KeyboardEvent) => void>(() => {})
  shortcuts.current = (e) => {
    const target = e.target as HTMLElement
    if (dialog || (/INPUT|SELECT|TEXTAREA/.test(target.tagName) && (target as HTMLInputElement).type !== 'range')) return
    const { track } = session
    const key = e.key.toLowerCase()
    const toggle = (field: 'muted' | 'solo') => () =>
      track && studio.edit((p) => edit.updateTrack(p, track.id, { [field]: !track[field] }))
    const action = e.metaKey || e.ctrlKey
      ? ({ z: () => (e.shiftKey ? studio.redo() : studio.undo()), y: () => studio.redo(), d: session.duplicateClips, e: () => setDialog('export'), k: () => setDialog('commands') } as Record<string, () => void>)[key]
      : e.altKey ? undefined : ({
          ' ': session.togglePlay, r: session.record, l: session.toggleLoop, t: session.splitClips,
          k: () => studio.setMetronome(!state.metronome), m: toggle('muted'), s: toggle('solo'),
          backspace: session.removeClips, delete: session.removeClips, home: () => studio.seek(0),
          1: () => setView('arrange'), 2: () => setView('mix'), 3: () => setView('stage'),
        } as Record<string, () => void>)[key]
    if (!action || (e.repeat && key === ' ')) return
    e.preventDefault()
    action()
  }
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => shortcuts.current(e)
    // Space always means play, even just after a click on a button.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ' && (e.target as HTMLElement).tagName === 'BUTTON' && !(e.target as HTMLElement).closest('dialog')) e.preventDefault()
    }
    addEventListener('keydown', onKeyDown)
    addEventListener('keyup', onKeyUp)
    return () => {
      removeEventListener('keydown', onKeyDown)
      removeEventListener('keyup', onKeyUp)
    }
  }, [])
  useEffect(() => {
    // Closing the page would cut the take short.
    if (!recordingTrackId) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [recordingTrackId])

  const close = () => setDialog(null)
  return (
    <SessionContext value={session}>
      <div
        className="studio"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          session.importFiles([...e.dataTransfer.files])
        }}
      >
        <TopBar />
        {state.problem && (
          <div className="problem" role="alert">
            <span>{state.problem}</span>
            {state.saving === 'failed' && <button className="button small" onClick={() => setDialog('export')}>Export a copy</button>}
            <button className="button small" onClick={() => studio.dismissProblem()}>Dismiss</button>
          </div>
        )}
        <main className="workspace">
          {project.tracks.length === 0 ? <EmptyProject /> : view === 'arrange' ? <Arrange /> : view === 'mix' ? <Mix /> : <Stage />}
          <TransportBar />
        </main>
        <Channel />
      </div>
      <input
        ref={picker} type="file" accept={IMPORT_ACCEPT} multiple hidden aria-label="Audio files"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          session.importFiles(files)
        }}
      />
      {dialog === 'export' && <ExportDialog onClose={close} />}
      {dialog === 'microphone' && <MicrophoneDialog onClose={close} />}
      {dialog === 'tempo' && <TempoDialog onClose={close} />}
      {dialog === 'track' && <TrackDialog onClose={close} />}
      {dialog === 'commands' && <CommandDialog onClose={close} />}
    </SessionContext>
  )
}

function EmptyProject() {
  const { record, pickFiles, appearance } = useSession()
  return (
    <div className="empty">
      <h1>Start with your voice, or with a song</h1>
      <div className="home-actions">
        <button className="button main" onClick={record}><TrackIcon name="voice" style={appearance.icons} />Record your voice</button>
        <button className="button" onClick={pickFiles}><TrackIcon name="audio" style={appearance.icons} />Import a song</button>
      </div>
      <p className="quiet">You can also drop audio files here.</p>
    </div>
  )
}

function TopBar() {
  const { studio, state, view, setView, setDialog, goHome, attempt, appearance } = useSession()
  const { project } = state
  const busy = state.recordingTrackId !== null
  return (
    <header className="top-bar">
      <div className="identity">
        <button
          className="home-button" aria-label="Projects" title="Projects" disabled={busy}
          onClick={() => attempt(async () => { await studio.stop(); goHome() })}
        >
          <Mark look={appearance.look} />
        </button>
        <input
          key={project.id + project.name} className="project-name" defaultValue={project.name} aria-label="Project name" maxLength={200} spellCheck={false}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          onBlur={(e) => {
            const name = e.target.value.trim()
            if (!name) e.target.value = project.name
            else if (name !== project.name) studio.edit((p) => ({ ...p, name }))
          }}
        />
        <span className="quiet saving" role="status">{state.saving === 'saving' ? 'Saving…' : state.saving === 'failed' ? 'Not saved' : `Saved in ${state.folder ?? 'this browser'}`}</span>
      </div>
      <Segments<View> label="View" value={view} onChange={setView} options={[['arrange', 'Arrange'], ['mix', 'Mix'], ['stage', 'Stage']]} />
      <div className="actions">
        <IconButton icon="undo" label="Undo" shortcut="⌘Z" disabled={!state.canUndo || busy} onClick={() => studio.undo()} />
        <IconButton icon="redo" label="Redo" shortcut="⇧⌘Z" disabled={!state.canRedo || busy} onClick={() => studio.redo()} />
        <Menu />
        <button className="button main" disabled={busy || !project.tracks.length} onClick={() => setDialog('export')}>Export</button>
      </div>
    </header>
  )
}

/** Everything that is not needed all the time. */
function Menu() {
  const { state, appearance, setAppearance, setDialog, pickFiles } = useSession()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('pointerdown', outside)
    addEventListener('keydown', escape)
    return () => {
      removeEventListener('pointerdown', outside)
      removeEventListener('keydown', escape)
    }
  }, [open])
  const item = (label: string, hint: string, run: () => void, disabled = false) => (
    <button className="item" disabled={disabled} onClick={() => { setOpen(false); run() }}>
      <span>{label}</span><span className="quiet">{hint}</span>
    </button>
  )
  return (
    <div className="menu" ref={box}>
      <IconButton icon="more" label="Menu" pressed={open} onClick={() => setOpen(!open)} />
      {open && (
        <div className="menu-panel" role="group" aria-label="Menu">
          {item('Import audio', '', pickFiles, state.recordingTrackId !== null)}
          {item('Microphone', state.microphone ? 'Ready' : '', () => setDialog('microphone'))}
          {item('Tempo', `${Math.round(state.project.tempo * 10) / 10} BPM`, () => setDialog('tempo'))}
          {item('All commands', '⌘K', () => setDialog('commands'))}
          <hr />
          <Segments<Theme>
            label="Day or night" value={appearance.theme} options={[['light', 'Day'], ['dark', 'Night']]}
            onChange={(theme) => setAppearance({ ...appearance, theme })}
          />
          <div className="looks" role="group" aria-label="Look">
            {(Object.keys(LOOKS) as LookName[]).map((look) => (
              <button key={look} aria-pressed={appearance.look === look} onClick={() => setAppearance({ ...appearance, look })}>
                <Mark look={look} />{LOOKS[look].label}
              </button>
            ))}
          </div>
          <div className="segments icon-styles" role="group" aria-label="Track icons">
            {(Object.keys(ICON_STYLES) as IconStyle[]).map((icons) => (
              <button
                key={icons} aria-label={ICON_STYLES[icons]} title={`${ICON_STYLES[icons]} icons`} aria-pressed={appearance.icons === icons}
                onClick={() => setAppearance({ ...appearance, icons })}
              >
                <TrackIcon name="voice" style={icons} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function TransportBar() {
  const { studio, state, togglePlay, record, toggleLoop } = useSession()
  const { project, playing, recordingTrackId } = state
  const [inBars, setInBars] = useState(false)
  const clock = useRef<HTMLButtonElement>(null)
  useFrame(() => {
    const { position } = studio
    const text = inBars ? formatBar(position, project.tempo, project.beatsPerBar) : formatTime(position)
    if (clock.current && clock.current.textContent !== text) clock.current.textContent = text
  })
  return (
    <div className="transport" role="toolbar" aria-label="Transport">
      <IconButton icon="start" label="Back to start" shortcut="Home" disabled={recordingTrackId !== null} onClick={() => studio.seek(0)} />
      <IconButton className="play" icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} shortcut="Space" onClick={togglePlay} />
      <IconButton className="record" icon="record" label={recordingTrackId ? 'Stop recording' : 'Record'} shortcut="R" pressed={recordingTrackId !== null} onClick={record} />
      <button ref={clock} className="clock" title={inBars ? 'Bars and beats. Click for time.' : 'Time. Click for bars and beats.'} onClick={() => setInBars(!inBars)}>0:00.0</button>
      <IconButton icon="loop" label="Loop" shortcut="L" pressed={project.loop.on} onClick={toggleLoop} />
      <IconButton icon="metronome" label="Metronome" shortcut="K" pressed={state.metronome} onClick={() => studio.setMetronome(!state.metronome)} />
    </div>
  )
}
