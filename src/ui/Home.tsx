import { useEffect, useRef, useState } from 'react'
import type { Studio } from '../studio/studio'
import type { ProjectSummary } from '../studio/storage'
import { formatDate } from './format'
import { Icon } from './icons'
import { Mark, type Appearance } from './look'

const REPO = 'https://github.com/melostudios/melostudios.github.io'

/** First screen: create a project, or pick up an earlier one. */
export function Home({ studio, appearance, onOpen, notify }: {
  studio: Studio
  appearance: Appearance
  onOpen: () => void
  notify: (message: string) => void
}) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)

  const refresh = async () => setProjects((await studio.listProjects()).sort((a, b) => b.modified - a.modified))
  async function run(work: () => Promise<unknown>, open: boolean) {
    setBusy(true)
    try {
      await work()
      if (open) return onOpen()
    } catch (e) {
      notify((e as Error).message)
    }
    setBusy(false)
  }
  useEffect(() => void run(async () => { await studio.flush(); await refresh() }, false), [studio])

  return (
    <main className="home">
      <header>
        <Mark look={appearance.look} />
        <h1>Melo Studios</h1>
      </header>
      <div className="home-actions">
        <button className="button main" disabled={busy} onClick={() => run(() => studio.createProject(), true)}>
          <Icon name="plus" />New project
        </button>
        <button className="button" disabled={busy} onClick={() => picker.current!.click()}>
          <Icon name="file" />Open a .melo file
        </button>
        <input
          ref={picker} type="file" accept=".melo" hidden aria-label="Project file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void run(() => studio.importProject(file), true)
          }}
        />
      </div>

      {projects && projects.length > 0 && (
        <section aria-label="Projects">
          <h2>Your projects</h2>
          <ul>
            {projects.map((p) => (
              <li key={p.id}>
                <button className="project" disabled={busy} onClick={() => run(() => studio.openProject(p.id), true)}>
                  <b>{p.name}</b><span className="quiet">{formatDate(p.modified)}</span>
                </button>
                {removing === p.id ? (
                  <>
                    <button
                      className="button small danger" disabled={busy}
                      onClick={() => run(async () => {
                        // The engine keeps one project open: move away from this one before deleting it.
                        if (studio.project.id === p.id) await studio.createProject()
                        await studio.deleteProject(p.id)
                        setRemoving(null)
                        await refresh()
                      }, false)}
                    >
                      Delete for good
                    </button>
                    <button className="button small" onClick={() => setRemoving(null)}>Keep</button>
                  </>
                ) : (
                  <button className="button small" aria-label={`Delete ${p.name}`} onClick={() => setRemoving(p.id)}>Delete</button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="quiet">
        Projects save themselves in this browser, on this device. Clearing the browser data erases them, so export a
        .melo file to keep a copy or continue on another computer.
      </p>
      <footer className="quiet">
        <nav aria-label="About">
          <a href={REPO}>Source code</a><a href={`${REPO}/issues`}>Report a problem</a>
          <a href="./mockup/">Design preview</a><a href="./third-party-licenses.txt">Licenses</a>
        </nav>
        <p>© 2026 Melo Studios contributors · Made with <span role="img" aria-label="love">❤️</span> in Switzerland</p>
      </footer>
    </main>
  )
}
