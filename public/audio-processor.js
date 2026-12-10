class MiniAlexaRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunkSize = 1024;
    this.buffer = new Float32Array(this.chunkSize);
    this.offset = 0;
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (output) output.fill(0);
    if (!input) return true;

    let cursor = 0;
    while (cursor < input.length) {
      const available = this.chunkSize - this.offset;
      const count = Math.min(available, input.length - cursor);
      this.buffer.set(input.subarray(cursor, cursor + count), this.offset);
      this.offset += count;
      cursor += count;

      if (this.offset === this.chunkSize) {
        this.port.postMessage(this.buffer.slice(0));
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('mini-alexa-recorder', MiniAlexaRecorder);
