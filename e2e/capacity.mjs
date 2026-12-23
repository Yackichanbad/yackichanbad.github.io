// Measures how many tracks the engine can run on this machine, with EQ, compressor and reverb on
// every track: the time needed to process a song, compared with its length.
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const server = await createServer({ server: { port: 4182 }, logLevel: 'error' })
await server.listen()
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'],
})
try {
  const page = await browser.newPage()
  await page.goto('http://localhost:4182/e2e/harness.html')
  await page.waitForFunction(() => window.Studio)
  for (const count of [8, 16, 32, 64]) {
    const load = await page.evaluate(async (count) => {
      const s = await Studio.create({ database: `capacity-${count}` })
      const noise = () => Float32Array.from({ length: 48000 * 20 }, () => Math.random() * 0.02)
      await s.importFiles([new File([encodeWav([noise(), noise()], 48000, 24)], 'noise.wav')])
      s.edit((p) => {
        const [first] = p.tracks
        const effects = { eq: { ...first.effects.eq, on: true, lowCutHz: 80, lowDb: 2, midDb: -2, highDb: 2 }, compressor: { ...first.effects.compressor, on: true }, reverb: 0.2 }
        const tracks = Array.from({ length: count }, (_, i) => ({
          ...first, id: `t${i}`, effects, clips: first.clips.map((c) => ({ ...c, id: `c${i}` })),
        }))
        return { ...p, tracks }
      })
      const start = performance.now()
      const out = await s.render()
      return (performance.now() - start) / 1000 / out.duration
    }, count)
    console.log(`${count} tracks: ${(load * 100).toFixed(0)}% of real time`)
  }
} finally {
  await browser.close()
  await server.close()
}
