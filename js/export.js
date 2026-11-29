// 匯出：MIDI、ABC 樂譜文字、AI 創作簡報、備份
import { keyFifths, keyName, noteName } from './pitch.js';
import { buildMeasures, spell, keyAccMap } from './notation.js';

export const GM_PROGRAM = { piano: 0, strings: 48, flute: 73, guitar: 24, musicbox: 10 };
const PPQ = 480, T16 = PPQ / 4;

function vlq(n) {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}
const str = s => Array.from(new TextEncoder().encode(s));

// sections: [{ name, notes, bpm, key, inst }]，按次序接駁，中間隔一小節
export function buildMidi(sections, title = 'OctoMelody') {
  const ev = []; // {tick, data[], order}
  const meta = (tick, type, data, order = 0) => ev.push({ tick, data: [0xff, type, ...vlq(data.length), ...data], order });
  meta(0, 0x03, str(title));
  let base = 0;
  sections.forEach((sec, si) => {
    const beats = sec.beats === 3 ? 3 : 4, barSteps = beats * 4;
    if (si === 0 || beats !== (sections[si - 1].beats === 3 ? 3 : 4)) meta(base, 0x58, [beats, 2, 24, 8]);
    const mpq = Math.round(60000000 / sec.bpm);
    meta(base, 0x51, [(mpq >> 16) & 255, (mpq >> 8) & 255, mpq & 255]);
    const sf = keyFifths(sec.key);
    meta(base, 0x59, [sf & 255, sec.key.mode === 'minor' ? 1 : 0]);
    if (sec.name) meta(base, 0x06, str(sec.name));
    if (si === 0 || sec.inst !== sections[si - 1].inst) ev.push({ tick: base, data: [0xc0, GM_PROGRAM[sec.inst] ?? 0], order: 1 });
    let end = 0;
    for (const n of sec.notes) {
      const on = base + n.start * T16, off = base + (n.start + n.dur) * T16 - 1;
      ev.push({ tick: on, data: [0x90, n.midi, n.vel || 100], order: 3 });
      ev.push({ tick: off, data: [0x80, n.midi, 0], order: 2 });
      end = Math.max(end, n.start + n.dur);
    }
    const bars = Math.max(1, Math.ceil(end / barSteps));
    base += (bars + (si < sections.length - 1 ? 1 : 0)) * barSteps * T16;
  });
  ev.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const trk = [];
  let last = 0;
  for (const e of ev) { trk.push(...vlq(e.tick - last), ...e.data); last = e.tick; }
  trk.push(0, 0xff, 0x2f, 0);
  const hdr = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (PPQ >> 8) & 255, PPQ & 255];
  const len = trk.length;
  const th = [0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 255, (len >> 16) & 255, (len >> 8) & 255, len & 255];
  return new Blob([new Uint8Array([...hdr, ...th, ...trk])], { type: 'audio/midi' });
}

// ---------- ABC ----------
const ABC_KEYS_MAJ = { 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', '-1': 'F', '-2': 'Bb', '-3': 'Eb', '-4': 'Ab', '-5': 'Db', '-6': 'Gb' };
const ABC_KEYS_MIN = { 0: 'Am', 1: 'Em', 2: 'Bm', 3: 'F#m', 4: 'C#m', 5: 'G#m', 6: 'D#m', '-1': 'Dm', '-2': 'Gm', '-3': 'Cm', '-4': 'Fm', '-5': 'Bbm', '-6': 'Ebm' };
const LETTERS = 'CDEFGAB';

function abcPitch(sp, accTxt) {
  let s = accTxt;
  const L = LETTERS[sp.letter];
  if (sp.oct >= 5) s += L.toLowerCase() + "'".repeat(sp.oct - 5);
  else s += L + ','.repeat(Math.max(0, 4 - sp.oct));
  return s;
}

export function toABC(notes, { title = 'Melody', bpm = 100, key = { tonic: 0, mode: 'major' }, beats = 4 } = {}) {
  beats = beats === 3 ? 3 : 4;
  const fifths = keyFifths(key);
  const kAcc = keyAccMap(fifths);
  const bars = buildMeasures(notes, beats);
  const K = (key.mode === 'minor' ? ABC_KEYS_MIN : ABC_KEYS_MAJ)[fifths];
  let body = '';
  bars.forEach((bar, bi) => {
    const state = {};
    for (const e of bar) {
      if (!e.note) { body += 'z' + (e.dur === 1 ? '' : e.dur) + ' '; continue; }
      const sp = spell(e.note.midi, fifths);
      const k = sp.letter + '_' + sp.oct;
      const cur = k in state ? state[k] : kAcc[sp.letter];
      const acc = cur !== sp.acc ? (sp.acc === 1 ? '^' : sp.acc === -1 ? '_' : '=') : '';
      state[k] = sp.acc;
      body += abcPitch(sp, acc) + (e.dur === 1 ? '' : e.dur) + (e.tieStart ? '-' : '') + ' ';
    }
    body += bi === bars.length - 1 ? '|]' : '| ';
    if (bi % 4 === 3 && bi !== bars.length - 1) body += '\n';
  });
  return `X:1\nT:${title}\nM:${beats}/4\nL:1/16\nQ:1/4=${bpm}\nK:${K}\n${body}\n`;
}

// 俾 AI 作曲工具 / 聊天 AI 用嘅文字簡報
export function aiBrief(song, sections) {
  const durName = d => ({ 1: '1/4拍', 2: '1/2拍', 3: '3/4拍', 4: '1拍', 6: '1.5拍', 8: '2拍', 12: '3拍', 16: '4拍' }[d] || (d / 4) + '拍');
  let s = `# 歌曲構思：${song ? song.name : '未分類旋律'}\n`;
  if (song && song.desc) s += `風格／感覺：${song.desc}\n`;
  s += `\n以下係我哼出嚟嘅旋律（已轉成音符），請保留旋律主線，幫我發展成完整嘅歌曲（前奏、主歌、副歌、和弦、編曲）。\n`;
  sections.forEach((sec, i) => {
    s += `\n## 片段 ${i + 1}：${sec.name}\n`;
    s += `調性：${keyName(sec.key)}｜速度：${sec.bpm} BPM｜拍號：${sec.beats === 3 ? 3 : 4}/4\n`;
    if (sec.memo) s += `備註：${sec.memo}\n`;
    const fl = keyFifths(sec.key) < 0;
    s += '音符（音名八度:長度）：' + sec.notes.map(n => `${noteName(n.midi, fl).replace('♯', '#').replace('♭', 'b')}:${durName(n.dur)}`).join(' ') + '\n';
    s += 'ABC 記譜：\n```\n' + toABC(sec.notes, { title: sec.name, bpm: sec.bpm, key: sec.key, beats: sec.beats }) + '```\n';
  });
  return s;
}

// ---------- 分享 / 下載 ----------
export async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  const mobile = /iphone|ipad|android/i.test(navigator.userAgent);
  if (mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}

export const safeName = s => (s || 'melody').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 60) || 'melody';

// ---------- 備份 ----------
const blobToB64 = blob => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
const b64ToBlob = async dataUrl => (await fetch(dataUrl)).blob();

export async function makeBackup(songs, clips) {
  const out = { app: 'OctoMelody', version: 1, exportedAt: new Date().toISOString(), songs, clips: [] };
  for (const c of clips) {
    const cc = { ...c };
    if (c.audio instanceof Blob) cc.audio = await blobToB64(c.audio);
    out.clips.push(cc);
  }
  return new Blob([JSON.stringify(out)], { type: 'application/json' });
}

export async function readBackup(file) {
  const data = JSON.parse(await file.text());
  if (data.app !== 'OctoMelody') throw new Error('唔係 OctoMelody 備份檔');
  for (const c of data.clips) if (typeof c.audio === 'string') c.audio = await b64ToBlob(c.audio);
  return data;
}
