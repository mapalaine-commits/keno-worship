import { Mp3Encoder } from "@breezystack/lamejs";
import { BasicMIDI } from "spessasynth_core";
import { WorkletSynthesizer } from "spessasynth_lib";
import { trimLeadingSilence } from "../engine/silence.ts";

const SAMPLE_RATE = 44100;
const TAIL_SECONDS = 2.5;
const LONGEST_SONG_SECONDS = 60 * 8;

export type SoundBankBytes = { bankOffset: number; bytes: Uint8Array };

function toInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index] ?? 0));
    out[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

function encodeMp3(left: Float32Array, right: Float32Array, sampleRate: number): Uint8Array {
  const encoder = new Mp3Encoder(2, sampleRate, 128);
  const leftPcm = toInt16(left);
  const rightPcm = toInt16(right);
  const parts: Uint8Array[] = [];
  const block = 1152;
  for (let index = 0; index < leftPcm.length; index += block) {
    const encoded = encoder.encodeBuffer(leftPcm.subarray(index, index + block), rightPcm.subarray(index, index + block));
    if (encoded.length > 0) parts.push(Uint8Array.from(encoded));
  }
  const end = encoder.flush();
  if (end.length > 0) parts.push(Uint8Array.from(end));
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function copyBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function renderSongAudio(midi: Uint8Array, volume: number, banks: SoundBankBytes[]): Promise<Uint8Array> {
  const sequence = BasicMIDI.fromArrayBuffer(copyBuffer(midi));
  const seconds = Math.min(LONGEST_SONG_SECONDS, Math.max(0.5, sequence.duration) + TAIL_SECONDS);
  const context = new OfflineAudioContext(2, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  await context.audioWorklet.addModule(new URL(`${import.meta.env.BASE_URL}spessasynth_processor.min.js`, document.baseURI).href);
  const synth = new WorkletSynthesizer(context);
  await synth.startOfflineRender({
    midiSequence: sequence,
    loopCount: 0,
    sequencerOptions: { skipToFirstNoteOn: false, initialPlaybackRate: 1 },
    soundBankList: banks.map((bank) => ({ bankOffset: bank.bankOffset, soundBankBuffer: copyBuffer(bank.bytes) })),
  });
  const gain = context.createGain();
  gain.gain.value = Math.max(0, Math.min(1, volume));
  synth.connect(gain);
  gain.connect(context.destination);
  const rendered = await context.startRendering();
  const audible = trimLeadingSilence(rendered.getChannelData(0), rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : rendered.getChannelData(0), rendered.sampleRate);
  return encodeMp3(audible.left, audible.right, rendered.sampleRate);
}
