// Tests vocal recording and vocal effects in a real Chrome, with its output looped back into the microphone.
// Requires pulseaudio, pactl and Chrome (CHROME_PATH). Linux only.
import { execFileSync, spawn } from 'node:child_process'
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const pactl = (...args) => execFileSync('pactl', args, { encoding: 'utf8' }).trim()
const modules = [
  pactl('load-module', 'module-null-sink', 'sink_name=melo_voice_loop', 'rate=48000'),
  pactl('load-module', 'module-remap-source', 'master=melo_voice_loop.monitor', 'source_name=melo_voice_mic'),
]
pactl('set-default-sink', 'melo_voice_loop')
pactl('set-default-source', 'melo_voice_mic')
// Every real microphone has a little noise. The engine relies on it to notice gaps in the signal.
const noise = spawn('pacat', ['--device=melo_voice_loop', '--rate=48000', '--channels=2', '--format=s16le'])
noise.stdin.on('error', () => {}) // Closing it at the end is not a failure.
const hiss = Buffer.from(Int16Array.from({ length: 96000 }, () => (Math.random() < 0.5 ? -4 : 4)).buffer)
const hissTimer = setInterval(() => noise.stdin.writableLength < hiss.length && noise.stdin.write(hiss), 200)
const server = await createServer({ server: { port: 4183 }, logLevel: 'error', optimizeDeps: { include: ['mediabunny', '@mediabunny/mp3-encoder', '@mediabunny/flac-encoder', 'fflate'] } })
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
  await page.goto('http://localhost:4183/e2e/harness.html')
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

  const effects = await page.evaluate(async () => {
    const s = (window.studio = await Studio.create({ database: 'e2e-voice' }))
    // One second each: a loud low tone, then faint noise, then a loud "s".
    const signal = new Float32Array(3 * SR)
    let seed = 1
    for (let i = 0; i < SR; i++) {
      signal[i] = 0.4 * Math.sin((2 * Math.PI * 200 * i) / SR)
      seed = (seed * 48271) % 2147483647
      signal[SR + i] = 0.001 * (seed / 2147483647 - 0.5)
      signal[2 * SR + i] = 0.3 * Math.sin((2 * Math.PI * 8000 * i) / SR)
    }
    await s.importFiles([wav('voice.wav', signal)])
    const id = s.project.tracks[0].id
    const rms = (b, from, to) => {
      const part = b.getChannelData(0).subarray(from * SR, to * SR)
      return Math.sqrt(part.reduce((e, v) => e + v * v, 0) / part.length)
    }
    const render = async (change) => {
      s.edit((p) => edit.updateTrack(p, id, { effects: { ...p.tracks[0].effects, ...change } }))
      const out = await s.render()
      s.undo()
      return out
    }
    const dry = await s.render()
    const gated = await render({ gate: { on: true, thresholdDb: -45, releaseMs: 50 } })
    const smooth = await render({ deEsser: { on: true, amount: 0.8 } })
    const echo = await render({ delay: { on: true, seconds: 0.5, feedback: 0, mix: 0.5 } })
    const repeats = await render({ delay: { on: true, seconds: 0.5, feedback: 0.5, mix: 0.5 } })
    const colour = {}
    for (const drive of [0.3, 1]) {
      const out = await render({ saturation: { on: true, drive } })
      // Odd harmonics of the low tone, and what must not appear: aliases between them.
      const at = (hz) => { let re = 0, im = 0; const d = out.getChannelData(0); for (let i = 0; i < SR / 2; i++) { re += d[SR / 4 + i] * Math.cos(2 * Math.PI * hz * i / SR); im += d[SR / 4 + i] * Math.sin(2 * Math.PI * hz * i / SR) } return Math.hypot(re, im) }
      colour[drive] = { third: at(600) / at(200), between: at(350) / at(200), level: rms(out, 0.2, 0.9) / rms(dry, 0.2, 0.9) }
    }
    const wide = {}
    for (const kind of ['double', 'chorus']) {
      const out = await render({ [kind]: { on: true, amount: 1 } })
      const [l, r] = [out.getChannelData(0), out.getChannelData(1)]
      wide[kind] = { sides: maxDiff(l.slice(0, SR), r.slice(0, SR)), level: rms(out, 0.2, 0.9) / rms(dry, 0.2, 0.9) }
    }
    const presets = []
    for (const { id: preset, effects } of VOICE_PRESETS) {
      const out = await render(effects)
      const peak = out.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
      presets.push([preset, +peak.toFixed(2)])
    }
    return {
      gateVoice: rms(gated, 0.2, 0.9) / rms(dry, 0.2, 0.9), gateNoise: rms(gated, 1.5, 1.9) / rms(dry, 1.5, 1.9),
      deEssVoice: rms(smooth, 0.2, 0.9) / rms(dry, 0.2, 0.9), deEssS: rms(smooth, 2.2, 2.9) / rms(dry, 2.2, 2.9),
      echo: rms(echo, 1.1, 1.4) / rms(dry, 0.2, 0.9), repeat: rms(repeats, 1.6, 1.9) / rms(dry, 0.2, 0.9), tail: repeats.duration, colour, wide, presets,
    }
  })
  console.log(JSON.stringify(effects))
  check(Math.abs(effects.gateVoice - 1) < 0.01 && effects.gateNoise < 0.05, 'the gate silences the noise and leaves the voice alone')
  check(Math.abs(effects.deEssVoice - 1) < 0.02 && effects.deEssS < 0.6, 'the de-esser lowers an "s" and leaves the voice alone')
  check(Math.abs(effects.echo - 0.5) < 0.02 && effects.repeat > 0.1 && effects.tail > 5, 'the delay repeats, and exports keep the last echoes')
  check(effects.colour[0.3].third > 0.005 && effects.colour[1].third > 0.1 && effects.colour[1].between < 0.001, 'saturation adds harmonics, without false ones')
  check(Object.values(effects.colour).every((c) => c.level > 0.6 && c.level < 1.3), 'saturation keeps the loudness')
  check(Object.values(effects.wide).every((w) => w.sides > 0.05 && w.level > 0.5 && w.level < 2), 'doubling and chorus widen the voice')
  check(effects.presets.every(([, peak]) => peak > 0.05 && peak <= 1), 'every voice preset gives a healthy level')

  const tuned = await page.evaluate(async () => {
    const s = window.studio
    // A voice 40 cents under A, with a few harmonics.
    const voice = new Float32Array(3 * SR)
    for (let i = 0; i < voice.length; i++) for (let h = 1; h < 9; h++) voice[i] += (0.15 / h) * Math.sin((2 * Math.PI * h * 440 * 2 ** (-12.4 / 12) * i) / SR)
    await s.importFiles([wav('flat voice.wav', voice)])
    const { id } = s.project.tracks.at(-1)
    s.edit((p) => edit.updateTrack(p, id, { solo: true }))
    const set = (change, group) => s.edit((p) => edit.updateTrack(p, id, { tune: { ...p.tracks.at(-1).tune, ...change } }), group)
    const note = async () => {
      const found = [...findPitch((await s.render()).getChannelData(0), SR)].slice(100, 500).filter((v) => v > 0)
      return found.reduce((a, b) => a + b, 0) / found.length
    }
    const before = await note()
    await s.play()
    set({ on: true })
    const busy = s.state.tuning
    // A knob turned while the first version is still being prepared, and an export at the same time.
    for (let k = 0; k <= 11; k++) set({ key: k, amount: 0.5 + k / 22 }, 'knob')
    s.endGesture()
    const other = await note() // There is no A in B major: G sharp is the closest.
    set({ key: 0 })
    const right = await note()
    while (s.state.tuning) await sleep(20)
    const played = [...s.tuner.latest.values()].at(-1)
    const playing = s.state.playing
    await s.stop()
    await s.flush()
    const saved = (await s.storage.loadProject(s.project.id)).tracks.at(-1).tune
    set({ on: false })
    const off = await note()
    s.edit((p) => edit.removeTrack(p, id))
    return { before, busy, other, right, off, playing, played: played.split('|')[1], saved, kept: s.tuner.ready.size, problem: s.state.problem }
  })
  console.log(JSON.stringify(tuned))
  check(Math.abs(tuned.before - 56.6) < 0.05 && Math.abs(tuned.right - 57) < 0.05 && Math.abs(tuned.off - 56.6) < 0.05, 'a flat voice is brought to the right note, and back')
  check(tuned.busy && tuned.playing && tuned.played === '0' && Math.abs(tuned.other - 56) < 0.05 && !tuned.problem, 'the key can change while playing')
  check(tuned.saved.on && tuned.kept === 0, 'the settings are saved, and unused versions are forgotten')

  const loops = await page.evaluate(async () => {
    const s = window.studio
    s.edit((p) => edit.removeTrack(p, p.tracks[0].id))
    await s.importFiles([wav('music.wav', pattern(3, 1))])
    s.edit((p) => edit.addTrack(p, model.newTrack('Voice')))
    const voice = s.project.tracks[1].id
    await s.openMicrophone()
    await s.calibrate()
    s.edit((p) => ({ ...p, loop: { on: true, start: 0.5, end: 2.5 } }))
    await s.record(voice)
    await sleep(4900)
    await s.stop()
    s.edit((p) => ({ ...p, loop: { ...p.loop, on: false } }))
    const music = (await s.render({ ...s.project, tracks: [s.project.tracks[0]] })).getChannelData(0).slice(0, 2.5 * SR)
    const track = s.project.tracks[1]
    const lags = []
    for (const take of track.takes.slice(0, 2)) {
      const p = edit.useTake(s.project, voice, take.id)
      const out = (await s.render({ ...p, tracks: [p.tracks[1]] })).getChannelData(0).slice(0, 2.5 * SR)
      lags.push(lag(music, out, 2400))
    }
    return { takes: track.takes.map((t) => [t.name, t.start, +t.duration.toFixed(2)]), plays: track.clips[0].offset === track.takes[1].offset, lags, problem: s.state.problem }
  })
  console.log(JSON.stringify(loops))
  check(loops.takes.length === 3 && loops.plays && !loops.problem, 'each loop becomes a take, and the last complete one plays')
  check(loops.lags.every((l) => Math.abs(l) <= 48), `every loop take lines up with the music (${loops.lags} samples)`)

  const inputs = await page.evaluate(async () => {
    const s = window.studio
    const [music, voice] = s.project.tracks.map((t) => t.id)
    // Music on the left only: the loopback then looks like an interface with one input in use.
    s.edit((p) => edit.updateTrack(edit.removeClips(p, p.tracks[1].clips.map((c) => c.id)), music, { pan: -1 }))
    const channels = s.state.inputChannels
    s.edit((p) => ({ ...p, loop: { on: true, start: 0.5, end: 2.5 } }))
    await s.play()
    const detected = await s.detectInputChannel(1.5)
    const { inputChannel } = s.state
    s.edit((p) => ({ ...p, loop: { ...p.loop, on: false } }))
    const recordPeak = async (channel) => {
      await s.stop()
      s.setInputChannel(channel)
      s.seek(0)
      await s.record(voice)
      await sleep(1500)
      await s.stop()
      return Math.max(...s.recordingPeaks)
    }
    const peaks = [await recordPeak(0), await recordPeak(1)]
    await s.setOutput(s.state.outputs.at(-1).id)
    const { outputId, calibration } = s.state
    await s.setOutput('')
    // Monitoring: the microphone must reach the mix through the track, then stop.
    s.edit((p) => edit.updateTrack(p, voice, { gain: 0.3 }))
    s.setInputChannel(0)
    s.setMonitoring(voice)
    s.seek(0)
    await s.play()
    let heard = 0
    for (let i = 0; i < 40; i++) { await sleep(25); heard = Math.max(heard, s.level(voice)) }
    s.setMonitoring(null)
    await s.stop()
    await sleep(500)
    // Unplugged in the middle of a take.
    s.seek(0)
    await s.record(voice)
    await sleep(1200)
    const before = s.project.tracks[1].takes.length
    s.mic.track.dispatchEvent(new Event('ended'))
    await sleep(800)
    return {
      channels, detected, inputChannel, peaks, outputId, calibration, heard, quiet: s.level(voice),
      unplugged: { kept: s.project.tracks[1].takes.length - before, microphone: s.state.microphone, recording: s.state.recordingTrackId, problem: s.state.problem },
    }
  })
  console.log(JSON.stringify(inputs))
  check(inputs.channels === 2 && inputs.detected && inputs.inputChannel === 0, 'finds the input in use on a two-channel device')
  check(inputs.peaks[0] > 0.1 && inputs.peaks[1] < 0.001, 'records only the chosen input')
  check(inputs.outputId !== '' && inputs.calibration === null, 'changing the output asks for a new calibration')
  check(inputs.heard > 0.01 && inputs.quiet < 0.001, 'singers can hear themselves through their track')
  check(inputs.unplugged.kept === 1 && !inputs.unplugged.microphone && !inputs.unplugged.recording, 'a take survives unplugging the microphone')
} finally {
  clearInterval(hissTimer)
  noise.kill()
  await browser.close()
  await server.close()
  for (const m of modules.reverse()) pactl('unload-module', m)
}
process.exit(failed ? 1 : 0)
