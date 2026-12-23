# Melo Studios

A free, open source music studio that runs in the browser. Record your voice, sing over a song, mix and export. Your music stays on your device: no account, no server, no ads.

**[Open the studio](https://melostudios.github.io/)** · [Try the design preview](https://melostudios.github.io/mockup/)

![The studio, with eight tracks](docs/images/studio.png)

> **Status: early version.** A first beta is planned for January 22, 2027. Keep a `.melo` copy of anything you care about.

## What it does today

- **Record** on any track, with a count-in, over the rest of the song. The delay of your computer is measured and removed.
- **Keep every take.** Turn on the loop and sing a verse several times, then drag across the takes to pick the best parts.
- **Hear yourself** with effects while you sing, on headphones. The browser adds a short delay, and the app shows how long it is.
- **Choose your gear:** microphone or audio interface, input on that interface, and headphones (Chrome and Edge).
- **Import** a song or stems (WAV, FLAC, MP3, Opus, M4A) and sing over them.
- **Edit** by dragging: move, trim, fade, split, duplicate, loop, undo.
- **Mix** with volume, pan, mute, solo, a visual EQ, noise clean-up, softer "s" sounds, a compressor, reverb and echo, or pick a voice style in one click.
- **Tune** a voice to the key of the song, from gentle to robotic.
- **Export** the mix, every track, or the whole project as a `.melo` file.
- **Four looks**, day and night, and four icon sets. Tell us which ones you prefer.

What comes next, in order: [docs/ROADMAP.md](docs/ROADMAP.md).

## Browser support

| Browser | Status |
| --- | --- |
| **Chrome and Edge** on a computer | Recommended. Automated tests run in Chrome. |
| Safari and Firefox | Not tested yet. Some export formats may be missing. |
| Phones and tablets | The layout adapts, but recording is not tested yet. |

Saving straight into a folder of your computer works in Chrome and Edge only, because other browsers do not allow it. They use the browser storage and `.melo` files.

## Where your work is saved

**In Chrome and Edge, choose a working folder on the first screen.** Each project gets its own subfolder, with its recordings as ordinary audio files, and saves itself as you work. Next time, open the same folder and carry on. Copy the folder to back up your music.

**Without a folder**, projects save themselves in the browser, on your device. Two things to know:

- **Clearing the browser data erases these projects.** Use **Export**, then **Complete project**, to keep a `.melo` copy.
- **They belong to the address of the site.** Move them to another computer or browser with a `.melo` file.

While you record, takes are written about once per second, so a crash costs a second at most.

In Chrome and Edge, you can install the studio as an app from the address bar.

## About

Melo Studios is a community project. It is built by musicians, testers, designers and developers who want recording music to stay free and open to everyone.

- **Free:** record, mix and export without paying. The code is open, so anyone can keep it running.
- **Yours:** your music stays on your device, and exports use standard formats.
- **Open:** plans, code and decisions are public, and everyone can take part.

The beta aims to let you record, import existing stems, mix and export a complete song. Desktop apps for macOS and Windows, then iOS, come later.

## Run it locally

You need [Node.js](https://nodejs.org) 22 or later.

```sh
npm install
npm run dev
```

Open the address shown (`http://localhost:5173`). Wired headphones are recommended.

### On an Android phone

Browsers only allow microphone access on `localhost` or over HTTPS. Connect the phone over USB with debugging enabled, then run:

```sh
adb reverse tcp:5173 tcp:5173
```

Then open `http://localhost:5173` in Chrome on the phone.

## Help us measure latency

1. In the menu, open **Microphone** and allow access.
2. Hold one earcup against the microphone, or use your speakers.
3. Click **Measure delay**, then **Check**.
4. Click **Download report** and attach the file to an issue, along with your device and headphone model.

The target is an error under 10 ms after correction. The report contains your browser, microphone name and measurements, never any audio.

## How it works

| File | Role |
| --- | --- |
| `src/audio/recorder.worklet.js` | Captures the microphone on the audio thread, accurate to the frame |
| `src/audio/dsp.ts` | Generates the test signal and measures its delay |
| `src/audio/calibration.ts` | Measures and checks the total delay |
| `src/studio/` | Studio engine: tracks, clips, mixer, effects, import, export and saving ([guide](docs/ENGINE.md)) |
| `src/audio/wav.ts` | 24-bit WAV export |
| `src/App.tsx`, `src/ui/` | User interface ([design guide](docs/DESIGN.md)) |
| `public/mockup/` | Interactive design preview, separate from the studio |

The app plays short sounds, finds them again in the microphone signal and works out the total delay. Each take is then moved earlier by that amount. The delay can change every time audio starts, so measure it again in each session.

## Current limits

- Not yet tested with a real audio interface.
- Automated alignment tests cover Chrome on Linux only. Safari, Firefox and phones still need testing.

## Tests

```sh
npm test            # audio calculations
npm run build
npm run test:e2e    # Linux with PulseAudio and Chrome: uses the app and loops its output back into the microphone
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Mozilla Public License 2.0](LICENSE): you are free to use and modify the code. If you distribute files from this project that you have changed, those files must stay open under the same license. The app also includes [third-party software](public/third-party-licenses.txt).

---

© 2026 Melo Studios contributors · Made with ❤️ in Switzerland
