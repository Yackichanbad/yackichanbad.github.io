// Tests the studio engine in a real Chrome, with its output looped back into the microphone.
// Requires pulseaudio, pactl and Chrome (CHROME_PATH). Linux only.
import { execFileSync, spawn } from 'node:child_process'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const pactl = (...args) => execFileSync('pactl', args, { encoding: 'utf8' }).trim()
const modules = [
  pactl('load-module', 'module-null-sink', 'sink_name=melo_loop', 'rate=48000'),
  pactl('load-module', 'module-remap-source', 'master=melo_loop.monitor', 'source_name=melo_mic'),
]
pactl('set-default-sink', 'melo_loop')
pactl('set-default-source', 'melo_mic')
// Every real microphone has a little noise. The engine relies on it to notice gaps in the signal.
const noise = spawn('pacat', ['--device=melo_loop', '--rate=48000', '--channels=2', '--format=s16le'])
noise.stdin.on('error', () => {}) // Closing it at the end is not a failure.
const hiss = Buffer.from(Int16Array.from({ length: 96000 }, () => (Math.random() < 0.5 ? -4 : 4)).buffer)
const hissTimer = setInterval(() => noise.stdin.writableLength < hiss.length && noise.stdin.write(hiss), 200)
const server = await createServer({ server: { port: 4181 }, logLevel: 'error', optimizeDeps: { include: ['mediabunny', '@mediabunny/mp3-encoder', '@mediabunny/flac-encoder', 'fflate'] } })
await server.listen()
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  protocolTimeout: 120000,
  ignoreDefaultArgs: ['--mute-audio'],
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
})

let failed = false
const check = (ok, message) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${message}`)
  if (!ok) failed = true
}

async function open() {
  const page = await browser.newPage()
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`))
  await page.goto('http://localhost:4181/e2e/harness.html')
  await page.waitForFunction(() => window.Studio)
  await page.evaluate(() => {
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

  const mix = await page.evaluate(async () => {
    const s = (window.studio = await Studio.create({ database: 'e2e' }))
    const a = pattern(3, 1)
    const b = pattern(3, 2)
    const result = await s.importFiles([wav('mono.wav', a), wav('dual mono.wav', b, b), new File(['nope'], 'bad.wav')], 0.5)
    const flat = await s.render()
    const sum = new Float32Array(flat.length)
    const at = SR / 2
    a.forEach((v, i) => (sum[i + at] = v + b[i]))
    // Same content after a split: nothing may change, not even at the cut.
    s.edit((p) => edit.splitClips(p, p.tracks[0].clips.map((c) => c.id), 1.2345))
    const split = await s.render()
    s.undo()
    s.edit((p) => edit.updateTrack(p, p.tracks[0].id, { effects: { ...p.tracks[0].effects, compressor: { ...p.tracks[0].effects.compressor, on: true } } }))
    s.edit((p) => edit.updateTrack(p, p.tracks[1].id, { muted: true }))
    const squashed = await s.render()
    const alone = new Float32Array(flat.length)
    a.forEach((v, i) => (alone[i + at] = v))
    s.undo()
    s.undo()
    return {
      rate: SR, result, tracks: s.project.tracks.map((t) => t.name),
      flat: maxDiff(sum, flat.getChannelData(0)), right: maxDiff(sum, flat.getChannelData(1)),
      split: maxDiff(sum, split.getChannelData(0)),
      compressorLag: lag(alone, squashed.getChannelData(0)),
      compressorActs: maxDiff(alone, squashed.getChannelData(0)),
    }
  })
  console.log(JSON.stringify(mix))
  check(mix.result.imported === 2 && mix.result.failed.length === 1, 'imports good files and reports the bad one')
  check(mix.flat < 1e-4 && mix.right < 1e-4, 'a neutral mix is exactly the sum of its tracks')
  check(mix.split < 1e-4, 'splitting a clip is inaudible')
  check(mix.compressorLag === 0 && mix.compressorActs > 0.01, 'the compressor works without delaying the track')

  const effects = await page.evaluate(async () => {
    const s = window.studio
    const id = s.project.tracks[0].id
    const energy = (b, c = 0) => b.getChannelData(c).reduce((e, v) => e + v * v, 0)
    const withTrack = async (change) => {
      s.edit((p) => edit.updateTrack(p, id, change(p.tracks[0])))
      const out = await s.render()
      s.undo()
      return out
    }
    const dry = await s.render()
    const loud = await withTrack(() => ({ gain: 4 }))
    const left = await withTrack((t) => ({ pan: -1, solo: true }))
    const cut = await withTrack((t) => ({ solo: true, effects: { ...t.effects, eq: { ...t.effects.eq, on: true, midHz: 900, midDb: -24 } } }))
    const solo = await withTrack(() => ({ solo: true }))
    const wet = await withTrack((t) => ({ effects: { ...t.effects, reverb: 0.5 } }))
    return {
      peak: Math.max(...[0, 1].map((c) => loud.getChannelData(c).reduce((m, v) => Math.max(m, Math.abs(v)), 0))),
      leftOnly: energy(left, 1) / energy(left, 0), eq: energy(cut) / energy(solo), tail: wet.length > dry.length,
    }
  })
  console.log(JSON.stringify(effects))
  check(effects.peak > 0.8 && effects.peak <= 1, 'the limiter keeps a hot mix from clipping')
  check(effects.leftOnly < 1e-6 && effects.eq < 0.5 && effects.tail, 'pan, EQ and reverb work')

  const formats = await page.evaluate(async () => {
    const s = window.studio
    const reference = (await s.render()).getChannelData(0)
    const ctx = new OfflineAudioContext(2, SR, SR)
    const out = {}
    for (const f of Object.keys(codecs.EXPORT_FORMATS)) {
      if (!(await codecs.canExport(f, SR))) { out[f] = 'unsupported'; continue }
      const file = await s.exportMix(f)
      const back = (await codecs.decodeAudio(ctx, file)).getChannelData(0)
      out[f] = { kb: Math.round(file.size / 1024), lag: lag(reference, back), diff: +maxDiff(reference, back).toFixed(5) }
    }
    out.stems = (await s.exportStems('flac')).size
    return out
  })
  console.log(JSON.stringify(formats))
  for (const [f, r] of Object.entries(formats)) {
    if (r === 'unsupported') console.log(`     ${f}: not available in this browser`)
    else if (f !== 'stems') check(Math.abs(r.lag) <= 48, `${f} round trip stays in time (${r.lag} samples)`)
  }

  const saved = await page.evaluate(async () => {
    const s = window.studio
    const file = await s.exportProject()
    const before = await s.render()
    const id = s.project.id
    await s.importProject(file)
    const after = await s.render()
    return { copied: s.project.id !== id, diff: maxDiff(before.getChannelData(0), after.getChannelData(0)), id, list: (await s.listProjects()).length }
  })
  check(saved.copied && saved.diff === 0 && saved.list === 2, 'a project file reopens as an identical copy')

  const second = await open()
  const locked = await second.evaluate(async (id) => {
    const s = (window.studio = await Studio.create({ database: 'e2e' }))
    const current = (await s.listProjects()).find((p) => p.id !== id).id
    const refused = await s.openProject(current).then(() => 'opened', (e) => e.message)
    await s.openProject(id)
    return { refused, tracks: s.project.tracks.length }
  }, saved.id)
  check(locked.refused.includes('another tab') && locked.tracks === 2, 'a project cannot be open in two tabs')
  await second.close()

  // Playback, edits while playing, then a take recorded through the loopback.
  const take = await page.evaluate(async () => {
    const s = window.studio
    await s.openMicrophone()
    const { latencyMs } = await s.calibrate()
    s.seek(0)
    s.edit((p) => edit.addTrack(p, model.newTrack('Voice')))
    const voice = s.project.tracks[2].id
    s.seek(0.25)
    await s.record(voice, { countInBars: 0.5 })
    await sleep(1800)
    s.edit((p) => edit.updateTrack(p, p.tracks[0].id, { name: 'Renamed' }))
    s.edit((p) => edit.addTrack(p))
    await sleep(2200)
    await s.stop()
    const clip = s.project.tracks[2].clips[0]
    const music = (await s.render({ ...s.project, tracks: s.project.tracks.slice(0, 2) })).getChannelData(0)
    const voiceOnly = (await s.render({ ...s.project, tracks: [s.project.tracks[2]] })).getChannelData(0)
    return { latencyMs, clip, lag: lag(music, voiceOnly, 2400), problem: s.state.problem, playing: s.state.playing, saving: s.state.saving, peaks: s.recordingPeaks.length }
  })
  console.log(JSON.stringify(take))
  check(Math.abs(take.lag) <= 48, `a take lines up with the music (${take.lag} samples)`)
  check(take.clip.start === 0.25 && !take.problem && !take.playing && take.saving === 'saved', 'the take is placed and saved')

  // Crash in the middle of a take: close the tab without warning.
  const id = await page.evaluate(async () => {
    const s = window.studio
    s.seek(0)
    await s.record(s.project.tracks[3].id)
    await sleep(3600)
    return s.project.id
  })
  await page.close({ runBeforeUnload: false })
  const third = await open()
  const rescued = await third.evaluate(async (id) => {
    const s = (window.studio = await Studio.create({ database: 'e2e' }))
    await s.openProject(id)
    const clip = s.project.tracks[3].clips[0]
    return { recovered: s.state.recovered, duration: clip?.duration, left: (await s.storage.listSessions(id)).length }
  }, id)
  console.log(JSON.stringify(rescued))
  check(rescued.recovered === 1 && rescued.duration > 2 && rescued.left === 0, 'an interrupted take is recovered')

  const loop = await third.evaluate(async () => {
    const s = window.studio
    s.edit((p) => ({ ...p, loop: { on: true, start: 1, end: 1.6 } }))
    s.seek(1)
    await s.play()
    const seen = []
    for (let i = 0; i < 20; i++) { await sleep(100); seen.push(s.position) }
    const playing = s.state.playing
    s.edit((p) => ({ ...p, loop: { ...p.loop, on: false } }))
    s.seek(4)
    await sleep(1500)
    return { min: Math.min(...seen), max: Math.max(...seen), wraps: seen.filter((v, i) => i && v < seen[i - 1]).length, playing, stopped: !s.state.playing }
  })
  console.log(JSON.stringify(loop))
  check(loop.min >= 0.99 && loop.max <= 1.61 && loop.wraps >= 2 && loop.playing, 'looping stays inside the loop')
  check(loop.stopped, 'playback stops at the end of the song')
} finally {
  clearInterval(hissTimer)
  noise.kill()
  await browser.close()
  await server.close()
  for (const m of modules.reverse()) pactl('unload-module', m)
}
process.exit(failed ? 1 : 0)
