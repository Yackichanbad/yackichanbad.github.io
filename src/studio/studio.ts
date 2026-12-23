import { calibrate, verify, type Measurement, type Verification } from '../audio/calibration'
import { concat, Microphone, type InputChannel } from '../audio/microphone'
import { encodeWav } from '../audio/wav'
import { packProject, PROJECT_EXTENSION, unpackProject, usedAssets, zipFiles } from './archive'
import { decodeAudio, encodeAudio, EXPORT_FORMATS, type ExportFormat } from './codecs'
import * as edits from './edit'
import { folderSupported, FolderStore, pickFolder, type FolderHandle } from './folder'
import { History } from './history'
import { Mixer, effectsTail } from './mixer'
import { MIN_CLIP, newId, newProject, newTrack, parseProject, projectDuration, type Asset, type Project } from './model'
import { appendPeaks, computePeaks, type Peaks } from './peaks'
import { scheduleTrack } from './schedule'
import { Storage, type ProjectStore, type ProjectSummary, type RecordingSession } from './storage'
import { MIN_LOOP, Transport } from './transport'
import { Tuner } from './tuner'

const SAVE_DELAY_MS = 400
const FOLDER_SETTING = 'folder'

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
  /** Name of the folder of the computer where projects are kept, or null for the browser's storage. */
  folder: string | null
  /** The folder is known but not available, usually because the browser wants a click first: `reconnectFolder`. */
  folderNeedsPermission: boolean
  /** Audio devices. Browsers hide their names until the microphone has been allowed once. */
  inputs: AudioDevice[]
  outputs: AudioDevice[]
  /** Name of the open microphone, or null. */
  microphone: string | null
  /** How many channels it has, and the one being recorded (null: all of them, mixed). */
  inputChannels: number
  inputChannel: InputChannel
  /** Chosen output device, or '' for the default one. */
  outputId: string
  /**
   * Set when the sound leaves through another device than the microphone, although the microphone has
   * an output of its own. Two devices have two clocks that slowly drift apart: suggest this output.
   */
  suggestedOutput: AudioDevice | null
  calibration: Measurement | null
  /** Pitch correction is being prepared: until it is ready, tracks play their previous version. */
  tuning: boolean
  /** Track through which the singer hears the microphone, or null. */
  monitoringTrackId: string | null
  /** Takes rescued from an interrupted session when the project was opened. */
  recovered: number
}

export interface AudioDevice {
  id: string
  name: string
  /** The same for the input and the output of one physical device, where the browser knows. */
  group: string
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
  private projects: ProjectStore
  private mic: Microphone | null = null
  private slippedAtCalibration = 0
  private stopTake: (() => void) | null = null
  private take: Promise<void> | null = null
  private livePeaks: number[] = []
  private monitor: AudioNode | null = null
  private readonly transport: Transport
  private readonly tuner: Tuner
  private current: StudioState

  private constructor(
    private readonly ctx: AudioContext,
    private readonly mixer: Mixer,
    private readonly storage: Storage,
    private history: History<Project>,
  ) {
    this.projects = storage
    this.tuner = new Tuner((id) => this.buffers.get(id))
    this.tuner.onReady = (trackId) => this.transport.refresh(trackId)
    this.tuner.onBusy = (tuning) => {
      if (this.current.tuning !== tuning) this.set({ tuning })
    }
    this.tuner.onError = (e) => this.fail(e)
    this.transport = new Transport(ctx, mixer, (id, track) => this.tuner.buffer(track, id))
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
      folder: null,
      folderNeedsPermission: false,
      inputs: [],
      outputs: [],
      microphone: null,
      inputChannels: 0,
      inputChannel: null,
      outputId: '',
      suggestedOutput: null,
      calibration: null,
      monitoringTrackId: null,
      tuning: false,
      recovered: 0,
    }
    document.addEventListener('visibilitychange', this.onHide)
    navigator.mediaDevices?.addEventListener('devicechange', this.listDevices)
    void this.listDevices()
  }

  /** Starts the studio with a new, empty project. */
  static async create(options: { database?: string; latencyHint?: AudioContextLatencyCategory | number } = {}): Promise<Studio> {
    const storage = await Storage.open(options.database)
    const ctx = new AudioContext({ latencyHint: options.latencyHint ?? 'interactive' })
    const studio = new Studio(ctx, await Mixer.create(ctx), storage, new History(newProject()))
    await studio.adopt(studio.project, false)
    await studio.restoreFolder()
    // Ask the browser not to evict the projects when it runs low on space.
    void navigator.storage?.persist?.()
    return studio
  }

  async dispose() {
    await this.stop()
    await this.flush()
    document.removeEventListener('visibilitychange', this.onHide)
    navigator.mediaDevices?.removeEventListener('devicechange', this.listDevices)
    this.mic?.close()
    this.tuner.reset()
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
      const { monitoringTrackId } = this.current
      if (monitoringTrackId && !project.tracks.some((t) => t.id === monitoringTrackId)) this.setMonitoring(null)
      this.mixer.update(project)
      this.tuner.prepare(project)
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

  async openMicrophone(deviceId?: string) {
    this.refuseWhileRecording()
    this.closeMicrophone()
    await this.ctx.resume()
    const mic = await Microphone.open(this.ctx, deviceId)
    this.mic = mic
    mic.onLost = () => {
      if (this.mic !== mic) return
      this.closeMicrophone() // Ends the take in progress, which is kept.
      this.set({ problem: 'The microphone was disconnected.' })
    }
    this.set({ microphone: mic.track.label || 'Microphone', inputChannels: mic.channels, inputChannel: null })
    await this.listDevices()
  }

  closeMicrophone() {
    this.mic?.close()
    this.mic = null
    this.monitor = null
    this.set({ microphone: null, inputChannels: 0, inputChannel: null, calibration: null, monitoringTrackId: null })
  }

  /** Audio interfaces carry the microphone and the instrument on separate channels: pick one. */
  setInputChannel(inputChannel: InputChannel) {
    this.refuseWhileRecording()
    this.requireMic().selectChannel(inputChannel)
    this.set({ inputChannel })
  }

  /** Peak level of the microphone, or of one of its channels to help find the right one. */
  inputLevel(channel: InputChannel = this.current.inputChannel): number {
    const { mic } = this
    if (!mic) return 0
    if (channel !== null) return mic.level(channel)
    return Math.max(...Array.from({ length: mic.channels }, (_, i) => mic.level(i)))
  }

  /**
   * Listens while the musician plays or sings, then picks the channel that is clearly the loudest.
   * Returns false, and changes nothing, when none stands out.
   */
  async detectInputChannel(seconds = 3): Promise<boolean> {
    const mic = this.requireMic()
    const peaks = Array.from({ length: mic.channels }, () => 0)
    for (const end = performance.now() + seconds * 1000; performance.now() < end; ) {
      peaks.forEach((peak, i) => (peaks[i] = Math.max(peak, mic.level(i))))
      await new Promise((resolve) => setTimeout(resolve, 15))
    }
    const channel = loudestChannel(peaks)
    if (channel === null || mic !== this.mic) return false
    this.setInputChannel(channel)
    return true
  }

  /** Facts about the audio device, for a latency report. Latencies are in seconds. */
  get audioInfo() {
    const { sampleRate, baseLatency, outputLatency } = this.ctx
    return { sampleRate, baseLatency, outputLatency: outputLatency || 0 }
  }

  /** Whether this browser lets a page choose where the sound goes. */
  readonly canChooseOutput = 'setSinkId' in AudioContext.prototype

  /** Sends the sound to a device, or to the default one with ''. Calibrate again afterwards. */
  async setOutput(outputId: string) {
    this.refuseWhileRecording()
    if (!this.canChooseOutput) throw new Error('This browser always plays through the default output of the computer.')
    await this.stop()
    await (this.ctx as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(outputId)
    this.set({ outputId, calibration: null })
    await this.listDevices()
  }

  private listDevices = async () => {
    const all = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? []
    const of = (kind: MediaDeviceKind, label: string) =>
      all.filter((d) => d.kind === kind && d.deviceId).map((d, i) => ({ id: d.deviceId, name: d.label || `${label} ${i + 1}`, group: d.groupId }))
    const inputs = of('audioinput', 'Microphone')
    const outputs = of('audiooutput', 'Output')
    const microphone = inputs.find((d) => d.id === this.mic?.track.getSettings().deviceId)
    this.set({ inputs, outputs, suggestedOutput: suggestOutput(microphone, outputs, this.current.outputId) })
  }

  /**
   * Plays the microphone back through the effects of a track. The delay is that of the browser,
   * often noticeable (see `monitoringDelayMs`): offer it as an option, and only with headphones.
   */
  setMonitoring(trackId: string | null) {
    const { source } = this.requireMic()
    if (this.monitor) source.disconnect(this.monitor)
    this.monitor = trackId === null ? null : this.mixer.input(trackId)
    if (this.monitor) source.connect(this.monitor)
    this.set({ monitoringTrackId: trackId })
  }

  /** What singers would hear between their voice and its return in the headphones. */
  get monitoringDelayMs(): number | null {
    return this.mic && this.latencyMs(this.mic)
  }

  private latencyMs(mic: Microphone): number {
    const { calibration } = this.current
    if (!calibration) return mic.reportedLatencyMs
    return calibration.latencyMs + ((mic.slipped - this.slippedAtCalibration) / this.ctx.sampleRate) * 1000
  }

  async calibrate(): Promise<Measurement> {
    this.refuseWhileRecording()
    await this.stop()
    if (this.monitor) this.setMonitoring(null) // It would feed the test signal back.
    const mic = this.requireMic()
    const calibration = await calibrate(mic)
    this.slippedAtCalibration = mic.slipped
    this.set({ calibration })
    return calibration
  }

  async verifyCalibration(): Promise<Verification> {
    this.refuseWhileRecording()
    if (!this.current.calibration) throw new Error('Calibrate first.')
    await this.stop()
    if (this.monitor) this.setMonitoring(null)
    const mic = this.requireMic()
    return verify(mic, this.latencyMs(mic))
  }

  /**
   * Records on a track from the current position. What the track already holds stays silent.
   * With the loop on, each pass becomes a separate take. Resolves once the recording has started;
   * `stop()` ends it, keeps every take and plays the last complete one.
   */
  async record(trackId: string, options: { countInBars?: number } = {}) {
    this.refuseWhileRecording()
    const mic = this.requireMic()
    if (!this.project.tracks.some((t) => t.id === trackId)) throw new Error('Unknown track.')
    await this.ctx.resume()
    const { loop } = this.project
    const looping = loop.on && loop.end - loop.start >= MIN_LOOP
    const from = looping ? loop.start : this.transport.stop()
    this.transport.stop()
    const sr = this.ctx.sampleRate
    const latency = this.latencyMs(mic) / 1000
    const { slipped } = mic
    const session: RecordingSession = {
      id: newId(), projectId: this.project.id, trackId, sampleRate: sr, start: from, latency,
      loop: looping ? { start: loop.start, end: loop.end } : null,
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
      loop: looping,
      silentTrackId: trackId,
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
      mic.stop(Math.round((Math.max(this.ctx.currentTime, at) + this.latencyMs(mic) / 1000) * sr))
    }
    this.take = (async () => {
      try {
        const { samples, missing, slippedBefore } = await capture
        write()
        await writes
        if (missing > sr / 100) this.set({ problem: 'The microphone signal dropped out during this take.' })
        // The delay may have grown during the count-in.
        await this.keepTake({ ...session, latency: latency + (slippedBefore - slipped) / sr }, samples)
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
    const passes = splitPasses(session, duration)
    if (passes.length) {
      const file = new Blob([encodeWav([samples], session.sampleRate, 32)], { type: 'audio/wav' })
      const asset = await this.storeAsset(file, 'Recording')
      this.edit((p) => {
        const exists = p.tracks.some((t) => t.id === session.trackId)
        const track = exists ? null : newTrack('Recovered take', p.tracks.length)
        const next = edits.addAsset(track ? edits.addTrack(p, track) : p, asset)
        const takes = passes.map((pass) => ({ ...pass, assetId: asset.id }))
        // An unfinished last pass is kept as a take, but it should not replace a complete one.
        const last = passes[passes.length - 1]
        const cutShort = passes.length > 1 && last.duration < passes[0].duration - 0.05
        return edits.addTakes(next, track?.id ?? session.trackId, takes, passes.length - (cutShort ? 2 : 1))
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
    await this.projects.saveAudio(this.project, asset, file)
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
    const buffers = await this.tuner.complete(project)
    const offline = new OfflineAudioContext(2, Math.ceil((duration + effectsTail(project)) * sr), sr)
    const mixer = await Mixer.create(offline)
    mixer.update(project, false)
    const segment = { at: 0, from: 0, to: duration }
    for (const track of project.tracks) scheduleTrack(offline, mixer.input(track.id), track, buffers, segment)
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
    const file = await packProject(project, (id) => this.projects.loadAudio(project.id, id))
    return new File([file], `${this.fileName}.${PROJECT_EXTENSION}`, { type: 'application/zip' })
  }

  private get fileName() {
    return safeName(this.project.name)
  }

  // --- Projects --------------------------------------------------------------------------------

  listProjects(): Promise<ProjectSummary[]> {
    return this.projects.listProjects()
  }

  async createProject(name?: string) {
    await this.leave()
    await this.adopt(newProject(name), false)
  }

  async openProject(id: string) {
    if (id === this.project.id) return
    const project = parseProject(await this.projects.loadProject(id))
    await this.leave()
    await this.adopt(project, true)
  }

  /** Opens a `.melo` file as a new project. */
  async importProject(file: Blob) {
    const { project, audio } = await unpackProject(file)
    await this.leave()
    try {
      for (const [id, data] of audio) await this.projects.saveAudio(project, project.assets[id], data)
      await this.projects.saveProject(project)
    } catch (e) {
      await this.projects.deleteProject(project.id)
      throw e
    }
    await this.adopt(project, true)
  }

  async deleteProject(id: string) {
    if (id === this.project.id) throw new Error('Open another project before deleting this one.')
    const release = await lock(id)
    if (!release) throw new Error('This project is open in another tab.')
    try {
      await this.projects.deleteProject(id)
    } finally {
      release()
    }
  }

  // --- Folder of the computer ------------------------------------------------------------------

  /** Whether projects can be kept in a folder of the computer: Chrome and Edge only. */
  readonly folderSupported = folderSupported

  /**
   * Asks for a folder and keeps every project there from now on. Projects so far kept in the
   * browser move to it. Call it from a click. Returns false if the person changes their mind.
   */
  async chooseFolder(): Promise<boolean> {
    this.refuseWhileRecording()
    const handle = await pickFolder()
    if (!handle) return false
    await this.connectFolder(handle)
    await this.storage.saveSetting(FOLDER_SETTING, handle)
    return true
  }

  /** Asks again for access to the folder used last time. Call it from a click. */
  async reconnectFolder(): Promise<boolean> {
    this.refuseWhileRecording()
    const handle = (await this.storage.loadSetting(FOLDER_SETTING)) as FolderHandle | undefined
    if (!handle || (await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') return false
    await this.connectFolder(handle)
    return true
  }

  /** Goes back to the storage of the browser. The folder and its projects stay as they are. */
  async forgetFolder() {
    await this.leave()
    if (this.projects !== this.storage) {
      this.projects = this.storage
      await this.adopt(newProject(), false)
    }
    await this.storage.saveSetting(FOLDER_SETTING, undefined)
    this.set({ folder: null, folderNeedsPermission: false })
  }

  private async restoreFolder() {
    const handle = (await this.storage.loadSetting(FOLDER_SETTING)) as FolderHandle | undefined
    if (!handle) return
    if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') {
      await this.connectFolder(handle).catch((e) => {
        this.set({ folderNeedsPermission: true })
        this.fail(e)
      })
    } else this.set({ folderNeedsPermission: true })
  }

  private async connectFolder(handle: FolderHandle) {
    await this.leave()
    const store = new FolderStore(handle)
    await store.listProjects() // Fails now, rather than at the first save, if the folder is gone.
    if (this.projects !== this.storage) await this.adopt(newProject(), false)
    else await this.moveProjects(store)
    this.projects = store
    this.set({ folder: handle.name, folderNeedsPermission: false })
  }

  /** Moves projects from the browser to a folder. Each is removed only once its copy is complete. */
  private async moveProjects(to: FolderStore) {
    const all = await this.storage.listProjects()
    const current = all.find((p) => p.id === this.project.id)
    if (current) {
      await this.moveProject(this.project, to)
      // Undo could bring back audio that was not in use, and so not moved.
      this.history = new History(this.project)
      this.set({ canUndo: false, canRedo: false })
    }
    for (const { id, name } of all) {
      if (id === current?.id) continue
      const release = await lock(id)
      if (!release) continue // Open in another tab: it will move next time.
      try {
        const project = parseProject(await this.storage.loadProject(id))
        // After an interrupted move, the copy may have been edited since: keep both.
        const copy = await to.loadProject(id).catch(() => null)
        const edited = copy !== null && JSON.stringify(copy) !== JSON.stringify(project)
        await this.moveProject(edited ? { ...project, id: newId() } : project, to, id)
      } catch (e) {
        this.fail(new Error(`"${name}" stays in the browser for now. ${(e as Error).message}`))
      } finally {
        release()
      }
    }
  }

  private async moveProject(project: Project, to: FolderStore, from = project.id) {
    for (const assetId of usedAssets(project)) {
      const file = await this.storage.loadAudio(from, assetId)
      if (!file) continue // Already missing: the project says so when it opens.
      await to.saveAudio(project, project.assets[assetId], file)
      if ((await to.loadAudio(project.id, assetId))?.size !== file.size) throw new Error('Its audio could not be copied.')
    }
    await to.saveProject(project)
    await this.storage.deleteProject(from)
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
        await this.projects.pruneAudio(project.id, used)
        for (const id of used) {
          const file = await this.projects.loadAudio(project.id, id)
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
    this.tuner.reset()
    this.peakCache.clear()
    this.history = new History(project)
    this.transport.seek(0)
    this.transport.update(project)
    this.mixer.update(project, false)
    this.tuner.prepare(project)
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
    const { project, projects } = this
    this.saveQueue = this.saveQueue.then(async () => {
      try {
        await projects.saveProject(project)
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

export function suggestOutput(microphone: AudioDevice | undefined, outputs: AudioDevice[], outputId: string) {
  if (!microphone) return null
  const own = (d: AudioDevice) => (d.group !== '' && d.group === microphone.group) || d.name === microphone.name
  const current = outputs.find((d) => d.id === (outputId || 'default'))
  if (current && own(current)) return null
  return outputs.find((d) => d.id !== 'default' && own(d)) ?? null
}

/** The channel at least 12 dB above all the others, if there is one. */
export function loudestChannel(peaks: number[]): number | null {
  const loudest = Math.max(...peaks)
  const channel = peaks.indexOf(loudest)
  return loudest > 0.01 && peaks.every((p, i) => i === channel || p < loudest / 4) ? channel : null
}

/** Cuts a recording into takes: one, or one per loop. All of them share the same audio file. */
export function splitPasses({ start, latency, loop }: Pick<RecordingSession, 'start' | 'latency' | 'loop'>, recorded: number) {
  const usable = recorded - latency
  const length = loop ? loop.end - loop.start : Infinity
  const passes: { start: number; offset: number; duration: number }[] = []
  // A tap on Stop just after the loop restarts is not a take.
  const shortest = loop ? Math.min(0.25, length / 2) : MIN_CLIP
  for (let at = 0; usable - at >= (passes.length ? shortest : MIN_CLIP); at += length) {
    passes.push({ start, offset: latency + at, duration: Math.min(length, usable - at) })
    if (!loop) break
  }
  return passes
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
