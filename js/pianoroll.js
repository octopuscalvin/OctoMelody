// 鋼琴捲簾編輯器（canvas，支援觸控拖拉）
import { noteName } from './pitch.js';

const KEY_W = 38;
const BLACK = new Set([1, 3, 6, 8, 10]);

export class PianoRoll {
  constructor(host, opts) {
    this.host = host;
    this.opts = opts; // { onChange(commit), onSelect(note), onPreview(midi), getFlats() }
    this.notes = [];
    this.contour = [];
    this.selectedId = null;
    this.playStep = -1;
    this.stepW = 16; this.rowH = 16;
    this.barSteps = 16;   // 4/4 = 16，3/4 = 12
    this.grid = 2;
    this.addMode = false;
    host.innerHTML = '<div class="pr-wrap"><div class="pr-keys-host"><canvas class="pr-keys"></canvas></div><div class="pr-scroll"><canvas class="pr-grid"></canvas></div></div>';
    this.keysCv = host.querySelector('.pr-keys');
    this.scroll = host.querySelector('.pr-scroll');
    this.cv = host.querySelector('.pr-grid');
    this.scroll.addEventListener('scroll', () => { this.keysCv.style.transform = `translateY(${-this.scroll.scrollTop}px)`; });
    this.cv.addEventListener('pointerdown', e => this.down(e));
    this.cv.addEventListener('pointermove', e => this.move(e));
    this.cv.addEventListener('pointerup', e => this.up(e));
    this.cv.addEventListener('pointercancel', e => this.up(e));
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(host);
  }

  setData(notes, contour) {
    this.notes = notes;
    if (contour) this.contour = contour;
    this.fitRange(true);
    this.layout();
  }

  fitRange(force) {
    const ms = this.notes.map(n => n.midi);
    const cm = this.contour.map(p => p[1]).filter(x => !isNaN(x));
    const all = [...ms, ...cm];
    if (!all.length) all.push(60, 72);
    let lo = Math.floor(Math.min(...all)) - 4, hi = Math.ceil(Math.max(...all)) + 4;
    while (hi - lo < 20) { lo--; hi++; }
    if (force || this.lo == null) { this.lo = lo; this.hi = hi; return true; }
    if (lo < this.lo || hi > this.hi) { this.lo = Math.min(lo, this.lo); this.hi = Math.max(hi, this.hi); return true; }
    return false;
  }

  totalSteps() {
    const end = Math.max(0, ...this.notes.map(n => n.start + n.dur), ...this.contour.map(p => p[0]));
    return (Math.ceil(end / this.barSteps) + 1) * this.barSteps;
  }

  layout() {
    const dpr = window.devicePixelRatio || 1;
    const rows = this.hi - this.lo + 1;
    const h = rows * this.rowH;
    const w = Math.max(this.scroll.clientWidth, this.totalSteps() * this.stepW);
    this.W = w; this.H = h;
    this.cv.width = w * dpr; this.cv.height = h * dpr;
    this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px';
    this.keysCv.width = KEY_W * dpr; this.keysCv.height = h * dpr;
    this.keysCv.style.height = h + 'px';
    this.dpr = dpr;
    this.draw();
  }

  yOf(midi) { return (this.hi - midi) * this.rowH; }
  midiAt(y) { return this.hi - Math.floor(y / this.rowH); }
  stepAt(x) { return x / this.stepW; }

  css(name) { return getComputedStyle(this.host).getPropertyValue(name).trim(); }

  drawKeys() {
    const c = this.keysCv.getContext('2d');
    const dpr = this.dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, KEY_W, this.H);
    c.font = '9px system-ui, sans-serif';
    c.textBaseline = 'middle';
    for (let m = this.lo; m <= this.hi; m++) {
      const y = this.yOf(m);
      const blk = BLACK.has(m % 12);
      c.fillStyle = blk ? this.css('--pr-key-black') : this.css('--pr-key-white');
      c.fillRect(0, y, KEY_W, this.rowH);
      c.fillStyle = this.css('--line');
      c.fillRect(0, y + this.rowH - 0.5, KEY_W, 0.5);
      if (m % 12 === 0 || !blk) {
        c.fillStyle = blk ? this.css('--pr-key-white') : this.css('--muted');
        if (m % 12 === 0) { c.fillStyle = this.css('--accent'); c.font = 'bold 9px system-ui, sans-serif'; }
        c.fillText(noteName(m, this.opts.getFlats && this.opts.getFlats()), 3, y + this.rowH / 2);
        c.font = '9px system-ui, sans-serif';
      }
    }
  }

  draw() {
    if (!this.W) return;
    const c = this.cv.getContext('2d');
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const { W, H, stepW, rowH } = this;
    c.fillStyle = this.css('--pr-bg'); c.fillRect(0, 0, W, H);
    for (let m = this.lo; m <= this.hi; m++) {
      if (BLACK.has(m % 12)) { c.fillStyle = this.css('--pr-row-black'); c.fillRect(0, this.yOf(m), W, rowH); }
      if (m % 12 === 0) { c.fillStyle = this.css('--line'); c.fillRect(0, this.yOf(m) + rowH - 1, W, 1); }
    }
    const steps = Math.ceil(W / stepW);
    for (let s = 0; s <= steps; s++) {
      if (s % this.grid !== 0 && s % 4 !== 0) continue;
      const bs = this.barSteps;
      c.fillStyle = s % bs === 0 ? this.css('--pr-bar') : s % 4 === 0 ? this.css('--pr-beat') : this.css('--pr-sub');
      c.fillRect(s * stepW, 0, s % bs === 0 ? 1.5 : 1, H);
      if (s % bs === 0) { c.fillStyle = this.css('--muted'); c.font = '9px system-ui'; c.fillText(String(s / bs + 1), s * stepW + 3, 10); }
    }
    // 音符
    const flats = this.opts.getFlats && this.opts.getFlats();
    for (const n of this.notes) {
      const x = n.start * stepW, y = this.yOf(n.midi), w = n.dur * stepW;
      const sel = n.id === this.selectedId;
      const playing = this.playStep >= n.start && this.playStep < n.start + n.dur;
      c.fillStyle = sel ? this.css('--note-sel') : playing ? this.css('--note-play') : this.css('--note');
      roundRect(c, x + 1, y + 1, Math.max(3, w - 2), rowH - 2, 3); c.fill();
      if (sel) { c.strokeStyle = this.css('--text'); c.lineWidth = 1.5; c.stroke(); }
      // 拉長把手
      c.fillStyle = 'rgba(255,255,255,0.45)'; c.fillRect(x + w - 5, y + 4, 2, rowH - 8);
      if (w > 30) { c.fillStyle = this.css('--note-text'); c.font = '9px system-ui'; c.textBaseline = 'middle'; c.fillText(noteName(n.midi, flats), x + 4, y + rowH / 2); }
    }
    // 原始音高曲線
    if (this.contour.length) {
      c.strokeStyle = this.css('--contour'); c.lineWidth = 2; c.beginPath();
      let pen = false, last = null;
      for (const [st, m] of this.contour) {
        if (isNaN(m) || (last && st - last > 0.6)) { pen = false; }
        if (isNaN(m)) continue;
        const x = st * stepW, y = (this.hi - m + 0.5) * rowH;
        if (pen) c.lineTo(x, y); else c.moveTo(x, y);
        pen = true; last = st;
      }
      c.stroke();
    }
    if (this.playStep >= 0) {
      c.fillStyle = this.css('--accent');
      c.fillRect(this.playStep * stepW, 0, 2, H);
    }
    this.drawKeys();
  }

  setPlayStep(s) {
    this.playStep = s;
    this.draw();
    if (s >= 0) {
      const x = s * this.stepW, sl = this.scroll.scrollLeft, w = this.scroll.clientWidth;
      if (x > sl + w * 0.85 || x < sl) this.scroll.scrollLeft = Math.max(0, x - w * 0.15);
    }
  }

  select(id, scrollTo) {
    this.selectedId = id;
    this.draw();
    const n = this.notes.find(n => n.id === id);
    if (n && scrollTo) this.reveal(n);
    if (this.opts.onSelect) this.opts.onSelect(n || null);
  }

  reveal(n) {
    const x = n.start * this.stepW, y = this.yOf(n.midi);
    const sc = this.scroll;
    if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = Math.max(0, x - sc.clientWidth / 3);
    if (y < sc.scrollTop || y > sc.scrollTop + sc.clientHeight - this.rowH) sc.scrollTop = Math.max(0, y - sc.clientHeight / 2);
  }

  centerOnNotes() {
    if (!this.notes.length) { this.scroll.scrollTop = Math.max(0, this.yOf(66) - this.scroll.clientHeight / 2); return; }
    const ms = this.notes.map(n => n.midi);
    const mid = (Math.min(...ms) + Math.max(...ms)) / 2;
    this.scroll.scrollTop = Math.max(0, this.yOf(mid) - this.scroll.clientHeight / 2);
    this.scroll.scrollLeft = 0;
  }

  hitTest(x, y) {
    const m = this.midiAt(y), s = this.stepAt(x);
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i];
      if (n.midi === m && s >= n.start && s < n.start + n.dur) {
        const edge = (n.start + n.dur) * this.stepW - x < Math.min(12, n.dur * this.stepW / 3);
        return { note: n, edge };
      }
    }
    return null;
  }

  pos(e) {
    const r = this.cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  down(e) {
    const p = this.pos(e);
    this.cv.setPointerCapture(e.pointerId);
    const hit = this.hitTest(p.x, p.y);
    this.drag = { x0: e.clientX, y0: e.clientY, p0: p, moved: false, hit, sl: this.scroll.scrollLeft, st: this.scroll.scrollTop };
    if (hit) {
      this.drag.orig = { start: hit.note.start, midi: hit.note.midi, dur: hit.note.dur };
      if (this.selectedId !== hit.note.id) this.select(hit.note.id);
      if (this.opts.onPreview) this.opts.onPreview(hit.note.midi);
    }
  }

  move(e) {
    const d = this.drag; if (!d) return;
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true;
    if (!d.hit) { // 拖空白位 = 捲動
      this.scroll.scrollLeft = d.sl - dx; this.scroll.scrollTop = d.st - dy; return;
    }
    const n = d.hit.note, g = this.grid;
    if (d.hit.edge) {
      n.dur = Math.max(g, d.orig.dur + Math.round(dx / this.stepW / g) * g);
    } else {
      const ns = Math.max(0, d.orig.start + Math.round(dx / this.stepW / g) * g);
      const nm = Math.max(this.lo, Math.min(this.hi, d.orig.midi - Math.round(dy / this.rowH)));
      if (nm !== n.midi && this.opts.onPreview) this.opts.onPreview(nm);
      n.start = ns; n.midi = nm;
    }
    this.draw();
    if (this.opts.onChange) this.opts.onChange(false);
  }

  up(e) {
    const d = this.drag; this.drag = null; if (!d) return;
    if (d.hit && d.moved) { this.notes.sort((a, b) => a.start - b.start); if (this.opts.onChange) this.opts.onChange(true); return; }
    if (!d.hit && !d.moved) {
      if (this.addMode) {
        const s = Math.floor(this.stepAt(d.p0.x) / this.grid) * this.grid;
        const m = this.midiAt(d.p0.y);
        const n = { id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), start: s, dur: Math.max(this.grid, 4), midi: m, vel: 100 };
        this.notes.push(n); this.notes.sort((a, b) => a.start - b.start);
        if (this.opts.onPreview) this.opts.onPreview(m);
        this.select(n.id);
        if (this.opts.onChange) this.opts.onChange(true);
        this.layout();
      } else this.select(null);
    }
  }

  setZoom(stepW) { this.stepW = stepW; this.layout(); }
  destroy() { this.ro.disconnect(); }
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
