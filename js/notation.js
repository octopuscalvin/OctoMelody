// 五線譜 SVG 渲染（單旋律、4/4 或 3/4 拍）
import { keyFifths } from './pitch.js';

const GAP = 10;               // 線距
const HALF = GAP / 2;
const VALUES = [16, 12, 8, 6, 4, 3, 2, 1];
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];   // F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];    // B E A D G C F
const KS_SHARP_TREBLE = [38, 35, 39, 36, 33, 37, 34];
const KS_FLAT_TREBLE = [34, 37, 33, 36, 32, 35, 31];
// pc → [letter(0=C..6=B), acc]
const SPELL_SHARP = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]];
const SPELL_FLAT = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];

export function spell(midi, fifths) {
  const pc = ((midi % 12) + 12) % 12;
  const [letter, acc] = (fifths < 0 ? SPELL_FLAT : SPELL_SHARP)[pc];
  const oct = Math.floor(midi / 12) - 1;
  return { letter, acc, oct, dia: oct * 7 + letter };
}

export function keyAccMap(fifths) {
  const m = [0, 0, 0, 0, 0, 0, 0];
  if (fifths > 0) for (let i = 0; i < fifths; i++) m[SHARP_ORDER[i]] = 1;
  if (fifths < 0) for (let i = 0; i < -fifths; i++) m[FLAT_ORDER[i]] = -1;
  return m;
}

// pos 係小節入面嘅位置；barSteps 16 = 4/4，12 = 3/4
function decompose(pos, dur, barSteps = 16) {
  const out = [];
  const ok8 = p => (barSteps === 12 ? p % 4 === 0 : p % 8 === 0);   // 3/4 二分音符可以喺第 1 或第 2 拍開始
  while (dur > 0) {
    let lim = dur;
    const inBeat = pos % 4;
    if (inBeat !== 0) lim = Math.min(dur, 4 - inBeat);
    const v = VALUES.find(x => x <= lim && !(x === 16 && pos !== 0) && !(x === 12 && pos !== 0) && !(x === 8 && !ok8(pos)) && !(x === 6 && pos % 4 !== 0));
    out.push(v); pos += v; dur -= v;
  }
  return out;
}

// 將音符拆成每小節嘅事件（音符/休止符，含連音線）
export function buildMeasures(notes, beats = 4) {
  const STEPS_PER_BAR = beats * 4;
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  const end = Math.max(STEPS_PER_BAR, ...sorted.map(n => n.start + n.dur));
  const nBars = Math.ceil(end / STEPS_PER_BAR);
  const bars = Array.from({ length: nBars }, () => []);
  let pos = 0;
  const pushSpan = (start, dur, note) => {
    let s = start, d = dur, first = true;
    while (d > 0) {
      const bar = Math.floor(s / STEPS_PER_BAR);
      const inBar = s - bar * STEPS_PER_BAR;
      const take = Math.min(d, STEPS_PER_BAR - inBar);
      const pieces = decompose(inBar, take, STEPS_PER_BAR);
      let p = inBar;
      for (const v of pieces) {
        bars[bar].push({ pos: p, dur: v, note, tieStart: false, cont: !first });
        first = false; p += v;
      }
      s += take; d -= take;
    }
  };
  for (const n of sorted) {
    if (n.start > pos) pushSpan(pos, n.start - pos, null);
    const st = Math.max(n.start, pos);
    const du = n.start + n.dur - st;
    if (du > 0) pushSpan(st, du, n);
    pos = Math.max(pos, n.start + n.dur);
  }
  if (pos < nBars * STEPS_PER_BAR) pushSpan(pos, nBars * STEPS_PER_BAR - pos, null);
  // 標記連音線起點
  for (let b = 0; b < bars.length; b++) for (let i = 0; i < bars[b].length; i++) {
    const e = bars[b][i];
    const nx = bars[b][i + 1] || (bars[b + 1] && bars[b + 1][0]);
    if (e.note && nx && nx.note === e.note && nx.cont) e.tieStart = true;
  }
  return bars;
}

const evWidth = d => 16 + 9 * Math.log2(1 + d);

export function chooseClef(notes) {
  if (!notes.length) return 'treble';
  const ms = notes.map(n => n.midi).sort((a, b) => a - b);
  return ms[ms.length >> 1] < 57 ? 'bass' : 'treble';
}

export function renderStaff(notes, key, opts = {}) {
  const width = Math.max(280, opts.width || 600);
  const fifths = keyFifths(key);
  const clef = opts.clef || chooseClef(notes);
  const bottomDia = clef === 'treble' ? 30 : 18;  // E4 / G2
  const middleDia = bottomDia + 4;
  const ksShift = clef === 'treble' ? 0 : -14;
  const kAcc = keyAccMap(fifths);
  const beats = opts.beats === 3 ? 3 : 4;
  const bars = buildMeasures(notes, beats);

  // ----- 排版：每行放幾多小節 -----
  const ksW = Math.abs(fifths) * 9;
  const headW = first => 34 + ksW + (first ? 22 : 0) + 8;
  const barNat = bars.map(b => 10 + b.reduce((s, e) => s + evWidth(e.dur), 0));
  const lines = [];
  let cur = [], curW = headW(true);
  bars.forEach((b, i) => {
    if (cur.length && curW + barNat[i] > width - 8) { lines.push(cur); cur = []; curW = headW(false); }
    cur.push(i); curW += barNat[i];
  });
  if (cur.length) lines.push(cur);

  let svg = '';
  let y = 0;
  const noteEls = [];
  lines.forEach((line, li) => {
    const hw = headW(li === 0);
    const nat = line.reduce((s, i) => s + barNat[i], 0);
    const isLast = li === lines.length - 1;
    const scale = isLast && nat < (width - hw) * 0.7 ? 1 : (width - hw - 6) / nat;
    // 計呢行要幾高（加線）
    let minDia = bottomDia, maxDia = bottomDia + 8;
    for (const i of line) for (const e of bars[i]) if (e.note) {
      const sp = spell(e.note.midi, fifths);
      minDia = Math.min(minDia, sp.dia - (sp.dia < middleDia ? 0 : 7));
      maxDia = Math.max(maxDia, sp.dia + (sp.dia < middleDia ? 7 : 0));
    }
    const top = y + 16 + Math.max(0, (maxDia - (bottomDia + 8))) * HALF + 8;
    const staffBottom = top + 4 * GAP;
    const yOf = dia => staffBottom - (dia - bottomDia) * HALF;
    let g = '';
    const lineEnd = isLast && scale === 1 ? hw + nat : width - 6;
    for (let k = 0; k < 5; k++) g += `<line class="sl" x1="4" x2="${lineEnd}" y1="${top + k * GAP}" y2="${top + k * GAP}"/>`;
    // 譜號
    g += clef === 'treble'
      ? `<text class="clef" x="6" y="${top + 3.3 * GAP}" font-size="${GAP * 4.4}">𝄞</text>`
      : `<text class="clef" x="6" y="${top + 1.05 * GAP}" font-size="${GAP * 4}">𝄢</text>`;
    // 調號
    let x = 36;
    const ksList = fifths > 0 ? KS_SHARP_TREBLE.slice(0, fifths) : KS_FLAT_TREBLE.slice(0, -fifths);
    for (const d of ksList) {
      g += accSvg(fifths > 0 ? 1 : -1, x, yOf(d + ksShift)); x += 9;
    }
    x = 34 + ksW + 4;
    if (li === 0) {
      g += `<text class="ts" x="${x}" y="${top + 2 * GAP - 1}">${beats}</text><text class="ts" x="${x}" y="${top + 4 * GAP - 1}">4</text>`;
      x += 22;
    }
    x = hw;
    for (const bi of line) {
      const state = {};
      const bw = barNat[bi] * scale;
      let ex = x + 8 * scale;
      if (opts.showBarNum !== false) g += `<text class="bn" x="${x + 1}" y="${top - 5}">${bi + 1}</text>`;
      for (const e of bars[bi]) {
        const w = evWidth(e.dur) * scale;
        const cx = ex + 6;
        if (!e.note) g += restSvg(cx, top, e.dur);
        else {
          const sp = spell(e.note.midi, fifths);
          const k = sp.letter + '_' + sp.oct;
          const cur = k in state ? state[k] : kAcc[sp.letter];
          let accTxt = '';
          if (!e.cont && cur !== sp.acc) { accTxt = 'y'; }
          state[k] = sp.acc;
          const ny = yOf(sp.dia);
          const up = sp.dia < middleDia;
          let ng = '';
          // 加線
          for (let d = bottomDia - 2; d >= sp.dia; d -= 2) ng += `<line class="ll" x1="${cx - 9}" x2="${cx + 9}" y1="${yOf(d)}" y2="${yOf(d)}"/>`;
          for (let d = bottomDia + 10; d <= sp.dia; d += 2) ng += `<line class="ll" x1="${cx - 9}" x2="${cx + 9}" y1="${yOf(d)}" y2="${yOf(d)}"/>`;
          if (accTxt) ng += accSvg(sp.acc, cx - 18, ny);
          const base = e.dur >= 12 ? 16 : e.dur >= 6 ? 8 : e.dur >= 3 ? 4 : e.dur >= 2 ? 2 : 1;
          const dotted = [12, 6, 3].includes(e.dur);
          const hollow = base >= 8;
          ng += `<ellipse class="nh${hollow ? ' hollow' : ''}" cx="${cx}" cy="${ny}" rx="${base === 16 ? 6.4 : 5.6}" ry="4.3" transform="rotate(-20 ${cx} ${ny})"/>`;
          if (base < 16) {
            const sx = up ? cx + 5.1 : cx - 5.1;
            const sy2 = up ? ny - 32 : ny + 32;
            ng += `<line class="stem" x1="${sx}" x2="${sx}" y1="${ny + (up ? -1 : 1)}" y2="${sy2}"/>`;
            const flags = base === 2 ? 1 : base === 1 ? 2 : 0;
            for (let f = 0; f < flags; f++) {
              const fy = sy2 + (up ? f * 7 : -f * 7);
              ng += up
                ? `<path class="flag" d="M${sx} ${fy} c 1 6 9 8 8 18 c 1 -7 -4 -10 -8 -12 z"/>`
                : `<path class="flag" d="M${sx} ${fy} c 1 -6 9 -8 8 -18 c 1 7 -4 10 -8 12 z"/>`;
            }
          }
          if (dotted) {
            const dy = (sp.dia - bottomDia) % 2 === 0 ? ny - HALF : ny;
            ng += `<circle class="dot" cx="${cx + 10}" cy="${dy}" r="1.8"/>`;
          }
          if (e.tieStart) {
            const nx = cx + w;
            const ty = up ? ny + 7 : ny - 7;
            const c = up ? 7 : -7;
            ng += `<path class="tie" d="M${cx + 3} ${ty} Q ${(cx + nx) / 2} ${ty + c} ${Math.min(nx - 3, lineEnd)} ${ty}"/>`;
          }
          const sel = opts.selectedId === e.note.id ? ' sel' : '';
          g += `<g class="note${sel}" data-id="${e.note.id}">${ng}<rect class="hit" x="${cx - 9}" y="${ny - 12}" width="18" height="24"/></g>`;
          noteEls.push({ id: e.note.id, x: cx, y: ny });
        }
        ex += w;
      }
      x += bw;
      const final = bi === bars.length - 1;
      g += `<line class="bar" x1="${x}" x2="${x}" y1="${top}" y2="${staffBottom}"/>`;
      if (final) g += `<line class="bar thick" x1="${x + 3}" x2="${x + 3}" y1="${top}" y2="${staffBottom}"/>`;
    }
    svg += g;
    const bottom = staffBottom + 14 + Math.max(0, bottomDia - minDia) * HALF;
    y = bottom;
  });
  const height = Math.ceil(y + 6);
  return {
    svg: `<svg class="staff" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${svg}</svg>`,
    height, noteEls, clef,
  };
}

// 升降還原記號用 SVG 畫（唔靠字型，所有裝置位置一致）；y = 音符所在線／間嘅中心
function accSvg(acc, x, y) {
  if (acc === -1) return `<path class="accp" d="M${x + 1} ${y - 13} L${x + 1} ${y + 4.5}"/><path class="accb" d="M${x + 1} ${y + 4.5} C${x + 9} ${y + 0.5} ${x + 8} ${y - 5} ${x + 1} ${y - 1.5}"/>`;
  if (acc === 1) return `<path class="accp" d="M${x + 2.5} ${y - 8.5} L${x + 2.5} ${y + 9.5} M${x + 6} ${y - 9.5} L${x + 6} ${y + 8.5}"/><path class="accs" d="M${x} ${y - 1.8} L${x + 8.5} ${y - 4.3} M${x} ${y + 4.3} L${x + 8.5} ${y + 1.8}"/>`;
  return `<path class="accp" d="M${x + 1} ${y - 9.5} L${x + 1} ${y + 3.8} M${x + 6.5} ${y - 3.8} L${x + 6.5} ${y + 9.5}"/><path class="accs" d="M${x + 1} ${y - 1.6} L${x + 6.5} ${y - 3.6} M${x + 1} ${y + 3.6} L${x + 6.5} ${y + 1.6}"/>`;
}

function restSvg(cx, top, dur) {
  const base = dur >= 12 ? 16 : dur >= 6 ? 8 : dur >= 3 ? 4 : dur >= 2 ? 2 : 1;
  const dotted = [12, 6, 3].includes(dur);
  let s = '';
  if (base === 16) s = `<rect class="rest" x="${cx - 6}" y="${top + GAP}" width="12" height="5"/>`;
  else if (base === 8) s = `<rect class="rest" x="${cx - 6}" y="${top + 2 * GAP - 5}" width="12" height="5"/>`;
  else if (base === 4) s = `<path class="rest" d="M${cx - 2} ${top + 6} l5 7 l-4 6 l5 7 c-4 -2 -7 0 -4 5 c-6 -3 -5 -10 1 -8 l-5 -6 l4 -6 z"/>`;
  else {
    const y0 = top + GAP + 3;
    s = `<circle class="rest" cx="${cx - 3}" cy="${y0}" r="2.4"/><path class="reststroke" d="M${cx - 3} ${y0 + 1.5} q5 1 7 -3 l-6 ${base === 1 ? 26 : 18}"/>`;
    if (base === 1) s += `<circle class="rest" cx="${cx - 5}" cy="${y0 + 8}" r="2.4"/><path class="reststroke" d="M${cx - 5} ${y0 + 9.5} q5 1 7.5 -3"/>`;
  }
  if (dotted) s += `<circle class="dot" cx="${cx + 9}" cy="${top + 1.5 * GAP}" r="1.8"/>`;
  return s;
}
