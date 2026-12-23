// Tests saving projects in a folder, in a real Chrome. The folder picker cannot be driven by a test,
// so it is replaced by a private folder of the browser, which offers the same functions.
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const server = await createServer({ server: { port: 4184 }, logLevel: 'error', optimizeDeps: { include: ['mediabunny', '@mediabunny/mp3-encoder', '@mediabunny/flac-encoder', 'fflate'] } })
await server.listen()
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
})

let failed = false
const check = (ok, message) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${message}`)
  if (!ok) failed = true
}

async function open() {
  const page = await browser.newPage()
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`))
  await page.goto('http://localhost:4184/e2e/harness.html')
  await page.waitForFunction(() => window.Studio)
  await page.evaluate(() => {
    window.pick = (name) => {
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })
    }
    window.tree = async (folder, path = '') => {
      const all = []
      for await (const [name, h] of folder.entries()) all.push(...(h.kind === 'directory' ? await tree(h, path + name + '/') : [path + name]))
      return all.sort()
    }
    window.root = async (name) => (await navigator.storage.getDirectory()).getDirectoryHandle(name)
    const SR = (window.SR = new AudioContext().sampleRate)
    window.sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    // Tone bursts at irregular times: unambiguous to align, and friendly to lossy codecs.
    window.pattern = (seconds, seed = 1) => {
      const out = new Float32Array(seconds * SR)
      for (let at = 0.1 + seed * 0.013; at < seconds - 0.2; at += 0.31 + 0.07 * Math.sin(at * 9 + seed)) {
        for (let i = 0; i < 2400; i++) {
          out[Math.round(at * SR) + i] = 0.4 * Math.sin(Math.PI * i / 2400) ** 2 * Math.sin((2 * Math.PI * (500 + 300 * seed) * i) / SR + (i * i) / 9000)
        }
      }
      return out
    }
    window.wav = (name, ...channels) => new File([encodeWav(channels, SR, 32)], name, { type: 'audio/wav' })
    window.maxDiff = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - (b[i] ?? 0))), 0)
    window.lag = (reference, signal, range = 4800) => {
      let best = -Infinity
      let at = 0
      for (let l = -range; l <= range; l++) {
        let dot = 0
        for (let i = range; i < reference.length - range; i += 3) dot += reference[i] * (signal[i + l] ?? 0)
        if (dot > best) [best, at] = [dot, l]
      }
      return at
    }
  })
  return page
}

try {
  const page = await open()

  const moved = await page.evaluate(async () => {
    const s = (window.studio = await Studio.create({ database: 'e2e-folder' }))
    await s.importFiles([wav('Old: guitar?.wav', pattern(1, 2))])
    s.edit((p) => ({ ...p, name: 'Old song' }))
    await s.createProject('My song / demo')
    await s.importFiles([wav('Lead voice.wav', pattern(2, 1))])
    const before = await s.render()
    pick('music')
    const chosen = await s.chooseFolder()
    const files = await tree(await root('music'))
    const browserLeft = (await s.storage.listProjects()).length
    s.edit((p) => edit.updateTrack(p, p.tracks[0].id, { name: 'Changed' }))
    await s.flush()
    const id = s.project.id
    const list = await s.listProjects()
    await s.openProject(list.find((p) => p.id !== id).id)
    const old = s.project.tracks.length
    await s.openProject(id)
    const after = await s.render()
    return { chosen, files, browserLeft, folder: s.state.folder, list: list.map((p) => p.name), old, name: s.project.tracks[0].name, diff: maxDiff(before.getChannelData(0), after.getChannelData(0)), id, problem: s.state.problem }
  })
  console.log(JSON.stringify(moved, null, 1))
  check(moved.chosen && moved.folder === 'music' && moved.browserLeft === 0 && moved.list.length === 2, 'projects move from the browser to the folder')
  check(moved.files.length === 4 && moved.files.some((f) => /^My song _ demo\/audio\/Lead voice [\w-]+\.wav$/.test(f)), 'the folder is readable by a person')
  check(moved.old === 1 && moved.name === 'Changed' && moved.diff === 0 && !moved.problem, 'projects reopen from the folder with their audio')

  const care = await page.evaluate(async () => {
    const s = window.studio
    const music = await root('music')
    // A copy of a project made by hand, a file of the artist, and an unrelated folder.
    const put = async (folder, name, data) => { const w = await (await folder.getFileHandle(name, { create: true })).createWritable(); await w.write(data); await w.close() }
    const original = await music.getDirectoryHandle('My song _ demo')
    const copy = await music.getDirectoryHandle('My song v2', { create: true })
    await put(copy, 'project.json', await (await original.getFileHandle('project.json')).getFile())
    await put(await music.getDirectoryHandle('Old song'), 'lyrics.txt', 'la la')
    await put(await music.getDirectoryHandle('Holidays', { create: true }), 'project.json', '{"something":"else"}')
    const list = await s.listProjects()
    const same = (await s.listProjects()).map((p) => p.id).sort().join() === list.map((p) => p.id).sort().join()
    await s.deleteProject(list.find((p) => p.name === 'Old song').id)
    await s.createProject('My song / demo')
    s.edit((p) => edit.addTrack(p))
    await s.flush()
    return { names: list.map((p) => p.name), unique: new Set(list.map((p) => p.id)).size, same, files: await tree(music) }
  })
  console.log(JSON.stringify(care, null, 1))
  check(care.names.length === 3 && care.unique === 3 && care.same && care.names.includes('My song v2'), 'a folder copied by hand becomes a project of its own')
  check(care.files.includes('Old song/lyrics.txt') && !care.files.includes('Old song/project.json') && care.files.includes('Holidays/project.json'), 'deleting a project leaves the files of the artist alone')
  check(care.files.includes('My song _ demo 2/project.json'), 'two projects with the same name do not mix')

  const second = await open()
  const back = await second.evaluate(async () => {
    const proto = FileSystemHandle.prototype
    const real = proto.queryPermission
    proto.queryPermission = async () => 'prompt'
    const s = await Studio.create({ database: 'e2e-folder' })
    const waiting = [s.state.folder, s.state.folderNeedsPermission]
    await s.importFiles([wav('Meanwhile.wav', pattern(1, 3))])
    proto.requestPermission = async () => 'denied'
    const refused = await s.reconnectFolder()
    proto.requestPermission = async () => 'granted'
    const accepted = await s.reconnectFolder()
    const names = (await s.listProjects()).length
    await s.dispose()
    proto.queryPermission = real
    const again = await Studio.create({ database: 'e2e-folder' })
    const automatic = again.state.folder
    pick('other')
    await again.chooseFolder()
    const other = (await again.listProjects()).length
    await again.forgetFolder()
    const end = [again.state.folder, (await again.listProjects()).length]
    await again.dispose()
    const last = await Studio.create({ database: 'e2e-folder' })
    return { waiting, refused, accepted, names, automatic, other, end, forgotten: last.state.folder }
  })
  console.log(JSON.stringify(back))
  check(back.waiting[0] === null && back.waiting[1] && !back.refused && back.accepted && back.names === 4, 'access can be given again, and work done meanwhile joins the folder')
  check(back.automatic === 'music' && back.other === 0 && back.end[0] === null && back.end[1] === 0 && back.forgotten === null, 'the folder is remembered, changed and forgotten')

  // The disk is unplugged while working.
  const lost = await page.evaluate(async () => {
    const s = window.studio
    await (await navigator.storage.getDirectory()).removeEntry('music', { recursive: true })
    s.edit((p) => edit.addTrack(p))
    await s.flush()
    return { saving: s.state.saving, problem: s.state.problem, file: (await s.exportProject()).size > 0 }
  })
  console.log(JSON.stringify(lost))
  check(lost.saving === 'failed' && lost.problem.includes('cannot be found') && lost.file, 'a missing folder is reported, and the project can still be exported')
} finally {
  await browser.close()
  await server.close()
}
process.exit(failed ? 1 : 0)
