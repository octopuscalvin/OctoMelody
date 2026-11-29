// AudioWorklet：直接攞原始 PCM，時間對得準（配合節拍器）
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(2048);
    this.n = 0;
    this.first = true;
    this.on = true;
    this.port.onmessage = e => { if (e.data === 'stop') { this.flush(); this.on = false; } };
  }
  flush() {
    if (this.n > 0) { this.port.postMessage({ pcm: this.buf.slice(0, this.n) }); this.n = 0; }
  }
  process(inputs) {
    if (!this.on) return false;
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      if (this.first) { this.port.postMessage({ start: currentTime }); this.first = false; }
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) this.flush();
      }
    }
    return true;
  }
}
registerProcessor('capture-processor', CaptureProcessor);
