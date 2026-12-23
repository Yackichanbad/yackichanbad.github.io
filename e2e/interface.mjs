// Uses the app like a person would, in a real Chrome whose output is wired to its microphone
// through a PulseAudio loopback: import a song, record over it, style, export, reopen.
// Requires: pulseaudio, pactl, Chrome (CHROME_PATH) and a prior `npm run build`.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const SHOTS = '/tmp/melo-shots'
mkdirSync(SHOTS, { recursive: true })
const pactl = (...args) => execFileSync('pactl', args, { encoding: 'utf8' }).trim()
const sleep = (t) => new Promise((r) => setTimeout(r, t))

/** A short song: tone bursts at irregular times, so that a shifted take cannot go unnoticed. */
function makeSong(path, seconds = 12, rate = 48000) {
  const frames = seconds * rate
  const wav = Buffer.alloc(44 + frames * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + frames * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(frames * 2, 40)
  for (let at = 0.2; at < seconds - 0.3; at += 0.31 + 0.07 * Math.sin(at * 9)) {
    for (let i = 0; i < 2400; i++) {
      const v = 0.4 * Math.sin((Math.PI * i) / 2400) ** 2 * Math.sin((2 * Math.PI * 800 * i) / rate + (i * i) / 9000)
      wav.writeInt16LE(Math.round(v * 32767), 44 + 2 * (Math.round(at * rate) + i))
    }
  }
  writeFileSync(path, wav)
}

const song = `${SHOTS}/Song.wav`
makeSong(song)
const modules = [
  pactl('load-module', 'module-null-sink', 'sink_name=melo_loop', 'rate=48000'),
  pactl('load-module', 'module-remap-source', 'master=melo_loop.monitor', 'source_name=melo_mic'),
]
pactl('set-default-sink', 'melo_loop')
pactl('set-default-source', 'melo_mic')
const server = await preview({ preview: { port: 4179, strictPort: true } })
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

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 800 })
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && check(false, `console error: ${m.text()}`))
  const button = (name) =>
    page.waitForSelector(`::-p-xpath(//button[(normalize-space()=${JSON.stringify(name)} or @aria-label=${JSON.stringify(name)}) and not(@disabled)])`, { timeout: 30000 })
  const click = async (name) => (await button(name)).click()
  const count = (selector) => page.$$eval(selector, (all) => all.length)
  const text = (selector) => page.$eval(selector, (n) => n.textContent)
  const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png` })
  await page.evaluateOnNewDocument(() => {
    window.saved = []
    const make = URL.createObjectURL
    URL.createObjectURL = (blob) => (blob instanceof File && window.saved.push(blob), make(blob))
  })

  await page.goto('http://localhost:4179/')
  await click('New project')
  await button('Record your voice')
  await shot('empty')
  await (await page.waitForSelector('input[aria-label="Audio files"]')).uploadFile(song)
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 1 && document.querySelectorAll('.row').length === 2)
  check((await text('.row .track-name')) === 'Voice', 'importing a song prepares a voice track above it')

  await click('Menu')
  await click('Microphone')
  await click('Allow microphone')
  await click('Measure delay')
  await button('Measure again')
  await click('Check')
  await page.waitForFunction(() => /ms/.test(document.querySelector('[data-testid=verification]').textContent), { timeout: 60000 })
  console.log('delay', await text('[data-testid=latency]'), '| check', await text('[data-testid=verification]'))
  check((await text('[data-testid=verification]')).includes('on target'), 'the measured delay is on target')
  await click('Hear yourself with effects')
  await page.waitForSelector('dialog .switch[aria-pressed=true], dialog .switch[aria-checked=true]')
  await shot('microphone')
  await click('Hear yourself with effects')
  check((await count('dialog .switch[aria-pressed=true], dialog .switch[aria-checked=true]')) === 0, 'monitoring can be turned on and off')
  await click('Done')

  await click('Record')
  await page.waitForSelector('.clip.live')
  await sleep(5500)
  await shot('recording')
  await click('Stop recording')
  await page.waitForFunction(() => !document.querySelector('.clip.live') && document.querySelectorAll('.clip').length === 2)
  check(true, 'a take appears on the voice track')

  // The mix without the voice, then the voice alone: they must line up.
  const wav = async () => {
    const before = await page.evaluate(() => window.saved.length)
    await click('Export')
    await page.waitForSelector('dialog[open]')
    await page.click('dialog .button.main')
    await page.waitForFunction((n) => window.saved.length > n && !document.querySelector('dialog'), { timeout: 60000 }, before)
  }
  // The buttons of a track show once it is selected.
  const pick = async (index) => (await page.$$('.track-header .track-name'))[index].click()
  await pick(0)
  await click('Solo Voice')
  await wav()
  await click('Solo Voice')
  await pick(1)
  await click('Solo Song')
  await wav()
  await click('Solo Song')
  const lagMs = await page.evaluate(async () => {
    const ctx = new OfflineAudioContext(1, 1, 48000)
    const [voice, music] = await Promise.all(window.saved.slice(-2).map(async (f) => (await ctx.decodeAudioData(await f.arrayBuffer())).getChannelData(0)))
    let best = -Infinity
    let at = 0
    for (let l = -2400; l <= 2400; l++) {
      let dot = 0
      for (let i = 2400; i < 5 * 48000; i += 3) dot += music[i] * (voice[i + l] ?? 0)
      if (dot > best) [best, at] = [dot, l]
    }
    return at / 48
  })
  check(Math.abs(lagMs) < 10, `the take lines up with the song (${lagMs.toFixed(2)} ms)`)

  await click('Icon and color of Song')
  await click('Guitar')
  await click('Color 3')
  await shot('track')
  await click('Done')
  await pick(0)
  await click('Dream')
  await page.waitForFunction(() => document.querySelector('.styles [aria-pressed=true]')?.textContent === 'Dream')
  await click('Adjust')
  await page.focus('[aria-label="Reverb amount"]')
  await page.keyboard.press('ArrowUp')
  check((await count('.styles [aria-pressed=true]')) === 0, 'changing an effect leaves the preset')
  await page.keyboard.down('Control')
  await page.keyboard.press('z')
  await page.keyboard.up('Control')
  check((await count('.styles [aria-pressed=true]')) === 1, 'undo brings it back')
  await shot('adjust')

  // Drag the take to the right, then split it.
  const left = () => page.$eval('.row .clip', (c) => parseFloat(c.style.left))
  const before = await left()
  const box = await (await page.$('.row .clip')).boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + 30)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + 30, { steps: 5 })
  await page.mouse.up()
  check((await left()) > before + 20, 'a clip can be dragged')
  const moved = await (await page.$('.row .clip')).boundingBox()
  await page.mouse.click(moved.x + moved.width / 2, 70) // the ruler
  await click('Split')
  await page.waitForFunction(() => document.querySelectorAll('.row:nth-of-type(2) .clip, .row .clip').length === 3)
  check(true, 'a clip splits at the playhead')

  await page.keyboard.press(' ')
  await button('Pause')
  await sleep(700)
  check((await page.$$eval('.row .fader i', (all) => all.some((i) => !/scale[XY]\(0\)/.test(i.style.transform) && i.style.transform))), 'meters move during playback')
  await click('Mix')
  await sleep(300)
  await shot('mix')
  await click('Stage')
  await sleep(300)
  await shot('stage')
  await page.keyboard.press(' ')
  await click('Arrange')

  await click('Menu')
  await click('Night')
  await click('Blocks')
  await shot('menu')
  await click('Solid')
  await click('Day')
  await shot('day')
  await click('Wave')
  check((await page.$eval('html', (h) => h.dataset.look + h.dataset.theme)) === 'wavelight', 'the look changes')
  await click('Minimal')
  await click('Night')
  await page.keyboard.press('Escape')

  await click('Menu')
  await page.click('.menu .item:nth-of-type(4)')
  await page.keyboard.type('metro')
  await page.keyboard.press('Enter')
  await page.waitForSelector('[aria-label=Metronome][aria-pressed=true]')
  check((await count('dialog')) === 0, 'commands can be typed')

  await page.$eval('.project-name', (i) => i.focus())
  await page.keyboard.down('Control')
  await page.keyboard.press('a')
  await page.keyboard.up('Control')
  await page.keyboard.type('First song')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('.saving').textContent === 'Saved in this browser')
  await page.reload()
  await page.waitForSelector('.project')
  await shot('home')
  await page.click('.project')
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 3)
  check((await page.$eval('.project-name', (i) => i.value)) === 'First song', 'the project reopens after a reload')

  // Sing over a loop: each pass is kept, and a part of an older one can be picked.
  await click('Loop')
  await pick(0)
  await click('Record')
  await page.waitForSelector('.clip.live')
  await sleep(19500) // Two passes of 8 s and part of a third.
  await shot('loop')
  await click('Stop recording')
  await page.waitForSelector('.row.take')
  const takes = await count('.row.take')
  check(takes >= 3, `singing over a loop keeps every pass (${takes} takes)`)
  const old = await (await page.$$('.row.take .take-body'))[takes - 2].boundingBox()
  await page.mouse.move(old.x + old.width * 0.3, old.y + 10)
  await page.mouse.down()
  await page.mouse.move(old.x + old.width * 0.6, old.y + 10, { steps: 5 })
  await page.mouse.up()
  await shot('takes')
  const lit = await page.$$eval('.row.take', (rows) => rows.filter((r) => r.querySelector('i')).length)
  check(lit >= 2, 'a part of another take can be dropped into the voice')
  await click('Hide takes')
  check((await count('.row.take')) === 0, 'takes fold away')

  await click('Adjust')
  await click('Tune')
  await page.select('[aria-label="Key"]', '9')
  await page.select('[aria-label="Scale"]', 'minor')
  await page.waitForFunction(() => !/Preparing/.test(document.querySelector('.tune').textContent), { timeout: 60000 })
  await shot('tune')
  check((await page.$eval('[aria-label="Scale"]', (s) => s.value)) === 'minor' && (await count('.problem')) === 0, 'a voice can be tuned to a key')
  await click('Close')

  // The folder picker cannot be driven by a test: a private folder of the browser replaces it.
  await page.evaluate(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('My music', { create: true })
  })
  await click('Projects')
  await button('Choose a folder')
  await shot('folder')
  await click('Choose a folder')
  await button('Change folder')
  await page.waitForFunction(() => document.querySelectorAll('.project').length === 1)
  await shot('folder-chosen')
  check((await text('.project b')) === 'First song', 'projects move to the chosen folder')
  await page.click('.project')
  await page.waitForFunction(() => document.querySelector('.saving')?.textContent === 'Saved in My music')
  check((await count('.clip')) > 1, 'a project opens from the folder')

  await page.setViewport({ width: 390, height: 844, hasTouch: true, isMobile: true })
  await page.goto('http://localhost:4179/') // Emulating a phone may reload the page.
  await (await page.waitForSelector('.project')).click()
  await page.waitForSelector('.clip')
  await sleep(400)
  await shot('phone')
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing overflows on a phone')
} catch (e) {
  const [page] = (await browser.pages()).slice(-1)
  await page.screenshot({ path: `${SHOTS}/failure.png` })
  check(false, e.message.split('\n')[0])
} finally {
  await browser.close()
  await server.close()
  for (const id of modules.reverse()) pactl('unload-module', id)
}
process.exit(failed ? 1 : 0)
