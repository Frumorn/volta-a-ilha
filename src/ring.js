// AudioWorklet: le o som que o motor escreve num anel de memoria partilhada.
registerProcessor('volta', class extends AudioWorkletProcessor {
  constructor(o) { super(); const { sab, at, n } = o.processorOptions; this.i = new Int32Array(sab, at, 2); this.f = new Float32Array(sab, at + 8, n); this.n = n; this.last = 0 }
  process(_, [out]) {
    const w = Atomics.load(this.i, 0), n = out[0].length; let r = Atomics.load(this.i, 1); const have = (w - r) & (this.n - 1)
    for (let k = 0; k < n; k++) { if (k < have) { this.last = this.f[r]; r = (r + 1) & (this.n - 1) } else this.last *= .995; for (const c of out) c[k] = this.last }
    Atomics.store(this.i, 1, r); return true
  }
})
