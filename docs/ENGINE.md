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

Times are in seconds, gains are linear (1 is unchanged), pan goes from -1 to 1.

## Files

| File | Role |
| --- | --- |
| `model.ts` | Project data, validation of untrusted files |
| `edit.ts` | Pure editing functions: move, trim, split, duplicate, fades |
| `history.ts` | Undo and redo |
| `mixer.ts`, `dynamics.worklet.js` | EQ, compressor, pan, fader, reverb send, master limiter |
| `schedule.ts`, `transport.ts` | Clip scheduling, playback, loop, metronome, count-in |
| `codecs.ts` | Import and export formats |
| `storage.ts` | Projects, audio and takes in progress, in IndexedDB |
| `archive.ts` | `.melo` project files (a ZIP with `project.json` and the audio) |
| `studio.ts` | Ties everything together |

## Rules worth keeping

- **Clips on a track never overlap.** A new or moved clip replaces what lies under it.
- **Playback and export share the same mixer**, so an export sounds like the studio.
- **Effects must not add delay**, or the track falls out of time. That is why we do not use the browser's compressor.
- **Takes are written to disk about once per second** while recording, and recovered if the page closes.
- **The recorded latency is hidden, not deleted:** it sits before the clip `offset`.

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
