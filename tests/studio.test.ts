import { describe, expect, it } from 'vitest'
import { cutSlips } from '../src/audio/microphone'
import { packProject, unpackProject } from '../src/studio/archive'
import * as edit from '../src/studio/edit'
import { fileSafe } from '../src/studio/folder'
import { History } from '../src/studio/history'
import { VOICE_PRESETS } from '../src/studio/presets'
import { loudestChannel, splitPasses, suggestOutput } from '../src/studio/studio'
import { clipEnd, isAudible, newProject, parseProject, snapTime, type Project } from '../src/studio/model'

const asset = { id: 'a', name: 'Guitar', type: 'audio/wav', duration: 10 }

/** Two tracks; the first holds a clip playing seconds 2 to 6 of the audio, placed at 4 s. */
function song(): Project {
  let p = edit.addAsset(edit.addTrack(edit.addTrack(newProject())), asset)
  p = edit.addClip(p, p.tracks[0].id, { id: 'c1', assetId: 'a', start: 4, offset: 2, duration: 4 })
  return p
}
const layout = (p: Project, track = 0) => p.tracks[track].clips.map((c) => [c.start, c.offset, c.duration])

describe('clips', () => {
  it('replaces what lies under a new clip, and splits around it', () => {
    let p = song()
    p = edit.addClip(p, p.tracks[0].id, { assetId: 'a', start: 5, duration: 1 })
    expect(layout(p)).toEqual([[4, 2, 1], [5, 0, 1], [6, 4, 2]])
    expect(new Set(p.tracks[0].clips.map((c) => c.id)).size).toBe(3)
  })

  it('trims within the limits of the audio', () => {
    const p = song()
    expect(layout(edit.trimClip(p, 'c1', 'start', 5))).toEqual([[5, 3, 3]])
    expect(layout(edit.trimClip(p, 'c1', 'start', 0))).toEqual([[2, 0, 6]])
    expect(layout(edit.trimClip(p, 'c1', 'end', 99))).toEqual([[4, 2, 8]])
    expect(edit.trimClip(p, 'c1', 'end', 0).tracks[0].clips[0].duration).toBeGreaterThan(0)
  })

  it('splits without losing audio', () => {
    expect(layout(edit.splitClips(song(), ['c1'], 5.5))).toEqual([[4, 2, 1.5], [5.5, 3.5, 2.5]])
    const p = song()
    expect(edit.splitClips(p, ['c1'], 4)).toEqual(p)
  })

  it('moves a group in time and across tracks, stopping at the edges', () => {
    const p = song()
    expect(layout(edit.moveClips(p, ['c1'], -100, 5), 1)).toEqual([[0, 2, 4]])
    expect(edit.moveClips(p, ['c1'], 0)).toBe(p)
  })

  it('duplicates clips one after the other', () => {
    expect(layout(edit.duplicateClips(song(), ['c1']))).toEqual([[4, 2, 4], [8, 2, 4]])
  })

  it('keeps fades inside the clip', () => {
    let p = edit.updateClip(song(), 'c1', { fadeIn: 3 })
    p = edit.updateClip(p, 'c1', { fadeOut: 3 })
    const [c] = p.tracks[0].clips
    expect(c.fadeIn + c.fadeOut).toBeLessThanOrEqual(c.duration)
  })

  it('never overlaps, whatever the edits', () => {
    let seed = 7
    const random = (n: number) => ((seed = (seed * 48271) % 2147483647) / 2147483647) * n
    let p = song()
    for (let i = 0; i < 500; i++) {
      const clips = p.tracks.flatMap((t) => t.clips)
      const pick = clips[Math.floor(random(clips.length))]
      const action = Math.floor(random(5))
      if (!pick || action === 0) p = edit.addClip(p, p.tracks[Math.floor(random(2))].id, { assetId: 'a', start: random(30), offset: random(5) })
      else if (action === 1) p = edit.moveClips(p, [pick.id], random(20) - 10, Math.round(random(2) - 1))
      else if (action === 2) p = edit.trimClip(p, pick.id, random(1) > 0.5 ? 'start' : 'end', random(40))
      else if (action === 3) p = edit.splitClips(p, [pick.id], random(40))
      else p = edit.removeClips(p, [pick.id])
      for (const t of p.tracks) {
        t.clips.forEach((c, k) => {
          expect(c.start).toBeGreaterThanOrEqual(0)
          expect(c.offset).toBeGreaterThanOrEqual(-1e-9)
          expect(c.offset + c.duration).toBeLessThanOrEqual(10 + 1e-9)
          if (k) expect(c.start).toBeGreaterThanOrEqual(clipEnd(t.clips[k - 1]) - 1e-9)
        })
      }
    }
  })
})

it('solo wins over other tracks, mute wins over solo', () => {
  let p = song()
  p = edit.updateTrack(p, p.tracks[1].id, { solo: true })
  expect(p.tracks.map((t) => isAudible(p, t))).toEqual([false, true])
  p = edit.updateTrack(p, p.tracks[1].id, { muted: true })
  expect(isAudible(p, p.tracks[1])).toBe(false)
})

it('snaps to the grid', () => {
  expect(snapTime({ ...newProject(), tempo: 120 }, 1.3)).toBe(1.5)
  expect(snapTime({ ...newProject(), tempo: 120 }, 1.3, 4)).toBe(1.25)
})

describe('history', () => {
  it('treats a gesture as one step, computed from its starting point', () => {
    const h = new History(10)
    h.apply((n) => n + 1, 'drag')
    h.apply((n) => n + 5, 'drag')
    expect(h.present).toBe(15)
    h.endGroup()
    h.apply((n) => n + 1, 'drag')
    expect([h.undo(), h.undo(), h.undo()]).toEqual([15, 10, 10])
    expect([h.redo(), h.redo(), h.redo()]).toEqual([15, 16, 16])
  })
})

describe('project files', () => {
  it('survives a round trip, dropping unused audio', async () => {
    const p = edit.addAsset(song(), { ...asset, id: 'unused' })
    const file = await packProject(p, async (id) => new Blob([`sound of ${id}`]))
    const { project, audio } = await unpackProject(file)
    expect(project.id).not.toBe(p.id)
    expect(project.tracks).toEqual(p.tracks)
    expect(Object.keys(project.assets)).toEqual(['a'])
    expect(await audio.get('a')!.text()).toBe('sound of a')
  })

  it('refuses files that are not projects', async () => {
    await expect(unpackProject(new Blob(['hello']))).rejects.toThrow('not a Melo Studios project')
    expect(() => parseProject({ version: 99 })).toThrow('newer version')
    expect(() => parseProject({ ...song(), assets: {} })).toThrow('missing audio')
  })

  it('repairs out-of-range values and overlapping clips', () => {
    const p = JSON.parse(JSON.stringify(song()))
    p.tempo = 1e9
    p.tracks[0].gain = 'loud'
    p.tracks[0].clips.push({ ...p.tracks[0].clips[0], id: 'c2', start: 5 })
    const clean = parseProject(p)
    expect(clean.tempo).toBe(300)
    expect(clean.tracks[0].gain).toBe(1)
    expect(layout(clean)).toEqual([[4, 2, 1], [5, 2, 4]])
  })
})

describe('takes', () => {
  const session = { start: 2, latency: 0.1 }

  it('makes one take per loop, all from the same recording', () => {
    const passes = splitPasses({ ...session, loop: { start: 2, end: 4 } }, 5.1)
    expect(passes.map((p) => [p.start, +p.offset.toFixed(6), +p.duration.toFixed(6)])).toEqual([[2, 0.1, 2], [2, 2.1, 2], [2, 4.1, 1]])
    expect(splitPasses({ ...session, loop: { start: 2, end: 4 } }, 4.2)).toHaveLength(2)
    expect(splitPasses({ ...session, loop: null }, 5.1)).toHaveLength(1)
    expect(splitPasses({ ...session, loop: null }, 0.1)).toHaveLength(0)
  })

  it('combines the best parts of several takes', () => {
    let p = edit.addAsset(edit.addTrack(newProject()), asset)
    const id = p.tracks[0].id
    p = edit.addTakes(p, id, [{ assetId: 'a', start: 1, offset: 0, duration: 4 }, { assetId: 'a', start: 1, offset: 5, duration: 4 }])
    expect(p.tracks[0].takes.map((t) => t.name)).toEqual(['Take 1', 'Take 2'])
    expect(layout(p)).toEqual([[1, 5, 4]])
    p = edit.useTake(p, id, p.tracks[0].takes[0].id, 2, 3)
    expect(layout(p)).toEqual([[1, 5, 1], [2, 1, 1], [3, 7, 2]])
    p = edit.removeTake(p, id, p.tracks[0].takes[0].id)
    expect(layout(p)).toHaveLength(3)
    p = edit.addTakes(p, id, [{ assetId: 'a', start: 1, offset: 0, duration: 4 }])
    expect(p.tracks[0].takes.map((t) => t.name)).toEqual(['Take 2', 'Take 3'])
    expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p)
  })
})

describe('gaps inserted by the browser', () => {
  it('are removed, except one from before the recording', () => {
    const samples = Float32Array.from([1, 2, 0, 0, 3, 4, 0, 5])
    const slips = [{ frame: 98, frames: 3 }, { frame: 102, frames: 2 }, { frame: 106, frames: 1 }, { frame: 200, frames: 4 }]
    expect([...cutSlips(samples, slips, 100)]).toEqual([1, 2, 3, 4, 5])
    expect(cutSlips(samples, [], 100)).toBe(samples)
  })
})

describe('names of files on disk', () => {
  it('work on every system', () => {
    expect(['A/B: "C"?', '..secret', 'con', 'aux.wav', '  ', 'Été 🎸', 'end. '].map(fileSafe)).toEqual(
      ['A_B_ _C__', 'secret', 'con_', 'aux.wav_', 'Untitled', 'Été 🎸', 'end'])
    expect(fileSafe('x'.repeat(300))).toHaveLength(60)
  })
})

describe('harmonies', () => {
  it('are ordinary tracks next to the lead', () => {
    let p = song()
    p = edit.addHarmony(p, p.tracks[0].id, 2, 'High voice')
    expect(p.tracks.map((t) => t.name)[1]).toBe('High voice')
    expect(p.tracks[1].tune).toMatchObject({ on: true, harmony: 2 })
    expect(layout(p, 1)).toEqual(layout(p, 0))
    expect(p.tracks[1].clips[0].id).not.toBe('c1')
    expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p)
  })
})

describe('voice presets', () => {
  it('only hold values a project file accepts', () => {
    for (const { effects } of VOICE_PRESETS) {
      const p = edit.addTrack(newProject())
      p.tracks[0].effects = effects
      expect(parseProject(JSON.parse(JSON.stringify(p))).tracks[0].effects).toEqual(effects)
    }
  })
})

describe('audio devices', () => {
  const usb = { id: 'i', name: 'USB mic', group: 'usb' }
  const outputs = [
    { id: 'default', name: 'Default', group: 'laptop' },
    { id: 'laptop', name: 'Speakers', group: 'laptop' },
    { id: 'usb-out', name: 'USB mic headphones', group: 'usb' },
  ]

  it('suggests the headphone output of the microphone, unless already in use', () => {
    expect(suggestOutput(usb, outputs, '')?.id).toBe('usb-out')
    expect(suggestOutput(usb, outputs, 'usb-out')).toBeNull()
    expect(suggestOutput({ ...usb, group: 'other' }, outputs, '')).toBeNull()
  })

  it('finds the channel in use, but does not guess', () => {
    expect(loudestChannel([0.001, 0.3])).toBe(1)
    expect(loudestChannel([0.2, 0.3])).toBeNull()
    expect(loudestChannel([0, 0.002])).toBeNull()
  })
})
