// 錄音：麥克風 → PCM（同時提供即時音高）
import { yin, rms, freqToMidi } from './pitch.js';

let ctx = null;
export function audioCtx() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export class Recorder {
  constructor() { this.chunks = []; this.startTime = null; }

  async start() {
    const ac = audioCtx();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 }
    });
    if (!Recorder._loaded) { await ac.audioWorklet.addModule(new URL('./recorder-worklet.js', import.meta.url)); Recorder._loaded = true; }
    this.src = ac.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(ac, 'capture-processor');
    this.analyser = ac.createAnalyser();
    this.analyser.fftSize = 2048;
    this.liveBuf = new Float32Array(this.analyser.fftSize);
    this.chunks = [];
    this.startTime = null;
    this.node.port.onmessage = e => {
      if (e.data.start != null) this.startTime = e.data.start;
      if (e.data.pcm) this.chunks.push(e.data.pcm);
    };
    this.src.connect(this.node);
    this.src.connect(this.analyser);
    // 部分瀏覽器要接到 destination 先會跑 worklet（用 0 音量）
    this.mute = ac.createGain(); this.mute.gain.value = 0;
    this.node.connect(this.mute).connect(ac.destination);
    this.sampleRate = ac.sampleRate;
    // 等第一段 PCM 到，確保 startTime 有值
    const t0 = performance.now();
    while (this.startTime == null && performance.now() - t0 < 1500) await new Promise(r => setTimeout(r, 10));
    if (this.startTime == null) this.startTime = ac.currentTime;
    return this.startTime;
  }

  // 即時音高（俾錄音畫面顯示）
  live() {
    if (!this.analyser) return null;
    this.analyser.getFloatTimeDomainData(this.liveBuf);
    const level = rms(this.liveBuf);
    if (level < 0.008) return { level, midi: null };
    const r = yin(this.liveBuf, this.sampleRate, { W: 1024 });
    return { level, midi: r.f0 > 0 && r.aperiodicity < 0.25 ? freqToMidi(r.f0) : null };
  }

  elapsed() { return this.startTime == null ? 0 : audioCtx().currentTime - this.startTime; }

  async stop() {
    this.node.port.postMessage('stop');
    await new Promise(r => setTimeout(r, 120));
    try { this.src.disconnect(); this.node.disconnect(); this.mute.disconnect(); } catch (e) {}
    this.stream.getTracks().forEach(t => t.stop());
    const len = this.chunks.reduce((s, c) => s + c.length, 0);
    const pcm = new Float32Array(len);
    let o = 0; for (const c of this.chunks) { pcm.set(c, o); o += c.length; }
    this.chunks = [];
    return { pcm, sampleRate: this.sampleRate, startTime: this.startTime };
  }

  cancel() {
    try { this.node.port.postMessage('stop'); this.src.disconnect(); this.node.disconnect(); } catch (e) {}
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.chunks = [];
  }
}

// 降取樣（例如 48000 → 22050），節省儲存空間；簡單低通 + 線性插值
export function resample(pcm, from, to) {
  if (from === to) return pcm;
  const ratio = from / to;
  // 簡單移動平均低通
  const k = Math.max(1, Math.round(ratio));
  let src = pcm;
  if (k > 1) {
    src = new Float32Array(pcm.length);
    let acc = 0;
    for (let i = 0; i < pcm.length; i++) {
      acc += pcm[i]; if (i >= k) acc -= pcm[i - k];
      src[i] = acc / Math.min(i + 1, k);
    }
  }
  const out = new Float32Array(Math.floor(pcm.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio + (k - 1) / 2, i0 = Math.floor(x), f = x - i0;
    const a = src[Math.min(i0, src.length - 1)], b = src[Math.min(i0 + 1, src.length - 1)];
    out[i] = a + (b - a) * f;
  }
  return out;
}

// 正規化音量
export function normalize(pcm, target = 0.8) {
  let p = 0; for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > p) p = a; }
  if (p < 1e-4) return pcm;
  const g = Math.min(20, target / p);
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * g;
  return out;
}
