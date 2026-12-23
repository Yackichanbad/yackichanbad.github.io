// End-to-end alignment test on Linux: Chrome's output is wired to its microphone through a
// PulseAudio loopback, so the app measures a real browser audio path.
// Requires: pulseaudio, pactl, Chrome (CHROME_PATH) and a prior `npm run build`.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'

const pactl = (...args) => execFileSync('pactl', args, { encoding: 'utf8' }).trim()
const sleep = (t) => new Promise((r) => setTimeout(r, t))
const modules = [
  pactl('load-module', 'module-null-sink', 'sink_name=melo_loop', 'rate=48000'),
  pactl('load-module', 'module-remap-source', 'master=melo_loop.monitor', 'source_name=melo_mic'),
]
pactl('set-default-sink', 'melo_loop')
pactl('set-default-source', 'melo_mic')

const server = await preview({ preview: { port: 4179 } })
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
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
  await page.setViewport({ width: 1000, height: 1100 })
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`))
  const click = async (label) => {
    const button = await page.waitForSelector(`::-p-xpath(//button[normalize-space()=${JSON.stringify(label)} and not(@disabled)])`, { timeout: 40000 })
    await button.click()
  }
  const text = (id) => page.$eval(`[data-testid=${id}]`, (n) => n.textContent)

  await page.goto('http://localhost:4179/#debug')
  await click('Enable microphone')
  await click('Calibrate')
  await click('Check alignment')
  await page.waitForFunction(() => /ms/.test(document.querySelector('[data-testid=verification]').textContent), { timeout: 40000 })
  console.log('latency', await text('latency'), '| verification', await text('verification'))
  check((await text('verification')).includes('on target'), 'verification right after calibration')

  // A new audio context can settle on another delay: log the drift, then require a fresh
  // calibration to bring the error back under the target.
  const before = await text('latency')
  await page.reload()
  await click('Enable microphone')
  await click('Recalibrate')
  await click('Check alignment')
  await page.waitForFunction(() => /ms/.test(document.querySelector('[data-testid=verification]').textContent), { timeout: 40000 })
  console.log('delay before reload', before, '| after', await text('latency'))
  check((await text('verification')).includes('on target'), 'verification after reload and recalibration')

  // Independent check: record the backing itself, then compare the exported take with it.
  await page.evaluate(() => {
    window.saved = []
    const make = URL.createObjectURL
    URL.createObjectURL = (blob) => (window.saved.push(blob), make(blob))
  })
  await click('Record a take')
  await page.waitForSelector('[data-testid=take]', { timeout: 40000 })
  await click('WAV')
  const errors = await page.evaluate(async () => {
    const ctx = window.melo.ctx
    const take = (await ctx.decodeAudioData(await window.saved.at(-1).arrayBuffer())).getChannelData(0)
    await new Promise((r) => {
      ;[...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Export mix')).click()
      const t = setInterval(() => window.saved.length > 1 && (clearInterval(t), r()), 50)
    })
    // Mix = backing + take, so backing = mix - take (mono content on both sides).
    const mix = (await ctx.decodeAudioData(await window.saved.at(-1).arrayBuffer())).getChannelData(0)
    const backing = mix.map((v, i) => v - (take[i] ?? 0))
    const sr = ctx.sampleRate
    const range = Math.round(0.05 * sr)
    const size = Math.round(0.4 * sr)
    return [1, 5, 9, 13, 17].map((s) => {
      const at = s * sr
      let best = -Infinity
      let lag = 0
      for (let l = -range; l <= range; l++) {
        // Compared on sample differences and normalised: the bass is periodic, so a raw
        // product also peaks a whole number of bass cycles away.
        let dot = 0
        let energy = 1e-9
        for (let i = 0; i < size; i++) {
          const b = backing[at + i + 1] - backing[at + i]
          const t = take[at + i + l + 1] - take[at + i + l]
          dot += b * t
          energy += t * t
        }
        const score = dot / Math.sqrt(energy)
        if (score > best) [best, lag] = [score, l]
      }
      return (lag / sr) * 1000
    })
  })
  console.log('take vs backing, ms at 1/5/9/13/17 s:', errors.map((e) => e.toFixed(2)).join('  '))
  check(errors.every((e) => Math.abs(e) < 10), 'recorded take lines up with the backing')
  mkdirSync('/tmp/melo-shots', { recursive: true })
  await sleep(300)
  await page.screenshot({ path: '/tmp/melo-shots/app.png' })
  await page.setViewport({ width: 390, height: 900 })
  await sleep(300)
  await page.screenshot({ path: '/tmp/melo-shots/mobile.png', fullPage: true })
} finally {
  await browser.close()
  await server.close()
  for (const id of modules.reverse()) pactl('unload-module', id)
}
process.exit(failed ? 1 : 0)
