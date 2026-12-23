# Melo Studios

A free, open source multitrack recorder that runs in the browser. Your recordings stay on your device: no account, no server, no ads.

**[Open the app](https://yanickimhof.github.io/melo-studios/)**

> **Status: prototype.** It answers one question: does a take recorded in the browser land in time with the music? A first beta is planned for January 22, 2027.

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

Open the address shown (`http://localhost:5173`), enable the microphone, calibrate, then record. Wired headphones are recommended.

### On an Android phone

Browsers only allow microphone access on `localhost` or over HTTPS. Connect the phone over USB with debugging enabled, then run:

```sh
adb reverse tcp:5173 tcp:5173
```

Then open `http://localhost:5173` in Chrome on the phone.

## Help us measure latency

1. Hold one earcup against the microphone, or use your speakers.
2. Click **Calibrate**, then **Check alignment**.
3. Click **Download report** and attach the file to an issue, along with your device and headphone model.

The target is an error under 10 ms after correction. The report contains your browser, microphone name and measurements, never any audio.

## How it works

| File | Role |
| --- | --- |
| `src/audio/recorder.worklet.js` | Captures the microphone on the audio thread, accurate to the frame |
| `src/audio/dsp.ts` | Generates the test signal and measures its delay |
| `src/audio/calibration.ts` | Measures and checks the total delay |
| `src/studio/` | Studio engine: tracks, clips, mixer, effects, import, export and saving ([guide](docs/ENGINE.md)) |
| `src/audio/wav.ts` | 24-bit WAV export |
| `src/App.tsx` | User interface |

The studio engine is ready but not yet connected to the interface, which is being redesigned.

The app plays short sounds, finds them again in the microphone signal and works out the total delay. Each take is then moved earlier by that amount. The delay can change every time audio starts, so you need to recalibrate in each session.

## Current limits

- Takes are lost when the page closes, so export them first.
- Automated alignment tests cover Chrome on Linux only. Safari, Firefox and phones still need testing.

## Tests

```sh
npm test            # audio calculations
npm run build
npm run test:e2e    # Linux with PulseAudio and Chrome: loops the output back into the microphone
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Mozilla Public License 2.0](LICENSE): you are free to use and modify the code. If you distribute files from this project that you have changed, those files must stay open under the same license. The app also includes [third-party software](public/third-party-licenses.txt).
