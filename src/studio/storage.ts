import type { Asset, Project } from './model'

/** Everything stays on the device, in the browser's own database. */
const NAME = 'melo-studios'
const VERSION = 2

export interface ProjectSummary {
  id: string
  name: string
  modified: number
}

/** Where projects live: the browser's database, or a folder of the computer (`folder.ts`). */
export interface ProjectStore {
  listProjects(): Promise<ProjectSummary[]>
  saveProject(project: Project): Promise<void>
  loadProject(id: string): Promise<unknown>
  deleteProject(id: string): Promise<void>
  saveAudio(project: Project, asset: Asset, file: Blob): Promise<void>
  loadAudio(projectId: string, assetId: string): Promise<Blob | undefined>
  /** Deletes audio that no clip or take uses any more. Only safe when a project has just been opened. */
  pruneAudio(projectId: string, used: Set<string>): Promise<void>
}

/** A take being recorded. It outlives a crash until it has safely joined its project. */
export interface RecordingSession {
  id: string
  projectId: string
  trackId: string
  sampleRate: number
  start: number
  latency: number
  /** Set when recording in a loop: each pass becomes a take. */
  loop: { start: number; end: number } | null
}

interface StoredProject extends ProjectSummary {
  project: Project
}

const wait = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const range = (id: string) => IDBKeyRange.bound([id], [id, []])

export class Storage implements ProjectStore {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(name = NAME): Promise<Storage> {
    const request = indexedDB.open(name, VERSION)
    request.onupgradeneeded = ({ oldVersion }) => {
      const db = request.result
      db.createObjectStore('settings')
      if (oldVersion >= 1) return
      db.createObjectStore('projects', { keyPath: 'id' })
      db.createObjectStore('audio')
      db.createObjectStore('sessions', { keyPath: 'id' })
      db.createObjectStore('chunks')
    }
    const db = await wait(request)
    // Let a newer version of the app, open in another tab, upgrade the database.
    db.onversionchange = () => db.close()
    return new Storage(db)
  }

  close() {
    this.db.close()
  }

  /** Runs one transaction and resolves once it is really written. */
  private async run<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T> | T): Promise<T> {
    const tx = this.db.transaction(stores, mode)
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () =>
        reject(
          tx.error?.name === 'QuotaExceededError'
            ? new Error('There is no space left on this device to save the project.')
            : (tx.error ?? new Error('Saving was interrupted.')),
        )
    })
    done.catch(() => {})
    const result = await work(tx)
    await done
    return result
  }

  async listProjects(): Promise<ProjectSummary[]> {
    const all = await this.run(['projects'], 'readonly', (tx) => wait<StoredProject[]>(tx.objectStore('projects').getAll()))
    return all.map(({ id, name, modified }) => ({ id, name, modified })).sort((a, b) => b.modified - a.modified)
  }

  saveProject(project: Project): Promise<void> {
    const stored: StoredProject = { id: project.id, name: project.name, modified: Date.now(), project }
    return this.run(['projects'], 'readwrite', (tx) => void tx.objectStore('projects').put(stored))
  }

  async loadProject(id: string): Promise<unknown> {
    const stored = await this.run(['projects'], 'readonly', (tx) => wait<StoredProject | undefined>(tx.objectStore('projects').get(id)))
    if (!stored) throw new Error('This project no longer exists on this device.')
    return stored.project
  }

  deleteProject(id: string): Promise<void> {
    return this.run(['projects', 'audio'], 'readwrite', (tx) => {
      tx.objectStore('projects').delete(id)
      tx.objectStore('audio').delete(range(id))
    })
  }

  saveAudio(project: Project, asset: Asset, file: Blob): Promise<void> {
    return this.run(['audio'], 'readwrite', (tx) => void tx.objectStore('audio').put(file, [project.id, asset.id]))
  }

  loadAudio(projectId: string, assetId: string): Promise<Blob | undefined> {
    return this.run(['audio'], 'readonly', (tx) => wait(tx.objectStore('audio').get([projectId, assetId])))
  }

  async pruneAudio(projectId: string, used: Set<string>): Promise<void> {
    await this.run(['audio'], 'readwrite', async (tx) => {
      const store = tx.objectStore('audio')
      for (const key of await wait(store.getAllKeys(range(projectId)))) {
        if (!used.has((key as string[])[1])) store.delete(key)
      }
    })
  }

  loadSetting(name: string): Promise<unknown> {
    return this.run(['settings'], 'readonly', (tx) => wait(tx.objectStore('settings').get(name)))
  }

  /** Stores a value, or forgets it when undefined. */
  saveSetting(name: string, value: unknown): Promise<void> {
    return this.run(['settings'], 'readwrite', (tx) => {
      const store = tx.objectStore('settings')
      if (value === undefined) store.delete(name)
      else store.put(value, name)
    })
  }

  startSession(session: RecordingSession): Promise<void> {
    return this.run(['sessions'], 'readwrite', (tx) => void tx.objectStore('sessions').put(session))
  }

  appendChunk(sessionId: string, index: number, samples: Float32Array): Promise<void> {
    return this.run(['chunks'], 'readwrite', (tx) => void tx.objectStore('chunks').put(samples, [sessionId, index]))
  }

  async listSessions(projectId: string): Promise<RecordingSession[]> {
    const all = await this.run(['sessions'], 'readonly', (tx) => wait<RecordingSession[]>(tx.objectStore('sessions').getAll()))
    return all.filter((s) => s.projectId === projectId)
  }

  loadChunks(sessionId: string): Promise<Float32Array[]> {
    return this.run(['chunks'], 'readonly', (tx) => wait(tx.objectStore('chunks').getAll(range(sessionId))))
  }

  endSession(sessionId: string): Promise<void> {
    return this.run(['sessions', 'chunks'], 'readwrite', (tx) => {
      tx.objectStore('sessions').delete(sessionId)
      tx.objectStore('chunks').delete(range(sessionId))
    })
  }
}
