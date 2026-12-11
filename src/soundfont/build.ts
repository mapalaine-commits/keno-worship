import { BasicInstrument, BasicPreset, BasicSample, BasicSoundBank, Generator, SampleTypes } from "spessasynth_core";
import { decodeWav, noteFromFileName } from "./wav.ts";

export function recordingsToSoundFont(name: string, files: { fileName: string; bytes: Uint8Array }[]): Uint8Array {
  const decoded = files.map((file) => ({ file, wav: decodeWav(file.bytes), key: noteFromFileName(file.fileName) ?? 60 }));
  decoded.sort((left, right) => left.key - right.key);
  const bank = new BasicSoundBank("sf2", true);
  const instrument = new BasicInstrument();
  instrument.name = name;
  bank.addInstruments(instrument);
  decoded.forEach((item, index) => {
    const lower = index === 0 ? 0 : Math.floor((decoded[index - 1].key + item.key) / 2) + 1;
    const upper = index === decoded.length - 1 ? 127 : Math.floor((item.key + decoded[index + 1].key) / 2);
    const loop = item.wav.samples.length > item.wav.sampleRate * 0.3;
    const loopStart = loop ? Math.floor(item.wav.samples.length * 0.35) : 0;
    const loopEnd = loop ? Math.floor(item.wav.samples.length * 0.75) : item.wav.samples.length;
    const sample = new BasicSample(item.file.fileName, item.wav.sampleRate, item.key, 0, SampleTypes.monoSample, loopStart, loopEnd);
    sample.setAudioData(item.wav.samples, item.wav.sampleRate);
    bank.addSamples(sample);
    const zone = instrument.createZone(sample);
    zone.keyRange = { min: lower, max: Math.max(lower, upper) };
    zone.generators.push(new Generator(54, loop ? 1 : 0, false));
  });
  const preset = new BasicPreset(bank);
  preset.name = name;
  preset.program = 0;
  preset.bankMSB = 0;
  preset.bankLSB = 0;
  const presetZone = preset.createZone(instrument);
  presetZone.keyRange = { min: 0, max: 127 };
  bank.addPresets(preset);
  bank.soundBankInfo.name = name;
  return new Uint8Array(bank.writeSF2());
}
