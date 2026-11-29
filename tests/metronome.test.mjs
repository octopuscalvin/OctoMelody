// node tests/metronome.test.mjs — 節拍器聲／震動漏入咪，轉譜時遮走會唔會更準
import { transcribe, quantize, noteName } from '../js/pitch.js';
const sr = 22050, bpm = 100, beat = 60 / bpm, lead = 4 * beat; // 預備 4 拍
const mel = [[60,1],[60,1],[67,1],[67,1],[69,1],[69,1],[67,2],[65,1],[65,1],[64,1],[64,1],[62,1],[62,1],[60,2]];
const beats = mel.reduce((s, m) => s + m[1], 0);
const total = lead + beats * beat + 2;
const exp = mel.map(m => m[0] - 12);

function hum() {
  const x = new Float32Array(Math.ceil(total * sr));
  let t = lead, phase = 0;
  for (const [m, b] of mel) {
    const dur = b * beat * 0.92, f = 440 * 2 ** ((m - 0.3 - 69 - 12) / 12);
    const s0 = Math.floor(t * sr), n = Math.floor(dur * sr);
    for (let i = 0; i < n; i++) {
      const tt = i / sr, env = Math.min(1, tt / 0.03) * Math.min(1, (dur - tt) / 0.05);
      phase += 2 * Math.PI * f * (1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * tt)) / sr;
      x[s0 + i] += +(process.env.VOICE || 0.15) * env * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase));
    }
    t += b * beat;
  }
  for (let i = 0; i < x.length; i++) x[i] += (Math.random() - 0.5) * 0.01;
  return x;
}
const pulseTimes = [];
for (let t = 0; t < total - 0.2; t += beat) pulseTimes.push(t);

// 喇叭「嗒」聲：方波，經 40ms 延遲先入咪
function addClicks(x, lat = 0.04, amp = +(process.env.CLICK || 0.6)) {
  pulseTimes.forEach((p, k) => {
    const f = k % 4 === 0 ? 1760 : 1100, s0 = Math.floor((p + lat) * sr);
    for (let i = 0; i < 0.05 * sr; i++) { const tt = i / sr; x[s0 + i] += amp * Math.exp(-tt / 0.012) * Math.sign(Math.sin(2 * Math.PI * f * tt)); }
  });
}
// 手機震動：約 170Hz 嗡嗡聲（線性馬達），30ms，揸住部機比較細聲
function addBuzz(x, lat = 0.02, amp = +(process.env.BUZZ || 0.4)) {
  pulseTimes.forEach((p, k) => {
    const len = k % 4 === 0 ? 0.045 : 0.025, s0 = Math.floor((p + lat) * sr);
    for (let i = 0; i < (len + 0.02) * sr; i++) {
      const tt = i / sr, env = Math.min(1, tt / 0.005) * (tt < len ? 1 : Math.exp(-(tt - len) / 0.006));
      x[s0 + i] += amp * env * (Math.sin(2 * Math.PI * 172 * tt) + 0.4 * Math.sin(2 * Math.PI * 344 * tt));
    }
  });
}

function score(x, mask) {
  const { notes } = transcribe(x, sr, { mask });
  const q = quantize(notes, bpm, { grid: 2, t0: lead });
  const ok = q.length === exp.length && q.every((n, i) => n.midi === exp[i] && n.dur === mel[i][1] * 4 && n.start === mel.slice(0, i).reduce((s, m) => s + m[1] * 4, 0));
  return { ok, txt: q.map(n => noteName(n.midi) + ':' + n.dur / 4).join(' ') };
}

let allOk = true;
const cases = [
  ['冇節拍聲', hum(), null],
  ['喇叭嗒嗒聲', (() => { const x = hum(); addClicks(x); return x; })(), pulseTimes.map(p => [p + 0.04 - 0.02, p + 0.04 + 0.13])],
  ['手機震動', (() => { const x = hum(); addBuzz(x); return x; })(), pulseTimes.map(p => [p - 0.01, p + 0.12])],
];
for (const [name, x, mask] of cases) {
  const raw = score(x, null);
  const fixed = mask ? score(x, mask) : raw;
  console.log(`${name}\n  唔遮：${raw.ok ? 'OK ' : 'ERR'} ${raw.txt}\n  遮走：${fixed.ok ? 'OK ' : 'ERR'} ${fixed.txt}`);
  allOk = allOk && fixed.ok;
}
console.log(allOk ? 'PASS' : 'FAIL'); process.exit(allOk ? 0 : 1);
