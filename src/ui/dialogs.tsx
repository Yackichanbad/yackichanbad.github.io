import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { TARGET_MS, type Verification } from '../audio/calibration'
import { canExport, EXPORT_FORMATS, type ExportFormat } from '../studio/codecs'
import * as edit from '../studio/edit'
import { Field } from './controls'
import { clamp, dbToTravel, gainToDb } from './format'
import { TRACK_ICONS, TrackIcon, trackIcon, type TrackIconName } from './icons'
import { LOOKS, trackColor, withColor, type LookName } from './look'
import { STYLES } from './presets'
import { saveFile, useFrame, useSession } from './session'

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current!.showModal()
  }, [])
  return (
    <dialog ref={dialog} aria-label={title} onClose={onClose} onClick={(e) => e.target === dialog.current && dialog.current.close()}>
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}

type Content = 'mix' | 'stems' | 'project'

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const { studio, notify } = useSession()
  const [content, setContent] = useState<Content>('mix')
  const [format, setFormat] = useState<ExportFormat>('wav24')
  const [available, setAvailable] = useState<ExportFormat[]>(['wav24', 'wav16', 'wav32'])
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let open = true
    const all = Object.keys(EXPORT_FORMATS) as ExportFormat[]
    Promise.all(all.map((f) => canExport(f).catch(() => false))).then((ok) => open && setAvailable(all.filter((_, i) => ok[i])))
    return () => void (open = false)
  }, [])

  async function run() {
    setWorking(true)
    setError('')
    try {
      const file = await (content === 'mix' ? studio.exportMix(format) : content === 'stems' ? studio.exportStems(format) : studio.exportProject())
      saveFile(file)
      notify(`Exported ${file.name}`)
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setWorking(false)
    }
  }

  return (
    <Dialog title="Export" onClose={onClose}>
      <h2>Export</h2>
      <Field label="What">
        <select value={content} disabled={working} onChange={(e) => setContent(e.target.value as Content)}>
          <option value="mix">Full mix</option>
          <option value="stems">Every track, as separate files</option>
          <option value="project">Complete project, to keep or continue elsewhere</option>
        </select>
      </Field>
      {content !== 'project' && (
        <Field label="Format">
          <select value={format} disabled={working} onChange={(e) => setFormat(e.target.value as ExportFormat)}>
            {available.map((f) => <option key={f} value={f}>{EXPORT_FORMATS[f].label}</option>)}
          </select>
        </Field>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="button" onClick={onClose}>Cancel</button>
        <button className="button main" disabled={working} onClick={run}>{working ? 'Exporting…' : 'Export'}</button>
      </div>
    </Dialog>
  )
}

const ms = (v: number) => `${v.toFixed(1)} ms`

export function MicrophoneDialog({ onClose }: { onClose: () => void }) {
  const { studio, state, micLevel, openMicrophone } = useSession()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const [verification, setVerification] = useState<Verification | null>(null)
  const meter = useRef<HTMLElement>(null)
  const { microphone, calibration } = state
  const locked = working !== '' || state.recordingTrackId !== null

  useFrame(() => {
    if (meter.current) meter.current.style.transform = `scaleX(${dbToTravel(gainToDb(micLevel.current))})`
  })
  useEffect(() => {
    if (!microphone) return
    const list = () =>
      void navigator.mediaDevices.enumerateDevices().then((all) =>
        setDevices(all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications')))
    list()
    navigator.mediaDevices.addEventListener('devicechange', list)
    return () => navigator.mediaDevices.removeEventListener('devicechange', list)
  }, [microphone])

  async function run(label: string, work: () => Promise<unknown>) {
    setWorking(label)
    setError('')
    try {
      await work()
    } catch (e) {
      const denied = e instanceof DOMException && e.name === 'NotAllowedError'
      setError(denied ? 'Microphone access was denied. Allow it in your browser settings.' : (e as Error).message)
    }
    setWorking('')
  }

  const open = (id?: string) =>
    run('opening', async () => {
      setVerification(null)
      await openMicrophone(id)
    })

  const report = () =>
    saveFile(new File([JSON.stringify({
      date: new Date().toISOString(), userAgent: navigator.userAgent, input: microphone,
      targetMs: TARGET_MS, calibration, verification,
    }, null, 2)], 'melo-latency.json', { type: 'application/json' }))

  return (
    <Dialog title="Microphone" onClose={onClose}>
      <h2>Microphone</h2>
      {!microphone ? (
        <>
          <p>Connect your microphone or audio interface first. Use wired headphones: Bluetooth adds a long, variable delay.</p>
          <button className="button main" disabled={locked} onClick={() => open()}>{working ? 'Opening…' : 'Allow microphone'}</button>
        </>
      ) : (
        <>
          <Field label="Input">
            <select value={devices.find((d) => d.label === microphone)?.deviceId ?? ''} disabled={locked} onChange={(e) => open(e.target.value)}>
              {!devices.some((d) => d.label === microphone) && <option value="">{microphone}</option>}
              {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Input ${i + 1}`}</option>)}
            </select>
          </Field>
          <div className="level" title="Input level"><i ref={meter} /></div>

          <h3>Timing</h3>
          <p className="quiet">
            Computers record a little late. Hold one earcup against the microphone, or use your speakers, and Melo
            measures the delay with a few short sounds. Do it again each time you open the studio.
          </p>
          <dl>
            <div><dt>Measured delay</dt><dd data-testid="latency">{calibration ? ms(calibration.latencyMs) : 'Not measured'}</dd></div>
            <div>
              <dt>Largest error left</dt>
              <dd data-testid="verification">
                {verification ? `${ms(verification.maxErrorMs)}, ${verification.passed ? 'on target' : `target: under ${TARGET_MS} ms`}` : 'Not checked'}
              </dd>
            </div>
          </dl>
          <div className="buttons">
            <button className={calibration ? 'button' : 'button main'} disabled={locked} onClick={() => run('calibrating', async () => { setVerification(null); await studio.calibrate() })}>
              {working === 'calibrating' ? 'Measuring…' : calibration ? 'Measure again' : 'Measure delay'}
            </button>
            <button className="button" disabled={locked || !calibration} onClick={() => run('checking', async () => setVerification(await studio.verifyCalibration()))}>
              {working === 'checking' ? 'Checking (15 s)…' : 'Check'}
            </button>
            <button className="button" disabled={!calibration} onClick={report}>Download report</button>
          </div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="button" onClick={onClose}>Done</button></div>
    </Dialog>
  )
}

export function TempoDialog({ onClose }: { onClose: () => void }) {
  const { studio, state } = useSession()
  const { tempo, beatsPerBar } = state.project
  const set = (change: { tempo?: number; beatsPerBar?: number }) => studio.edit((p) => ({ ...p, ...change }))
  return (
    <Dialog title="Tempo" onClose={onClose}>
      <h2>Tempo</h2>
      <Field label="Beats per minute">
        <input
          type="number" min="20" max="300" step="0.1" defaultValue={tempo}
          onChange={(e) => { if (e.target.validity.valid && e.target.value) set({ tempo: +e.target.value }) }}
        />
      </Field>
      <Field label="Beats per bar">
        <select value={beatsPerBar} onChange={(e) => set({ beatsPerBar: +e.target.value })}>
          {[2, 3, 4, 5, 6, 7, 8, 9, 12].map((n) => <option key={n}>{n}</option>)}
        </select>
      </Field>
      <p className="quiet">The grid and the metronome follow. Audio already on the timeline keeps its speed.</p>
      <div className="dialog-actions"><button className="button main" onClick={onClose}>Done</button></div>
    </Dialog>
  )
}

export function TrackDialog({ onClose }: { onClose: () => void }) {
  const { studio, track, appearance } = useSession()
  if (!track) return null
  const set = (change: { icon?: string; color?: number }) => studio.edit((p) => edit.updateTrack(p, track.id, change))
  const colors = LOOKS[appearance.look][appearance.theme]
  const current = trackIcon(track)
  return (
    <Dialog title="Icon and color" onClose={onClose}>
      <h2>{track.name}</h2>
      <div className="icon-grid" role="group" aria-label="Icon" style={withColor(trackColor(appearance, track.color))}>
        {(Object.keys(TRACK_ICONS) as TrackIconName[]).map((icon) => (
          <button key={icon} aria-pressed={current === icon} onClick={() => set({ icon })}>
            <TrackIcon name={icon} style={appearance.icons} />{TRACK_ICONS[icon].label}
          </button>
        ))}
      </div>
      <div className="color-row" role="group" aria-label="Color">
        {colors.map((color, i) => (
          <button key={i} aria-label={`Color ${i + 1}`} aria-pressed={track.color % colors.length === i} style={withColor(color)} onClick={() => set({ color: i })} />
        ))}
      </div>
      <div className="dialog-actions"><button className="button main" onClick={onClose}>Done</button></div>
    </Dialog>
  )
}

interface Command {
  name: string
  shortcut?: string
  run: () => void
}

export function CommandDialog({ onClose }: { onClose: () => void }) {
  const session = useSession()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  const commands = useMemo<Command[]>(() => {
    const { studio, state, setView, setDialog, appearance, setAppearance, track } = session
    return [
      { name: 'Play or pause', shortcut: 'Space', run: session.togglePlay },
      { name: 'Record', shortcut: 'R', run: session.record },
      { name: 'Loop', shortcut: 'L', run: session.toggleLoop },
      { name: 'Metronome', shortcut: 'K', run: () => studio.setMetronome(!state.metronome) },
      { name: 'Split clip at the playhead', shortcut: 'T', run: session.splitClips },
      { name: 'Duplicate clip', shortcut: '⌘D', run: session.duplicateClips },
      { name: 'Delete clip', shortcut: '⌫', run: session.removeClips },
      { name: 'Add track', run: session.addTrack },
      { name: 'Import audio', run: session.pickFiles },
      { name: 'Export', shortcut: '⌘E', run: () => setDialog('export') },
      { name: 'Microphone and timing', run: () => setDialog('microphone') },
      { name: 'Tempo', run: () => setDialog('tempo') },
      { name: 'Projects', run: session.goHome },
      { name: 'Show the arrangement', shortcut: '1', run: () => setView('arrange') },
      { name: 'Show the mixer', shortcut: '2', run: () => setView('mix') },
      { name: 'Show the stage', shortcut: '3', run: () => setView('stage') },
      { name: 'Day or night', run: () => setAppearance({ ...appearance, theme: appearance.theme === 'dark' ? 'light' : 'dark' }) },
      ...(Object.keys(LOOKS) as LookName[]).map((look) => ({ name: `Look: ${LOOKS[look].label}`, run: () => setAppearance({ ...appearance, look }) })),
      ...(track ? STYLES.map((s) => ({ name: `Voice style: ${s.name}`, run: () => studio.edit((p) => edit.updateTrack(p, track.id, { effects: s.effects })) })) : []),
      ...state.project.tracks.flatMap((t) => [
        { name: `${t.solo ? 'Unsolo' : 'Solo'} ${t.name}`, run: () => studio.edit((p) => edit.updateTrack(p, t.id, { solo: !t.solo })) },
        { name: `${t.muted ? 'Unmute' : 'Mute'} ${t.name}`, run: () => studio.edit((p) => edit.updateTrack(p, t.id, { muted: !t.muted })) },
      ]),
    ]
  }, [session])
  const found = commands.filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()))
  const index = clamp(active, 0, Math.max(0, found.length - 1))
  const run = (command?: Command) => {
    if (!command) return
    onClose()
    command.run()
  }
  useEffect(() => {
    // Recent browsers return a promise here, which React would take for a cleanup function.
    void list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])

  return (
    <Dialog title="Commands" onClose={onClose}>
      <input
        className="search" autoFocus aria-label="Command" placeholder="Type a command" value={query}
        onChange={(e) => { setQuery(e.target.value); setActive(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive(index + 1)
          else if (e.key === 'ArrowUp') setActive(index - 1)
          else if (e.key === 'Enter') run(found[index])
          else return
          e.preventDefault()
        }}
      />
      <div className="results" ref={list}>
        {found.map((c, i) => (
          <button key={c.name + i} className={i === index ? 'active' : ''} onClick={() => run(c)}>
            <span>{c.name}</span><span className="quiet">{c.shortcut}</span>
          </button>
        ))}
        {!found.length && <p className="quiet">No command found.</p>}
      </div>
    </Dialog>
  )
}
