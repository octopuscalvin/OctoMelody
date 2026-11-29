// OctoMelody 主程式
import { db, uid, requestPersist } from './db.js';
import { Recorder, audioCtx, resample, normalize } from './recorder.js';
import { transcribe, quantize, detectKey, keyName, keyFifths, noteName, estimateBpm } from './pitch.js';
import { renderStaff } from './notation.js';
import { initPWA, installApp, isStandalone } from './pwa.js';
import { initMascot, setMascotPage } from './mascot.js';
import { Player, INSTRUMENTS, scheduleClick, previewNote, renderNotes, encodeWav, decodeWav, pcmToBuffer } from './synth.js';
import { PianoRoll } from './pianoroll.js';
import { buildMidi, toABC, aiBrief, shareOrDownload, safeName, makeBackup, readBackup } from './export.js';

const STORE_SR = 22050;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const player = new Player();
let settings = { bpm: 90, metroMode: 'off', beats: 4, inst: 'piano', grid: 2 };
const CAN_VIBRATE = typeof navigator.vibrate === 'function';
let route = { name: 'home' };
let cleanup = null;

// ---------- 小工具 ----------
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
function busy(msg) {
  const d = document.createElement('div'); d.className = 'busy'; d.textContent = msg; document.body.appendChild(d);
  return () => d.remove();
}
function sheet(title, options) {
  const s = $('#sheet'), p = $('#sheetPanel');
  p.innerHTML = (title ? `<h3>${esc(title)}</h3>` : '') + options.map((o, i) => `<button class="opt${o.danger ? ' danger' : ''}" data-i="${i}">${esc(o.label)}</button>`).join('');
  s.hidden = false;
  const close = () => { s.hidden = true; s.onclick = null; };
  s.onclick = e => {
    const b = e.target.closest('.opt');
    if (b) { close(); options[+b.dataset.i].action(); }
    else if (e.target === s) close();
  };
}
const fmtDate = ts => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const fmtDur = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
async function copyText(txt, okMsg) {
  try { await navigator.clipboard.writeText(txt); toast(okMsg || '已複製'); }
  catch (e) { prompt('複製以下內容：', txt); }
}

// 整段音符移前／移後若干小節；t0 一齊調，原聲同音高曲線先對得齊
// 每小節幾多格（16 分音符）：4/4 = 16，3/4 = 12
const barSteps = clip => (clip.beats === 3 ? 12 : 16);
function shiftBars(clip, bars) {
  const steps = bars * barSteps(clip);
  clip.notes.forEach(n => (n.start += steps));
  clip.t0 -= steps * 60 / clip.recBpm / 4;
}
const leadingEmptyBars = (notes, bs = 16) => (notes.length ? Math.floor(Math.min(...notes.map(n => n.start)) / bs) : 0);

// ---------- 路由 ----------
function go(hash) { location.hash = hash; }
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '').split('/');
  if (h[0] === 'song' && h[1]) return { name: 'song', id: h[1] };
  if (h[0] === 'inbox') return { name: 'song', id: null };
  if (h[0] === 'clip' && h[1]) return { name: 'clip', id: h[1] };
  return { name: 'home' };
}
async function render() {
  player.stop();
  if (cleanup) { cleanup(); cleanup = null; }
  route = parseHash();
  window.scrollTo(0, 0);
  $('#backBtn').hidden = route.name === 'home';
  $('#recFab').hidden = route.name === 'clip';
  setMascotPage(route.name);
  if (route.name === 'home') await renderHome();
  else if (route.name === 'song') await renderSong(route.id);
  else await renderClip(route.id);
}
window.addEventListener('hashchange', render);
$('#backBtn').onclick = async () => {
  if (route.name === 'clip') {
    const c = await db.getClip(route.id);
    go(c && c.songId ? '#/song/' + c.songId : '#/inbox');
  } else go('#/');
};

// ---------- 首頁 ----------
async function renderHome() {
  $('#title').textContent = 'OctoMelody 🎵';
  const [songs, clips] = await Promise.all([db.allSongs(), db.allClips()]);
  const count = id => clips.filter(c => (c.songId || null) === id).length;
  const inbox = count(null);
  view.innerHTML = `
    ${clips.length ? '' : `<div class="hero"><h2>諗到旋律？即刻哼低佢 🎤</h2><p>撳下面紅色掣錄音，App 會自動轉成五線譜同 MIDI，之後可以微調、用唔同樂器播返，再匯出俾 AI 作曲。</p></div>`}
    <h2 class="sec">靈感收集箱</h2>
    <button class="item" data-go="#/inbox">
      <span class="ic">📥</span>
      <span class="main"><div class="name">未分類旋律</div><div class="meta">${inbox} 段 · 突然諗到嘅旋律會先放喺度</div></span>
      <span class="chev">›</span>
    </button>
    <div class="row" style="margin:22px 2px 8px"><h2 class="sec grow" style="margin:0">歌曲</h2><button class="btn small" id="newSong">＋ 新歌曲</button></div>
    <div class="list">
      ${songs.length ? songs.map(s => `
        <button class="item" data-go="#/song/${s.id}">
          <span class="ic">🎼</span>
          <span class="main"><div class="name">${esc(s.name)}</div><div class="meta">${count(s.id)} 段旋律 · ${fmtDate(s.updatedAt)}${s.desc ? ' · ' + esc(s.desc) : ''}</div></span>
          <span class="chev">›</span>
        </button>`).join('') : `<div class="empty"><div class="big">🎼</div>未有歌曲。建立一首歌，將相關嘅旋律片段放埋一齊。</div>`}
    </div>`;
  view.querySelectorAll('[data-go]').forEach(b => (b.onclick = () => go(b.dataset.go)));
  $('#newSong').onclick = async () => { const s = await createSong(); if (s) go('#/song/' + s.id); };
}

async function createSong() {
  const name = prompt('新歌曲名稱：', `新歌 ${fmtDate(Date.now())}`);
  if (!name) return null;
  const s = { id: uid(), name: name.trim(), desc: '', createdAt: Date.now(), updatedAt: Date.now() };
  await db.putSong(s);
  return s;
}

// ---------- 歌曲 / 收集箱 ----------
async function renderSong(songId) {
  const song = songId ? await db.getSong(songId) : null;
  if (songId && !song) return go('#/');
  $('#title').textContent = song ? song.name : '📥 未分類旋律';
  const clips = await db.clipsOf(songId);
  view.innerHTML = `
    ${song ? `<textarea class="memo" id="songDesc" placeholder="呢首歌嘅風格／感覺／歌詞概念（例如：抒情 city pop、BPM 90、講夏天分手）">${esc(song.desc)}</textarea>` : `<p class="muted small" style="margin-top:0">錄低嘅旋律會先放喺度，之後可以搬去對應嘅歌曲。</p>`}
    <h2 class="sec">旋律片段（${clips.length}）</h2>
    <div class="list" id="clipList">
      ${clips.length ? clips.map((c, i) => `
        <div class="item" data-id="${c.id}">
          <button class="ic play-mini" data-play="${c.id}" aria-label="播放">▶</button>
          <span class="main" data-open="${c.id}"><div class="name">${esc(c.name)}</div>
            <div class="meta">${c.notes.length} 粒音 · ${keyName(c.key)} · ${c.bpm} BPM · ${fmtDur(c.duration || 0)}${c.memo ? ' · ' + esc(c.memo) : ''}</div></span>
          ${song ? `<span class="mini"><button class="btn small" data-up="${i}" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn small" data-down="${i}" ${i === clips.length - 1 ? 'disabled' : ''}>↓</button></span>` : ''}
          <span class="chev" data-open="${c.id}">›</span>
        </div>`).join('') : `<div class="empty"><div class="big">🎙️</div>撳下面紅色掣，錄第一段旋律${song ? '入呢首歌' : ''}。</div>`}
    </div>
    ${clips.length ? `
    <h2 class="sec">匯出成首歌</h2>
    <div class="grid2">
      <button class="btn" id="songMidi">🎹 成首 MIDI</button>
      <button class="btn" id="songBrief">🤖 複製 AI 創作簡報</button>
    </div>` : ''}`;
  if (song) {
    const d = $('#songDesc');
    d.oninput = () => { clearTimeout(d._t); d._t = setTimeout(() => { song.desc = d.value; db.putSong(song); }, 500); };
  }
  view.querySelectorAll('[data-open]').forEach(el => (el.onclick = () => go('#/clip/' + el.dataset.open)));
  view.querySelectorAll('[data-play]').forEach(el => (el.onclick = () => {
    const c = clips.find(x => x.id === el.dataset.play);
    if (player.playing && el.textContent === '■') { player.stop(); el.textContent = '▶'; return; }
    view.querySelectorAll('[data-play]').forEach(b => (b.textContent = '▶'));
    el.textContent = '■';
    player.play(c.notes, c.bpm, c.inst, { onEnd: () => (el.textContent = '▶') });
  }));
  const reorder = async (i, j) => {
    clips.forEach((c, k) => (c.order = k));
    [clips[i].order, clips[j].order] = [clips[j].order, clips[i].order];
    await db.putClip(clips[i]); await db.putClip(clips[j]);
    render();
  };
  view.querySelectorAll('[data-up]').forEach(b => (b.onclick = () => reorder(+b.dataset.up, +b.dataset.up - 1)));
  view.querySelectorAll('[data-down]').forEach(b => (b.onclick = () => reorder(+b.dataset.down, +b.dataset.down + 1)));
  const sections = () => clips.map(c => ({ name: c.name, notes: c.notes, bpm: c.bpm, beats: c.beats, key: c.key, inst: c.inst, memo: c.memo }));
  if ($('#songMidi')) $('#songMidi').onclick = () => shareOrDownload(buildMidi(sections(), song ? song.name : 'Ideas'), safeName(song ? song.name : 'ideas') + '.mid');
  if ($('#songBrief')) $('#songBrief').onclick = () => copyText(aiBrief(song, sections()), '已複製 AI 簡報，可以貼去 ChatGPT／Claude／其他 AI');
}

// ---------- 錄音 ----------
const recUI = { rec: null, raf: 0, trace: [], countInEnd: null, recording: false, songId: null, wake: null };

async function openRecorder() {
  recUI.songId = route.name === 'song' ? route.id : null;
  const song = recUI.songId ? await db.getSong(recUI.songId) : null;
  $('#recTarget').textContent = '儲存到：' + (song ? '🎼 ' + song.name : '📥 未分類旋律');
  $('#optMetro').value = settings.metroMode;
  $('#optBpm').value = settings.bpm;
  $('#optBeats').value = String(settings.beats);
  updateMetroTip();
  $('#recBeats').hidden = true;
  $('#recOverlay').classList.remove('beat-flash', 'down');
  $('#recOpts').hidden = false;
  $('#recNote').textContent = '—';
  $('#recTime').textContent = '0:00';
  $('#recStatus').textContent = '撳紅色掣開始哼';
  $('#recBtn').classList.remove('recording');
  $('#recOverlay').hidden = false;
  recUI.trace = [];
  drawTrace();
}
$('#recFab').onclick = openRecorder;
// iPhone 嘅瀏覽器唔俾網頁震機，呢個情況就只會閃燈
if (!CAN_VIBRATE) $('#optMetro option[value=vibrate]').textContent = '📳 震動＋閃燈（呢部機只會閃燈）';
function updateMetroTip() {
  const tips = {
    off: '',
    vibrate: CAN_VIBRATE ? '每拍震一下，畫面同時閃。用手揸住電話，唔好放喺枱面，震動聲會細好多。' : 'iPhone 嘅瀏覽器唔俾網頁震機，所以只會閃燈。',
    flash: '睇住畫面閃燈跟拍子，完全唔會有聲錄入去。',
    sound: '冇戴耳機嘅話，喇叭嘅「嗒嗒」聲會錄埋入去，轉譜時會盡量略過。',
  };
  $('#metroTip').textContent = tips[$('#optMetro').value] || '';
}
$('#optMetro').onchange = updateMetroTip;
$('#recCancel').onclick = () => {
  if (recUI.rec) recUI.rec.cancel();
  stopRecLoop(); recUI.rec = null; recUI.recording = false;
  $('#recOverlay').hidden = true;
};
$('#recBtn').onclick = () => (recUI.recording ? finishRecording() : startRecording());

async function startRecording() {
  settings.metroMode = $('#optMetro').value;
  settings.beats = +$('#optBeats').value === 3 ? 3 : 4;
  settings.bpm = Math.max(40, Math.min(220, +$('#optBpm').value || 90));
  db.setSetting('prefs', settings);
  const rec = new Recorder();
  try {
    $('#recStatus').textContent = '開緊麥克風…';
    await rec.start();
  } catch (e) {
    console.error(e);
    $('#recStatus').textContent = '用唔到麥克風：' + (e.name === 'NotAllowedError' ? '請喺瀏覽器設定允許麥克風' : e.message);
    return;
  }
  recUI.rec = rec; recUI.recording = true;
  $('#recOpts').hidden = true;
  $('#recBtn').classList.add('recording');
  try { recUI.wake = await navigator.wakeLock?.request('screen'); } catch (e) {}
  const ac = audioCtx();
  recUI.countInEnd = null;
  recUI.mode = settings.metroMode;
  recUI.beats = settings.beats;
  $('#recBeats').innerHTML = '<i></i>'.repeat(recUI.beats);
  recUI.pulses = [];
  recUI.lastVib = -1;
  if (recUI.mode !== 'off') {
    const beat = 60 / settings.bpm;
    const t0 = ac.currentTime + 0.15;
    recUI.countInEnd = t0 + recUI.beats * beat;   // 預備一小節
    recUI.metroBus = ac.createGain(); recUI.metroBus.gain.value = 0.6; recUI.metroBus.connect(ac.destination);
    recUI.metroT0 = t0;
    recUI.metroNext = 0;
    recUI.metroBeat = beat;
    $('#recBeats').hidden = false;
  }
  recUI.trace = [];
  loopRec();
}

function loopRec() {
  const ac = audioCtx();
  const r = recUI.rec; if (!r) return;
  // 節拍器：動態排程（向前 0.3 秒）
  if (recUI.metroBus) {
    while (recUI.metroT0 + recUI.metroNext * recUI.metroBeat < ac.currentTime + 0.3) {
      const when = recUI.metroT0 + recUI.metroNext * recUI.metroBeat, down = recUI.metroNext % recUI.beats === 0;
      if (recUI.mode === 'sound') scheduleClick(ac, recUI.metroBus, when, down);
      recUI.pulses.push(when);
      recUI.metroNext++;
    }
    // 畫面拍子：圓點同閃燈
    const pos = (ac.currentTime - recUI.metroT0) / recUI.metroBeat;
    const idx = Math.floor(pos), frac = pos - idx;
    // 震動：跟音訊時鐘，到拍就震（第一拍長少少，其餘好短，減少錄到嘅震動聲）
    if (recUI.mode === 'vibrate' && CAN_VIBRATE && pos >= 0 && idx > recUI.lastVib) {
      recUI.lastVib = idx;
      if (frac < 0.25) try { navigator.vibrate(idx % recUI.beats === 0 ? 45 : 25); } catch (e) {}
    }
    const lit = pos >= 0 && frac < 0.25;
    $('#recBeats').querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', lit && ((idx % recUI.beats) + recUI.beats) % recUI.beats === k));
    const flash = recUI.mode !== 'sound' && pos >= 0 && frac < 0.18;
    $('#recOverlay').classList.toggle('beat-flash', flash);
    $('#recOverlay').classList.toggle('down', flash && idx % recUI.beats === 0);
    const left = recUI.countInEnd - ac.currentTime;
    $('#recStatus').textContent = left > 0 ? `預備… ${Math.ceil(left / recUI.metroBeat)}` : '🎵 跟住拍子哼';
  } else $('#recStatus').textContent = '🎵 錄緊音… 哼完撳停止';
  const live = r.live();
  const el = r.elapsed();
  $('#recTime').textContent = fmtDur(el);
  if (live) {
    $('#recLevel').style.width = Math.min(100, live.level * 400) + '%';
    if (live.midi != null) $('#recNote').textContent = noteName(Math.round(live.midi));
    recUI.trace.push([el, live.midi]);
    while (recUI.trace.length && recUI.trace[0][0] < el - 5) recUI.trace.shift();
  }
  drawTrace(el);
  recUI.raf = requestAnimationFrame(loopRec);
}

function drawTrace(now = 0) {
  const cv = $('#recTrace'); const dpr = devicePixelRatio || 1;
  const w = cv.clientWidth || 300, h = cv.clientHeight || 120;
  if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
  const pts = recUI.trace.filter(p => p[1] != null);
  if (!pts.length) return;
  const ms = pts.map(p => p[1]);
  const mid = (Math.min(...ms) + Math.max(...ms)) / 2, span = Math.max(14, Math.max(...ms) - Math.min(...ms) + 4);
  c.strokeStyle = 'rgba(255,255,255,0.08)';
  for (let m = Math.ceil(mid - span / 2); m < mid + span / 2; m++) { const y = h / 2 - (m - mid) / span * h; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
  c.fillStyle = '#ffd166';
  for (const [t, m] of pts) c.fillRect(w - (now - t) / 5 * w, h / 2 - (m - mid) / span * h - 1.5, 3, 3);
}

function stopRecLoop() {
  cancelAnimationFrame(recUI.raf);
  if (recUI.metroBus) { try { recUI.metroBus.disconnect(); } catch (e) {} recUI.metroBus = null; }
  if (CAN_VIBRATE) try { navigator.vibrate(0); } catch (e) {}
  $('#recOverlay').classList.remove('beat-flash', 'down');
  try { recUI.wake?.release(); } catch (e) {}
}

async function finishRecording() {
  stopRecLoop();
  recUI.recording = false;
  $('#recStatus').textContent = '分析緊旋律…';
  const { pcm, sampleRate, startTime } = await recUI.rec.stop();
  recUI.rec = null;
  await new Promise(r => setTimeout(r, 30));
  if (pcm.length < sampleRate * 0.5) { toast('錄音太短'); $('#recOverlay').hidden = true; return; }
  const pcm22 = normalize(resample(pcm, sampleRate, STORE_SR));
  const t0 = recUI.countInEnd != null ? Math.max(0, recUI.countInEnd - startTime) : null;
  const clip = await buildClip(pcm22, STORE_SR, { t0, metronome: recUI.mode !== 'off', bpm: settings.bpm, beats: recUI.beats, songId: recUI.songId, mask: pulseMask(startTime) });
  $('#recOverlay').hidden = true;
  if (!clip.notes.length) toast('聽唔到清楚嘅音高，可以試吓大聲啲或者用「啦啦啦」哼', 3500);
  go('#/clip/' + clip.id);
}

// 節拍聲／震動會漏入咪嘅時間段（錄音時間，秒）
function pulseMask(startTime) {
  const ac = audioCtx();
  if (recUI.mode === 'sound') {
    // 喇叭聲要經過輸出同收音延遲先到咪
    const lat = (ac.outputLatency || 0) + (ac.baseLatency || 0);
    return recUI.pulses.map(p => [p - startTime + lat - 0.02, p - startTime + lat + 0.13]);
  }
  if (recUI.mode === 'vibrate' && CAN_VIBRATE) return recUI.pulses.map(p => [p - startTime - 0.01, p - startTime + 0.12]);
  return null;
}

async function buildClip(pcm, sr, { t0, metronome, bpm, beats = 4, songId, name, mask }) {
  const { notes: raw, offset, frames } = transcribe(pcm, sr, { mask });
  const origin = t0 != null ? t0 : raw.length ? raw[0].t : 0;
  const notes = quantize(raw, bpm, { grid: settings.grid, t0: origin });
  const contour = frames.filter(f => !isNaN(f.midi)).map(f => [Math.round(f.t * 1000) / 1000, Math.round((f.midi - offset) * 100) / 100]);
  const siblings = await db.clipsOf(songId);
  const clip = {
    id: uid(), songId: songId || null, name: name || `旋律 ${fmtDate(Date.now())}`,
    createdAt: Date.now(), order: siblings.length ? Math.max(...siblings.map(c => c.order ?? 0)) + 1 : 0,
    audio: encodeWav(pcm, sr), sr, duration: pcm.length / sr,
    bpm, recBpm: bpm, beats: beats === 3 ? 3 : 4, grid: settings.grid, t0: origin, metronome, raw, offset, contour, notes,
    key: detectKey(notes), inst: settings.inst, memo: '', edited: false,
  };
  // 開頭有成個空白小節（例如節拍器預備後遲咗開聲）就自動刪走
  const lead = leadingEmptyBars(notes, barSteps(clip));
  if (lead) shiftBars(clip, -lead);
  await db.putClip(clip);
  return clip;
}

// ---------- 片段編輯 ----------
async function renderClip(id) {
  const clip = await db.getClip(id);
  if (!clip) return go('#/');
  const songs = await db.allSongs();
  $('#title').textContent = clip.name;
  let undo = [], redo = [];
  let saveT = 0, selected = null, origBuf = null, loop = false, withOrig = false, withClick = false;
  const flats = () => keyFifths(clip.key) < 0;
  const snapshot = () => JSON.stringify({ notes: clip.notes, t0: clip.t0 });
  let lastSnap = snapshot();
  let pending = false;
  const save = () => { pending = true; clearTimeout(saveT); saveT = setTimeout(() => { pending = false; db.putClip(clip); }, 400); };
  const keyOptions = () => {
    let o = '';
    for (const mode of ['major', 'minor']) for (let t = 0; t < 12; t++) {
      const k = { tonic: t, mode };
      o += `<option value="${t}_${mode}" ${clip.key.tonic === t && clip.key.mode === mode ? 'selected' : ''}>${keyName(k)}</option>`;
    }
    return o;
  };

  view.innerHTML = `
    <div class="toolbar">
      <label class="field">📁 <select id="songSel">
        <option value="">📥 未分類</option>
        ${songs.map(s => `<option value="${s.id}" ${clip.songId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        <option value="__new">＋ 新歌曲…</option>
      </select></label>
      <label class="field">調 <select id="keySel">${keyOptions()}</select></label>
      <label class="field">拍子 <select id="beatsSel"><option value="4" ${clip.beats !== 3 ? 'selected' : ''}>4/4</option><option value="3" ${clip.beats === 3 ? 'selected' : ''}>3/4</option></select></label>
      <label class="field">速度 <input type="number" id="bpmIn" min="40" max="220" value="${clip.bpm}"></label>
    </div>

    <div class="staff-box">
      <div class="keyinfo"><span id="keyInfo"></span><span id="noteCount"></span></div>
      <div id="staff"></div>
    </div>

    <div class="transport">
      <button class="play-btn" id="playBtn" aria-label="播放">▶</button>
      <label class="field"><select id="instSel">${Object.entries(INSTRUMENTS).map(([k, v]) => `<option value="${k}" ${clip.inst === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <button class="btn small" id="loopBtn">🔁 循環</button>
      <button class="btn small" id="origBtn">🎤 疊原聲</button>
      <button class="btn small" id="clickBtn">🥁 拍子</button>
      <button class="btn small" id="origOnly">只聽原聲</button>
    </div>

    <div class="pr-host" id="pr"></div>
    <div class="legend"><span><i style="background:var(--note)"></i>音符</span><span><i style="background:var(--contour)"></i>你原本哼嘅音高</span><span>拖音符改音高／位置，拖右邊把手改長短</span></div>
    <div class="sel-info" id="selInfo">揀一粒音嚟編輯（撳五線譜或者下面嘅格仔）</div>
    <div class="edit-bar">
      <button class="btn" data-op="up">▲ 半音</button>
      <button class="btn" data-op="down">▼ 半音</button>
      <button class="btn" data-op="left">◀ 移前</button>
      <button class="btn" data-op="right">▶ 移後</button>
      <button class="btn" data-op="longer">⟷ 長啲</button>
      <button class="btn" data-op="shorter">⟵ 短啲</button>
      <button class="btn" data-op="oct+">⇧ 八度</button>
      <button class="btn" data-op="oct-">⇩ 八度</button>
      <button class="btn" data-op="split">✂ 切開</button>
      <button class="btn" data-op="del">🗑 刪除</button>
      <button class="btn" id="addBtn">＋ 加音</button>
      <button class="btn" data-op="prev">‹ 上一粒</button>
      <button class="btn" data-op="next">下一粒 ›</button>
      <button class="btn" id="undoBtn">↶ 復原</button>
      <button class="btn" id="redoBtn">↷ 重做</button>
      <button class="btn" id="zoomBtn">🔍 縮放</button>
    </div>

    <h2 class="sec">成段調整</h2>
    <div class="grid2">
      <button class="btn" data-op="all+">全部 ▲ 半音</button>
      <button class="btn" data-op="all-">全部 ▼ 半音</button>
      <button class="btn" data-op="barL">⏪ 全部移前一小節</button>
      <button class="btn" data-op="barR">⏩ 全部移後一小節</button>
      <button class="btn" data-op="trim">✂ 刪走開頭空白小節</button>
      <label class="field">格線 <select id="gridSel">
        <option value="2" ${clip.grid === 2 ? 'selected' : ''}>8 分音符</option>
        <option value="1" ${clip.grid === 1 ? 'selected' : ''}>16 分音符</option>
        <option value="4" ${clip.grid === 4 ? 'selected' : ''}>4 分音符</option>
      </select></label>
      <button class="btn" id="reanalyze">🔄 用而家速度重新分析節奏</button>
      <button class="btn" id="estBpm" ${clip.metronome ? 'hidden' : ''}>⏱ 自動估速度</button>
      <button class="btn" id="redetectKey">🎯 重新估調</button>
    </div>

    <h2 class="sec">備註</h2>
    <textarea class="memo" id="memo" placeholder="例如：副歌、想要好激昂、第 3 小節想轉小調…">${esc(clip.memo)}</textarea>

    <h2 class="sec">匯出（俾 AI 作曲 / DAW）</h2>
    <div class="grid2">
      <button class="btn" id="expMidi">🎹 MIDI</button>
      <button class="btn" id="expWav">🔊 樂器版 WAV</button>
      <button class="btn" id="expOrig">🎤 原聲錄音 WAV</button>
      <button class="btn" id="expAbc">📜 複製 ABC 樂譜</button>
      <button class="btn" id="expBrief">🤖 複製 AI 簡報</button>
      <button class="btn" id="rename">✏️ 改名</button>
    </div>
    <div style="margin-top:22px"><button class="btn ghost" id="delClip" style="color:#ff5d6e">🗑 刪除呢段旋律</button></div>
  `;

  const staffEl = $('#staff');
  const contourSteps = () => {
    const s16 = 60 / clip.recBpm / 4;
    const out = [];
    let last = -1;
    for (const [t, m] of clip.contour || []) {
      if (m == null) continue;
      if (last >= 0 && t - last > 0.04) out.push([(last - clip.t0) / s16, NaN]);
      out.push([(t - clip.t0) / s16, m]); last = t;
    }
    return out;
  };

  const pr = new PianoRoll($('#pr'), {
    getFlats: flats,
    onPreview: m => previewNote(clip.inst, m),
    onSelect: n => { selected = n; showSel(); drawStaff(); },
    onChange: commit => { if (commit) changed(); else drawStaff(); },
  });
  pr.grid = clip.grid;
  pr.barSteps = barSteps(clip);
  pr.setData(clip.notes, contourSteps());
  requestAnimationFrame(() => pr.centerOnNotes());

  function changed() {
    const snap = snapshot();
    if (snap !== lastSnap) { undo.push(lastSnap); if (undo.length > 80) undo.shift(); redo = []; lastSnap = snap; }
    clip.edited = true;
    clip.notes.sort((a, b) => a.start - b.start);
    if (pr.fitRange()) pr.layout(); else pr.draw();
    drawStaff(); showSel(); save();
  }

  function drawStaff() {
    const w = Math.min(staffEl.clientWidth || view.clientWidth - 12, 900);
    const r = renderStaff(clip.notes, clip.key, { width: w, selectedId: selected && selected.id, beats: clip.beats });
    staffEl.innerHTML = r.svg;
    $('#keyInfo').textContent = `${keyName(clip.key)} · ${clip.beats === 3 ? 3 : 4}/4 · ♩=${clip.bpm}${r.clef === 'bass' ? ' · 低音譜號' : ''}`;
    $('#noteCount').textContent = `${clip.notes.length} 粒音`;
  }
  staffEl.addEventListener('click', e => {
    const g = e.target.closest('.note');
    if (!g) return;
    const n = clip.notes.find(x => x.id === g.dataset.id);
    if (n) { pr.select(n.id, true); previewNote(clip.inst, n.midi); }
  });

  function showSel() {
    const n = selected && clip.notes.find(x => x.id === selected.id);
    $('#selInfo').textContent = n
      ? `已揀：${noteName(n.midi, flats())} · 第 ${Math.floor(n.start / barSteps(clip)) + 1} 小節第 ${(n.start % barSteps(clip)) / 4 + 1} 拍 · 長 ${n.dur / 4} 拍`
      : (pr.addMode ? '加音模式：撳格仔空位加一粒音' : '揀一粒音嚟編輯（撳五線譜或者下面嘅格仔）');
  }

  const g = () => clip.grid;
  const ops = {
    up: n => { n.midi++; }, down: n => { n.midi--; },
    'oct+': n => { n.midi += 12; }, 'oct-': n => { n.midi -= 12; },
    left: n => { n.start = Math.max(0, n.start - g()); }, right: n => { n.start += g(); },
    longer: n => { n.dur += g(); }, shorter: n => { n.dur = Math.max(1, n.dur - g()); },
    del: n => { clip.notes.splice(clip.notes.indexOf(n), 1); selected = null; pr.selectedId = null; },
    split: n => {
      if (n.dur < 2) return;
      const half = Math.max(1, Math.round(n.dur / 2 / Math.min(g(), n.dur / 2)) * Math.min(g(), n.dur / 2)) || 1;
      const b = { ...n, id: 'n' + uid(), start: n.start + half, dur: n.dur - half };
      n.dur = half; clip.notes.push(b);
    },
  };
  view.querySelectorAll('[data-op]').forEach(b => (b.onclick = () => {
    const op = b.dataset.op;
    if (op === 'all+' || op === 'all-') {
      const d = op === 'all+' ? 1 : -1;
      clip.notes.forEach(n => (n.midi += d));
      clip.key = { ...clip.key, tonic: (clip.key.tonic + d + 12) % 12 };
      $('#keySel').innerHTML = keyOptions();
      changed(); toast(`全部${d > 0 ? '升' : '降'}咗半音`); return;
    }
    if (op === 'barL' || op === 'barR' || op === 'trim') {
      const lead = leadingEmptyBars(clip.notes, barSteps(clip));
      const bars = op === 'barR' ? 1 : op === 'barL' ? -1 : -lead;
      if (bars < 0 && lead < -bars) { toast(op === 'trim' ? '開頭冇空白小節' : '第一小節已經有音，移唔到前'); return; }
      if (!clip.notes.length) return;
      shiftBars(clip, bars);
      pr.contour = contourSteps();
      changed(); pr.layout();
      toast(bars > 0 ? '全部移後咗一小節' : `全部移前咗 ${-bars} 小節`); return;
    }
    if (op === 'prev' || op === 'next') {
      const sorted = [...clip.notes].sort((a, b) => a.start - b.start);
      let i = selected ? sorted.findIndex(n => n.id === selected.id) : -1;
      i = op === 'next' ? Math.min(sorted.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1);
      if (sorted[i]) { pr.select(sorted[i].id, true); previewNote(clip.inst, sorted[i].midi); }
      return;
    }
    const n = selected && clip.notes.find(x => x.id === selected.id);
    if (!n) { toast('先揀一粒音'); return; }
    ops[op](n);
    if (['up', 'down', 'oct+', 'oct-'].includes(op)) previewNote(clip.inst, n.midi);
    changed();
  }));
  $('#addBtn').onclick = () => {
    pr.addMode = !pr.addMode;
    $('#addBtn').classList.toggle('on', pr.addMode);
    showSel();
  };
  const applySnap = s => { const o = JSON.parse(s); clip.notes = o.notes; clip.t0 = o.t0; pr.contour = contourSteps(); lastSnap = s; pr.notes = clip.notes; selected = null; pr.selectedId = null; pr.layout(); drawStaff(); showSel(); save(); };
  $('#undoBtn').onclick = () => { if (!undo.length) return toast('冇嘢可以復原'); redo.push(snapshot()); applySnap(undo.pop()); };
  $('#redoBtn').onclick = () => { if (!redo.length) return; undo.push(snapshot()); applySnap(redo.pop()); };
  const zooms = [10, 16, 24, 34];
  $('#zoomBtn').onclick = () => { const i = (zooms.indexOf(pr.stepW) + 1) % zooms.length; pr.setZoom(zooms[i]); };

  // 播放
  const playBtn = $('#playBtn');
  const setPlayUI = on => { playBtn.textContent = on ? '■' : '▶'; };
  function highlight(step) {
    pr.setPlayStep(step);
    staffEl.querySelectorAll('.note.play').forEach(e => e.classList.remove('play'));
    if (step < 0) return;
    const n = clip.notes.find(n => step >= n.start && step < n.start + n.dur);
    if (n) staffEl.querySelectorAll(`.note[data-id="${n.id}"]`).forEach(e => e.classList.add('play'));
  }
  async function getOrig() {
    if (!origBuf) { const { pcm, sampleRate } = await decodeWav(clip.audio); origBuf = pcmToBuffer(pcm, sampleRate); }
    return origBuf;
  }
  playBtn.onclick = async () => {
    if (player.playing) { player.stop(); setPlayUI(false); highlight(-1); return; }
    if (!clip.notes.length && !withOrig) return toast('未有音符');
    const from = selected ? selected.start : 0;
    let original = null;
    if (withOrig) {
      if (clip.bpm !== clip.recBpm) toast('速度改咗，原聲會對唔齊');
      original = { buffer: await getOrig(), t0: clip.t0, gain: 0.8 };
    }
    player.play(clip.notes, clip.bpm, clip.inst, {
      fromStep: from, loop, click: withClick, barSteps: barSteps(clip), original,
      onStep: highlight, onEnd: () => { setPlayUI(false); highlight(-1); },
    });
    setPlayUI(true);
  };
  $('#loopBtn').onclick = e => { loop = !loop; e.target.classList.toggle('on', loop); };
  $('#origBtn').onclick = e => { withOrig = !withOrig; e.target.classList.toggle('on', withOrig); };
  $('#clickBtn').onclick = e => { withClick = !withClick; e.target.classList.toggle('on', withClick); };
  $('#origOnly').onclick = async () => {
    if (player.playing) { player.stop(); setPlayUI(false); highlight(-1); return; }
    const buf = await getOrig();
    const s16 = 60 / clip.recBpm / 4;
    player.playBuffer(buf, { onTime: t => highlight((t - clip.t0) / s16), onEnd: () => { setPlayUI(false); highlight(-1); } });
    setPlayUI(true);
  };
  $('#instSel').onchange = e => { clip.inst = e.target.value; settings.inst = clip.inst; db.setSetting('prefs', settings); save(); };

  // 設定
  $('#songSel').onchange = async e => {
    let v = e.target.value;
    if (v === '__new') {
      const s = await createSong();
      if (!s) { e.target.value = clip.songId || ''; return; }
      v = s.id;
      e.target.insertAdjacentHTML('afterbegin', `<option value="${s.id}">${esc(s.name)}</option>`);
      e.target.value = s.id;
    }
    clip.songId = v || null;
    const sib = await db.clipsOf(clip.songId);
    clip.order = sib.length ? Math.max(...sib.map(c => c.order ?? 0)) + 1 : 0;
    await db.putClip(clip);
    toast('已搬去 ' + (e.target.selectedOptions[0]?.textContent || ''));
  };
  $('#keySel').onchange = e => { const [t, m] = e.target.value.split('_'); clip.key = { tonic: +t, mode: m }; drawStaff(); pr.draw(); save(); };
  $('#bpmIn').onchange = e => { clip.bpm = Math.max(40, Math.min(220, +e.target.value || clip.bpm)); e.target.value = clip.bpm; drawStaff(); save(); };
  $('#beatsSel').onchange = e => {
    clip.beats = +e.target.value === 3 ? 3 : 4;
    pr.barSteps = barSteps(clip); pr.draw(); drawStaff(); save();
    toast(`改咗做 ${clip.beats}/4 拍`);
  };
  $('#gridSel').onchange = e => { clip.grid = +e.target.value; pr.grid = clip.grid; pr.draw(); save(); };
  $('#reanalyze').onclick = () => {
    if (clip.edited && !confirm('重新分析會覆蓋你手動改過嘅音符，繼續？')) return;
    undo.push(snapshot());
    // 用新速度重新解讀節奏（原聲時間不變）
    clip.recBpm = clip.bpm;
    clip.notes = quantize(clip.raw, clip.bpm, { grid: clip.grid, t0: clip.t0 });
    const lead = leadingEmptyBars(clip.notes, barSteps(clip));
    if (lead) shiftBars(clip, -lead);
    clip.key = detectKey(clip.notes); clip.edited = false;
    $('#keySel').innerHTML = keyOptions();
    lastSnap = snapshot(); pr.setData(clip.notes, contourSteps()); drawStaff(); save();
    toast('已用 ' + clip.bpm + ' BPM 重新分析');
  };
  $('#estBpm').onclick = () => {
    const b = estimateBpm(clip.raw);
    if (!b) return toast('音符太少，估唔到');
    if (!confirm(`估計速度大約 ${b} BPM，用呢個速度重新分析？`)) return;
    clip.bpm = b; $('#bpmIn').value = b;
    clip.edited = false; $('#reanalyze').onclick();
  };
  $('#redetectKey').onclick = () => { clip.key = detectKey(clip.notes); $('#keySel').innerHTML = keyOptions(); drawStaff(); save(); toast('估計係 ' + keyName(clip.key)); };
  const memo = $('#memo');
  memo.oninput = () => { clip.memo = memo.value; save(); };
  $('#rename').onclick = async () => {
    const n = prompt('改名：', clip.name); if (!n) return;
    clip.name = n.trim(); $('#title').textContent = clip.name; await db.putClip(clip);
  };
  $('#delClip').onclick = async () => {
    if (!confirm(`刪除「${clip.name}」？刪除後無法復原。`)) return;
    await db.deleteClip(clip.id); go(clip.songId ? '#/song/' + clip.songId : '#/inbox');
  };

  // 匯出
  const fname = () => safeName(clip.name);
  const section = () => ({ name: clip.name, notes: clip.notes, bpm: clip.bpm, beats: clip.beats, key: clip.key, inst: clip.inst, memo: clip.memo });
  $('#expMidi').onclick = () => shareOrDownload(buildMidi([section()], clip.name), fname() + '.mid');
  $('#expWav').onclick = async () => {
    const done = busy('合成緊…');
    try { const pcm = await renderNotes(clip.notes, clip.bpm, clip.inst); done(); await shareOrDownload(encodeWav(pcm, 44100), `${fname()}_${clip.inst}.wav`); }
    catch (e) { done(); toast('匯出失敗：' + e.message); }
  };
  $('#expOrig').onclick = () => shareOrDownload(clip.audio, fname() + '_原聲.wav');
  $('#expAbc').onclick = () => copyText(toABC(clip.notes, { title: clip.name, bpm: clip.bpm, key: clip.key, beats: clip.beats }), '已複製 ABC 樂譜');
  $('#expBrief').onclick = async () => {
    const song = clip.songId ? await db.getSong(clip.songId) : null;
    copyText(aiBrief(song, [section()]), '已複製 AI 簡報');
  };

  drawStaff(); showSel();
  const onResize = () => drawStaff();
  window.addEventListener('resize', onResize);
  cleanup = () => { window.removeEventListener('resize', onResize); pr.destroy(); clearTimeout(saveT); if (pending) db.putClip(clip); };
}

// ---------- 選單 ----------
$('#menuBtn').onclick = () => {
  sheet('OctoMelody', [
    { label: '💾 匯出全部備份（.json）', action: exportBackup },
    { label: '📂 由備份還原', action: () => $('#importFile').click() },
    ...(route.name === 'song' && route.id ? [
      { label: '✏️ 改歌名', action: renameSong },
      { label: '🗑 刪除呢首歌', danger: true, action: deleteSong },
    ] : []),
    ...(isStandalone() ? [] : [{ label: '📲 安裝成 App', action: installApp }]),
    { label: 'ℹ️ 點樣裝落電話', action: () => alert('iPhone：用 Safari 開呢個網址 → 分享 → 「加入主畫面」。\nAndroid：用 Chrome 開 → 選單 → 「安裝應用程式」／「加到主畫面」。\n\n資料儲存喺部電話入面，記得間中「匯出全部備份」。') },
  ]);
};
async function exportBackup() {
  const done = busy('準備備份…');
  try {
    const blob = await makeBackup(await db.allSongs(), await db.allClips());
    done();
    const d = new Date();
    await shareOrDownload(blob, `OctoMelody_backup_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`);
  } catch (e) { done(); toast('備份失敗：' + e.message); }
}
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = await readBackup(f);
    if (!confirm(`還原 ${data.songs.length} 首歌、${data.clips.length} 段旋律？（同 ID 嘅會被覆蓋）`)) return;
    for (const s of data.songs) await db.putSong(s);
    for (const c of data.clips) {
      c.contour = (c.contour || []).map(p => [p[0], p[1] == null ? null : p[1]]);
      await db.putClip(c);
    }
    toast('還原完成'); render();
  } catch (err) { toast('還原失敗：' + err.message, 3500); }
};
async function renameSong() {
  const s = await db.getSong(route.id); const n = prompt('歌名：', s.name); if (!n) return;
  s.name = n.trim(); await db.putSong(s); render();
}
async function deleteSong() {
  const s = await db.getSong(route.id);
  const clips = await db.clipsOf(s.id);
  if (!confirm(`刪除歌曲「${s.name}」？`)) return;
  const delClips = clips.length && confirm(`連埋入面 ${clips.length} 段旋律一齊永久刪除？\n（揀「取消」會將旋律搬返去未分類）`);
  await db.deleteSong(s.id, delClips);
  go('#/');
}

// ---------- 啟動 ----------
(async function init() {
  settings = { ...settings, ...(await db.getSetting('prefs', {})) };
  // 舊版設定：metronome true/false → metroMode
  if (typeof settings.metronome === 'boolean') { if (settings.metronome && settings.metroMode === 'off') settings.metroMode = CAN_VIBRATE ? 'vibrate' : 'flash'; delete settings.metronome; }
  requestPersist();
  await render();
  initPWA({ toast });
  initMascot();
  setMascotPage(route.name);
})();

// 方便測試：window.__octo
window.__octo = { db, buildClip, settings: () => settings };
