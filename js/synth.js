// 內置合成樂器（離線都用得）+ 播放器 + WAV 編碼
import { midiToFreq } from './pitch.js';
import { audioCtx } from './recorder.js';

export const INSTRUMENTS = {
  piano: '🎹 鋼琴',
  strings: '🎻 弦樂',
  flute: '🪈 長笛',
  guitar: '🎸 結他',
  musicbox: '🎐 音樂盒',
};

function env(g, when, a, peak, decayTo, decayTime) {
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(peak, when + a);
  if (decayTime) g.gain.setTargetAtTime(decayTo, when + a, decayTime);
}

function vibrato(ac, osc, when, depthCents = 7, rate = 5.5, delay = 0.25, stop) {
  const lfo = ac.createOscillator(); lfo.frequency.value = rate;
  const lg = ac.createGain(); lg.gain.setValueAtTime(0, when); lg.gain.linearRampToValueAtTime(depthCents, when + delay + 0.2);
  lfo.connect(lg); lg.connect(osc.detune); lfo.start(when); lfo.stop(stop);
}

// 喺 ac 上安排一粒音
export function scheduleNote(ac, dest, inst, midi, when, dur, vel = 100) {
  const f = midiToFreq(midi);
  const v = (vel / 127) * 0.9;
  const out = ac.createGain(); out.connect(dest);
  const end = when + dur;
  if (inst === 'piano') {
    const parts = [[1, 1], [2, 0.45], [3, 0.25], [4, 0.14], [5, 0.08], [6, 0.05]];
    const relEnd = end + 0.25;
    for (const [h, amp] of parts) {
      if (f * h > 12000) continue;
      const o = ac.createOscillator(); o.type = 'sine';
      o.frequency.value = f * h * (1 + 0.0004 * h * h);
      const g = ac.createGain();
      const decay = Math.max(0.15, (1.6 - Math.log2(f / 130) * 0.25) / h);
      env(g, when, 0.004, amp * v * 0.5, 0.0001, decay);
      g.gain.setTargetAtTime(0.0001, end, 0.08);
      o.connect(g).connect(out); o.start(when); o.stop(relEnd);
    }
  } else if (inst === 'strings') {
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(4000, f * 6); lp.Q.value = 0.5;
    const g = ac.createGain(); lp.connect(g).connect(out);
    env(g, when, 0.12, v * 0.22, v * 0.18, 0.3);
    g.gain.setTargetAtTime(0.0001, end, 0.12);
    for (const det of [-7, 7]) {
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      vibrato(ac, o, when, 8, 5.3, 0.3, end + 0.6);
      o.connect(lp); o.start(when); o.stop(end + 0.6);
    }
  } else if (inst === 'flute') {
    const g = ac.createGain(); g.connect(out);
    env(g, when, 0.06, v * 0.45, v * 0.38, 0.2);
    g.gain.setTargetAtTime(0.0001, end, 0.06);
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const o2 = ac.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f * 2;
    const g2 = ac.createGain(); g2.gain.value = 0.12;
    vibrato(ac, o, when, 10, 5, 0.25, end + 0.4); vibrato(ac, o2, when, 10, 5, 0.25, end + 0.4);
    o.connect(g); o2.connect(g2).connect(g);
    o.start(when); o2.start(when); o.stop(end + 0.4); o2.stop(end + 0.4);
  } else if (inst === 'guitar') {
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1;
    lp.frequency.setValueAtTime(Math.min(6000, f * 12), when);
    lp.frequency.setTargetAtTime(Math.max(400, f * 2), when, 0.25);
    const g = ac.createGain(); lp.connect(g).connect(out);
    env(g, when, 0.003, v * 0.4, 0.0001, 0.9);
    g.gain.setTargetAtTime(0.0001, end, 0.1);
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
    const o2 = ac.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f; o2.detune.value = 4;
    o.connect(lp); o2.connect(lp); o.start(when); o2.start(when); o.stop(end + 0.5); o2.stop(end + 0.5);
  } else { // musicbox
    for (const [h, amp, dec] of [[1, 1, 0.9], [4, 0.25, 0.25], [2.76, 0.12, 0.3]]) {
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f * 2 * h;
      const g = ac.createGain();
      env(g, when, 0.002, amp * v * 0.35, 0.0001, dec);
      o.connect(g).connect(out); o.start(when); o.stop(Math.max(end, when + 1.5) + 0.2);
    }
  }
}

export function scheduleClick(ac, dest, when, accent) {
  const o = ac.createOscillator(); o.type = 'square';
  o.frequency.value = accent ? 1760 : 1100;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
  o.connect(g).connect(dest); o.start(when); o.stop(when + 0.06);
}

function masterChain(ac, dest) {
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4;
  const g = ac.createGain(); g.gain.value = 0.9;
  g.connect(comp).connect(dest);
  return g;
}

// ---------- 播放器 ----------
export class Player {
  constructor() { this.playing = false; this.raf = 0; }

  // notes 以 16 分音符為單位
  play(notes, bpm, inst, opts = {}) {
    this.stop();
    const ac = audioCtx();
    const s16 = 60 / bpm / 4;
    const from = opts.fromStep || 0;
    const sel = notes.filter(n => n.start + n.dur > from).sort((a, b) => a.start - b.start);
    const endStep = opts.toStep != null ? opts.toStep : Math.max(from + 4, ...sel.map(n => n.start + n.dur));
    this.bus = ac.createGain(); this.bus.connect(masterChain(ac, ac.destination));
    const t0 = ac.currentTime + 0.08;
    if (opts.synth !== false) {
      for (const n of sel) {
        if (n.start >= endStep) continue;
        const st = Math.max(n.start, from);
        scheduleNote(ac, this.bus, inst, n.midi, t0 + (st - from) * s16, (Math.min(n.start + n.dur, endStep) - st) * s16 * 0.97, n.vel);
      }
    }
    if (opts.click) {
      for (let s = Math.ceil(from / 4) * 4; s < endStep; s += 4) scheduleClick(ac, this.bus, t0 + (s - from) * s16, s % (opts.barSteps || 16) === 0);
    }
    // 原始錄音同步播放
    if (opts.original) {
      const src = ac.createBufferSource(); src.buffer = opts.original.buffer;
      const og = ac.createGain(); og.gain.value = opts.original.gain ?? 0.9;
      src.connect(og).connect(this.bus);
      const offset = Math.max(0, opts.original.t0 + from * s16);
      src.start(t0, offset);
      this.origSrc = src;
    }
    this.playing = true;
    const totalSec = (endStep - from) * s16;
    const tick = () => {
      if (!this.playing) return;
      const el = ac.currentTime - t0;
      if (opts.onStep) opts.onStep(from + Math.max(0, el) / s16);
      if (el >= totalSec + 0.05) {
        if (opts.loop) { this.play(notes, bpm, inst, opts); return; }
        this.stop(); if (opts.onEnd) opts.onEnd(); return;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  // 只播原始錄音
  playBuffer(buffer, opts = {}) {
    this.stop();
    const ac = audioCtx();
    this.bus = ac.createGain(); this.bus.connect(ac.destination);
    const src = ac.createBufferSource(); src.buffer = buffer; src.connect(this.bus);
    const t0 = ac.currentTime + 0.03;
    src.start(t0); this.origSrc = src; this.playing = true;
    const tick = () => {
      if (!this.playing) return;
      const el = ac.currentTime - t0;
      if (opts.onTime) opts.onTime(el);
      if (el >= buffer.duration) { this.stop(); if (opts.onEnd) opts.onEnd(); return; }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    if (this.origSrc) { try { this.origSrc.stop(); } catch (e) {} this.origSrc = null; }
    if (this.bus) {
      const b = this.bus; const ac = audioCtx();
      b.gain.setTargetAtTime(0, ac.currentTime, 0.02);
      setTimeout(() => { try { b.disconnect(); } catch (e) {} }, 200);
      this.bus = null;
    }
  }
}

// 試聽一粒音（編輯時用）
export function previewNote(inst, midi) {
  const ac = audioCtx();
  const g = masterChain(ac, ac.destination);
  scheduleNote(ac, g, inst, midi, ac.currentTime + 0.01, 0.35, 100);
}

// ---------- 離線渲染 → WAV ----------
export async function renderNotes(notes, bpm, inst, sr = 44100) {
  const s16 = 60 / bpm / 4;
  const end = Math.max(4, ...notes.map(n => n.start + n.dur));
  const len = Math.ceil((end * s16 + 1.5) * sr);
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const oac = new OAC(1, len, sr);
  const bus = masterChain(oac, oac.destination);
  for (const n of notes) scheduleNote(oac, bus, inst, n.midi, 0.05 + n.start * s16, n.dur * s16 * 0.97, n.vel);
  const buf = await oac.startRendering();
  return buf.getChannelData(0);
}

export function encodeWav(pcm, sr) {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE');
  w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

// 解返我哋自己存嘅 16-bit WAV
export async function decodeWav(blob) {
  const ab = await blob.arrayBuffer();
  const v = new DataView(ab);
  let o = 12, sr = 22050, dataOff = 44, dataLen = ab.byteLength - 44;
  while (o + 8 <= ab.byteLength) {
    const id = String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    const sz = v.getUint32(o + 4, true);
    if (id === 'fmt ') sr = v.getUint32(o + 12, true);
    if (id === 'data') { dataOff = o + 8; dataLen = Math.min(sz, ab.byteLength - dataOff); break; }
    o += 8 + sz + (sz % 2);
  }
  const n = Math.floor(dataLen / 2);
  const pcm = new Float32Array(n);
  for (let i = 0; i < n; i++) pcm[i] = v.getInt16(dataOff + i * 2, true) / 0x8000;
  return { pcm, sampleRate: sr };
}

export function pcmToBuffer(pcm, sr) {
  const ac = audioCtx();
  const b = ac.createBuffer(1, pcm.length, sr);
  b.getChannelData(0).set(pcm);
  return b;
}
