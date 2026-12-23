// Demo song synthesised in the page, plus the playback graph.
const BPM = 100, SPB = 60 / BPM, SR = 22050
const Song = (() => {
  const CH = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]], ROOT = [33, 29, 36, 31]
  const hz = (m) => 440 * 2 ** ((m - 69) / 12)
  const make = (beats) => new Float32Array(Math.round(beats * SPB * SR))
  function note(d, beat, len, m, amp, harm, att = 0.01, dec = 0, vib = 0, rel = 0.05) {
    const s = Math.round(beat * SPB * SR), n = Math.round((len * SPB + rel) * SR), w = (2 * Math.PI * hz(m)) / SR
    let ph = 0
    for (let i = 0; i < n && s + i < d.length; i++) {
      const t = i / SR, end = (n - i) / SR
      ph += w * (vib ? 1 + vib * Math.sin(t * 34) * Math.min(1, t * 3) : 1)
      let e = Math.min(1, t / att) * Math.min(1, end / rel)
      if (dec) e *= Math.exp(-t * dec)
      let v = 0
      for (let h = 0; h < harm.length; h++) if (harm[h]) v += harm[h] * Math.sin(ph * (h + 1))
      d[s + i] += v * e * amp
    }
  }
  function hit(d, beat, kind, amp) {
    const s = Math.round(beat * SPB * SR), n = { k: 7000, s: 4400, h: 1300, o: 6500, c: 4200, r: 1500 }[kind]
    let ph = 0, last = 0
    for (let i = 0; i < n && s + i < d.length; i++) {
      const t = i / SR, r = Math.random() * 2 - 1, hp = r - last; last = r
      if (kind === 'k') { ph += (2 * Math.PI * (46 + 110 * Math.exp(-t * 38))) / SR; d[s + i] += Math.sin(ph) * Math.exp(-t * 11) * amp }
      else if (kind === 's') d[s + i] += (r * 0.55 * Math.exp(-t * 20) + Math.sin(t * 1180) * 0.5 * Math.exp(-t * 28)) * amp
      else if (kind === 'c') d[s + i] += hp * (t < .03 ? Math.exp(-(t % .01) * 260) : Math.exp(-(t - .03) * 24)) * .7 * amp
      else if (kind === 'r') d[s + i] += (Math.sin(t * 10700) * .5 + Math.sin(t * 3400) * .4) * Math.exp(-t * 95) * amp
      else d[s + i] += hp * Math.exp(-t * (kind === 'o' ? 14 : 75)) * amp
    }
  }
  const VOX = [0.5, 0.42, 0.3, 0.1, 0.14, 0.1, 0.04]
  const MEL = [[1, 1, 69], [2, .5, 71], [2.5, 1.4, 72], [5, 1, 69], [6, 1.8, 67], [9, .5, 67], [9.5, 1.5, 72], [11.2, .7, 71], [13, 1, 71], [14, 1.8, 67], [17, 1, 69], [18, .5, 72], [18.5, 1.6, 76], [21, 1, 72], [22, 1.8, 69], [25, 1, 72], [26, 1.4, 74], [27.5, .5, 72], [29, 2.6, 71]]
  const parts = {
    drumsA(d) { for (let b = 0; b < 32; b++) { hit(d, b, 'h', .3); hit(d, b + .5, 'h', .2); if (b % 2) hit(d, b, 's', .75); else hit(d, b, 'k', .9); if (b % 4 === 2) hit(d, b + .5, 'k', .7) } },
    drumsB(d) { for (let b = 0; b < 32; b++) { hit(d, b + .5, 'h', .18); if (b % 4 === 0) hit(d, b, 'k', .85); if (b % 4 === 3) hit(d, b, 's', .35) } },
    bass(d) { for (let b = 0; b < 8; b++) [0, 1.5, 2, 3.5].forEach((o) => note(d, b * 4 + o, .45, ROOT[b % 4], .5, [.8, .35, .14], .006, 2)) },
    guitar(d) { for (let b = 0; b < 8; b++) for (let k = 0; k < 8; k++) note(d, b * 4 + k / 2, .8, CH[b % 4][[0, 1, 2, 1, 0, 2, 1, 2][k]] + (k % 4 === 3 ? 12 : 0), .3, [.6, .4, .25, .14, .08], .003, 4.5) },
    keys(d) { for (let b = 0; b < 8; b++) CH[b % 4].forEach((m) => note(d, b * 4, 3.7, m + 12, .16, [.8, .2, .1, .05], .05, .7, 0, .2)) },
    backing(d) { for (let b = 0; b < 8; b++) [CH[b % 4][1] + 12, CH[b % 4][2] + 12].forEach((m) => note(d, b * 4 + .2, 3.4, m, .2, VOX, .25, 0, .004, .3)) },
  }
  Object.assign(parts, {
    shaker(d) { for (let b = 0; b < 128; b++) hit(d, b / 4, 'h', b % 4 === 2 ? .26 : b % 2 ? .08 : .15) },
    strings(d) { for (let b = 0; b < 8; b++) CH[b % 4].forEach((m, i) => note(d, b * 4, 4, m + 12 + (i === 0 ? 12 : 0), .13, [.6, .45, .3, .2, .12, .08], .5, 0, .003, .35)) },
    stabs(d) { for (let b = 0; b < 8; b++) [1.5, 3].forEach((o) => CH[b % 4].forEach((m) => note(d, b * 4 + o, .3, m + 12, .22, [.7, .5, .35, .22], .004, 7))) },
    sub(d) { for (let b = 0; b < 8; b++) note(d, b * 4, 3.6, ROOT[b % 4] + 12, .5, [1, .12], .02, .4) },
  })
  ;[0, 1, 2].forEach((k) => { parts['lead' + (k + 1)] = (d) => MEL.forEach(([b, l, m], i) => note(d, b + k * .03 * Math.sin(i * 3), l * (k === 1 ? .8 : 1), m + [.28, .2, .38][k] * Math.sin(i * 2.3 + k), [.34, .28, .38][k] * (.75 + .25 * Math.sin(i * 2 + k)), VOX, .06, 0, .006, .09)) })
  const SCALE = [0, 2, 3, 5, 7, 8, 10], deg = (p) => 57 + 12 * Math.floor(p / 7) + SCALE[p % 7]
  const SND = { Pluck: [.24, [.7, .4, .28, .16, .1], .003, 5, 0], 'Soft keys': [.2, [.9, .2, .1], .01, 1.8, 0], Strings: [.13, [.6, .45, .3, .2, .1], .25, 0, .003], Organ: [.13, [.8, .6, 0, .35, 0, .2], .01, 0, 0], Bass: [.34, [.9, .4, .2, .1], .006, 1.6, 0], Whistle: [.2, [1, .05], .05, 0, .008] }
  const ROWS = [['Kick', 'k', .95], ['Snare', 's', .75], ['Clap', 'c', .6], ['Closed hat', 'h', .3], ['Open hat', 'o', .22], ['Rim', 'r', .5]]
  const synth = (d, s, l, p, snd) => { const [amp, h, at, dec, vib] = SND[snd]; note(d, s / 2, l / 2 * .95, deg(p) - (snd === 'Bass' ? 24 : 0), amp, h, at, dec, vib, .08) }
  function pattern(t) {
    const d = make(32)
    if (t.kind === 'beat') { for (let b = 0; b < 8; b++) t.pat.rows.forEach((r, i) => [...r].forEach((v, s) => { if (+v) hit(d, b * 4 + s / 4 + (s % 2 ? t.pat.swing / 100 * .16 : 0), ROWS[i][1], ROWS[i][2] * (v === '1' ? .55 : 1)) })) }
    else for (let k = 0; k < 2; k++) t.pat.notes.forEach((n) => synth(d, n.s + k * 32, n.l, n.p, t.pat.snd))
    return d
  }
  const once = (t, i) => { const d = make(1.2); if (t.kind === 'beat') hit(d, 0, ROWS[i][1], ROWS[i][2]); else synth(d, 0, 1.6, i, t.pat.snd); return d }
  return { parts, make, pattern, once, ROWS, SND, SCALE }
})()

const Bufs = {} // key -> {data, sr, beats, peaks}
function addBuf(key, chans, sr) {
  const data = chans[0], step = Math.max(1, Math.round(sr / 200)), n = Math.ceil(data.length / step), peaks = new Float32Array(n)
  for (let i = 0; i < n; i++) { let p = 0; for (let j = i * step, e = Math.min(data.length, j + step); j < e; j++) { const v = Math.abs(data[j]); if (v > p) p = v } peaks[i] = p }
  Bufs[key] = { chans, sr, peaks, perBeat: 200 * SPB * (sr / (step * 200)), beats: data.length / sr / SPB }
}

// Voice processing: pitch detection, then pitch-synchronous overlap-add.
const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
const KEYS = ['Any note', ...NOTES.flatMap((n) => [n + ' major', n + ' minor'])]
const Vox = {
  name: 'A minor', root: 57, scale: Song.SCALE,
  setKey(k) { this.name = k; const [n, m] = k.split(' '), i = NOTES.indexOf(n); this.root = 48 + Math.max(0, i); this.scale = i < 0 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : m === 'major' ? [0, 2, 4, 5, 7, 9, 11] : Song.SCALE },
  sig: (t) => { const v = t.voice; return v && (v.clean || v.tune || v.harmony || v.shift || v.robot || v.size !== 1 || v.dbl) ? JSON.stringify([v.clean, v.tune, v.harmony, v.shift, v.robot, v.size, v.dbl, this.name]) : '' },
  key(t, k) { const s = this.sig(t); return s && Bufs[k + '|' + s] ? k + '|' + s : k },
  pitch(B) {
    if (B.f0) return B.f0
    const q = Math.max(1, Math.round(B.sr / 11025)), sr = B.sr / q, src = B.chans[0], N = Math.floor(src.length / q), d = new Float32Array(N)
    for (let i = 0; i < N; i++) { let s = 0; for (let j = 0; j < q; j++) s += src[i * q + j]; d[i] = s / q }
    const hop = Math.round(sr * .01), W = Math.round(sr * .028), lo = Math.floor(sr / 620), hi = Math.ceil(sr / 75), F = Math.floor((N - W - hi) / hop), f0 = new Float32Array(Math.max(1, F)), lvl = new Float32Array(Math.max(1, F)), c = new Float32Array(hi + 2)
    for (let f = 0; f < F; f++) {
      const o = f * hop; let e = 0; for (let i = 0; i < W; i++) e += d[o + i] * d[o + i]; lvl[f] = Math.sqrt(e / W); if (lvl[f] < .006) continue
      let best = 0, e2 = 0; for (let i = 0; i < W; i++) e2 += d[o + lo + i] ** 2
      for (let L = lo; L <= hi; L++) { let s = 0; for (let i = 0; i < W; i++) s += d[o + i] * d[o + i + L]; c[L] = s / Math.sqrt(e * e2 + 1e-9); if (c[L] > best) best = c[L]; e2 += d[o + W + L] ** 2 - d[o + L] ** 2 }
      if (best < .6) continue
      // The first strong peak is the pitch; later ones are octaves below it.
      for (let L = lo + 1; L < hi; L++) if (c[L] > best * .9 && c[L] >= c[L - 1] && c[L] >= c[L + 1]) { const p = c[L - 1], r = c[L + 1], z = p - 2 * c[L] + r; f0[f] = sr / (L + (z ? (p - r) / (2 * z) : 0)); break }
    }
    return (B.f0 = { f0, lvl, dt: hop / sr })
  },
  snap(m) { let b = 0, bd = 99; const r = Math.round(m), R = this.root; for (let k = r - 2; k <= r + 2; k++) if (this.scale.includes((((k - R) % 12) + 12) % 12)) { const d = Math.abs(k - m); if (d < bd) { bd = d; b = k } } return b },
  third(m, st) { const k = this.snap(m), S = this.scale, R = this.root; if (S.length > 7) return k + (st > 0 ? 4 : -5); const o = Math.floor((k - R) / 12), i = S.indexOf((((k - R) % 12) + 12) % 12) + st; return R + 12 * (o + Math.floor(i / 7)) + S[((i % 7) + 7) % 7] },
  // ratio(f0) gives the pitch change; size stretches the grains, which moves the character of the voice.
  shift(B, src, ratio, size) {
    const P = this.pitch(B), sr = B.sr, n = src.length, out = new Float32Array(n), at = (i) => { const f = Math.min(P.f0.length - 1, Math.floor(i / sr / P.dt)); return P.f0[f] }, marks = []
    for (let i = 0; i < n;) { const f = at(i), T = f ? sr / f : sr / 180; let c = i; if (f) { let b = -9; for (let j = Math.max(0, Math.floor(i - T * .2)); j < Math.min(n, i + T * .2); j++) if (src[j] > b) { b = src[j]; c = j } } marks.push(c, f ? T : -T); i = Math.max(c + T * .7, i + T * .5); if (f) i = Math.max(i, c + T) }
    let k = 0, sm = 1, was = 0
    for (let t = 0; t < n;) {
      while (k + 2 < marks.length && Math.abs(marks[k + 2] - t) <= Math.abs(marks[k] - t)) k += 2
      const c = marks[k], T = Math.abs(marks[k + 1]), v = marks[k + 1] > 0, r = v ? ratio(sr / T) : 1; sm = v && was ? sm + (r - sm) * .5 : r; was = v
      const H = Math.floor(T), g = 1 / Math.max(.75, Math.min(2.2, sm)), o = Math.round(t)
      for (let j = -H; j < H; j++) { const y = o + j, x = c + j * (v ? size : 1), xi = Math.floor(x); if (y < 0 || y >= n || xi < 0 || xi + 1 >= n) continue; out[y] += (src[xi] + (src[xi + 1] - src[xi]) * (x - xi)) * (.5 + .5 * Math.cos((Math.PI * j) / H)) * g }
      t += T / sm
    }
    return out
  },
  render(k, v) {
    const B = Bufs[k], sr = B.sr; let s = B.chans[0]
    if (v.clean) { const P = this.pitch(B), th = .004 + (v.clean / 100) * .02, o = new Float32Array(s.length), hp = Math.exp((-2 * Math.PI * 90) / sr); let g = 0, lx = 0, ly = 0; for (let i = 0; i < s.length; i++) { const l = P.lvl[Math.min(P.lvl.length - 1, Math.floor(i / sr / P.dt))]; g += ((l > th ? 1 : 1 - v.clean / 100) - g) * (l > th ? .004 : .0004); const y = hp * (ly + s[i] - lx); lx = s[i]; ly = y; o[i] = y * g } s = o }
    const m = (f) => 69 + 12 * Math.log2(f / 440), up = 2 ** (v.shift / 12), lead = v.tune || v.shift || v.robot || v.size !== 1 ? this.shift(B, s, (f) => (v.robot ? 440 * 2 ** ((this.root - 69) / 12) / f : 2 ** (((this.snap(m(f)) - m(f)) * v.tune) / 100 / 12) * up), v.size) : s
    if (!v.harmony && !v.dbl) return [lead]
    const L = lead.slice(), Q = lead.slice(), mix = (d, l, r, ms) => { const o = Math.round((ms * sr) / 1000); for (let i = o; i < d.length; i++) { L[i] += d[i - o] * l; Q[i] += d[i - o] * r } }
    if (v.harmony) { const h = (v.harmony / 100) * .75; mix(this.shift(B, s, (f) => 2 ** ((this.third(m(f), 2) - m(f)) / 12) * up, v.size), h, h * .25, 14); mix(this.shift(B, s, (f) => 2 ** ((this.third(m(f), -3) - m(f)) / 12) * up, v.size), h * .25, h, 23) }
    if (v.dbl) { const h = (v.dbl / 100) * .7; mix(this.shift(B, s, () => 1.007 * up, 1), h, .1 * h, 19); mix(this.shift(B, s, () => .993 * up, 1), .1 * h, h, 31) }
    return [L, Q]
  },
  // Processes what a voice track plays; true when something new was made.
  async prep(P, t) {
    const s = this.sig(t); if (!s) return false
    const use = new Set(P.clips.filter((c) => c.track === t.id && !c.live).flatMap((c) => (c.comp ? c.comp.map((k) => 'lead' + (k + 1)) : [c.buf]))); let did = false
    for (const k of use) { const id = k + '|' + s; if (!Bufs[k] || Bufs[id]) continue; await new Promise((r) => setTimeout(r)); if (this.sig(t) !== s) return did; const old = Object.keys(Bufs).filter((x) => x.startsWith(k + '|')); if (old.length > 5) delete Bufs[old[0]]; addBuf(id, this.render(k, t.voice), Bufs[k].sr); did = true }
    return did
  },
}

const Eng = {
  ctx: null, ch: {}, live: [], playing: false, passes: [],
  init(off) {
    if (this.ctx) return
    const c = (this.ctx = off || new AudioContext({ latencyHint: 'interactive' })); this.off = !!off
    this.master = c.createGain(); this.master.gain.value = .55; this.lim = c.createDynamicsCompressor(); this.lim.threshold.value = -3; this.lim.ratio.value = 20; this.lim.attack.value = .002; this.lim.release.value = .1
    this.man = c.createAnalyser(); this.man.fftSize = 1024
    this.cap = c.createWaveShaper(); this.cap.curve = new Float32Array(2049).map((_, i) => { const x = (i / 1024 - 1), y = Math.abs(x); return Math.sign(x) * (y < .8 ? y : .8 + .17 * Math.tanh((y - .8) / .17)) })
    this.ml = c.createBiquadFilter(); this.ml.type = 'lowshelf'; this.ml.frequency.value = 160; this.mh = c.createBiquadFilter(); this.mh.type = 'highshelf'; this.mh.frequency.value = 6000; this.mg = c.createGain()
    this.master.connect(this.ml).connect(this.mh).connect(this.mg).connect(this.lim).connect(this.cap).connect(this.man).connect(c.destination)
    this.spaces = {}
    for (const [k, len, dec] of [['Room', .5, 9], ['Plate', 1.6, 3.6], ['Hall', 3, 2]]) {
      const b = c.createBuffer(2, c.sampleRate * len, c.sampleRate)
      for (let q = 0; q < 2; q++) { const d = b.getChannelData(q); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-i / c.sampleRate) * dec) }
      const v = c.createConvolver(); v.buffer = b; v.connect(this.master); this.spaces[k] = v
    }
  },
  audio(key) {
    const b = Bufs[key]
    if (!b.ab) { b.ab = this.ctx.createBuffer(b.chans.length, b.chans[0].length, b.sr); b.chans.forEach((d, i) => b.ab.copyToChannel(d, i)) }
    return b.ab
  },
  chan(t) {
    if (this.ch[t.id]) return this.ch[t.id]
    const c = this.ctx, o = { input: c.createGain(), eq: [0, 1, 2, 3].map((i) => { const f = c.createBiquadFilter(); f.type = ['lowshelf', 'peaking', 'peaking', 'highshelf'][i]; f.Q.value = 1; return f }), comp: c.createDynamicsCompressor(), drive: c.createWaveShaper(), dry: c.createGain(), chw: c.createGain(), chd: c.createDelay(.1), lfo: c.createOscillator(), lfg: c.createGain(), del: c.createDelay(2), fb: c.createGain(), dw: c.createGain(), make: c.createGain(), vol: c.createGain(), pan: c.createStereoPanner(), an: c.createAnalyser(), send: {} }
    o.an.fftSize = 1024
    let n = o.input; for (const f of o.eq) n = n.connect(f)
    n = n.connect(o.drive).connect(o.comp).connect(o.make); o.lfo.frequency.value = .7; o.lfg.gain.value = .004; o.chd.delayTime.value = .016; o.chw.gain.value = 0; o.dw.gain.value = 0; o.fb.gain.value = .35; o.lfo.connect(o.lfg).connect(o.chd.delayTime); o.lfo.start()
    n.connect(o.vol); n.connect(o.chd).connect(o.chw).connect(o.vol); o.vol.connect(o.del).connect(o.dw).connect(o.pan); o.del.connect(o.fb).connect(o.del)
    o.vol.connect(o.pan).connect(this.master); o.vol.connect(o.an)
    for (const k in this.spaces) { o.send[k] = c.createGain(); o.send[k].gain.value = 0; o.vol.connect(o.send[k]).connect(this.spaces[k]) }
    return (this.ch[t.id] = o)
  },
  sync(P) {
    if (!this.ctx) return
    const tracks = P.tracks
    const solo = tracks.some((t) => t.solo), now = this.ctx.currentTime, set = (p, v) => (this.off ? (p.value = v) : p.setTargetAtTime(v, now, .015)), M = { Natural: [0, 0, 1], Loud: [1.5, 1.5, 1.9], Warm: [3.5, -3, 1.15], Bright: [-1, 4, 1.15] }[P.master]
    set(this.ml.gain, M[0]); set(this.mh.gain, M[1]); set(this.mg.gain, M[2])
    for (const t of tracks) {
      const o = this.chan(t)
      set(o.vol.gain, t.mute || (solo && !t.solo) ? 0 : t.vol <= -48 ? 0 : 10 ** (t.vol / 20)); set(o.pan.pan, t.pan)
      t.eq.forEach((b, i) => { set(o.eq[i].frequency, b.f); set(o.eq[i].gain, t.eqOn ? b.g : 0) })
      const dr = t.driveOn ? t.drive : 0; if (o.dr !== dr) { o.dr = dr; if (!dr) o.drive.curve = null; else { const k = 1 + dr * .16, cv = new Float32Array(1025); for (let i = 0; i < 1025; i++) cv[i] = Math.tanh((i / 512 - 1) * k) / Math.tanh(k) / (1 + dr * .006); o.drive.curve = cv } }
      set(o.chw.gain, t.chorusOn ? (t.chorus / 100) * .9 : 0); set(o.dw.gain, t.delayOn ? (t.delay / 100) * .7 : 0); set(o.del.delayTime, { '1/8': .5, '1/8 dotted': .75, '1/4': 1 }[t.dtime] * SPB)
      const a = t.compOn ? t.comp / 100 : 0
      set(o.comp.threshold, -40 * a); set(o.comp.ratio, 1 + 7 * a); set(o.make.gain, 1 + a * 1.1)
      for (const k in o.send) set(o.send[k].gain, t.spaceOn && k === t.room ? (t.space / 100) * .28 : 0)
    }
    for (const id in this.ch) if (!tracks.some((t) => t.id == id)) { this.ch[id].pan.disconnect(); for (const k in this.ch[id].send) this.ch[id].send[k].disconnect(); this.ch[id].lfo.stop(); delete this.ch[id] }
  },
  // Schedules every clip between two song positions, in beats.
  pass(P, from, to, at) {
    for (const cl of P.clips) {
      const t = P.tracks.find((x) => x.id === cl.track); if (!t) continue
      const segs = cl.comp ? cl.comp.map((k, i) => ({ buf: 'lead' + (k + 1), a: i * 4, b: i * 4 + 4 })).filter((s) => s.b > cl.off && s.a < cl.off + cl.len).map((s) => { const a = Math.max(s.a, cl.off), b = Math.min(s.b, cl.off + cl.len); return { buf: s.buf, start: cl.start + a - cl.off, len: b - a, off: a } }) : [{ buf: cl.buf, start: cl.start, len: cl.len, off: cl.off }]
      for (const s of segs) {
        const a = Math.max(from, s.start), b = Math.min(to, s.start + s.len); if (b - a < .01 || !Bufs[s.buf]) continue
        const n = this.ctx.createBufferSource(), g = this.ctx.createGain(), w = at + (a - from) * SPB, e = at + (b - from) * SPB
        n.buffer = this.audio(Vox.key(t, s.buf)); g.gain.setValueAtTime(0, w); g.gain.linearRampToValueAtTime(1, w + .004); g.gain.setValueAtTime(1, Math.max(w + .004, e - .006)); g.gain.linearRampToValueAtTime(0, e)
        n.connect(g).connect(this.chan(t).input); n.start(w, (s.off + a - s.start) * SPB); n.stop(e + .01); this.live.push(n)
      }
    }
    this.passes.push({ from, to, at, end: at + (to - from) * SPB })
  },
  shot(d, t) { const b = this.ctx.createBuffer(1, d.length, SR), n = this.ctx.createBufferSource(); b.copyToChannel(d, 0); n.buffer = b; n.connect(t ? this.chan(t).input : this.master); n.start(); return n },
  // Renders the whole graph again, faster than real time.
  async bounce(P, from, to, rate) {
    const e = Object.create(Eng); Object.assign(e, { ctx: null, ch: {}, live: [], passes: [], tmp: null })
    e.init(new OfflineAudioContext(2, Math.ceil((to - from) * SPB * rate + rate * 1.5), rate)); e.sync(P); e.pass(P, from, to, 0); return e.ctx.startRendering()
  },
  click(at, hi) { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.frequency.value = hi ? 1600 : 1100; g.gain.setValueAtTime(.22, at); g.gain.exponentialRampToValueAtTime(.001, at + .05); o.connect(g).connect(this.master); o.start(at); o.stop(at + .06); this.live.push(o) },
  halt() { this.live.forEach((n) => { try { n.stop() } catch {} }); this.live = []; this.passes = [] },
  level(an) { const d = (this.tmp ||= new Float32Array(1024)); an.getFloatTimeDomainData(d); let p = 0; for (let i = 0; i < 1024; i++) { const v = Math.abs(d[i]); if (v > p) p = v } return p },
}

function wav(buf, kind, gain = 1) {
  const n = buf.length, B = { 16: 2, 24: 3, 32: 4 }[kind], size = n * 2 * B, v = new DataView(new ArrayBuffer(44 + size)), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  s(0, 'RIFF'); v.setUint32(4, 36 + size, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, kind === 32 ? 3 : 1, true); v.setUint16(22, 2, true); v.setUint32(24, buf.sampleRate, true); v.setUint32(28, buf.sampleRate * 2 * B, true); v.setUint16(32, 2 * B, true); v.setUint16(34, B * 8, true); s(36, 'data'); v.setUint32(40, size, true)
  const L = buf.getChannelData(0), Q = buf.getChannelData(1); let o = 44
  for (let i = 0; i < n; i++) for (const d of [L, Q]) { const x = d[i] * gain; if (kind === 32) v.setFloat32(o, x, true); else { const c = Math.max(-1, Math.min(1, x)); if (kind === 16) v.setInt16(o, c * 32767, true); else { const q = Math.round(c * 8388607); v.setUint8(o, q & 255); v.setUint8(o + 1, (q >> 8) & 255); v.setUint8(o + 2, (q >> 16) & 255) } } o += B }
  return new Uint8Array(v.buffer)
}
// Uncompressed zip, enough for a folder of WAV files.
function zip(files) {
  const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n }), out = [], cen = []; let off = 0
  for (const [name, d] of files) {
    let c = -1; for (let i = 0; i < d.length; i++) c = T[(c ^ d[i]) & 255] ^ (c >>> 8); c = (c ^ -1) >>> 0
    const nm = new TextEncoder().encode(name), h = (sig, extra) => { const v = new DataView(new ArrayBuffer(sig === 0x04034b50 ? 30 : 46)); let o = 0; const w2 = (x) => { v.setUint16(o, x, true); o += 2 }, w4 = (x) => { v.setUint32(o, x, true); o += 4 }; w4(sig); if (extra) w2(20); w2(20); w2(0x800); w2(0); w2(0); w2(33); w4(c); w4(d.length); w4(d.length); w2(nm.length); w2(0); if (extra) { w2(0); w2(0); w2(0); w4(0); w4(off) } return new Uint8Array(v.buffer) }
    out.push(h(0x04034b50), nm, d); cen.push(h(0x02014b50, true), nm); off += 30 + nm.length + d.length
  }
  const cs = cen.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true)
  return new Blob([...out, ...cen, new Uint8Array(e.buffer)], { type: 'application/zip' })
}
