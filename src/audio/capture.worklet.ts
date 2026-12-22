/** Raw microphone capture: posts every block, uncompressed. */
class Capture extends AudioWorkletProcessor {
  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (input?.[0]) this.port.postMessage(input.map((c) => c.slice()));
    return true;
  }
}
registerProcessor('echolalia-capture', Capture);
