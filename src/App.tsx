import { useEffect, useRef, useState } from 'react'
import { makeBacking } from './audio/backing'
import { Engine, TARGET_MS, type LatencyMode, type Measurement, type Take, type Verification } from './audio/engine'
import { encodeWav } from './audio/wav'

const REPO = 'https://github.com/yanickimhof/melo-studios'
const MAX_TAKES = 7 // plus the backing track: 8 tracks
const MAX_MINUTES = 10

type Activity = 'idle' | 'opening' | 'calibrating' | 'verifying' | 'recording' | 'playing' | 'exporting'

const ms = (v: number) => `${v.toLocaleString('en', { maximumFractionDigits: 1 })} ms`

function loadCalibration(key: string): Measurement | null {
  try {
    return JSON.parse(localStorage.getItem(`melo:calibration:${key}`) ?? 'null')
  } catch {
    return null
  }
}

function saveCalibration(key: string, value: Measurement) {
  try {
    localStorage.setItem(`melo:calibration:${key}`, JSON.stringify(value))
  } catch {
    // Private browsing: the calibration simply lasts until the page is closed.
  }
}

function download(data: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function App() {
  const engine = useRef<Engine | null>(null)
  const stopRecording = useRef<(() => void) | null>(null)
  const meter = useRef<HTMLDivElement>(null)
  const playToken = useRef(0)

  const [activity, setActivity] = useState<Activity>('idle')
  const [error, setError] = useState('')
  const [mode, setMode] = useState<LatencyMode>('interactive')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState('')
  const [calibration, setCalibration] = useState<Measurement | null>(null)
  // The browser may settle on a different delay each time audio starts.
  const [fromEarlierSession, setFromEarlierSession] = useState(false)
  const [verification, setVerification] = useState<Verification | null>(null)
  const [backing, setBacking] = useState<{ buffer: AudioBuffer; name: string; bpm: number } | null>(null)
  const [backingOn, setBackingOn] = useState(true)
  const [takes, setTakes] = useState<Take[]>([])

  useEffect(() => () => void engine.current?.close(), [])

  const ready = engine.current !== null && activity !== 'opening'
  const idle = activity === 'idle'

  async function run(next: Activity, work: () => Promise<void>) {
    setError('')
    setActivity(next)
    try {
      await work()
    } catch (e) {
      const denied = e instanceof DOMException && e.name === 'NotAllowedError'
      setError(denied ? 'Microphone access was denied. Allow it in your browser settings.' : (e as Error).message)
    } finally {
      setActivity('idle')
    }
  }

  const open = (nextMode = mode, nextDevice = deviceId) =>
    run('opening', async () => {
      const previousRate = engine.current?.ctx.sampleRate
      await engine.current?.close()
      engine.current = null
      const e = await Engine.open(nextMode, nextDevice || undefined)
      engine.current = e
      e.onLevel = (peak) => {
        if (meter.current) meter.current.style.transform = `scaleX(${Math.min(1, peak)})`
      }
      setMode(nextMode)
      setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'))
      setDeviceId(e.track.getSettings().deviceId ?? '')
      const saved = loadCalibration(e.setupKey)
      setCalibration(saved)
      setFromEarlierSession(saved !== null)
      setVerification(null)
      if (!backing || previousRate !== e.ctx.sampleRate) {
        setBacking({ buffer: makeBacking(e.ctx), name: 'Melo loop (100 BPM)', bpm: 100 })
      }
      if (location.hash === '#debug') Object.assign(window, { melo: e })
    })

  const calibrate = () =>
    run('calibrating', async () => {
      const e = engine.current!
      const result = await e.calibrate()
      saveCalibration(e.setupKey, result)
      setCalibration(result)
      setFromEarlierSession(false)
      setVerification(null)
    })

  const verify = () =>
    run('verifying', async () => setVerification(await engine.current!.verify(calibration!.latencyMs)))

  const importBacking = (file: File) =>
    run('opening', async () => {
      let buffer: AudioBuffer
      try {
        buffer = await engine.current!.ctx.decodeAudioData(await file.arrayBuffer())
      } catch {
        throw new Error('Your browser cannot read this audio file.')
      }
      if (buffer.duration > MAX_MINUTES * 60) throw new Error(`The track is longer than ${MAX_MINUTES} minutes.`)
      setBacking({ buffer, name: file.name, bpm: 100 })
    })

  const record = () =>
    run('recording', async () => {
      const e = engine.current!
      const compensationMs = calibration?.latencyMs ?? e.reportedLatencyMs
      const session = e.recordTake(backing!.buffer, takes, compensationMs, backing!.bpm)
      stopRecording.current = session.stop
      const { samples, missing } = await session.result
      stopRecording.current = null
      setTakes((all) => {
        const id = Math.max(0, ...all.map((t) => t.id)) + 1
        return [...all, { id, name: `Take ${id}`, raw: samples, compensationMs, nudgeMs: 0, gain: 1, muted: false, missing }]
      })
    })

  function togglePlay() {
    const token = ++playToken.current
    if (activity === 'playing') {
      engine.current!.stopPlayback()
      setActivity('idle')
      return
    }
    setError('')
    setActivity('playing')
    engine.current!.playAll(backingOn ? backing!.buffer : null, takes, () => {
      if (playToken.current === token) setActivity('idle')
    })
  }

  const exportMix = () =>
    run('exporting', async () => {
      const mix = await engine.current!.renderMix(backingOn ? backing!.buffer : null, takes)
      download(encodeWav([mix.getChannelData(0), mix.getChannelData(1)], mix.sampleRate), 'audio/wav', 'melo-mix.wav')
    })

  const exportTake = (take: Take) => {
    const buffer = engine.current!.takeBuffer(take)
    download(encodeWav([buffer.getChannelData(0)], buffer.sampleRate), 'audio/wav', `${take.name}.wav`)
  }

  const exportReport = () => {
    const { ctx, track } = engine.current!
    const report = {
      date: new Date().toISOString(),
      userAgent: navigator.userAgent,
      input: track.label,
      inputSettings: { ...track.getSettings(), deviceId: undefined, groupId: undefined },
      mode,
      sampleRate: ctx.sampleRate,
      baseLatencyMs: ctx.baseLatency * 1000,
      outputLatencyMs: (ctx.outputLatency || 0) * 1000,
      targetMs: TARGET_MS,
      calibration,
      calibrationFromEarlierSession: fromEarlierSession,
      verification,
    }
    download(JSON.stringify(report, null, 2), 'application/json', 'melo-latency.json')
  }

  const patch = (id: number, change: Partial<Take>) =>
    setTakes((all) => all.map((t) => (t.id === id ? { ...t, ...change } : t)))

  return (
    <main>
      <header>
        <h1>Melo Studios</h1>
        <p>Recording prototype: check that your take lands in time with the music.</p>
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      <section>
        <h2>1. Microphone</h2>
        {!ready ? (
          <>
            <p>Use wired headphones. Bluetooth adds a long, variable delay.</p>
            <button className="primary" disabled={!idle} onClick={() => open()}>
              {activity === 'opening' ? 'Opening…' : 'Enable microphone'}
            </button>
          </>
        ) : (
          <div className="row">
            <label>
              Input
              <select value={deviceId} disabled={!idle} onChange={(e) => open(mode, e.target.value)}>
                {devices.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>
                ))}
              </select>
            </label>
            <label>
              Buffer
              <select value={mode} disabled={!idle} onChange={(e) => open(e.target.value as LatencyMode)}>
                <option value="interactive">Standard</option>
                <option value="minimal">Minimal (may crackle)</option>
              </select>
            </label>
            <div className="meter" aria-hidden="true"><div ref={meter} /></div>
          </div>
        )}
      </section>

      {ready && (
        <>
          <section>
            <h2>2. Calibration</h2>
            <p>
              Hold one earcup against the microphone, or use your speakers. You will hear short sounds for a few
              seconds.
            </p>
            <div className="row">
              <button className={calibration && !fromEarlierSession ? '' : 'primary'} disabled={!idle} onClick={calibrate}>
                {activity === 'calibrating' ? 'Measuring…' : calibration ? 'Recalibrate' : 'Calibrate'}
              </button>
              <button disabled={!idle || !calibration} onClick={verify}>
                {activity === 'verifying' ? 'Checking (15 s)…' : 'Check alignment'}
              </button>
              <button disabled={!idle || !calibration} onClick={exportReport}>Download report</button>
            </div>
            <dl>
              <div>
                <dt>Measured delay</dt>
                <dd data-testid="latency">{calibration ? ms(calibration.latencyMs) : 'Not measured'}</dd>
              </div>
              <div>
                <dt>Spread</dt>
                <dd>{calibration ? ms(calibration.spreadMs) : '–'}</dd>
              </div>
              <div>
                <dt>Largest error after correction</dt>
                <dd data-testid="verification" className={verification ? (verification.passed ? 'good' : 'bad') : ''}>
                  {verification
                    ? `${ms(verification.maxErrorMs)} (${verification.passed ? 'on target' : `target: under ${TARGET_MS} ms`})`
                    : 'Not checked'}
                </dd>
              </div>
            </dl>
            {fromEarlierSession && (
              <p className="note">
                This measurement comes from an earlier session. The delay can change each time audio starts, so
                recalibrate before recording.
              </p>
            )}
            {calibration && !fromEarlierSession && calibration.spreadMs >= TARGET_MS && (
              <p className="bad">The delay changed during the measurement. Recalibrate to confirm the value.</p>
            )}
          </section>

          <section>
            <h2>3. Recording</h2>
            {!calibration && (
              <p className="note">
                Without calibration, the correction relies on the browser's own estimate
                ({ms(engine.current!.reportedLatencyMs)}), which is often inaccurate.
              </p>
            )}
            <div className="row">
              {activity === 'recording' ? (
                <button className="record" onClick={() => stopRecording.current?.()}>Stop recording</button>
              ) : (
                <button className="record" disabled={!idle || takes.length >= MAX_TAKES} onClick={record}>
                  Record a take
                </button>
              )}
              <button disabled={!idle && activity !== 'playing'} onClick={togglePlay}>
                {activity === 'playing' ? 'Stop' : 'Play all'}
              </button>
              <button disabled={!idle} onClick={exportMix}>Export mix (WAV)</button>
            </div>
            <p className="note">Four count-in clicks play before the take. Takes are kept in memory only: export them before closing the page.</p>

            <ul className="tracks">
              <li>
                <strong>{backing?.name}</strong>
                <label><input type="checkbox" checked={backingOn} disabled={!idle} onChange={(e) => setBackingOn(e.target.checked)} /> Include in mix</label>
                <label className="file">
                  Import a track
                  <input
                    type="file" accept="audio/*" disabled={!idle}
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file) void importBacking(file)
                    }}
                  />
                </label>
              </li>
              {takes.map((t) => (
                <li key={t.id} data-testid="take">
                  <strong>{t.name}</strong>
                  <label><input type="checkbox" checked={!t.muted} disabled={!idle} onChange={(e) => patch(t.id, { muted: !e.target.checked })} /> Audible</label>
                  <label>Volume <input type="range" min="0" max="2" step="0.05" value={t.gain} disabled={!idle} onChange={(e) => patch(t.id, { gain: +e.target.value })} /></label>
                  <label>
                    Move earlier (ms)
                    <input type="number" min="-200" max="200" value={t.nudgeMs} disabled={!idle} onChange={(e) => patch(t.id, { nudgeMs: Math.max(-200, Math.min(200, +e.target.value || 0)) })} />
                  </label>
                  <button disabled={!idle} onClick={() => exportTake(t)}>WAV</button>
                  <button disabled={!idle} onClick={() => setTakes((all) => all.filter((x) => x.id !== t.id))}>Delete</button>
                  {t.missing > 0 && <span className="bad">Microphone signal dropped out during the take</span>}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <footer>
        <h2>About</h2>
        <p>
          Melo Studios is a free, open source music studio built by its community. Your recordings stay on your device:
          no account, no ads.
        </p>
        <p>
          <a href={REPO}>Source code</a> · <a href={`${REPO}/blob/main/CONTRIBUTING.md`}>Get involved</a> ·{' '}
          <a href={`${REPO}/issues`}>Report a problem</a> · <a href={`${REPO}/blob/main/LICENSE`}>MPL 2.0 license</a> ·{' '}
          <a href="./third-party-licenses.txt">Third-party licenses</a>
        </p>
      </footer>
    </main>
  )
}
