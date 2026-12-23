# Studio engine

`src/studio` holds the whole studio without any interface, so the UI can change freely.

```ts
import { Studio } from './studio/studio'
import * as edit from './studio/edit'

const studio = await Studio.create()
await studio.importFiles(files)            // one new track per file
studio.edit((p) => edit.updateTrack(p, id, { gain: 0.8 }))
await studio.play()
```

## Connecting a UI

- **State:** `studio.state` is immutable. In React: `useSyncExternalStore(studio.subscribe, () => studio.state)`.
- **Every frame:** read `studio.position`, `studio.level(trackId)`, `studio.level()` for the mix, and `studio.recordingPeaks` while recording. They do not trigger `subscribe`.
- **Waveforms:** `studio.peaks(assetId)` returns `[min, max]` pairs and their rate per second. A clip shows the part from `offset` to `offset + duration`.
- **Edits:** pass any function of `edit.ts` to `studio.edit`. Undo comes for free.
- **Gestures:** for a drag or a fader, pass the same group name each time and compute from the start of the gesture, then call `endGesture()`. The whole gesture is one undo step:

```ts
studio.edit((p) => edit.moveClips(p, ids, totalDelta), 'move')  // on each pointer move
studio.endGesture()                                             // on release
```

- **Browser rule:** audio starts only after a click or key press, so call `play`, `record` or `openMicrophone` from one.

## Recording a voice

```ts
await studio.openMicrophone(deviceId)       // from a click
await studio.detectInputChannel()           // while the singer sings, on an interface with several inputs
await studio.calibrate()                    // headphones against the microphone
await studio.record(trackId, { countInBars: 1 })
await studio.stop()
studio.edit((p) => edit.useTake(p, trackId, takeId, from, to))
```

- **Devices:** `state.inputs` and `state.outputs` list them. `setInputChannel` picks one channel, and `inputLevel(channel)` shows which one is live. `setOutput` works in Chrome and Edge only (`canChooseOutput`).
- **Takes:** every pass is kept in `track.takes`. With the loop on, each loop makes a take. `useTake` puts a take, or a part of it, on the track.
- **Hearing yourself:** `setMonitoring(trackId)` plays the microphone through the effects of the track. The browser adds a delay (`monitoringDelayMs`), so prefer the direct monitoring of the microphone or interface when it has one.
- **Presets:** `VOICE_PRESETS` in `presets.ts` replace `track.effects`.

### Two devices, two clocks

A microphone and headphones plugged into different devices drift apart, slowly but without limit. When `state.suggestedOutput` is set, the microphone has its own headphone output: offer it, because one device has one clock. Otherwise ask the singer to calibrate again from time to time.

## Pitch correction

`track.tune` holds the key, the scale (`SCALES` in `tune.ts`), the amount and the speed: 0 ms sounds robotic, 100 ms keeps a natural vibrato. It is separate from `track.effects`, so voice presets do not change it.

```ts
studio.edit((p) => edit.updateTrack(p, id, { tune: { ...track.tune, on: true, key: 9, scale: 'minor' } }))
```

- It is prepared in the background, about 3 seconds per minute of singing the first time, then almost at once. `state.tuning` is true meanwhile, and the track plays its previous version. Exports wait for it.
- **Harmonies:** `edit.addHarmony(p, trackId, 2, 'High voice')` adds a track that sings a third above the lead, in its key. `tune.harmony` counts steps of the scale, up or down.
- It works on one voice at a time, not on chords or a full song.
- Singers do not hear it while recording.

## Where projects live

By default in the browser's own storage. In Chrome and Edge (`folderSupported`), the artist can choose a folder of the computer instead:

```ts
await studio.chooseFolder()      // from a click; browser projects move to the folder
await studio.reconnectFolder()   // from a click, when state.folderNeedsPermission is true
await studio.forgetFolder()      // back to the browser's storage
```

`listProjects`, `openProject`, `createProject` and saving then use the folder. Each project is a readable subfolder:

```
My song/project.json
My song/audio/Lead voice 1b4e28ba-….wav
```

- Changes are saved by themselves, about half a second after each edit.
- A project folder copied by hand becomes a separate project.
- Unused recordings stay in `audio` until someone deletes them by hand. Other files are never touched.
- A take in progress is protected in the browser's storage, then written to the folder when it ends.

Times are in seconds, gains are linear (1 is unchanged), pan goes from -1 to 1.

## Files

| File | Role |
| --- | --- |
| `model.ts` | Project data, validation of untrusted files |
| `edit.ts` | Pure editing functions: move, trim, split, duplicate, fades |
| `history.ts` | Undo and redo |
| `mixer.ts`, `dynamics.worklet.js` | Gate, EQ, de-esser, compressor, saturation, doubling, chorus, delay, pan, fader, reverb send, master limiter |
| `schedule.ts`, `transport.ts` | Clip scheduling, playback, loop, metronome, count-in |
| `codecs.ts` | Import and export formats |
| `storage.ts` | Projects, audio and takes in progress, in IndexedDB |
| `tune.ts`, `tuner.ts`, `tune.worker.ts` | Pitch correction, and its preparation in the background |
| `folder.ts` | Projects in a folder of the computer |
| `archive.ts` | `.melo` project files (a ZIP with `project.json` and the audio) |
| `presets.ts` | Voice presets |
| `studio.ts` | Ties everything together |

## Rules worth keeping

- **Clips on a track never overlap.** A new or moved clip replaces what lies under it.
- **Playback and export share the same mixer**, so an export sounds like the studio.
- **Effects must not add delay**, or the track falls out of time. That is why we do not use the browser's compressor.
- **Takes are written to disk about once per second** while recording, and recovered if the page closes.
- **The recorded latency is hidden, not deleted:** it sits before the clip `offset`.

- **The microphone delay can grow by itself.** When audio arrives late, the browser inserts a short gap of pure zeros and stays late. The recorder recognises these gaps, removes them and updates the latency (`mic.slipped`).

## Formats

| Format | Import | Export |
| --- | --- | --- |
| WAV | Yes | 16-bit, 24-bit, 32-bit float |
| FLAC, MP3 | Yes | Yes |
| Opus (Ogg) | Yes | Where the browser can encode it |
| M4A (AAC), MP4 audio | Where the browser can read it | Where the browser can encode it |
| MIDI | Not yet | Not yet |

Use `canExport(format, sampleRate)` before offering a format.

## Known limits

- Decoded audio stays in memory: about 12 MB per minute for a mono track at 48 kHz, twice that in stereo.
- Exports use the sample rate of the audio device.
- The MP3 encoder contains LAME (LGPL), in a separate file downloaded on demand. Review it before publishing on an app store.
