import { calibrate, verify, type Measurement, type Verification } from '../audio/calibration'
import { concat, Microphone } from '../audio/microphone'
import { encodeWav } from '../audio/wav'
import { packProject, PROJECT_EXTENSION, unpackProject, usedAssets, zipFiles } from './archive'
import { decodeAudio, encodeAudio, EXPORT_FORMATS, type ExportFormat } from './codecs'
import * as edits from './edit'
import { History } from './history'
import { Mixer, reverbTail } from './mixer'
import { MIN_CLIP, newId, newProject, newTrack, parseProject, projectDuration, type Asset, type Project } from './model'
import { appendPeaks, computePeaks, type Peaks } from './peaks'
import { scheduleTrack } from './schedule'
import { Storage, type ProjectSummary, type RecordingSession } from './storage'
import { Transport } from './transport'

const SAVE_DELAY_MS = 400

export interface StudioState {
  project: Project
  playing: boolean
  /** Track being recorded, if any. */
  recordingTrackId: string | null
  metronome: boolean
  canUndo: boolean
  canRedo: boolean
  saving: 'saved' | 'saving' | 'failed'
  /** Last background problem to show, such as a full disk. */
  problem: string | null
  microphone: string | null
  calibration: Measurement | null
  /** Takes rescued from an interrupted session when the project was opened. */
  recovered: number
}

export interface ImportResult {
  imported: number
  failed: { name: string; reason: string }[]
}

/**
 * The whole studio without any interface. A UI subscribes to `state` (it is immutable, so it fits
 * React's `useSyncExternalStore`), calls the methods, and reads `position`, `level()` and `peaks()`
 * once per frame.
 */
export class Studio {
  private listeners = new Set<() => void>()
  private buffers = new Map<string, AudioBuffer>()
  private peakCache = new Map<string, Peaks>()
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private saveQueue: Promise<void> = Promise.resolve()
  private releaseLock: () => void = () => {}
  private mic: Microphone | null = null
  private stopTake: (() => void) | null = null
  private take: Promise<void> | null = null
  private livePeaks: number[] = []
  private readonly transport: Transport
  private current: StudioState

  private constructor(
    private readonly ctx: AudioContext,
    private readonly mixer: Mixer,
    private readonly storage: Storage,
    private history: History<Project>,
  ) {
    this.transport = new Transport(ctx, mixer, (id) => this.buffers.get(id))
    this.transport.onEnd = () => this.set({ playing: false })
    this.current = {
      project: history.present,
      playing: false,
      recordingTrackId: null,
      metronome: false,
      canUndo: false,
      canRedo: false,
      saving: 'saved',
      problem: null,
      microphone: null,
      calibration: null,
      recovered: 0,
    }
    document.addEventListener('visibilitychange', this.onHide)
  }

  /** Starts the studio with a new, empty project. */
  static async create(options: { database?: string; latencyHint?: AudioContextLatencyCategory | number } = {}): Promise<Studio> {
    const storage = await Storage.open(options.database)
    const ctx = new AudioContext({ latencyHint: options.latencyHint ?? 'interactive' })
    const studio = new Studio(ctx, await Mixer.create(ctx), storage, new History(newProject()))
    await studio.adopt(studio.project, false)
    // Ask the browser not to evict the projects when it runs low on space.
    void navigator.storage?.persist?.()
    return studio
  }

  async dispose() {
    await this.stop()
    await this.flush()
    document.removeEventListener('visibilitychange', this.onHide)
    this.mic?.close()
    this.releaseLock()
    await this.ctx.close()
    this.storage.close()
  }

  // --- State -----------------------------------------------------------------------------------

  get state(): StudioState {
    return this.current
  }

  get project(): Project {
    return this.history.present
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  dismissProblem() {
    this.set({ problem: null })
  }

  private set(change: Partial<StudioState>) {
    this.current = { ...this.current, ...change }
    for (const listener of this.listeners) listener()
  }

  // --- Editing ---------------------------------------------------------------------------------

  /**
   * Applies one of the functions of `edit.ts`, or any pure change to the project. During a drag,
   * pass the same `group` every time and compute from the state before the drag; finish with
   * `endGesture()`. The whole drag is then a single undo step.
   */
  edit(change: (p: Project) => Project, group?: string) {
    this.history.apply(change, group ?? null)
    this.projectChanged()
  }

  endGesture() {
    this.history.endGroup()
  }

  undo() {
    this.history.undo()
    this.projectChanged()
  }

  redo() {
    this.history.redo()
    this.projectChanged()
  }

  private projectChanged() {
    const { project } = this
    if (project !== this.current.project) {
      this.mixer.update(project)
      this.transport.update(project)
      this.scheduleSave()
    }
    this.set({ project, canUndo: this.history.canUndo, canRedo: this.history.canRedo })
  }

  // --- Playback --------------------------------------------------------------------------------

  /** What the listener hears right now, in seconds. */
  get position(): number {
    return this.transport.position
  }

  async play() {
    if (this.current.playing) return
    await this.ctx.resume()
    let from = this.transport.position
    if (!this.project.loop.on && from >= projectDuration(this.project)) from = 0
    this.transport.play(this.project, from, { metronome: this.current.metronome, loop: this.project.loop.on })
    this.set({ playing: true })
  }

  /** Stops playback, and closes the take if one is being recorded. */
  async stop() {
    if (this.stopTake) {
      this.stopTake()
      await this.take
      return
    }
    this.transport.stop()
    this.set({ playing: false })
  }

  seek(position: number) {
    if (!this.current.recordingTrackId) this.transport.seek(position)
  }

  setMetronome(metronome: boolean) {
    this.set({ metronome })
    if (this.current.playing && !this.current.recordingTrackId) {
      const at = this.transport.stop()
      this.transport.play(this.project, at, { metronome, loop: this.project.loop.on })
    }
  }

  /** Peak level of a track, or of the mix. Linear, 1 is full scale. */
  level(trackId?: string): number {
    return this.mixer.level(trackId)
  }

  /** Waveform of an audio file of the project, once loaded. */
  peaks(assetId: string): Peaks | undefined {
    let peaks = this.peakCache.get(assetId)
    const buffer = this.buffers.get(assetId)
    if (!peaks && buffer) this.peakCache.set(assetId, (peaks = computePeaks(buffer)))
    return peaks
  }

  /** Waveform of the take in progress, as [min, max] pairs. */
  get recordingPeaks(): readonly number[] {
    return this.livePeaks
  }

  // --- Microphone ------------------------------------------------------------------------------

  async openMicrophone(deviceId?: string, onLevel?: (peak: number) => void) {
    this.refuseWhileRecording()
    this.mic?.close()
    this.mic = null
    this.set({ microphone: null, calibration: null })
    await this.ctx.resume()
    this.mic = await Microphone.open(this.ctx, deviceId)
    if (onLevel) this.mic.onLevel = onLevel
    this.set({ microphone: this.mic.track.label || 'Microphone' })
  }

  async calibrate(): Promise<Measurement> {
    this.refuseWhileRecording()
    await this.stop()
    const calibration = await calibrate(this.requireMic())
    this.set({ calibration })
    return calibration
  }

  async verifyCalibration(): Promise<Verification> {
    this.refuseWhileRecording()
    if (!this.current.calibration) throw new Error('Calibrate first.')
    await this.stop()
    return verify(this.requireMic(), this.current.calibration.latencyMs)
  }

  /**
   * Records on a track from the current position, over the rest of the song. Resolves once the
   * recording has started; `stop()` ends the take and puts it on the timeline.
   */
  async record(trackId: string, options: { countInBars?: number } = {}) {
    this.refuseWhileRecording()
    const mic = this.requireMic()
    if (!this.project.tracks.some((t) => t.id === trackId)) throw new Error('Unknown track.')
    await this.ctx.resume()
    const from = this.transport.stop()
    const sr = this.ctx.sampleRate
    const latency = (this.current.calibration?.latencyMs ?? mic.reportedLatencyMs) / 1000
    const session: RecordingSession = {
      id: newId(), projectId: this.project.id, trackId, sampleRate: sr, start: from, latency,
    }
    this.livePeaks = []
    this.set({ recordingTrackId: trackId, playing: true })
    try {
      await this.storage.startSession(session)
    } catch (e) {
      this.set({ recordingTrackId: null, playing: false })
      throw e
    }

    const at = this.transport.play(this.project, from, {
      metronome: this.current.metronome,
      loop: false,
      countIn: Math.round((options.countInBars ?? 0) * this.project.beatsPerBar),
      openEnded: true,
    })

    // Written about once per second, so a crash loses a second at most.
    let waiting: Float32Array[] = []
    let index = 0
    let writes: Promise<unknown> = Promise.resolve()
    const write = () => {
      if (!waiting.length) return
      const samples = concat(waiting)
      waiting = []
      const n = index++
      writes = writes.then(() => this.storage.appendChunk(session.id, n, samples)).catch((e) => this.fail(e))
    }
    const capture = mic.record(Math.round(at * sr), undefined, (chunk) => {
      appendPeaks(this.livePeaks, chunk)
      waiting.push(chunk)
      if (waiting.reduce((n, c) => n + c.length, 0) >= sr) write()
    })

    this.stopTake = () => {
      this.stopTake = null
      this.transport.stop()
      // The last notes are still on their way in: wait for them.
      mic.stop(Math.round((Math.max(this.ctx.currentTime, at) + latency) * sr))
    }
    this.take = (async () => {
      try {
        const { samples, missing } = await capture
        write()
        await writes
        if (missing > sr / 100) this.set({ problem: 'The microphone signal dropped out during this take.' })
        await this.keepTake(session, samples)
      } catch (e) {
        this.fail(e)
      } finally {
        // Reached early when the microphone is unplugged or replaced.
        if (this.stopTake) this.transport.stop()
        this.stopTake = null
        this.take = null
        this.set({ recordingTrackId: null, playing: false })
      }
    })()
  }

  /**
   * Places a take on its track. The start of the recording, before the music came back through
   * the microphone, is hidden by the clip offset rather than deleted: timing stays adjustable.
   */
  private async keepTake(session: RecordingSession, samples: Float32Array) {
    const duration = samples.length / session.sampleRate
    if (duration - session.latency >= MIN_CLIP) {
      const number = Object.values(this.project.assets).filter((a) => a.name.startsWith('Take ')).length + 1
      const file = new Blob([encodeWav([samples], session.sampleRate, 32)], { type: 'audio/wav' })
      const asset = await this.storeAsset(file, `Take ${number}`)
      this.edit((p) => {
        const exists = p.tracks.some((t) => t.id === session.trackId)
        const track = exists ? null : newTrack('Recovered take', p.tracks.length)
        const next = edits.addAsset(track ? edits.addTrack(p, track) : p, asset)
        return edits.addClip(next, track?.id ?? session.trackId, {
          assetId: asset.id, start: session.start, offset: session.latency,
        })
      })
      await this.flush()
      if (this.current.saving === 'failed') return // Keep the safety copy.
    }
    await this.storage.endSession(session.id)
  }

  private requireMic(): Microphone {
    if (!this.mic) throw new Error('Choose a microphone first.')
    return this.mic
  }

  private refuseWhileRecording() {
    if (this.current.recordingTrackId) throw new Error('Stop the recording first.')
  }

  // --- Audio files -----------------------------------------------------------------------------

  private async storeAsset(file: Blob, name: string): Promise<Asset> {
    const buffer = await decodeAudio(this.ctx, file)
    const asset: Asset = {
      id: newId(), name, type: file.type.startsWith('audio/') ? file.type : 'audio/wav', duration: buffer.duration,
    }
    await this.storage.saveAudio(this.project.id, asset.id, file)
    this.buffers.set(asset.id, buffer)
    return asset
  }

  /** Imports files, each on its own new track, all starting at the same point. One undo step. */
  async importFiles(files: File[], start = 0): Promise<ImportResult> {
    const failed: ImportResult['failed'] = []
    const assets: Asset[] = []
    // One at a time: decoding a dozen songs together would exhaust a phone's memory.
    for (const file of files) {
      try {
        const asset = await this.storeAsset(file, file.name.replace(/\.[^.]+$/, '') || file.name)
        if (asset.duration < MIN_CLIP) throw new Error('This file contains no audio.')
        assets.push(asset)
      } catch (e) {
        failed.push({ name: file.name, reason: (e as Error).message })
      }
    }
    if (assets.length) {
      this.edit((p) =>
        assets.reduce((next, asset) => {
          const track = newTrack(asset.name.slice(0, 200), next.tracks.length)
          return edits.addClip(edits.addTrack(edits.addAsset(next, asset), track), track.id, { assetId: asset.id, start })
        }, p),
      )
    }
    return { imported: assets.length, failed }
  }

  // --- Export ----------------------------------------------------------------------------------

  /** Renders faster than real time through the same mixer as playback. */
  async render(project = this.project): Promise<AudioBuffer> {
    const duration = projectDuration(project)
    if (!duration) throw new Error('There is nothing to export yet.')
    const sr = this.ctx.sampleRate
    const offline = new OfflineAudioContext(2, Math.ceil((duration + reverbTail(project)) * sr), sr)
    const mixer = await Mixer.create(offline)
    mixer.update(project, false)
    const segment = { at: 0, from: 0, to: duration }
    for (const track of project.tracks) scheduleTrack(offline, mixer.input(track.id), track, (id) => this.buffers.get(id), segment)
    return offline.startRendering()
  }

  async exportMix(format: ExportFormat, kbps?: number): Promise<File> {
    const file = await encodeAudio(await this.render(), format, kbps)
    return new File([file], `${this.fileName}.${EXPORT_FORMATS[format].extension}`, { type: file.type })
  }

  /** One file per track, all of the same length, in a ZIP. Muted tracks are included. */
  async exportStems(format: ExportFormat): Promise<File> {
    const duration = projectDuration(this.project)
    const files: { path: string; data: Blob }[] = []
    for (const [i, track] of this.project.tracks.entries()) {
      if (!track.clips.length) continue
      const alone: Project = {
        ...this.project,
        tracks: this.project.tracks.map((t) => (t === track ? { ...t, muted: false, solo: true } : { ...t, solo: false })),
      }
      const buffer = await this.render(alone)
      const path = `${String(i + 1).padStart(2, '0')} ${safeName(track.name)}.${EXPORT_FORMATS[format].extension}`
      files.push({ path, data: await encodeAudio(buffer, format) })
    }
    if (!duration) throw new Error('There is nothing to export yet.')
    return new File([await zipFiles(files)], `${this.fileName} - stems.zip`, { type: 'application/zip' })
  }

  /** The complete project in a single file, to back up or share. */
  async exportProject(): Promise<File> {
    await this.flush()
    const { project } = this
    const file = await packProject(project, (id) => this.storage.loadAudio(project.id, id))
    return new File([file], `${this.fileName}.${PROJECT_EXTENSION}`, { type: 'application/zip' })
  }

  private get fileName() {
    return safeName(this.project.name)
  }

  // --- Projects --------------------------------------------------------------------------------

  listProjects(): Promise<ProjectSummary[]> {
    return this.storage.listProjects()
  }

  async createProject(name?: string) {
    await this.leave()
    await this.adopt(newProject(name), false)
  }

  async openProject(id: string) {
    if (id === this.project.id) return
    const project = parseProject(await this.storage.loadProject(id))
    await this.leave()
    await this.adopt(project, true)
  }

  /** Opens a `.melo` file as a new project. */
  async importProject(file: Blob) {
    const { project, audio } = await unpackProject(file)
    await this.leave()
    try {
      for (const [id, data] of audio) await this.storage.saveAudio(project.id, id, data)
      await this.storage.saveProject(project)
    } catch (e) {
      await this.storage.deleteProject(project.id)
      throw e
    }
    await this.adopt(project, true)
  }

  async deleteProject(id: string) {
    if (id === this.project.id) throw new Error('Open another project before deleting this one.')
    const release = await lock(id)
    if (!release) throw new Error('This project is open in another tab.')
    await this.storage.deleteProject(id)
    release()
  }

  private async leave() {
    await this.stop()
    await this.flush()
    if (this.current.saving === 'failed') throw new Error('The current project could not be saved. Export it before opening another one.')
  }

  /** Makes a project the current one. The previous one stays in place if anything goes wrong. */
  private async adopt(project: Project, stored: boolean) {
    const release = await lock(project.id)
    if (!release) throw new Error('This project is already open in another tab.')
    const buffers = new Map<string, AudioBuffer>()
    let sessions: RecordingSession[] = []
    const missing: string[] = []
    try {
      if (stored) {
        const used = usedAssets(project)
        sessions = await this.storage.listSessions(project.id)
        await this.storage.pruneAudio(project.id, used)
        for (const id of used) {
          const file = await this.storage.loadAudio(project.id, id)
          if (file) buffers.set(id, await decodeAudio(this.ctx, file))
          else missing.push(project.assets[id].name)
        }
      }
    } catch (e) {
      release()
      throw e
    }
    this.releaseLock()
    this.releaseLock = release
    this.buffers = buffers
    this.peakCache.clear()
    this.history = new History(project)
    this.transport.seek(0)
    this.transport.update(project)
    this.mixer.update(project, false)
    this.set({
      project, canUndo: false, canRedo: false, saving: 'saved', recovered: 0,
      problem: missing.length ? `Some audio is missing on this device: ${missing.join(', ')}.` : null,
    })

    let recovered = 0
    for (const session of sessions) {
      const samples = concat(await this.storage.loadChunks(session.id))
      const before = this.project
      await this.keepTake(session, samples)
      if (this.project !== before) recovered++
    }
    if (recovered) this.set({ recovered })
  }

  // --- Saving ----------------------------------------------------------------------------------

  private onHide = () => {
    if (document.visibilityState === 'hidden') void this.flush()
  }

  private scheduleSave() {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY_MS)
    if (this.current.saving !== 'saving') this.set({ saving: 'saving' })
  }

  /** Writes pending changes now. */
  flush(): Promise<void> {
    clearTimeout(this.saveTimer)
    if (this.current.saving === 'saved') return this.saveQueue
    const { project } = this
    this.saveQueue = this.saveQueue.then(async () => {
      try {
        await this.storage.saveProject(project)
        if (this.project === project) this.set({ saving: 'saved' })
      } catch (e) {
        this.set({ saving: 'failed' })
        this.fail(e)
      }
    })
    return this.saveQueue
  }

  private fail(e: unknown) {
    this.set({ problem: e instanceof Error ? e.message : String(e) })
  }
}

const safeName = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_').trim() || 'Untitled'

/** Prevents two tabs from editing, and overwriting, the same project. */
async function lock(projectId: string): Promise<(() => void) | null> {
  if (!navigator.locks) return () => {}
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(`melo:${projectId}`, { ifAvailable: true }, (held) => {
        if (!held) return resolve(null)
        return new Promise<void>((release) => resolve(release))
      })
      .catch(reject)
  })
}
