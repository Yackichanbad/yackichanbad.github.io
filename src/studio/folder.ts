import type { Asset, Project } from './model'
import { isIdentifier, newId } from './model'
import type { ProjectStore, ProjectSummary } from './storage'

/**
 * Projects kept in a folder the artist chose on their computer (Chrome and Edge only):
 *
 *     My song/project.json
 *     My song/audio/Lead voice 1b4e28ba-….wav
 *
 * The files belong to the artist, who may move, copy or back them up. So nothing is deleted here
 * unless they delete the project, and files we did not write are never touched.
 */

// Not yet in TypeScript's own definitions.
export type FolderHandle = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>
}
type Picker = (options: { id: string; mode: 'readwrite'; startIn: 'music' }) => Promise<FolderHandle>

export const folderSupported = 'showDirectoryPicker' in globalThis

/** Asks for a folder. Resolves to null if the person changes their mind. */
export async function pickFolder(): Promise<FolderHandle | null> {
  try {
    const { showDirectoryPicker } = globalThis as unknown as { showDirectoryPicker: Picker }
    return await showDirectoryPicker({ id: 'melo-studios', mode: 'readwrite', startIn: 'music' })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null
    throw e
  }
}

const PROJECT_FILE = 'project.json'
const AUDIO_FOLDER = 'audio'
const EXTENSIONS: Record<string, string> = {
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
  'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
}

export class FolderStore implements ProjectStore {
  private folders = new Map<string, FileSystemDirectoryHandle>()

  constructor(readonly root: FolderHandle) {}

  async listProjects(): Promise<ProjectSummary[]> {
    return guard(async () => {
      const found = new Map<string, FileSystemDirectoryHandle>()
      const projects: ProjectSummary[] = []
      const copies: { folder: FileSystemDirectoryHandle; data: Record<string, unknown>; modified: number }[] = []
      for await (const [name, handle] of this.root.entries()) {
        if (handle.kind !== 'directory') continue
        const folder = handle as FileSystemDirectoryHandle
        const file = await optional(folder.getFileHandle(PROJECT_FILE).then((h) => h.getFile()))
        const data = file && (await readJson(file))
        if (!data || !isIdentifier(data.id)) continue // Some other folder of theirs.
        const known = this.folders.get(data.id)
        if (found.has(data.id) || (known && known.name !== name && (await this.has(known.name)))) {
          copies.push({ folder, data, modified: file.lastModified })
          continue
        }
        found.set(data.id, folder)
        projects.push({ id: data.id, name: title(data, name), modified: file.lastModified })
      }
      // Someone duplicated a project folder to try another version: it becomes a project of its own.
      for (const { folder, data, modified } of copies) {
        const id = newId()
        await write(folder, PROJECT_FILE, new Blob([JSON.stringify({ ...data, id }, null, 2)]))
        found.set(id, folder)
        projects.push({ id, name: folder.name, modified })
      }
      this.folders = found
      return projects.sort((a, b) => b.modified - a.modified)
    })
  }

  saveProject(project: Project): Promise<void> {
    return guard(async () => write(await this.folderFor(project), PROJECT_FILE, new Blob([JSON.stringify(project, null, 2)])))
  }

  loadProject(id: string): Promise<unknown> {
    return guard(async () => {
      const folder = await this.find(id)
      const file = folder && (await optional(folder.getFileHandle(PROJECT_FILE).then((h) => h.getFile())))
      if (!file) throw new Error('This project is no longer in the folder.')
      const data = await readJson(file)
      if (!data) throw new Error('The project file is damaged.')
      return data
    })
  }

  deleteProject(id: string): Promise<void> {
    return guard(async () => {
      const folder = await this.find(id)
      if (!folder) return
      const data = await optional(folder.getFileHandle(PROJECT_FILE).then((h) => h.getFile()).then(readJson))
      const ours = Object.keys((data?.assets as object | undefined) ?? {})
      const audio = await optional(folder.getDirectoryHandle(AUDIO_FOLDER))
      if (audio) {
        for (const name of await names(audio)) if (ours.some((asset) => belongsTo(name, asset))) await audio.removeEntry(name)
        if (!(await names(audio)).length) await folder.removeEntry(AUDIO_FOLDER)
      }
      await optional(folder.removeEntry(PROJECT_FILE))
      this.folders.delete(id)
      if (!(await names(folder)).length) await this.root.removeEntry(folder.name)
    })
  }

  saveAudio(project: Project, asset: Asset, file: Blob): Promise<void> {
    return guard(async () => {
      const audio = await (await this.folderFor(project)).getDirectoryHandle(AUDIO_FOLDER, { create: true })
      const extension = EXTENSIONS[asset.type.split(';')[0]] ?? 'audio'
      await write(audio, `${fileSafe(asset.name)} ${asset.id}.${extension}`, file)
    })
  }

  loadAudio(projectId: string, assetId: string): Promise<Blob | undefined> {
    return guard(async () => {
      const audio = await optional((await this.find(projectId))?.getDirectoryHandle(AUDIO_FOLDER))
      if (!audio) return undefined
      // Found by identifier: the rest of the name may have been changed by hand.
      const name = (await names(audio)).find((n) => belongsTo(n, assetId))
      return name === undefined ? undefined : (await audio.getFileHandle(name)).getFile()
    })
  }

  /** Unused recordings stay in the folder: disk space is cheaper than a lost take. */
  async pruneAudio() {}

  private async find(id: string) {
    if (!this.folders.has(id)) await this.listProjects()
    return this.folders.get(id)
  }

  private async folderFor(project: Project): Promise<FileSystemDirectoryHandle> {
    const known = await this.find(project.id)
    if (known) return known
    const base = fileSafe(project.name)
    let name = base
    for (let n = 2; await this.has(name); n++) name = `${base} ${n}`
    const folder = await this.root.getDirectoryHandle(name, { create: true })
    // Written first, so that the folder is recognised even if we are interrupted right after.
    await write(folder, PROJECT_FILE, new Blob([JSON.stringify(project, null, 2)]))
    this.folders.set(project.id, folder)
    return folder
  }

  private async has(name: string): Promise<boolean> {
    return (await optional(this.root.getDirectoryHandle(name))) !== undefined || (await optional(this.root.getFileHandle(name))) !== undefined
  }
}

const belongsTo = (fileName: string, assetId: string) => fileName.replace(/\.[^.]*$/, '').endsWith(` ${assetId}`)
const title = (data: Record<string, unknown>, fallback: string) => (typeof data.name === 'string' && data.name.slice(0, 200)) || fallback

/** A name every system accepts, and short enough once the identifier is added. */
export function fileSafe(name: string): string {
  const safe = [...name.normalize('NFC')].slice(0, 60).join('').replace(/[\\/:*?"<>|~\u0000-\u001f\u007f]/g, '_').replace(/^[. ]+|[. ]+$/g, '')
  // Reserved by Windows whatever the extension.
  return !safe || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(safe) ? `${safe || 'Untitled'}_`.replace(/^Untitled_$/, 'Untitled') : safe
}

async function names(folder: FileSystemDirectoryHandle): Promise<string[]> {
  const all: string[] = []
  for await (const [name] of (folder as FolderHandle).entries()) all.push(name)
  return all
}

/** The browser writes to a temporary file and swaps it in on close: a crash cannot leave half a file. */
async function write(folder: FileSystemDirectoryHandle, name: string, data: Blob) {
  const stream = await (await folder.getFileHandle(name, { create: true })).createWritable()
  try {
    await stream.write(data)
  } catch (e) {
    await stream.abort().catch(() => {})
    throw e
  }
  await stream.close()
}

async function readJson(file: Blob): Promise<Record<string, unknown> | undefined> {
  try {
    const data: unknown = JSON.parse(await file.text())
    return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** Undefined when the file or folder does not exist, or is of the other kind. */
async function optional<T>(work: Promise<T> | undefined): Promise<T | undefined> {
  try {
    return await work
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return undefined
    throw e
  }
}

/** Turns browser errors into something an artist can act on. */
async function guard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (e) {
    if (!(e instanceof DOMException)) throw e
    if (e.name === 'NotFoundError') throw new Error('The project folder cannot be found. Has it been moved, or its disk unplugged?')
    if (e.name === 'NotAllowedError') throw new Error('The browser no longer has access to the project folder.')
    if (e.name === 'QuotaExceededError') throw new Error('There is no space left on this disk to save the project.')
    throw e
  }
}
