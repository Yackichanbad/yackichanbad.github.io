{
const $ = (id) => document.getElementById(id), app = $('app'), root = document.documentElement
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const css = (v) => getComputedStyle(root).getPropertyValue(v).trim()
const IC = {
  undo: 'M9 7L5 11l4 4M5 11h9a5 5 0 0 1 0 10h-2', redo: 'M15 7l4 4-4 4M19 11h-9a5 5 0 0 0 0 10h2', lyr: 'M5 7h14M5 12h9M5 17h12', cmd: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4', look: 'M12 4a8 8 0 1 0 0 16zM12 4a8 8 0 0 1 0 16',
  home: 'M6 6v12M18 6l-8 6 8 6z', play: 'M8 5.5l11 6.5-11 6.5z', pause: 'M8 6v12M16 6v12', rec: 'M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z', loop: 'M7 7h8a5 5 0 0 1 0 10H9a5 5 0 0 1-4.5-7M9 4L6 7l3 3', met: 'M9 4h6l3 16H6zM12 15l6-9', cut: 'M12 3v18M8 8l-4 4 4 4M16 8l4 4-4 4',
  sounds: 'M4 6h10M4 12h7M4 18h7M18 5v11M18 5l3 2M18 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0', beat: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', synth: 'M3 17V7l6 10V7l6 10V7l6 10',
  drums: 'M4 9c0-2 16-2 16 0v7c0 2.500-16 2.500-16 0zM4 9c0 2 16 2 16 0M7 3l4 4M18 3l-4 4', bass: 'M3 14c3-8 6-8 9 0s6 8 9 0', guitar: 'M7 4v16M12 4v16M17 4v16M4 9h16', keys: 'M4 5h16v14H4zM9 5v8M15 5v8', voices: 'M8 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM16 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 19c0-5 10-5 10 0M14 15c4-1 7 1 7 4', voice: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4', audio: 'M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4',
}
const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[n]}"/></svg>`
for (const id of ['undo', 'redo', 'sounds', 'lyr', 'cmd', 'look', 'home', 'play', 'rec', 'loop', 'met', 'cut']) $(id).innerHTML = ic(id)

const LOOKS = {
  minimal: ['Minimal', ['#bda9ff', '#ffb27a', '#f0d36b', '#86d9b8', '#8fc3ff', '#ff9c9c'], ['#8d72ee', '#ee8636', '#c9a21c', '#35ac7f', '#4a90e0', '#e66a6a']],
  clips: ['Clips', ['#cdbbff', '#ffb889', '#f7dc7a', '#a9dcc8', '#b7c9ff', '#ff8f4a'], ['#9a7df0', '#f08a45', '#d1a92a', '#3da583', '#6d86e8', '#ee6a1c']],
  wave: ['Wave', ['#8d97ff', '#b3baff', '#8d97ff', '#b3baff', '#8d97ff', '#e6f05a'], ['#2f3be8', '#5964f0', '#2f3be8', '#5964f0', '#2f3be8', '#8f9a00']],
  reel: ['Reel', ['#b9a2e8', '#f2a65e', '#ffd466', '#e7b9d6', '#d3a5f0', '#f27ba2'], ['#8a68cf', '#dd7f28', '#cf9b10', '#bb6f9f', '#7a58c4', '#d9497a']],
}
const MARK = {
  clips: '<g fill="var(--m1)"><rect x="2" y="8" width="19" height="84" rx="6"/><rect x="24" y="8" width="15" height="36" rx="6"/><rect x="61" y="8" width="15" height="36" rx="6"/><rect x="79" y="8" width="19" height="84" rx="6"/></g><rect x="42" y="32" width="16" height="36" rx="6" fill="var(--m2)"/>',
  wave: '<path d="M13 80C13 38 19 20 31 20S43 62 50 62S57 20 69 20S87 38 87 80" fill="none" stroke="var(--m1)" stroke-width="15" stroke-linecap="round"/>',
  reel: '<path d="M12 82V46a19 19 0 0 1 38 0V82M50 46a19 19 0 0 1 38 0V82" fill="none" stroke="var(--m1)" stroke-width="13" stroke-linecap="round"/><g fill="var(--m2)"><circle cx="31" cy="47" r="6.5"/><circle cx="69" cy="47" r="6.5"/></g>',
}
MARK.minimal = MARK.clips
const COL = { get dark() { return LOOKS[root.dataset.look][1] }, get light() { return LOOKS[root.dataset.look][2] } }
const mark = (k) => `<span class="mk" data-look="${k}"><svg viewBox="0 0 100 100" aria-hidden="true">${MARK[k]}</svg></span>`
const color = (t) => COL[root.dataset.theme][t.col % 6]
let nid = 1
const mk = (name, icon, col, vol, pan, x = {}) => ({ id: nid++, name, icon, col, vol, pan, mute: false, solo: false, arm: false, eqOn: true, eq: [{ f: 110, g: 0 }, { f: 450, g: 0 }, { f: 2600, g: 0 }, { f: 9000, g: 0 }], compOn: true, comp: 20, spaceOn: true, space: 15, room: 'Plate', kind: 'audio', driveOn: true, drive: 0, chorusOn: true, chorus: 0, delayOn: true, delay: 0, dtime: '1/8 dotted', ...x })
const BEAT = ['2000000010200000', '0000000000000000', '0000200000002001', '0010001000100010', '0000000000000020', '0001000001000000']
const ARP = [[0, 7], [1, 9], [2, 11], [3, 9], [5, 7], [6, 9], [8, 5], [9, 7], [10, 9], [11, 7], [13, 12], [14, 9], [16, 9], [17, 11], [18, 13], [19, 11], [21, 9], [22, 11], [24, 8], [25, 11], [26, 13], [27, 11], [29, 13], [30, 15]].map(([s, p]) => ({ s, l: 1, p: Math.min(p, 14) }))
const vo = (x = {}) => ({ clean: 0, tune: 0, harmony: 0, shift: 0, robot: false, size: 1, dbl: 0, ...x })
const P = { key: 'A minor', master: 'Natural', clips: [], tracks: [
  mk('Lead vocal', 'voice', 5, -3, 0, { arm: true, voice: vo({ clean: 20, tune: 60 }), style: 'Studio', space: 28, comp: 50, delay: 14, eq: [{ f: 120, g: -8 }, { f: 420, g: -2.5 }, { f: 3200, g: 3.5 }, { f: 10500, g: 4 }] }),
  mk('Backing vocals', 'voices', 4, -13, .22, { voice: vo(), style: 'Natural', space: 55, room: 'Hall' }),
  mk('Drums', 'drums', 1, -5, .14, { space: 8, room: 'Room', comp: 35 }),
  mk('Beat machine', 'beat', 1, -10, -.25, { kind: 'beat', space: 12, room: 'Room', pat: { swing: 20, rows: BEAT } }),
  mk('Shaker', 'audio', 1, -16, .55, { space: 5, room: 'Room' }),
  mk('Bass', 'bass', 0, -7, -.16, { space: 0, comp: 45, drive: 12, eq: [{ f: 90, g: 3 }, { f: 380, g: -3 }, { f: 1800, g: 2 }, { f: 8000, g: -4 }] }),
  mk('Guitar', 'guitar', 2, -10, -.5, { space: 25, chorus: 35 }), mk('Keys', 'keys', 3, -9, .42, { space: 40, room: 'Hall' }),
  mk('Arpeggio', 'synth', 3, -13, .3, { kind: 'synth', delay: 45, space: 25, pat: { snd: 'Pluck', notes: ARP } }),
  mk('Strings', 'audio', 2, -13, -.35, { space: 60, room: 'Hall' })] }

const cl = (tn, buf, name, start, len, x = {}) => { const t = P.tracks.find((q) => q.name === tn); P.clips.push({ id: nid++, track: t.id, buf: buf ?? 'pat' + t.id, name, start, len, off: 0, ...x }) }
cl('Drums', 'drumsB', 'Verse kit', 16, 32); cl('Drums', 'drumsA', 'Chorus kit', 48, 32); cl('Drums', 'drumsA', 'Chorus kit', 96, 32)
cl('Beat machine', null, 'Pattern', 32, 16); cl('Beat machine', null, 'Pattern', 48, 32); cl('Beat machine', null, 'Pattern', 80, 16)
cl('Shaker', 'shaker', 'Shaker', 48, 32); cl('Shaker', 'shaker', 'Shaker', 96, 32)
cl('Bass', 'bass', 'Bass', 16, 32); cl('Bass', 'bass', 'Bass', 48, 32); cl('Bass', 'bass', 'Bass', 96, 32)
cl('Guitar', 'guitar', 'Picking', 0, 16); cl('Guitar', 'guitar', 'Picking', 16, 32); cl('Guitar', 'guitar', 'Picking', 80, 16); cl('Guitar', 'guitar', 'Picking', 96, 32)
cl('Keys', 'keys', 'Pads', 0, 16); cl('Keys', 'keys', 'Pads', 48, 32); cl('Keys', 'keys', 'Pads', 80, 16); cl('Keys', 'keys', 'Pads', 96, 32)
cl('Arpeggio', null, 'Arp', 48, 32); cl('Arpeggio', null, 'Arp', 96, 32); cl('Strings', 'strings', 'Strings', 64, 16); cl('Strings', 'strings', 'Strings', 80, 16); cl('Strings', 'strings', 'Strings', 96, 32)
cl('Backing vocals', 'backing', 'Oohs', 48, 32); cl('Backing vocals', 'backing', 'Oohs', 96, 32)
cl('Lead vocal', 'lead1', 'Verse', 16, 32, { comp: [0, 0, 1, 1, 2, 0, 0, 2] }); cl('Lead vocal', 'lead1', 'Chorus', 48, 32, { comp: [2, 2, 2, 0, 0, 1, 1, 2] }); cl('Lead vocal', 'lead3', 'Last chorus', 96, 24)
const SEC = [['Intro', 0, 16], ['Verse', 16, 48], ['Chorus', 48, 80], ['Bridge', 80, 96], ['Last chorus', 96, 128]]
const LYR = [[17, 'Last bus, the lights are low'], [21, 'Counting every stop we know'], [25, 'Windows full of city rain'], [33, 'You hum the tune again'], [49, 'Stay on till the end of the line'], [57, 'Half your song and half of mine'], [97, 'Stay on till the end of the line'], [105, 'We’ll be home by morning time']]

const U = { pos: 0, sel: P.tracks[0].id, edit: true, clip: null, ppb: 8, loop: null, met: false, view: 'arrange', takes: false, rec: null, count: 0 }
const track = (i) => P.tracks.find((t) => t.id === i), total = () => Math.max(SEC.length ? 144 : 32, ...P.clips.map((c) => c.start + c.len + 8))
const sigs = {}
function pats() { for (const t of P.tracks) if (t.pat) { const g = JSON.stringify(t.pat); if (sigs[t.id] !== g) { sigs[t.id] = g; addBuf('pat' + t.id, [Song.pattern(t)], SR) } } }
let hist = [], fut = [], last = JSON.stringify(P)
function commit() { const s = JSON.stringify(P); if (s === last) return; hist.push(last); if (hist.length > 100) hist.shift(); fut = []; last = s; btns() }
function restore(s) { const o = JSON.parse(s); P.tracks = o.tracks; P.clips = o.clips; P.master = o.master; P.key = o.key; Vox.setKey(P.key); pats(); Eng.sync(P); voices(); last = s; keyed(); if (!track(U.sel)) U.sel = P.tracks[0]?.id; if (!P.clips.some((c) => c.id === U.clip)) U.clip = null; all(); replay() }
const undo = () => { if (!hist.length || U.rec) return; fut.push(last); restore(hist.pop()) }, redo = () => { if (!fut.length || U.rec) return; hist.push(last); restore(fut.pop()) }
function btns() { $('undo').disabled = !hist.length; $('redo').disabled = !fut.length }
let tt; const toast = (m) => { $('toast').textContent = m; $('toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('toast').classList.remove('on'), 3200) }

/* voice */
const E4 = (a, b, c, d) => [[110, a], [420, b], [3000, c], [10500, d]].map(([f, g]) => ({ f, g }))
const STY = {
  Natural: ['Just you', vo(), { comp: 20, space: 8, delay: 0, drive: 0, chorus: 0, room: 'Room', eq: E4(-3, 0, 0, 0) }],
  Studio: ['Polished', vo({ clean: 20, tune: 60 }), { comp: 50, space: 28, delay: 14, drive: 0, chorus: 0, room: 'Plate', eq: E4(-8, -2.5, 3.5, 4) }],
  'Hard tune': ['In key', vo({ clean: 20, tune: 100 }), { comp: 65, space: 22, delay: 30, drive: 6, chorus: 0, room: 'Plate', eq: E4(-9, -3, 4, 6) }],
  Choir: ['Stacked', vo({ tune: 80, harmony: 85, dbl: 35 }), { comp: 40, space: 60, delay: 0, drive: 0, chorus: 15, room: 'Hall', eq: E4(-6, -1, 1, 3) }],
  Double: ['Wide', vo({ tune: 40, dbl: 90 }), { comp: 50, space: 18, delay: 0, drive: 0, chorus: 25, room: 'Plate', eq: E4(-6, 0, 2, 3) }],
  Dream: ['Far away', vo({ tune: 40, harmony: 25 }), { comp: 40, space: 95, delay: 55, drive: 0, chorus: 50, room: 'Hall', eq: E4(-10, -3, 0, 5) }],
  Radio: ['Lo-fi', vo({ tune: 20 }), { comp: 85, space: 0, delay: 0, drive: 55, chorus: 0, room: 'Room', eq: [{ f: 420, g: -18 }, { f: 900, g: 5 }, { f: 2200, g: 6 }, { f: 4200, g: -18 }] }],
  Deep: ['Low', vo({ tune: 60, shift: -12, size: .86 }), { comp: 55, space: 20, delay: 0, drive: 18, chorus: 0, room: 'Plate', eq: E4(4, 0, 2, 1) }],
  Helium: ['High', vo({ tune: 60, shift: 12, size: 1.3 }), { comp: 40, space: 12, delay: 0, drive: 0, chorus: 0, room: 'Room', eq: E4(-6, 0, 1, 2) }],
  Robot: ['One note', vo({ clean: 20, robot: true }), { comp: 70, space: 15, delay: 25, drive: 30, chorus: 40, room: 'Plate', eq: E4(-4, 2, 3, 3) }],
}
const keyed = () => ($('keyn').textContent = P.key === 'Any note' ? '' : P.key)
let vb = 0; async function voices(play = true) { const n = ++vb; let did = false; document.querySelector('#deck .styles')?.setAttribute('aria-busy', true); for (const t of P.tracks) if (t.voice) did = (await Vox.prep(P, t)) || did; if (n !== vb) return; document.querySelector('#deck .styles')?.removeAttribute('aria-busy'); if (play) replay(); return did }
function styled(t, k) { const [, v, f] = STY[k]; Object.assign(t, JSON.parse(JSON.stringify(f)), { voice: { ...v }, style: k, eqOn: true, compOn: true, spaceOn: true, delayOn: true, driveOn: true, chorusOn: true }); Eng.sync(P); commit(); all(); voices() }
function voiceEd(d, who, t) {
  d.innerHTML = who + `<select id="dev" aria-label="Microphone" title="Microphone" style="margin-top:auto">${U.devs?.length ? U.devs.map((q, i) => `<option value="${esc(q.deviceId)}"${q.deviceId === U.dev ? ' selected' : ''}>${esc(q.label || 'Input ' + (i + 1))}</option>`).join('') : '<option value="">Choose microphone</option>'}</select></div><div class="vst"><h2>Voice style</h2><div class="styles">${Object.keys(STY).map((k) => `<button data-y="${k}" aria-pressed="${t.style === k}"><b>${k}</b><span>${STY[k][0]}</span></button>`).join('')}</div></div>` + [['clean', 'Clean up'], ['tune', 'Tune'], ['harmony', 'Harmony'], ['delay', 'Echo'], ['space', 'Reverb']].map(([k, l]) => `<div class="fx"><h2>${l}</h2><div id="v-${k}"></div>${k === 'tune' ? `<select id="key" aria-label="Key" title="The key your voice snaps to">${KEYS.map((x) => `<option${x === P.key ? ' selected' : ''}>${x}</option>`).join('')}</select>` : ''}</div>`).join('')
  for (const [k, l] of [['clean', 'Clean up'], ['tune', 'Tune'], ['harmony', 'Harmony']]) { knob($('v-' + k), l, () => t.voice[k], (v) => (t.voice = { ...t.voice, [k]: v }), (v) => v + ' %'); const q = () => { clearTimeout(U.vt); U.vt = setTimeout(voices, 120) }; $('v-' + k).addEventListener('pointerup', q); $('v-' + k).addEventListener('keyup', q) }
  for (const [k, l] of [['delay', 'Echo'], ['space', 'Reverb']]) knob($('v-' + k), l, () => t[k], (v) => (t[k] = v), (v) => v + ' %')
  $('dev').onpointerdown = async (e) => { if (U.devs) return; e.preventDefault(); const st = await mic(); if (st) { st.getTracks().forEach((x) => x.stop()); U.mic = undefined; toast('Choose your microphone in the list.') } else { U.mic = undefined; toast('Microphone access is not available here.') } }
  $('dev').onchange = (e) => { U.dev = e.target.value }
  $('key').onchange = (e) => { P.key = e.target.value; Vox.setKey(P.key); keyed(); commit(); voices() }
  d.querySelector('.styles').onclick = (e) => { const b = e.target.closest('button'); if (b) { styled(t, b.dataset.y); document.querySelector(`[data-y="${b.dataset.y}"]`)?.focus() } }
}

/* transport */
const songEnd = () => Math.max(4, ...P.clips.map((c) => c.start + c.len))
function start() {
  Eng.init(); Eng.ctx.resume(); Eng.sync(P); Eng.halt()
  let end = U.loop ? U.loop[1] : Math.max(songEnd(), U.pos + 1)
  if (U.rec) end = 4000
  else if (U.loop && (U.pos >= U.loop[1] || U.pos < U.loop[0])) U.pos = U.loop[0]
  else if (!U.loop && U.pos >= songEnd() - .05) { U.pos = 0; end = songEnd() }
  const at = Eng.ctx.currentTime + .03; Eng.pass(P, U.pos, end, at); U.beat = Math.ceil(U.pos - .001); Eng.playing = true; $('hint').hidden = true; tbtn()
}
function stop() { if (U.count) { clearTimeout(U.count); U.count = 0; U.rec = null } if (U.rec) endRec(); Eng.playing = false; Eng.halt(); tbtn() }
const replay = () => { if (Eng.playing && !U.rec) start() }
function seek(b) { if (U.rec) return; U.pos = clamp(b, 0, total()); if (Eng.playing) start(); else place() }
function tbtn() { const p = Eng.playing || U.count; $('play').innerHTML = ic(p ? 'pause' : 'play'); $('play').setAttribute('aria-label', p ? 'Pause' : 'Play'); $('rec').setAttribute('aria-pressed', !!U.rec); $('loop').setAttribute('aria-pressed', !!U.loop); $('met').setAttribute('aria-pressed', U.met); rulerDraw() }
const toggle = () => (Eng.playing || U.count ? stop() : start())
async function mic() {
  if (U.mic !== undefined) return U.mic
  try { const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 }, ...(U.dev ? { deviceId: { ideal: U.dev } } : {}) } }); U.dev = st.getAudioTracks()[0].getSettings().deviceId; U.devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications'); deck(); return (U.mic = st) } catch { return (U.mic = null) }
}
async function record() {
  if (U.rec || U.count) return stop()
  const t = P.tracks.find((x) => x.arm); if (!t) return toast('Press R next to a track name first.')
  if (t.pat) return toast('This track plays a pattern. Press R on an audio track.')
  if (!Bufs.lead1) return
  stop(); Eng.init(); Eng.ctx.resume(); U.pos = Math.floor(U.pos / 4) * 4; place()
  const c = Eng.ctx, st = await mic(); if (U.rec || U.count) return
  U.rec = { track: t.id, start: U.pos }
  const n = c.currentTime + .05; for (let i = 0; i < 4; i++) Eng.click(n + i * SPB, !i)
  toast(st ? 'Count-in, then sing. Use headphones.' : 'No microphone here, so a demo voice is recorded instead.'); tbtn()
  U.count = setTimeout(() => {
    U.count = 0; const k = st ? 'rec' + nid++ : 'lead1', cp = { id: nid++, track: t.id, buf: k, name: 'New take', start: U.pos, len: .05, off: 0, live: true }; U.rec.clip = cp
    start()
    if (st) {
      const src = c.createMediaStreamSource(st), pr = c.createScriptProcessor(1024, 2, 1), mu = c.createGain(), R = (U.rec.cap = { chunks: [], e1: 0, e2: 0, n: 0, src, pr, at: Eng.passes[0].at }); mu.gain.value = 0
      Bufs[k] = { chans: [new Float32Array(1)], sr: c.sampleRate, peaks: [], perBeat: (c.sampleRate * SPB) / 1024, beats: 400 }
      pr.onaudioprocess = (e) => { const x = e.inputBuffer.getChannelData(0), y = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : x, d = x.slice(), d2 = y.slice(); for (let i = 0; i < d.length; i++) { R.e1 += d[i] * d[i]; R.e2 += d2[i] * d2[i] } R.t0 ??= e.playbackTime - 2048 / c.sampleRate; R.chunks.push([d, d2]); R.n += d.length; let p = 0; for (let i = 0; i < d.length; i++) p = Math.max(p, Math.abs(d[i]), Math.abs(d2[i])); Bufs[k].peaks.push(p) }
      src.connect(pr).connect(mu).connect(c.destination)
    }
    P.clips.push(cp); rows()
  }, 4 * SPB * 1000 + 50)
}
function endRec() {
  const c = U.rec.clip, R = U.rec.cap; U.rec = null; if (!c) return
  if (R) {
    R.pr.onaudioprocess = null; R.src.disconnect(); R.pr.disconnect(); U.mic.getTracks().forEach((x) => x.stop()); U.mic = undefined
    // Line the take up with what the singer heard, using the delay the browser reports.
    const sr = Eng.ctx.sampleRate, skip = Math.round((R.at + (Eng.ctx.outputLatency || 0) + (Eng.ctx.baseLatency || 0) - (R.t0 ?? 0)) * sr), d = new Float32Array(Math.max(1, Math.ceil(c.len * SPB * sr))); let o = -skip
    const side2 = R.e2 > R.e1 * 4 ? 1 : 0; for (const both of R.chunks) { const q = both[side2]; for (let i = 0; i < q.length; i++) if (o + i >= 0 && o + i < d.length) d[o + i] = q[i]; o += q.length }
    if (Math.max(R.e1, R.e2) / Math.max(1, R.n) < 1e-9) setTimeout(() => toast('Nothing was heard. Check the input and its gain.'), 60)
    addBuf(c.buf, [d], sr)
  }
  delete c.live; if (c.len < .5) P.clips = P.clips.filter((x) => x !== c)
  else { P.clips = P.clips.flatMap((o) => { if (o === c || o.track !== c.track || o.start >= c.start + c.len || o.start + o.len <= c.start) return [o]; const r = []; if (o.start < c.start) r.push({ ...o, len: c.start - o.start }); const e = c.start + c.len; if (o.start + o.len > e + .1) r.push({ ...o, id: nid++, start: e, len: o.start + o.len - e, off: o.off + e - o.start }); return r }); U.clip = c.id }
  commit(); all(); voices(false); if (c.len >= .5) toast(track(c.track).voice ? 'Take saved. Now try a voice style.' : 'Take saved.')
}
function setLoop(a) { U.loop = a; tbtn(); replay() }
const toggleLoop = () => setLoop(U.loop ? null : (SEC.find((s) => U.pos >= s[1] && U.pos < s[2]) || ['', Math.floor(U.pos / 4) * 4, Math.floor(U.pos / 4) * 4 + 16]).slice(1))

/* arrange */
const WH = 30
const hw = () => parseFloat(getComputedStyle($('inner')).getPropertyValue('--hw'))
const fit = () => Math.max(.4, ($('arrange').clientWidth - hw()) / (SEC.length && total() <= 144 ? 132 : total()))
function wave(cv, w, h, c, ink, from = c.off, len = c.len) {
  const r = Math.min(devicePixelRatio || 1, 2); w = Math.min(w, 6000); if (w < 2 || h < 4) return
  cv.width = w * r; cv.height = h * r; cv.style.width = w + 'px'; cv.style.height = h + 'px'
  const g = cv.getContext('2d'); g.scale(r, r); g.fillStyle = ink; g.beginPath()
  const pt = c.buf.startsWith('pat') && P.tracks.find((t) => 'pat' + t.id === c.buf)
  if (pt) { const bt = pt.kind === 'beat', L = bt ? 4 : 16, y = (v, n) => h - (v + 1) * (h / n)
    for (let k = Math.floor(from / L); k * L < from + len; k++) { const put = (b, l, yy, hh, a) => { const x0 = Math.max(0, ((k * L + b - from) / len) * w), x1 = Math.min(w, ((k * L + b + l - from) / len) * w); if (x1 > x0) { g.globalAlpha = a; g.fillRect(x0, yy, Math.max(1, x1 - x0 - .6), hh) } }
      if (bt) pt.pat.rows.forEach((r, i) => [...r].forEach((v, s) => +v && put(s / 4, .2, y(i, 6), h / 6 - 1.5, v === '2' ? 1 : .55))); else pt.pat.notes.forEach((n) => put(n.s / 2, n.l / 2, y(n.p, 15), 2.6, 1)) } return }
  const top = [], n = Math.floor(w)
  for (let x = 0; x <= n; x++) {
    const b0 = from + (x / w) * len, b1 = b0 + len / w, k = c.comp ? 'lead' + ((c.comp[Math.floor(b0 / 4)] ?? 0) + 1) : c.buf, B = Bufs[k]
    let p = 0; if (B) { const i0 = Math.floor(b0 * B.perBeat), i1 = Math.max(i0 + 1, Math.floor(b1 * B.perBeat)); for (let i = i0; i < i1; i++) if (B.peaks[i] > p) p = B.peaks[i] }
    top.push(Math.max(.6, Math.min(1, p) ** .8 * h * .49))
  }
  const m = h / 2; g.moveTo(0, m); top.forEach((v, x) => g.lineTo(x, m - v)); for (let x = n; x >= 0; x--) g.lineTo(x, m + top[x]); g.fill()
}
function rows() {
  const W = total() * U.ppb; $('inner').style.width = `calc(var(--hw) + ${W}px)`; $('rlane').style.width = W + 'px'
  const f = document.activeElement?.dataset?.k
  $('rows').innerHTML = P.tracks.map((t) => `<div class="row${t.id === U.sel ? ' sel' : ''}" data-t="${t.id}" style="--c:${color(t)}"><div class="head"><button class="gl" data-a="sel" aria-label="Select ${esc(t.name)}">${ic(t.icon)}</button><button class="nm" data-a="sel" title="Double-click to rename">${esc(t.name)}</button><div class="ms">${msr(t)}</div>${fader(t)}</div><div class="lane" style="width:${W}px;--bw:${U.ppb * 4}px"></div></div>` + (U.takes && t.icon === 'voice' ? [0, 1, 2].map((k) => `<div class="row take" data-take="${k}" data-t="${t.id}" style="--c:${color(t)}"><div class="head"><span>Take ${k + 1}</span><button class="tx" data-a="alltake">Use all</button></div><div class="lane" style="width:${W}px;--bw:${U.ppb * 4}px"></div></div>`).join('') : '')).join('')
  for (const r of $('rows').querySelectorAll('.row:not(.take)')) {
    const t = track(+r.dataset.t), lane = r.lastElementChild
    for (const c of P.clips.filter((c) => c.track === t.id)) lane.append(clipEl(c, t))
    bindFader(r.querySelector('.fad'), t)
  }
  for (const r of $('rows').querySelectorAll('.take')) {
    const k = +r.dataset.take, t = track(+r.dataset.t)
    for (const c of P.clips.filter((c) => c.comp && c.track === t.id)) c.comp.forEach((s, i) => {
      const a = Math.max(i * 4, c.off), b = Math.min(i * 4 + 4, c.off + c.len); if (b <= a) return
      const e = document.createElement('button'); e.className = s === k ? 'on' : ''; e.style.cssText = `left:${(c.start + a - c.off) * U.ppb + .5}px;width:${(b - a) * U.ppb - 1}px`; e.setAttribute('aria-label', `Use take ${k + 1} for bar ${Math.floor((c.start + a - c.off) / 4) + 1}`); e.setAttribute('aria-pressed', s === k)
      const cv = document.createElement('canvas'); wave(cv, (b - a) * U.ppb - 1, 32, { buf: 'lead' + (k + 1) }, s === k ? css('--ink') : css('--quiet'), a, b - a); e.append(cv)
      e.onclick = () => { c.comp[i] = k; commit(); rows(); replay() }; r.lastElementChild.append(e)
    })
  }
  btns(); rulerDraw(); place(); if (f) { U.quiet = true; document.querySelector(`[data-k="${f.startsWith('clip') ? 'clip' + U.clip : f}"]`)?.focus({ preventScroll: true }); U.quiet = false }
}
const msr = (t) => [['mu', 'mute', 'M', 'Mute'], ['so', 'solo', 'S', 'Solo'], ['ar', 'arm', 'R', 'Record']].map(([c, k, l, n]) => `<button class="${c}" data-a="${k}" data-k="${k}${t.id}" aria-pressed="${t[k]}" aria-label="${n} ${esc(t.name)}" title="${n}">${l}</button>`).join('')
const v2x = (db) => ((db + 48) / 54) ** 1.6, x2v = (x) => x ** (1 / 1.6) * 54 - 48
const dbs = (v) => (v <= -47.5 ? '−∞' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1))
const fader = (t) => `<div class="fad" role="slider" tabindex="0" data-k="fad${t.id}" aria-label="${esc(t.name)} volume" aria-valuemin="-48" aria-valuemax="6"><i></i><b></b></div>`
function drag(el, move, done, down) { el.onpointerdown = (e) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); el.focus({ preventScroll: true }); el.setPointerCapture(e.pointerId); const s = { x: e.clientX, y: e.clientY, r: el.getBoundingClientRect(), e }; if (down) down(s); move(e, s); el.onpointermove = (q) => move(q, s); el.onpointerup = el.onpointercancel = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; done?.() } } }
const keys = (el, step) => { el.onkeydown = (e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); step(d * (e.shiftKey ? 5 : 1)); commit() } }
function bindFader(el, t) {
  const set = (v) => { t.vol = clamp(Math.round(v * 2) / 2, -48, 6); if (Math.abs(t.vol) < .6) t.vol = 0; show(); Eng.sync(P); el.title = dbs(t.vol) + ' dB' }
  const show = () => { el.querySelector('b').style.left = v2x(t.vol) * 100 + '%'; el.setAttribute('aria-valuenow', t.vol); el.setAttribute('aria-valuetext', dbs(t.vol) + ' dB') }
  show(); drag(el, (e, s) => set(x2v(clamp((e.clientX - s.r.left) / s.r.width, 0, 1))), commit); keys(el, (d) => set(t.vol + d)); el.ondblclick = () => { set(0); commit() }
}
function clipEl(c, t) {
  const e = document.createElement('div'), w = Math.max(3, c.len * U.ppb - 1); e.className = 'clip' + (c.id === U.clip ? ' on' : '') + (c.live ? ' live' : ''); e.tabIndex = 0; e.setAttribute('role', 'button'); e.setAttribute('aria-label', `${c.name}, ${t.name}, bar ${Math.floor(c.start / 4) + 1}`); e.dataset.c = c.id; e.dataset.k = 'clip' + c.id
  e.style.left = c.start * U.ppb + 'px'; e.style.width = w + 'px'
  e.innerHTML = `<canvas></canvas><span>${esc(c.name)}</span><u class="l"></u><u class="r"></u>`
  wave(e.firstChild, w, WH, c, c.id === U.clip ? '#17151ccc' : color(t))
  e.onfocus = () => { if (!U.quiet && U.clip !== c.id && !e.dataset.down) { U.clip = c.id; pick(t.id) } }
  e.onpointerdown = (ev) => {
    if (ev.button || c.live) return; ev.preventDefault(); e.dataset.down = 1
    const edge = ev.target.className, x0 = ev.clientX, o = { ...c }, lim = c.comp ? 32 : Bufs[c.buf]?.beats ?? 32; let moved = false, cur = e
    const mv = (q) => {
      let d = (q.clientX - x0) / U.ppb; if (!moved && Math.abs(q.clientX - x0) < 4 && Math.abs(q.clientY - ev.clientY) < 12) return; moved = true
      const g = U.ppb > 14 ? 1 : 4, sn = q.altKey ? (v) => v : (v) => Math.round(v / g) * g
      if (edge === 'l') { const s = clamp(sn(o.start + d), Math.max(0, o.start - o.off), o.start + o.len - 1); c.start = s; c.off = o.off + s - o.start; c.len = o.len + o.start - s }
      else if (edge === 'r') c.len = clamp(sn(o.start + o.len + d) - o.start, 1, lim - o.off)
      else { c.start = Math.max(0, sn(o.start + d)); const r = document.elementsFromPoint(q.clientX, q.clientY).find((n) => n.classList?.contains('lane') && !n.parentNode.classList.contains('take')); if (r && !c.comp) c.track = +r.parentNode.dataset.t }
      const T = track(c.track), lane = document.querySelector(`.row[data-t="${c.track}"]:not(.take) .lane`), n = clipEl(c, T); n.style.zIndex = 2; n.classList.add('on'); cur.remove(); lane.append(n); cur = n
    }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); U.clip = c.id; U.sel = c.track; if (moved) { commit(); replay() } all(); document.querySelector(`[data-c="${c.id}"]`)?.focus({ preventScroll: true }) }
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up)
  }
  e.onkeydown = (ev) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (!d) return; ev.preventDefault(); ev.stopPropagation(); c.start = Math.max(0, c.start + d * (ev.shiftKey ? 4 : 1)); commit(); rows(); replay() }
  return e
}
function pick(i) { if (U.sel !== i) U.edit = true; U.sel = i; all() }
$('rows').onclick = (e) => {
  const b = e.target.closest('[data-a]'), r = e.target.closest('.row'); if (!r) return; const t = track(+r.dataset.t); if (!t) return
  if (!b) { if (e.target.classList.contains('lane') && !r.dataset.take) { U.clip = null; pick(t.id); seek(Math.round(((e.clientX - e.target.getBoundingClientRect().left) / U.ppb) * 4) / 4) } return }
  act(b.dataset.a, t, +r.dataset.take)
}
function act(a, t, k) {
  if (a === 'sel') { U.clip = null; return pick(t.id) }
  if (a === 'alltake') { P.clips.filter((c) => c.comp && c.track === t.id).forEach((c) => c.comp.fill(k)); commit(); rows(); return replay() }
  if (a === 'arm') P.tracks.forEach((x) => (x.arm = x === t ? !x.arm : false)); else t[a] = !t[a]
  Eng.sync(P); commit(); all()
}
$('rows').ondblclick = (e) => { const n = e.target.closest('.nm'); if (!n) return; const t = track(+n.closest('.row').dataset.t), i = document.createElement('input'); i.className = 'nm'; i.value = t.name; i.setAttribute('aria-label', 'Track name'); n.replaceWith(i); i.select(); let ok = true; const fin = () => { if (!ok) return; ok = false; t.name = i.value.trim() || t.name; commit(); all() }; i.onblur = fin; i.onkeydown = (q) => { q.stopPropagation(); if (q.key === 'Enter') fin(); if (q.key === 'Escape') { i.value = t.name; fin() } } }
function rulerDraw() {
  const W = Math.min(total() * U.ppb, 16000), r = W > 7000 ? 1 : Math.min(devicePixelRatio || 1, 2), cv = $('ruler'), g = cv.getContext('2d'); cv.width = W * r; cv.height = 24 * r; cv.style.width = W + 'px'; cv.style.height = '24px'; g.scale(r, r); g.font = '500 13px Inter,system-ui'; g.fillStyle = css('--quiet')
  const st = [1, 2, 4, 8, 16, 32, 64].find((s) => s * 4 * U.ppb > 38) || 128
  for (let b = 0; b * 4 < total(); b++) { const x = b * 4 * U.ppb; if (b % st === 0) g.fillText(b + 1, x + 5, 15); g.fillRect(x, b % st ? 19 : 8, 1, b % st ? 5 : 16) }
  $('sections').innerHTML = SEC.map(([n, a, b], i) => `<button data-i="${i}" class="${U.loop && U.loop[0] === a && U.loop[1] === b ? 'on' : ''}" title="Click to go there, double-click to loop" style="left:${a * U.ppb + 1}px;width:${(b - a) * U.ppb - 3}px">${n}</button>`).join('')
  const l = $('loopbar'); l.hidden = !U.loop; if (U.loop) { l.style.left = U.loop[0] * U.ppb + 'px'; l.style.width = (U.loop[1] - U.loop[0]) * U.ppb + 'px' }
}
$('rlane').onpointerdown = (e) => {
  if (e.target.closest('button') || e.button) return; const L = $('rlane').getBoundingClientRect(), at = (x) => clamp((x - L.left) / U.ppb, 0, total()), a = at(e.clientX); let dr = false; $('rlane').setPointerCapture(e.pointerId)
  $('rlane').onpointermove = (q) => { if (!dr && Math.abs(q.clientX - e.clientX) < 5) return; dr = true; const b = at(q.clientX), lo = Math.floor(Math.min(a, b) / 4) * 4, hi = Math.ceil(Math.max(a, b) / 4) * 4; U.loop = [lo, Math.max(lo + 4, hi)]; rulerDraw() }
  $('rlane').onpointerup = $('rlane').onpointercancel = () => { $('rlane').onpointermove = $('rlane').onpointerup = null; if (dr) { tbtn(); replay() } else seek(a) }
}
let sc; $('sections').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const s = SEC[b.dataset.i]; if (sc && sc.i === b.dataset.i && Date.now() - sc.t < 400) { sc = null; setLoop([s[1], s[2]]); return } sc = { i: b.dataset.i, t: Date.now() }; seek(s[1]) }
function setZoom(p, keep) { const f = fit(), a = $('arrange'), mid = keep ?? (a.scrollLeft + a.clientWidth / 2 - hw()) / U.ppb, off = mid * U.ppb - a.scrollLeft; U.ppb = f * (Math.max(60, f * 2) / f) ** (p / 100); $('zoom').value = p; rows(); a.scrollLeft = mid * U.ppb - off }
$('zoom').oninput = (e) => setZoom(+e.target.value)
$('arrange').addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const L = $('rlane').getBoundingClientRect(); setZoom(clamp(+$('zoom').value - e.deltaY * .3, 0, 100), (e.clientX - L.left) / U.ppb) }, { passive: false })

/* clip commands */
const curClip = () => P.clips.find((c) => c.id === U.clip)
function split() { const p = Math.round(U.pos * 4) / 4, c = curClip() ?? P.clips.find((c) => c.track === U.sel && p > c.start && p < c.start + c.len); if (!c || p <= c.start + .1 || p >= c.start + c.len - .1) return toast('Move the playhead over a clip to split it.'); const n = { ...c, comp: c.comp && [...c.comp], id: nid++, start: p, len: c.start + c.len - p, off: c.off + p - c.start }; c.len = p - c.start; P.clips.push(n); U.clip = n.id; commit(); all(); replay() }
function dup() { const c = curClip(); if (!c) return toast('Select a clip first.'); const n = { ...c, comp: c.comp && [...c.comp], id: nid++, start: c.start + c.len }; P.clips.push(n); U.clip = n.id; commit(); all(); replay() }
function del() { const c = curClip(); if (c) { P.clips = P.clips.filter((x) => x !== c); U.clip = null } else return toast('Select a clip first.'); commit(); all(); replay() }
function delTrack() { if (P.tracks.length < 2) return; const i = P.tracks.findIndex((t) => t.id === U.sel); P.tracks.splice(i, 1); P.clips = P.clips.filter((c) => track(c.track)); U.clip = null; U.sel = P.tracks[Math.max(0, i - 1)].id; Eng.sync(P); commit(); all(); replay(); toast('Track deleted. Undo brings it back.') }
function newTrack(kind, name, icon, x = {}, buf, len = 32) {
  const t = mk(name, icon, P.tracks.length, -8, 0, { kind, ...x }); if (kind === 'audio' && !buf) { P.tracks.forEach((q) => (q.arm = false)); t.arm = true }
  P.tracks.push(t); U.sel = t.id; U.clip = null; U.edit = true; if (buf || t.pat) P.clips.push({ id: nid++, track: t.id, buf: buf || 'pat' + t.id, name, start: Math.floor(U.pos / 4) * 4, len, off: 0 })
  pats(); Eng.sync(P); commit(); all(); replay(); $('arrange').scrollTop = 1e5
}
function addTrack() {
  const o = [['voice', 'Voice', 'Record with your microphone', () => newTrack('audio', 'Voice', 'voice', { voice: vo({ clean: 20, tune: 60 }), style: 'Studio', space: 28, comp: 50, delay: 14, eq: E4(-8, -2.5, 3.5, 4) })], ['beat', 'Beat machine', 'Tap a rhythm on a grid', () => newTrack('beat', 'Beat', 'beat', { pat: { swing: 0, rows: ['2000000020000000', '0000200000002000', '0'.repeat(16), '2010201020102010', '0'.repeat(16), '0'.repeat(16)] } })], ['synth', 'Instrument', 'Draw a melody, always in key', () => newTrack('synth', 'Melody', 'synth', { space: 25, pat: { snd: 'Soft keys', notes: [0, 4, 8, 12, 16, 20, 24, 28].map((s, i) => ({ s, l: 3, p: [7, 9, 5, 9, 9, 7, 8, 6][i] })) } })], ['sounds', 'Loop', 'Pick one from the sound library', () => side('sounds', true)], ['audio', 'Audio files', 'Import stems or any song', () => $('file').click()]]
  dlg.innerHTML = '<h2>Add a track</h2><div class="pickl">' + o.map((q, i) => `<button data-i="${i}"><span class="gl" style="--c:${COL[root.dataset.theme][i]}">${ic(q[0])}</span><span><b>${q[1]}</b><span class="quiet">${q[2]}</span></span></button>`).join('') + '</div>'
  dlg.querySelector('.pickl').onclick = (e) => { const b = e.target.closest('button'); if (b) { dlg.close(); o[b.dataset.i][3]() } }; dlg.showModal()
}
const LOOPS = [['drumsA', 'Full kit', 'drums', 'Drums'], ['drumsB', 'Half-time kit', 'drums', 'Drums'], ['shaker', 'Shaker', 'audio', 'Drums'], ['bass', 'Finger bass', 'bass', 'Bass'], ['sub', 'Deep sub', 'bass', 'Bass'], ['guitar', 'Picked guitar', 'guitar', 'Melody'], ['stabs', 'Offbeat stabs', 'keys', 'Melody'], ['keys', 'Warm pads', 'keys', 'Atmosphere'], ['strings', 'Slow strings', 'audio', 'Atmosphere'], ['backing', 'Choir oohs', 'voices', 'Voices']]
let prev; const hush = () => { try { prev?.n.stop() } catch {} prev = null; document.querySelectorAll('#loops [data-p]').forEach((b) => { b.innerHTML = ic('play') }) }
function loops() { $('loops').innerHTML = LOOPS.map(([k, n, i, c], x) => `<div class="lp" style="--c:${COL[root.dataset.theme][x % 6]}"><button class="gl" data-p="${k}" aria-label="Listen to ${n}">${ic('play')}</button><span><b>${n}</b><span class="quiet">${c}</span></span><button class="tx small" data-l="${x}" aria-label="Add ${n}">Add</button></div>`).join('') }
$('loops').onclick = (e) => { const p = e.target.closest('[data-p]'), l = e.target.closest('[data-l]'); if (p) { const same = prev?.k === p.dataset.p; hush(); if (same || !Bufs[p.dataset.p]) return; Eng.init(); Eng.ctx.resume(); const n = Eng.shot(Bufs[p.dataset.p].chans[0].subarray(0, Math.round(16 * SPB * SR))); prev = { k: p.dataset.p, n }; p.innerHTML = ic('pause'); n.onended = () => { if (prev?.n === n) hush() } } else if (l) { hush(); const [k, n, i] = LOOPS[l.dataset.l]; newTrack('audio', n, i, {}, k) } }
function side(w, open) { for (const k of ['sounds', 'lyrics']) { const q = $(k === 'sounds' ? 'library' : 'lyrics'), v = k === w ? open ?? q.hidden : false; q.hidden = !v; $(k === 'sounds' ? 'sounds' : 'lyr').setAttribute('aria-pressed', v) } hush() }
async function stems(files) {
  const fs = [...files].filter((f) => f.type.startsWith('audio') || /\.(wav|mp3|flac|ogg|m4a|aac)$/i.test(f.name)); if (!fs.length) return toast('No audio file found.')
  const own = P.clips.some((c) => /^(file|rec)/.test(c.buf)), fresh = own ? false : await new Promise((r) => {
    dlg.innerHTML = `<h2>${fs.length > 1 ? fs.length + ' files' : esc(fs[0].name)}</h2><div class="pickl"><button data-n="1"><span class="gl" style="--c:${COL[root.dataset.theme][5]}">${ic('voice')}</span><span><b>Sing over it</b><span class="quiet">New project, with a voice track ready to record</span></span></button><button data-n="0"><span class="gl" style="--c:${COL[root.dataset.theme][0]}">${ic('audio')}</span><span><b>Add to this project</b><span class="quiet">Next to the tracks already here</span></span></button></div>`
    dlg.querySelector('.pickl').onclick = (e) => { const b = e.target.closest('button'); if (b) { r(b.dataset.n === '1'); dlg.close() } }; dlg.addEventListener('close', () => r(null), { once: true }); dlg.showModal()
  }); if (fresh === null) return
  stop()
  toast(`Importing ${fs.length} ${fs.length > 1 ? 'files' : 'file'}…`); const c = new OfflineAudioContext(1, 1, 44100); let bad = 0, ok = 0
  for (const f of fs) { try { const b = await c.decodeAudioData(await f.arrayBuffer()), k = 'file' + nid++; addBuf(k, Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i)), b.sampleRate); const n = f.name.replace(/\.\w+$/, ''), l = n.toLowerCase(), icn = /drum|beat|perc|kick/.test(l) ? 'drums' : /bass/.test(l) ? 'bass' : /guit/.test(l) ? 'guitar' : /key|piano|synth/.test(l) ? 'keys' : /back|choir/.test(l) ? 'voices' : /vo[cx]|voice|lead/.test(l) ? 'voice' : 'audio'; const t = mk(n, icn, P.tracks.length, -6, 0, icn[0] === 'v' ? { voice: vo(), style: 'Natural' } : {}); P.tracks.push(t); P.clips.push({ id: nid++, track: t.id, buf: k, name: n, start: 0, len: Bufs[k].beats, off: 0 }); U.sel = t.id; ok++ } catch { bad++ } }
  if (fresh && ok) {
    const nw = P.tracks.slice(-ok), v = mk('Voice', 'voice', 5, -3, 0, { arm: true, voice: vo({ clean: 20, tune: 0 }), style: 'Studio', space: 28, comp: 50, delay: 14, eq: E4(-8, -2.5, 3.5, 4) })
    P.tracks = [v, ...nw]; P.clips = P.clips.filter((c) => nw.some((t) => t.id === c.track)); SEC.length = 0; LYR.length = 0; lyrics(); P.key = 'Any note'; Vox.setKey(P.key); keyed(); U.sel = v.id; U.clip = null; U.loop = null; U.takes = false; U.edit = true; U.pos = 0; U.ppb = fit(); $('zoom').value = 0; $('pname').value = nw[0].name; $('saved').textContent = 'New project'; $('arrange').scrollTo(0, 0)
  }
  Eng.sync(P); commit(); if (fresh) { hist = []; $('hint').hidden = true } all(); tbtn(); replay(); voices(); if (fresh && ok) return toast('Ready. Press the orange button and sing.')
  toast(bad ? `${ok} imported, ${bad} could not be read.` : `${ok} ${ok > 1 ? 'tracks' : 'track'} added, aligned to bar 1.`)
}

/* deck */
const PRE = { Flat: [[110, 0], [450, 0], [2600, 0], [9000, 0]], 'Vocal clarity': [[120, -8], [420, -2.5], [3200, 3.5], [10500, 4]], Warm: [[140, 3.5], [500, 1], [3000, -2], [8000, -3.5]], Bright: [[110, -3], [450, -1.5], [3600, 2.5], [9500, 6]], Telephone: [[420, -18], [900, 5], [2200, 6], [4200, -18]] }
const F0 = 30, F1 = 18000, fx = (f) => Math.log(f / F0) / Math.log(F1 / F0), xf = (x) => F0 * (F1 / F0) ** x
const hzs = (f) => (f >= 1000 ? (f / 1000).toFixed(1) + ' kHz' : Math.round(f) + ' Hz')
// Biquad response from the Web Audio specification, so curves show before audio starts.
function resp(t, f) { let s = 0; if (!t.eqOn) return 0; t.eq.forEach((b, i) => { const fs = 48000, A = 10 ** (b.g / 40), w = (2 * Math.PI * b.f) / fs, c = Math.cos(w), sn = Math.sin(w), W = (2 * Math.PI * f) / fs; let B, D; if (i === 1 || i === 2) { const a = sn / 2; B = [1 + a * A, -2 * c, 1 - a * A]; D = [1 + a / A, -2 * c, 1 - a / A] } else { const a = (sn / 2) * Math.SQRT2, q = 2 * Math.sqrt(A) * a, g = i ? -1 : 1; B = [A * (A + 1 - g * (A - 1) * c + q), g * 2 * A * (A - 1 - g * (A + 1) * c), A * (A + 1 - g * (A - 1) * c - q)]; D = [A + 1 + g * (A - 1) * c + q, -g * 2 * (A - 1 + g * (A + 1) * c), A + 1 + g * (A - 1) * c - q] } const m = (k) => { const re = k[0] + k[1] * Math.cos(W) + k[2] * Math.cos(2 * W), im = k[1] * Math.sin(W) + k[2] * Math.sin(2 * W); return re * re + im * im }; s += 10 * Math.log10(m(B) / m(D)) }); return s }
function curve(cv, t, full) {
  const w = cv.clientWidth, h = cv.clientHeight, r = Math.min(devicePixelRatio || 1, 2); if (!w) return; if (cv.width !== Math.round(w * r)) cv.width = Math.round(w * r); if (cv.height !== Math.round(h * r)) cv.height = Math.round(h * r)
  const g = cv.getContext('2d'), y = (d) => h / 2 - (d / 20) * (h / 2 - 6); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h)
  if (full) {
    g.fillStyle = css('--line'); for (const f of [100, 1000, 10000]) g.fillRect(fx(f) * w, 0, 1, h); g.fillRect(0, h / 2, w, 1)
    g.fillStyle = css('--quiet'); g.font = '13px Inter,system-ui'; for (const [f, l] of [[100, '100'], [1000, '1k'], [10000, '10k']]) g.fillText(l, fx(f) * w + 5, h - 7)
    const o = Eng.ch[t.id]; if (o && Eng.playing) { const n = o.an.frequencyBinCount, d = new Uint8Array(n); o.an.getByteFrequencyData(d); g.fillStyle = color(t) + '30'; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 3) g.lineTo(x, h - (d[Math.min(n - 1, Math.round((xf(x / w) / (Eng.ctx.sampleRate / 2)) * n))] / 255) * h * .85); g.lineTo(w, h); g.fill() }
  }
  g.strokeStyle = t.eqOn ? color(t) : css('--quiet'); g.lineWidth = full ? 2.2 : 1.6; g.beginPath(); for (let x = 0; x <= w; x += 2) g.lineTo(x, y(resp(t, xf(x / w)))); g.stroke()
}
function knob(el, label, get, set, fmt) {
  el.className = 'knob'; el.tabIndex = 0; el.setAttribute('role', 'slider'); el.setAttribute('aria-label', label); el.setAttribute('aria-valuemin', 0); el.setAttribute('aria-valuemax', 100)
  const arc = (a, b) => { const p = (q) => { const z = (135 + 270 * q) * Math.PI / 180; return `${42 + 33 * Math.cos(z)} ${42 + 33 * Math.sin(z)}` }; return `M${p(a)}A33 33 0 ${b - a > .667 ? 1 : 0} 1 ${p(b)}` }
  el.innerHTML = `<svg viewBox="0 0 84 84" aria-hidden="true"><path d="${arc(0, 1)}" fill="none" stroke="var(--raise)" stroke-width="6" stroke-linecap="round"/><path class="v" fill="none" stroke="var(--c)" stroke-width="6" stroke-linecap="round"/><circle cx="42" cy="42" r="23" fill="var(--raise)"/><path class="n" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/></svg><output></output>`
  const show = () => { const v = get(), z = (135 + 2.7 * v) * Math.PI / 180; el.querySelector('.v').setAttribute('d', v ? arc(0, v / 100) : ''); el.querySelector('.n').setAttribute('d', `M${42 + 11 * Math.cos(z)} ${42 + 11 * Math.sin(z)}L${42 + 18 * Math.cos(z)} ${42 + 18 * Math.sin(z)}`); el.querySelector('output').textContent = fmt(v); el.setAttribute('aria-valuenow', v) }
  const to = (v) => { set(clamp(Math.round(v), 0, 100)); show(); Eng.sync(P) }; let v0
  drag(el, (e, s) => to(v0 + (s.y - e.clientY + e.clientX - s.x) * .6), commit, () => (v0 = get())); keys(el, (d) => to(get() + d * 2)); show()
}
function panner(el, t) {
  el.innerHTML = `<div class="fad" role="slider" tabindex="0" aria-label="${esc(t.name)} pan" aria-valuemin="-100" aria-valuemax="100"><i></i><b></b></div>`; const f = el.firstChild
  const show = () => { f.querySelector('b').style.left = (t.pan + 1) * 50 + '%'; f.setAttribute('aria-valuenow', Math.round(t.pan * 100)); f.title = pan(t.pan) }
  const to = (v) => { t.pan = Math.abs(v) < .06 ? 0 : clamp(v, -1, 1); show(); Eng.sync(P); el.parentNode.querySelector('.pv') && (el.parentNode.querySelector('.pv').textContent = pan(t.pan)) }
  show(); drag(f, (e, s) => to(((e.clientX - s.r.left) / s.r.width) * 2 - 1), commit); keys(f, (d) => to(t.pan + d * .07)); f.ondblclick = () => { to(0); commit() }
}
const pan = (p) => (p ? (p < 0 ? 'Left ' : 'Right ') + Math.round(Math.abs(p) * 100) : 'Center')
function deck() {
  const t = track(U.sel), d = $('deck'); if (!t) return; d.style.setProperty('--c', color(t)); const c = curClip()
  const sw = (k, l) => `<button class="sw" role="switch" data-sw="${k}" aria-checked="${t[k]}" aria-label="${l}"></button>`
  const ed = (t.pat || t.voice) && U.edit
  const who = `<div class="who"><h2 style="justify-content:flex-start;gap:10px"><span class="gl" style="height:26px;width:26px">${ic(t.icon)}</span>${esc(t.name)}</h2>${t.pat || t.voice ? `<div class="seg mini"><button data-d="ed" aria-pressed="${ed}">${t.voice ? 'Voice' : t.kind === 'beat' ? 'Beat' : 'Notes'}</button><button data-d="fx" aria-pressed="${!ed}">Effects</button></div>` : c ? `<span class="quiet">${esc(c.name)}, ${(c.len / 4).toFixed(c.len % 4 ? 1 : 0)} bars</span>` : '<span class="quiet">No clip selected</span>'}<div style="display:flex;gap:6px">${c ? '<button class="tx small" data-d="dup">Duplicate</button><button class="tx small" data-d="del">Delete</button>' : '<button class="tx small" data-d="delt">Delete track</button>'}</div>${!t.pat && P.clips.some((x) => x.comp && x.track === t.id) ? `<button class="tx small" data-d="takes" style="align-self:flex-start" aria-pressed="${U.takes}">${U.takes ? 'Hide takes' : 'Show 3 takes'}</button>` : ''}`
  if (ed && t.voice) return voiceEd(d, who, t)
  if (ed) { d.innerHTML = who + '</div><div class="edit"></div>'; return t.kind === 'beat' ? beatEd(d.querySelector('.edit'), t) : noteEd(d.querySelector('.edit'), t) }
  const fxs = [['comp', 'Compressor'], ['space', 'Reverb'], ['delay', 'Delay'], ['drive', 'Drive'], ['chorus', 'Chorus']].slice(0, U.more ? 5 : 2), opt = (id, l, a, v) => `<select id="${id}" aria-label="${l}">${a.map((k) => `<option${k === v ? ' selected' : ''}>${k}</option>`).join('')}</select>`
  d.innerHTML = who + `<select id="pre" aria-label="Tone preset" style="margin-top:auto"><option>Tone preset</option>${Object.keys(PRE).map((k) => `<option>${k}</option>`).join('')}</select></div>
  <div class="eqc"><h2>EQ${sw('eqOn', 'EQ')}</h2><div class="eq"><canvas></canvas>${t.eq.map((_, i) => `<button aria-label="EQ band ${i + 1}"></button>`).join('')}</div></div>
  ${fxs.map(([k, l]) => `<div class="fx"><h2>${l}${sw(k + 'On', l)}</h2><div id="k-${k}"></div>${k === 'comp' ? '<div class="gr" title="Gain reduction"><i></i></div>' : k === 'delay' ? opt('dtime', 'Delay time', ['1/8', '1/8 dotted', '1/4'], t.dtime) : k === 'space' ? opt('room', 'Reverb space', ['Room', 'Plate', 'Hall'], t.room) : ''}</div>`).join('')}
  <button class="more" data-d="more" aria-expanded="${!!U.more}">${U.more ? 'Fewer effects' : 'More effects'}</button>
  <div class="out"><h2>Output</h2><span class="quiet">Volume</span>${fader(t).replace(/data-k="\w+"/, '')}<span class="quiet">Pan</span><div id="dp"></div><span class="quiet pv">${pan(t.pan)}</span></div>`
  for (const [k, l] of fxs) knob($('k-' + k), l, () => t[k], (v) => (t[k] = v), (v) => v + ' %')
  if ($('dtime')) $('dtime').onchange = (e) => { t.dtime = e.target.value; Eng.sync(P); commit() }
  bindFader(d.querySelector('.out .fad'), t); panner($('dp'), t)
  $('pre').onchange = (e) => { const p = PRE[e.target.value]; if (!p) return; t.eq = p.map(([f, g]) => ({ f, g })); t.eqOn = true; Eng.sync(P); commit(); all() }
  $('room').onchange = (e) => { t.room = e.target.value; Eng.sync(P); commit() }
  const pts = [...d.querySelectorAll('.eq button')], put = () => { pts.forEach((b, i) => { b.style.left = fx(t.eq[i].f) * 100 + '%'; b.style.top = `calc(50% - (50% - 6px)*${t.eq[i].g / 20})`; b.title = `${hzs(t.eq[i].f)}, ${dbs(t.eq[i].g)} dB` }); curve(d.querySelector('canvas'), t, true) }
  pts.forEach((b, i) => { const to = (f, g) => { t.eq[i] = { f: clamp(f, 40, 16000), g: clamp(Math.round(g * 2) / 2, -18, 18) }; Eng.sync(P); put() }; let bx; drag(b, (e, s) => { if (e.type === 'pointerdown') return; to(xf(clamp((e.clientX - bx.left) / bx.width, 0, 1)), ((bx.top + bx.height / 2 - e.clientY) / (bx.height / 2 - 6)) * 20) }, commit, () => (bx = b.parentNode.getBoundingClientRect())); b.onkeydown = (e) => { const k = { ArrowUp: [1, 1], ArrowDown: [1, -1], ArrowLeft: [.94, 0], ArrowRight: [1.06, 0] }[e.key]; if (!k) return; e.preventDefault(); e.stopPropagation(); to(t.eq[i].f * k[0], t.eq[i].g + k[1]); commit() } }); put()
}
$('deck').onclick = (e) => { const s = e.target.closest('[data-sw]'), b = e.target.closest('[data-d]'), t = track(U.sel); if (s) { t[s.dataset.sw] = !t[s.dataset.sw]; Eng.sync(P); commit(); all() } else if (b) ({ dup, del, delt: delTrack, takes: () => { U.takes = !U.takes; all() }, ed: () => { U.edit = true; deck() }, fx: () => { U.edit = false; deck() }, more: () => { U.more = !U.more; deck() } })[b.dataset.d]() }

const patched = (t) => { pats(); commit(); for (const c of P.clips) if (c.buf === 'pat' + t.id) { const e = document.querySelector(`[data-c="${c.id}"]`); if (e) wave(e.querySelector('canvas'), Math.max(3, c.len * U.ppb - 1), WH, c, c.id === U.clip ? '#17151ccc' : color(t)) } replay() }
const say = (t, i) => { if (Eng.playing) return; Eng.init(); Eng.ctx.resume(); Eng.sync(P); Eng.shot(Song.once(t, i), t) }
function beatEd(el, t) {
  el.innerHTML = `<div class="grid">${Song.ROWS.map(([n], i) => `<button class="rn" data-r="${i}">${n}</button>${[...t.pat.rows[i]].map((v, s) => `<button class="st${s % 4 ? '' : ' q'}" data-r="${i}" data-s="${s}" data-v="${v}" aria-label="${n}, step ${s + 1}" aria-pressed="${v !== '0'}"></button>`).join('')}`).join('')}</div><div class="tools"><button class="tx small" data-t="rnd">Surprise me</button><button class="tx small" data-t="clr">Clear</button><label class="quiet">Swing<input type="range" id="swing" min="0" max="100" value="${t.pat.swing}"></label></div>`
  const put = (b, v) => { const r = +b.dataset.r, s = +b.dataset.s; t.pat = { ...t.pat, rows: t.pat.rows.map((x, i) => (i === r ? x.slice(0, s) + v + x.slice(s + 1) : x)) }; b.dataset.v = v; b.setAttribute('aria-pressed', v !== '0'); if (v !== '0') say(t, r) }
  const g = el.firstChild; let paint = null
  g.onpointerdown = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.className === 'rn') return say(t, +b.dataset.r); e.preventDefault(); b.focus(); paint = b.dataset.v === '0' ? '2' : e.shiftKey ? '1' : '0'; put(b, paint); const mv = (q) => { const n = document.elementFromPoint(q.clientX, q.clientY); if (n?.dataset?.s && g.contains(n) && n.dataset.v !== paint) put(n, paint) }; addEventListener('pointermove', mv); addEventListener('pointerup', () => { removeEventListener('pointermove', mv); patched(t) }, { once: true }) }
  g.onkeydown = (e) => { const b = e.target; if (e.key !== 'Enter' || !b.dataset.s) return; e.preventDefault(); e.stopPropagation(); put(b, b.dataset.v === '0' ? '2' : '0'); patched(t) }
  el.querySelector('.tools').onclick = (e) => { const k = e.target.dataset.t; if (!k) return; const R = Math.random; t.pat = { ...t.pat, rows: k === 'clr' ? Array(6).fill('0'.repeat(16)) : [0, 1, 2, 3, 4, 5].map((r) => Array.from({ length: 16 }, (_, s) => [s === 0 || (s % 2 === 0 && s % 8 !== 4 && R() < .28) ? '2' : '0', s % 8 === 4 ? '2' : R() < .06 ? '1' : '0', s % 8 === 4 && R() < .5 ? '2' : '0', s % 2 === 0 || R() < .2 ? (s % 4 ? '1' : '2') : '0', s % 8 === 6 && R() < .5 ? '2' : '0', R() < .13 ? '1' : '0'][r]).join('')) }; patched(t); deck() }
  $('swing').onchange = (e) => { t.pat = { ...t.pat, swing: +e.target.value }; patched(t) }
}
function noteEd(el, t) {
  const N = 15, nm = (p) => ['A', 'B', 'C', 'D', 'E', 'F', 'G'][p % 7]
  el.innerHTML = `<div class="roll"><div class="pk">${Array.from({ length: N }, (_, i) => N - 1 - i).map((p) => `<button data-p="${p}" class="${p % 7 ? '' : 'root'}" aria-label="Play ${nm(p)}">${p % 7 === 0 || p % 7 === 4 || p % 7 === 2 ? nm(p) : ''}</button>`).join('')}</div><div class="pr"></div></div><div class="tools"><label class="quiet">Sound<select id="snd">${Object.keys(Song.SND).map((k) => `<option${k === t.pat.snd ? ' selected' : ''}>${k}</option>`).join('')}</select></label><button class="tx small" data-t="rnd">Surprise me</button><button class="tx small" data-t="clr">Clear</button><span class="quiet">A minor, 4 bars</span></div>`
  const pr = el.querySelector('.pr'), draw = () => { pr.innerHTML = t.pat.notes.map((n, i) => `<button data-n="${i}" aria-label="${nm(n.p)}, step ${n.s + 1}" style="left:${(n.s / 32) * 100}%;width:calc(${(n.l / 32) * 100}% - 1px);bottom:${(n.p / N) * 100}%;height:${100 / N}%"></button>`).join('') }; draw()
  el.querySelector('.pk').onpointerdown = (e) => e.target.dataset.p && say(t, +e.target.dataset.p)
  pr.onpointerdown = (e) => {
    e.preventDefault(); const r = pr.getBoundingClientRect(), S = (x) => clamp(Math.floor(((x - r.left) / r.width) * 32), 0, 31), i = e.target.dataset.n; let notes = t.pat.notes.map((n) => ({ ...n }))
    if (i !== undefined) notes.splice(+i, 1)
    else { const n = { s: S(e.clientX), l: 1, p: clamp(Math.floor(((r.bottom - e.clientY) / r.height) * N), 0, N - 1) }; notes.push(n); say(t, n.p); const mv = (q) => { n.l = clamp(S(q.clientX) - n.s + 1, 1, 32 - n.s); t.pat = { ...t.pat, notes }; draw() }; addEventListener('pointermove', mv); addEventListener('pointerup', () => { removeEventListener('pointermove', mv); patched(t) }, { once: true }) }
    t.pat = { ...t.pat, notes }; draw(); if (i !== undefined) patched(t)
  }
  pr.onkeydown = (e) => { if (e.target.dataset.n && ['Backspace', 'Delete', 'Enter'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); t.pat = { ...t.pat, notes: t.pat.notes.filter((_, k) => k !== +e.target.dataset.n) }; draw(); patched(t) } }
  $('snd').onchange = (e) => { t.pat = { ...t.pat, snd: e.target.value }; patched(t); say(t, 7) }
  el.querySelector('.tools').onclick = (e) => { const k = e.target.dataset.t; if (!k) return; const C = [[0, 2, 4], [5, 0, 2], [2, 4, 6], [6, 1, 3]], R = Math.random, a = []; if (k === 'rnd') for (let s = 0; s < 32; s++) if (R() < (s % 2 ? .4 : .75)) { const c = C[Math.floor(s / 8)]; a.push({ s, l: R() < .25 ? 2 : 1, p: Math.min(14, c[Math.floor(R() * 3)] + (R() < .65 ? 7 : 0)) }) } t.pat = { ...t.pat, notes: a }; patched(t); deck() }
}

/* mix */
function mixer() {
  const m = $('mix'); m.innerHTML = P.tracks.map((t) => `<div class="ch${t.id === U.sel ? ' sel' : ''}" data-t="${t.id}" style="--c:${color(t)}"><button class="gl" data-a="sel" aria-label="Select ${esc(t.name)}">${ic(t.icon)}</button><button class="nm" data-a="sel">${esc(t.name)}</button><canvas data-a="sel"></canvas><div class="pn"></div><div class="vf" role="slider" tabindex="0" aria-label="${esc(t.name)} volume" aria-valuemin="-48" aria-valuemax="6"><i></i><b></b></div><span class="db"></span><div class="ms">${msr(t)}</div></div>`).join('') + `<div class="ch" style="--c:var(--ink);background:var(--panel)"><span class="gl">${ic('audio')}</span><span class="nm">Master</span><div style="height:44px;flex:none;display:grid;place-items:center;text-align:center" class="quiet"><span style="font-size:13px">Peak</span><b id="pk" style="font-size:18px;font-weight:500;color:var(--ink);font-variant-numeric:tabular-nums">−∞</b></div><select id="mst" aria-label="Master style">${['Natural', 'Loud', 'Warm', 'Bright'].map((k) => `<option${k === P.master ? ' selected' : ''}>${k}</option>`).join('')}</select><div class="vf" id="mv" style="cursor:default"><i></i></div><span class="db">0.0</span><div style="height:26px"></div></div>`
  $('mst').onchange = (e) => { P.master = e.target.value; Eng.sync(P); commit() }
  for (const e of m.querySelectorAll('.ch[data-t]')) {
    const t = track(+e.dataset.t), v = e.querySelector('.vf'), set = (x) => { t.vol = clamp(Math.round(x * 2) / 2, -48, 6); show(); Eng.sync(P) }, show = () => { v.querySelector('b').style.bottom = v2x(t.vol) * 100 + '%'; e.querySelector('.db').textContent = dbs(t.vol); v.setAttribute('aria-valuenow', t.vol) }
    show(); drag(v, (q, s) => set(x2v(clamp((s.r.bottom - q.clientY) / s.r.height, 0, 1))), commit); keys(v, (d) => set(t.vol + d)); v.ondblclick = () => { set(0); commit() }; panner(e.querySelector('.pn'), t); curve(e.querySelector('canvas'), t)
  }
}
$('mix').onclick = (e) => { const b = e.target.closest('[data-a]'); if (b) act(b.dataset.a, track(+b.closest('.ch').dataset.t)) }

/* stage: left to right is pan, front to back is level */
function stage() {
  const s = $('stage'), w = s.clientWidth, h = s.clientHeight, cv = $('floor'), r = Math.min(devicePixelRatio || 1, 2); if (!w) return; cv.width = w * r; cv.height = h * r; const g = cv.getContext('2d'); g.scale(r, r); g.strokeStyle = css('--line2'); g.lineWidth = 1
  for (let i = 1; i < 6; i++) { g.beginPath(); g.ellipse(w / 2, h - 70, (w * .56 * i) / 5, ((h - 110) * i) / 5, 0, Math.PI, 0); g.stroke() }
  const X = (p) => w / 2 + p * w * .4, Y = (v) => 70 + ((v + 30) / 36) * (h - 230)
  $('dots').innerHTML = P.tracks.map((t) => `<button class="dot${t.id === U.sel ? ' on' : ''}${t.mute ? ' mut' : ''}" data-t="${t.id}" style="--c:${color(t)}">${esc(t.name)}</button>`).join('')
  for (const b of $('dots').children) {
    const t = track(+b.dataset.t), put = () => { b.style.left = X(t.pan) + 'px'; b.style.top = Y(Math.max(-30, t.vol)) + 'px'; b.title = `${dbs(t.vol)} dB, ${pan(t.pan)}` }; put(); let o
    const to = (p, v) => { t.pan = Math.abs(p) < .04 ? 0 : clamp(p, -1, 1); t.vol = clamp(Math.round(v * 2) / 2, -30, 6); put(); Eng.sync(P) }
    drag(b, (e, q) => { if (e.type !== 'pointerdown') to(o[0] + (e.clientX - q.x) / (w * .4), o[1] + ((e.clientY - q.y) / (h - 230)) * 36) }, () => { commit(); pick(t.id) }, () => (o = [t.pan, t.vol]))
    b.onkeydown = (e) => { const k = { ArrowLeft: [-.05, 0], ArrowRight: [.05, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k) return; e.preventDefault(); e.stopPropagation(); to(t.pan + k[0], t.vol + k[1]); commit() }
  }
}
function lyrics() { $('lines').innerHTML = LYR.length ? LYR.map(([b, l]) => `<button data-b="${b}">${esc(l)}</button>`).join('') : '<textarea aria-label="Lyrics" placeholder="Write or paste your lyrics"></textarea>' }
$('lines').onclick = (e) => { if (e.target.dataset.b) seek(+e.target.dataset.b - 1) }

function all() { rows(); if (U.view === 'mix') mixer(); if (U.view === 'stage') stage(); deck(); btns() }
function view(v) { U.view = v; app.dataset.view = v; for (const k of ['arrange', 'mix', 'stage']) $(k).hidden = k !== v; for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.v === v); all() }
$('views').onclick = (e) => e.target.dataset.v && view(e.target.dataset.v)

/* frame loop */
const lv = {}
function place() { const x = U.pos * U.ppb, a = $('arrange'), h = hw(); $('ph').style.transform = `translateX(${h + x}px)`; $('ph').classList.toggle('under', x < a.scrollLeft - 1); const b = Math.floor(U.pos + 1e-4); $('pos').textContent = `${Math.floor(b / 4) + 1}.${(b % 4) + 1}`; const s = U.pos * SPB; $('tm').textContent = `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}` }
$('arrange').onscroll = place
function frame() {
  requestAnimationFrame(frame)
  if (Eng.playing) {
    const now = Eng.ctx.currentTime, q = Eng.passes; while (q.length > 1 && now >= q[1].at) q.shift()
    const p = q[0]; U.pos = clamp(p.from + (now - p.at) / SPB, p.from, p.to)
    const lp = q[q.length - 1]; if (now > lp.end - .25) { if (U.loop && !U.rec) Eng.pass(P, U.loop[0], U.loop[1], lp.end); else if (now >= lp.end) { stop(); U.pos = 0 } }
    if (U.met && !U.loop) while (Eng.playing && p.at + (U.beat - p.from) * SPB < now + .12) { Eng.click(Math.max(now, p.at + (U.beat - p.from) * SPB), U.beat % 4 === 0); U.beat++ }
    else if (U.met) { const n = Math.floor(U.pos + .12 / SPB); if (n !== U.lb) { U.lb = n; Eng.click(Math.max(now, p.at + (n - p.from) * SPB), n % 4 === 0) } }
    if (U.rec?.clip) { const c = U.rec.clip; c.len = Math.max(.05, U.pos - c.start); if (c.len > (U.rec.cap ? 399 : 31.8)) stop(); else { const e = document.querySelector(`[data-c="${c.id}"]`); if (e) { const w = c.len * U.ppb; e.style.width = w + 'px'; wave(e.firstChild, w, WH, c, css('--rec')) } } }
    place()
    const a = $('arrange'), x = U.pos * U.ppb, vis = a.clientWidth - hw(); if (U.view === 'arrange' && (x > a.scrollLeft + vis - 30 || x < a.scrollLeft)) a.scrollLeft = x - 60
  }
  const act = Eng.playing
  for (const t of P.tracks) {
    const o = Eng.ch[t.id], z = act && o ? Eng.level(o.an) : 0, d = z > .003 ? v2x(clamp(20 * Math.log10(z), -48, 6)) : 0; lv[t.id] = Math.max(d, (lv[t.id] || 0) * .88 - .001)
    const l = Math.max(0, lv[t.id])
    if (U.view === 'arrange') { const i = document.querySelector(`#rows .row[data-t="${t.id}"]:not(.take) .fad i`); if (i) i.style.transform = `scaleX(${l})` }
    if (U.view === 'mix') { const i = document.querySelector(`#mix [data-t="${t.id}"] .vf i`); if (i) i.style.transform = `scaleY(${l})` }
    if (U.view === 'stage') document.querySelector(`#dots [data-t="${t.id}"]`)?.style.setProperty('--g', 1 + l * .7)
    if (t.id === U.sel) { const i = document.querySelector('#deck .out .fad i'); if (i) i.style.transform = `scaleX(${l})`; const g = document.querySelector('#deck .gr i'); if (g) g.style.transform = `scaleX(${act && o ? clamp(-o.comp.reduction / 24, 0, 1) : 0})`; if (act) { const c = document.querySelector('#deck .eq canvas'); if (c) curve(c, t, true) } }
  }
  if (U.view === 'mix') { const z = act ? Eng.level(Eng.man) : 0, i = document.querySelector('#mv i'); lv.m = Math.max(z > .003 ? v2x(clamp(20 * Math.log10(z), -48, 6)) : 0, (lv.m || 0) * .9); if (i) i.style.transform = `scaleY(${lv.m})`; if (act) { lv.p = Math.max(z, (lv.p || 0) * .995); $('pk').textContent = dbs(20 * Math.log10(Math.max(lv.p, 1e-4))) } }
  if (!$('lyrics').hidden) { let on = -1; LYR.forEach(([b], i) => { if (U.pos >= b - 1) on = i }); if (LYR.length) [...$('lines').children].forEach((b, i) => b.classList.toggle('on', i === on)) }
}

/* dialogs */
const dlg = $('dlg'); dlg.onclick = (e) => { if (e.target === dlg) dlg.close() }
const dl = { save: async ({ filename, data }) => { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000) } }
function exporter() {
  const o = (l, i, a) => `<label class="o">${l}<select id="${i}">${a.map((x) => `<option>${x}</option>`).join('')}</select></label>`, nm = ($('pname').value || 'Project').replace(/[\\/:*?"<>|]/g, '')
  dlg.innerHTML = `<h2>Export</h2>${o('What', 'xw', ['Full mix', 'Every track, as stems', ...(U.loop ? ['Loop range'] : [])])}${o('Format', 'xf', ['WAV, 24-bit', 'WAV, 16-bit', 'WAV, 32-bit float'])}${o('Sample rate', 'xr', ['48 kHz', '44.1 kHz'])}<div class="f"><button class="tx" id="xc">Cancel</button><button class="tx main" id="xo">Export</button></div>`
  $('xc').onclick = () => dlg.close(); dlg.showModal()
  $('xo').onclick = async () => {
    const w = $('xw').value, bits = +$('xf').value.match(/\d+/)[0], rate = $('xr').value[1] === '8' ? 48000 : 44100, [a, b] = w === 'Loop range' ? U.loop : [0, songEnd()]; stop(); $('xo').disabled = true; await voices(false); $('xo').textContent = 'Rendering…'
    try {
      let file, data
      if (w[0] === 'E') { const f = []; for (const [i, t] of P.tracks.entries()) { $('xo').textContent = `${i + 1} of ${P.tracks.length}`; const q = { ...P, tracks: P.tracks.map((x) => ({ ...x, solo: x.id === t.id, mute: x.id !== t.id })) }; f.push([`${String(i + 1).padStart(2, '0')} ${t.name.replace(/[\\/:*?"<>|]/g, '')}.wav`, wav(await Eng.bounce(q, a, b, rate), bits)]) } file = nm + ' stems.zip'; data = zip(f) }
      else { file = nm + '.wav'; data = new Blob([wav(await Eng.bounce(P, a, b, rate), bits)], { type: 'audio/wav' }) }
      window.lastExport = data.size; $('xo').disabled = false; $('xo').textContent = 'Save file'
      const save = async () => { try { await dl.save({ filename: file, data }); dlg.close(); toast('Saved: ' + file) } catch { toast('The file was not saved. Try again.') } }
      $('xo').onclick = save
    } catch { toast('The export failed. Try a shorter range.'); dlg.close() }
  }
}
const CMDS = [['Play or pause', 'Space', toggle], ['Record', 'R', record], ['Loop this section', 'L', toggleLoop], ['Split clip at playhead', 'T', split], ['Duplicate clip', '⌘D', dup], ['Delete clip', '⌫', del], ['Add track', '', addTrack], ['Show the mixer', '2', () => view('mix')], ['Show the arrangement', '1', () => view('arrange')], ['Show the stage', '3', () => view('stage')], ['Import stems', '', () => $('file').click()], ['Export', '⌘E', () => exporter()], ['Lyrics', '', () => side('lyrics')], ['Sound library', '', () => side('sounds')], ['Day or night', '', () => flip()], ...Object.keys(LOOKS).map((k) => [`Style: ${LOOKS[k][0]}`, '', () => (root.dataset.look = k)]), ...Object.keys(STY).map((k) => ['Voice style: ' + k, '', () => { const t = track(U.sel)?.voice ? track(U.sel) : P.tracks.find((x) => x.voice); if (t) { U.sel = t.id; styled(t, k) } }]), ]
function palette() {
  dlg.innerHTML = `<label><span class="sr">Command</span><input id="q" placeholder="Type a command or a section" autocomplete="off"></label><div id="res"></div>`; let s = 0, r = CMDS
  const all2 = () => [...CMDS, ...SEC.map(([n, a]) => ['Go to ' + n.toLowerCase(), '', () => seek(a)]), ...P.tracks.flatMap((t) => [[`${t.solo ? 'Unsolo' : 'Solo'} ${t.name}`, 'S', () => act('solo', t)], [`${t.mute ? 'Unmute' : 'Mute'} ${t.name}`, 'M', () => act('mute', t)]])]
  const draw = () => { r = all2().filter((c) => c[0].toLowerCase().includes($('q').value.toLowerCase())); s = clamp(s, 0, Math.max(0, r.length - 1)); $('res').innerHTML = r.map((c, i) => `<button data-i="${i}" class="${i === s ? 'on' : ''}"><span>${esc(c[0])}</span><span class="quiet">${c[1]}</span></button>`).join('') || '<p class="quiet">No command found.</p>'; $('res').children[s]?.scrollIntoView({ block: 'nearest' }) }, go = (i) => { dlg.close(); r[i]?.[2]() }
  $('q').oninput = () => { s = 0; draw() }; $('q').onkeydown = (e) => { if (e.key === 'ArrowDown') s++; else if (e.key === 'ArrowUp') s--; else if (e.key === 'Enter') { e.preventDefault(); return go(s) } else return; e.preventDefault(); draw() }; $('res').onclick = (e) => { const b = e.target.closest('button'); if (b) go(+b.dataset.i) }; dlg.showModal(); draw(); $('q').focus()
}

/* wiring */
const on = (i, f) => ($(i).onclick = f)
on('play', toggle); on('home', () => seek(0)); on('rec', record); on('loop', toggleLoop); on('met', () => { U.met = !U.met; U.beat = Math.ceil(U.pos); tbtn() }); on('cut', split); on('undo', undo); on('redo', redo); on('add', addTrack); on('imp', () => $('file').click()); on('exp', exporter); on('cmd', palette)
const flip = () => { root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark' }
function looks() {
  const m = $('looks'); $('brand').innerHTML = mark(root.dataset.look)
  m.innerHTML = `<div class="seg"><button data-th="light" aria-pressed="${root.dataset.theme === 'light'}">Day</button><button data-th="dark" aria-pressed="${root.dataset.theme === 'dark'}">Night</button></div>` + Object.keys(LOOKS).map((k) => `<button class="lk" data-lk="${k}" aria-pressed="${root.dataset.look === k}">${mark(k)}<span>${LOOKS[k][0]}</span><i>${COL_OF(k).map((c) => `<u style="background:${c}"></u>`).join('')}</i></button>`).join('')
}
const COL_OF = (k) => LOOKS[k][root.dataset.theme === 'light' ? 2 : 1].slice(0, 6)
const openLooks = (v) => { $('looks').hidden = !v; $('look').setAttribute('aria-expanded', v) }
on('look', () => openLooks($('looks').hidden))
$('looks').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.th) root.dataset.theme = b.dataset.th; else root.dataset.look = b.dataset.lk }
addEventListener('pointerdown', (e) => { if (!e.target.closest('#looks,#look')) openLooks(false) }, true)
looks()
on('lyr', () => side('lyrics')); on('sounds', () => side('sounds'))
new MutationObserver(() => { if (!COL[root.dataset.theme]) { root.dataset.theme = 'dark'; return } looks(); loops(); all() }).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-look'] })
$('file').onchange = (e) => { stems(e.target.files); e.target.value = '' }
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop') }); addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop') }); addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('drop'); if (e.dataTransfer.files.length) stems(e.dataTransfer.files) })
addEventListener('keydown', (e) => {
  if (dlg.open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return
  const k = e.key.toLowerCase(), m = e.metaKey || e.ctrlKey, t = track(U.sel); let f
  if (m) f = { z: e.shiftKey ? redo : undo, d: dup, e: exporter, k: palette }[k]
  else if (!e.altKey) f = { ' ': toggle, r: record, l: toggleLoop, k: () => $('met').click(), t: split, m: () => act('mute', t), s: () => act('solo', t), backspace: del, delete: del, home: () => seek(0), 1: () => view('arrange'), 2: () => view('mix'), 3: () => view('stage'), enter: e.target.tagName === 'BUTTON' ? null : () => seek(0) }[k]
  if (f) { e.preventDefault(); f() }
})
addEventListener('keyup', (e) => { if (e.key === ' ' && e.target.tagName === 'BUTTON') e.preventDefault() })
let rt; const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (+$('zoom').value === 0) U.ppb = fit(); all() }, 60) }); ro.observe(document.querySelector('main'))
lyrics(); loops(); U.ppb = fit(); all(); tbtn(); frame()
;(async () => { for (const k in Song.parts) { await new Promise((r) => setTimeout(r)); const d = Song.make(32); Song.parts[k](d); addBuf(k, [d], SR) } pats(); document.fonts?.ready.then(rulerDraw); all(); voices() })()
}
