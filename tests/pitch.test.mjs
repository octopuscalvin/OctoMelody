// node tests/pitch.test.mjs — 用合成「哼歌」測試轉譜
import { transcribe, quantize, detectKey, keyName, noteName, estimateBpm } from '../js/pitch.js';
const sr = 22050, bpm = 100, beat = 60 / bpm;
// 小星星開頭：C C G G A A G(2)  F F E E D D C(2)，跑低 30 cents，夾雜噪音同 vibrato
const mel = [[60,1],[60,1],[67,1],[67,1],[69,1],[69,1],[67,2],[65,1],[65,1],[64,1],[64,1],[62,1],[62,1],[60,2]];
const total = mel.reduce((s, m) => s + m[1], 0) * beat + 1;
const x = new Float32Array(Math.ceil(total * sr));
let t = 0.4, phase = 0;
for (const [m, b] of mel) {
  const dur = b * beat * 0.88, f = 440 * 2 ** ((m - 0.3 - 69 - 12) / 12); // 低八度（男聲）
  const s0 = Math.floor(t * sr), n = Math.floor(dur * sr);
  for (let i = 0; i < n; i++) {
    const tt = i / sr, env = Math.min(1, tt / 0.03) * Math.min(1, (dur - tt) / 0.05);
    const ff = f * (1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * tt)) * (1 + (tt < 0.04 ? -0.03 * (1 - tt / 0.04) : 0));
    phase += 2 * Math.PI * ff / sr;
    x[s0 + i] += 0.3 * env * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase));
  }
  t += b * beat;
}
for (let i = 0; i < x.length; i++) x[i] += (Math.random() - 0.5) * 0.01;
const t1 = Date.now();
const { notes, offset } = transcribe(x, sr);
console.log('time', Date.now() - t1, 'ms; offset', offset.toFixed(2), '; notes', notes.length);
const q = quantize(notes, bpm, { grid: 2 });
console.log(q.map(n => noteName(n.midi) + ':' + n.dur / 4).join(' '));
console.log('key', keyName(detectKey(q)), 'est bpm', estimateBpm(notes));
const exp = mel.map(m => m[0] - 12);
const ok = q.length === exp.length && q.every((n, i) => n.midi === exp[i] && n.dur === mel[i][1] * 4);
console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
