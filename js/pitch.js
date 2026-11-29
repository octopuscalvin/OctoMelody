// 音高偵測（YIN）+ 分音符 + 量化 + 估調性
// 純函數，冇 DOM 依賴，可以喺 Node 度測試

export const A4 = 440;
export const freqToMidi = f => 69 + 12 * Math.log2(f / A4);
export const midiToFreq = m => A4 * Math.pow(2, (m - 69) / 12);

const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export function noteName(midi, useFlats = false) {
  const pc = ((midi % 12) + 12) % 12;
  return (useFlats ? FLAT : SHARP)[pc] + (Math.floor(midi / 12) - 1);
}

// ---------- YIN ----------
// 回傳 { f0, aperiodicity }，f0 = 0 代表無音高
export function yin(buf, sr, opts = {}) {
  const minF = opts.minF || 65, maxF = opts.maxF || 1100, thr = opts.threshold || 0.15;
  const W = opts.W || Math.floor(buf.length / 2);
  const tauMin = Math.max(2, Math.floor(sr / maxF));
  const tauMax = Math.min(buf.length - W - 1, Math.ceil(sr / minF));
  if (tauMax <= tauMin + 2) return { f0: 0, aperiodicity: 1 };
  const d = new Float32Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    let s = 0;
    for (let j = 0; j < W; j++) { const x = buf[j] - buf[j + tau]; s += x * x; }
    d[tau] = s;
  }
  // 累積平均正規化
  const dp = new Float32Array(tauMax + 2);
  dp[0] = 1; let run = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) { run += d[tau]; dp[tau] = run > 0 ? d[tau] * tau / run : 1; }
  let tauEst = -1;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (dp[tau] < thr) {
      while (tau + 1 <= tauMax && dp[tau + 1] < dp[tau]) tau++;
      tauEst = tau; break;
    }
  }
  if (tauEst < 0) {
    // 搵唔到低於門檻嘅，用全局最小值（較低信心）
    let mi = tauMin;
    for (let tau = tauMin; tau <= tauMax; tau++) if (dp[tau] < dp[mi]) mi = tau;
    if (dp[mi] > 0.35) return { f0: 0, aperiodicity: dp[mi] };
    tauEst = mi;
  }
  // 拋物線插值
  let better = tauEst;
  if (tauEst > 1 && tauEst < tauMax + 1) {
    const a = dp[tauEst - 1], b = dp[tauEst], c = dp[tauEst + 1];
    const den = a + c - 2 * b;
    if (den !== 0) better = tauEst + (a - c) / (2 * den);
  }
  return { f0: sr / better, aperiodicity: dp[tauEst] };
}

export function rms(buf, start = 0, len = buf.length) {
  let s = 0;
  for (let i = start; i < start + len && i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / len);
}

// ---------- 逐格分析 ----------
export function analyzeFrames(samples, sr, opts = {}) {
  const win = opts.win || Math.round(sr * 0.0465); // ~46ms
  const hop = opts.hop || Math.round(sr * 0.0116); // ~11.6ms
  const frames = [];
  for (let i = 0; i + win <= samples.length; i += hop) {
    const seg = samples.subarray(i, i + win);
    const r = rms(seg);
    frames.push({ t: (i + win / 2) / sr, rms: r, f0: 0, ap: 1, seg: i });
  }
  if (!frames.length) return { frames, hop: hop / sr };
  // 自適應音量門檻
  const sorted = frames.map(f => f.rms).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.15)];
  const peak = sorted[Math.floor(sorted.length * 0.98)];
  const gate = Math.max(floor * 2.5, peak * 0.06, 0.002);
  for (const f of frames) {
    if (f.rms < gate) continue;
    const r = yin(samples.subarray(f.seg, f.seg + win), sr, { W: Math.floor(win / 2) });
    if (r.f0 > 0 && r.aperiodicity < 0.3) { f.f0 = r.f0; f.ap = r.aperiodicity; }
  }
  for (const f of frames) { f.midi = f.f0 > 0 ? freqToMidi(f.f0) : NaN; delete f.seg; }
  return { frames, hop: hop / sr, gate, peak };
}

function median(arr) {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ---------- 分音符 ----------
export function segmentNotes(frames, hop, opts = {}) {
  const minDur = opts.minDur || 0.07;
  const n = frames.length;
  const m = frames.map(f => f.midi);
  // 修正八度錯誤：同附近中位數差約 12 半音就拉返
  for (let i = 0; i < n; i++) {
    if (isNaN(m[i])) continue;
    const near = [];
    for (let k = Math.max(0, i - 6); k <= Math.min(n - 1, i + 6); k++) if (k !== i && !isNaN(m[k])) near.push(m[k]);
    if (near.length < 3) continue;
    const md = median(near);
    const diff = m[i] - md;
    if (Math.abs(Math.abs(diff) - 12) < 1.2) m[i] -= 12 * Math.sign(diff);
  }
  // 中位數平滑（只喺有聲段入面）
  const sm = m.slice();
  for (let i = 0; i < n; i++) {
    if (isNaN(m[i])) continue;
    const w = [];
    for (let k = i - 2; k <= i + 2; k++) if (k >= 0 && k < n && !isNaN(m[k])) w.push(m[k]);
    sm[i] = median(w);
  }
  // 填補短暫失聲（≤2格）
  for (let i = 1; i < n - 1; i++) {
    if (!isNaN(sm[i])) continue;
    let j = i; while (j < n && isNaN(sm[j])) j++;
    if (j - i <= 2 && i > 0 && j < n && !isNaN(sm[i - 1]) && Math.abs(sm[i - 1] - sm[j]) < 1) {
      for (let k = i; k < j; k++) { sm[k] = (sm[i - 1] + sm[j]) / 2; frames[k]._filled = true; }
    }
    i = j;
  }

  const notes = [];
  let cur = null;
  const close = (endIdx, reason) => {
    if (!cur) return;
    const vals = cur.vals;
    const startT = frames[cur.start].t - hop / 2;
    const endT = frames[endIdx].t + hop / 2;
    if (endT - startT >= minDur && vals.length >= 3) {
      // 用中間部分計音高（避開滑音頭尾）
      const a = Math.floor(vals.length * 0.2), b = Math.ceil(vals.length * 0.85);
      const core = vals.slice(a, Math.max(b, a + 1));
      notes.push({ t: startT, d: endT - startT, midiF: median(core), split: reason || 'gap' });
    }
    cur = null;
  };

  let pitchDev = 0, peakR = 0, dipIdx = -1, dipR = Infinity;
  for (let i = 0; i < n; i++) {
    const v = sm[i];
    if (isNaN(v)) { close(i - 1, 'gap'); continue; }
    if (!cur) { cur = { start: i, vals: [v] }; pitchDev = 0; peakR = frames[i].rms; dipIdx = -1; dipR = Infinity; continue; }
    const ref = median(cur.vals.slice(-12));
    // 音高轉變
    if (Math.abs(v - ref) > 0.7) pitchDev++; else pitchDev = 0;
    if (pitchDev >= 3) {
      const splitAt = i - pitchDev + 1;
      cur.vals = cur.vals.slice(0, cur.vals.length - (pitchDev - 1));
      close(splitAt - 1, 'pitch');
      cur = { start: splitAt, vals: sm.slice(splitAt, i + 1) };
      pitchDev = 0; peakR = frames[i].rms; dipIdx = -1; dipR = Infinity;
      continue;
    }
    // 音量重新起音（例如「嗒嗒嗒」同一個音）
    const r = frames[i].rms;
    if (r > peakR) peakR = r;
    if (r < peakR * 0.5 && r < dipR) { dipR = r; dipIdx = i; }
    if (dipIdx > 0 && r > peakR * 0.8 && r > dipR * 2 && i - dipIdx >= 2 && dipIdx - cur.start >= 4) {
      const keep = dipIdx - cur.start;
      cur.vals = cur.vals.slice(0, keep);
      close(dipIdx - 1, 'onset');
      cur = { start: dipIdx, vals: sm.slice(dipIdx, i + 1) };
      peakR = r; dipIdx = -1; dipR = Infinity; pitchDev = 0;
      continue;
    }
    cur.vals.push(v);
  }
  close(n - 1, 'gap');
  return notes;
}

// 估計整體走音偏差（例如成首歌都低咗 30 cents）
export function tuningOffset(notes) {
  if (!notes.length) return 0;
  // 用加權圓形平均，避免 ±0.5 邊界問題
  let sx = 0, sy = 0;
  for (const nt of notes) {
    const ang = 2 * Math.PI * nt.midiF;
    sx += Math.cos(ang) * nt.d; sy += Math.sin(ang) * nt.d;
  }
  const off = Math.atan2(sy, sx) / (2 * Math.PI);
  return Math.abs(off) < 0.5 ? off : 0;
}

// 秒 → 音符（midi 整數）
export function finalizeNotes(rawNotes, offset) {
  const out = rawNotes.map(n => ({ t: n.t, d: n.d, midi: Math.round(n.midiF - offset), cents: Math.round((n.midiF - offset - Math.round(n.midiF - offset)) * 100), split: n.split }));
  // 合併因音高抖動而被切開嘅相同音
  const merged = [];
  for (const n of out) {
    const p = merged[merged.length - 1];
    if (p && n.split === 'pitch' && p.midi === n.midi && n.t - (p.t + p.d) < 0.05) { p.d = n.t + n.d - p.t; continue; }
    merged.push({ ...n });
  }
  return merged;
}

// ---------- 量化 ----------
// notes: [{t,d,midi}]（秒）→ [{start,dur,midi}]（以 16 分音符為單位）
export function quantize(notes, bpm, opts = {}) {
  const grid = opts.grid || 2; // 2 = 8 分音符, 1 = 16 分音符
  const s16 = 60 / bpm / 4;
  if (!notes.length) return [];
  const t0 = opts.t0 != null ? opts.t0 : notes[0].t;
  const q = [];
  for (const n of notes) {
    let st = Math.round((n.t - t0) / s16 / grid) * grid;
    let en = Math.round((n.t + n.d - t0) / s16 / grid) * grid;
    if (st < 0) st = 0;
    if (en <= st) en = st + grid;
    q.push({ start: st, dur: en - st, midi: n.midi });
  }
  // 解決重疊
  const out = [];
  for (const n of q) {
    const p = out[out.length - 1];
    if (p) {
      if (n.start <= p.start) n.start = p.start + grid;
      if (n.start < p.start + p.dur) p.dur = n.start - p.start;
      // 細小空隙（≤ 一格）就連埋，譜會乾淨啲
      const gap = n.start - (p.start + p.dur);
      if (gap > 0 && gap <= grid && !opts.keepGaps) p.dur += gap;
    }
    if (n.dur <= 0) n.dur = grid;
    out.push(n);
  }
  return out.map((n, i) => ({ id: 'n' + i + Math.random().toString(36).slice(2, 6), start: n.start, dur: n.dur, midi: n.midi, vel: 100 }));
}

// 粗略估速度（冇開節拍器時用）
export function estimateBpm(notes) {
  if (notes.length < 4) return null;
  const on = notes.map(n => n.t - notes[0].t);
  let best = null;
  for (let bpm = 60; bpm <= 160; bpm += 1) {
    const e8 = 60 / bpm / 2;
    let err = 0;
    for (const t of on) { const x = t / e8; err += Math.abs(x - Math.round(x)); }
    err /= on.length;
    // 偏好 80–120
    const prior = 1 + 0.15 * Math.abs(Math.log2(bpm / 100));
    const score = err * prior;
    if (!best || score < best.score) best = { bpm, score };
  }
  return best.bpm;
}

// ---------- 調性 ----------
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function corr(a, b) {
  const ma = a.reduce((s, x) => s + x, 0) / 12, mb = b.reduce((s, x) => s + x, 0) / 12;
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? n / Math.sqrt(da * db) : 0;
}
export function detectKey(notes) {
  const h = new Array(12).fill(0);
  for (const n of notes) h[((n.midi % 12) + 12) % 12] += (n.dur || n.d || 1);
  if (h.every(x => x === 0)) return { tonic: 0, mode: 'major' };
  let best = { r: -2 };
  for (let t = 0; t < 12; t++) {
    const rot = i => h[(i + t) % 12];
    const hr = Array.from({ length: 12 }, (_, i) => rot(i));
    const rM = corr(hr, MAJ), rm = corr(hr, MIN);
    if (rM > best.r) best = { r: rM, tonic: t, mode: 'major' };
    if (rm > best.r) best = { r: rm, tonic: t, mode: 'minor' };
  }
  return { tonic: best.tonic, mode: best.mode };
}

// 調號：升降記號數（正 = 升，負 = 降）
const FIFTHS_MAJ = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: -5, 8: -4, 3: -3, 10: -2, 5: -1 };
export function keyFifths(key) {
  const majTonic = key.mode === 'minor' ? (key.tonic + 3) % 12 : key.tonic;
  return FIFTHS_MAJ[majTonic];
}
export function keyName(key) {
  const f = keyFifths(key);
  const names = f < 0 ? FLAT : SHARP;
  return names[key.tonic] + (key.mode === 'minor' ? ' 小調' : ' 大調');
}

// 一條龍：PCM → 音符（秒）
// 節拍器（聲／震動）響嘅時間會漏入咪：將呢啲時間段嘅分析格當冇聽到，用前後嘅音補返
// mask: [[開始秒, 結束秒], ...]
export function repairMasked(frames, mask) {
  if (!mask || !mask.length || !frames.length) return 0;
  const n = frames.length;
  const bad = new Uint8Array(n);
  for (const [a, b] of mask) for (let i = 0; i < n; i++) if (frames[i].t >= a && frames[i].t <= b) bad[i] = 1;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (!bad[i]) continue;
    let j = i; while (j < n && bad[j]) j++;
    const prev = i > 0 ? frames[i - 1] : null, next = j < n ? frames[j] : null;
    const pv = prev && prev.f0 > 0, nv = next && next.f0 > 0;
    for (let k = i; k < j; k++) {
      const f = frames[k];
      // 下一格有聲就當新音喺遮咗嗰度開始（人通常喺拍子上開聲）；否則延續上一粒音；兩邊都冇聲就當靜音
      const src = nv ? next : pv ? prev : null;
      if (src) { f.f0 = src.f0; f.midi = src.midi; f.ap = src.ap; f.rms = src.rms; }
      else { f.f0 = 0; f.midi = NaN; f.ap = 1; f.rms = Math.min(f.rms, prev ? prev.rms : f.rms, next ? next.rms : f.rms); }
      count++;
    }
    i = j;
  }
  return count;
}

export function transcribe(samples, sr, opts = {}) {
  const { frames, hop } = analyzeFrames(samples, sr);
  repairMasked(frames, opts.mask);
  const raw = segmentNotes(frames, hop);
  const offset = tuningOffset(raw);
  const notes = finalizeNotes(raw, offset);
  return { notes, offset, frames };
}
