/** The part of AudioWorkletGlobalScope used here (not in TypeScript's DOM library). */
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new (options: never) => AudioWorkletProcessor): void;
