export type DecodedWav = { sampleRate: number; samples: Float32Array };

function text(view: DataView, offset: number, length: number): string {
  let value = "";
  for (let index = 0; index < length; index += 1) value += String.fromCharCode(view.getUint8(offset + index));
  return value;
}

export function decodeWav(bytes: Uint8Array): DecodedWav {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (text(view, 0, 4) !== "RIFF" || text(view, 8, 4) !== "WAVE") throw new Error("That file is not a WAV recording.");
  let offset = 12;
  let format = 1;
  let channels = 1;
  let sampleRate = 44100;
  let bits = 16;
  let data: Uint8Array | null = null;
  while (offset + 8 <= bytes.length) {
    const id = text(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (id === "fmt " && size >= 16) {
      format = view.getUint16(start, true);
      channels = view.getUint16(start + 2, true);
      sampleRate = view.getUint32(start + 4, true);
      bits = view.getUint16(start + 14, true);
    } else if (id === "data") {
      data = bytes.subarray(start, Math.min(bytes.length, start + size));
    }
    offset = start + size + (size % 2);
  }
  if (!data) throw new Error("That WAV recording has no sound in it.");
  if (channels < 1) throw new Error("That WAV recording has no channels.");
  const dataView = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (format === 3 && bits === 32) {
    const frames = Math.floor(data.length / 4 / channels);
    const samples = new Float32Array(frames);
    for (let frame = 0; frame < frames; frame += 1) {
      let sum = 0;
      for (let channel = 0; channel < channels; channel += 1) sum += dataView.getFloat32((frame * channels + channel) * 4, true);
      samples[frame] = sum / channels;
    }
    return { sampleRate, samples };
  }
  if (format !== 1 || (bits !== 16 && bits !== 8)) throw new Error("Use a 16-bit PCM WAV recording.");
  const bytesPerSample = bits / 8;
  const frames = Math.floor(data.length / bytesPerSample / channels);
  const samples = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      const position = (frame * channels + channel) * bytesPerSample;
      const sample = bits === 8 ? (dataView.getUint8(position) - 128) / 128 : dataView.getInt16(position, true) / 32768;
      sum += sample;
    }
    samples[frame] = sum / channels;
  }
  return { sampleRate, samples };
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function noteFromFileName(fileName: string): number | null {
  const match = fileName.match(/([A-Ga-g])([#b])?(-?\d)/);
  if (!match) return null;
  const letter = match[1].toUpperCase();
  const accidental = match[2] === "b" ? -1 : match[2] === "#" ? 1 : 0;
  const octave = Number(match[3]);
  const index = NOTE_NAMES.indexOf(letter);
  if (index < 0) return null;
  return Math.max(0, Math.min(127, (octave + 1) * 12 + index + accidental));
}
