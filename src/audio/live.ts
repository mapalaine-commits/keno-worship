import { Sequencer, WorkletSynthesizer } from "spessasynth_lib";
import { applySettings, parseMidi, tickAtSeconds, writeMidi, type MidiSong } from "../engine/midi.ts";
import type { SongSettings } from "../engine/settings.ts";
import type { SoundBankBytes } from "./render.ts";

function copyBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export class LivePlayer {
  private context: AudioContext | null = null;
  private synth: WorkletSynthesizer | null = null;
  private sequencer: Sequencer | null = null;
  private gain: GainNode | null = null;
  private loaded = "";
  private song: MidiSong | null = null;
  playing = false;

  async prepare(banks: SoundBankBytes[]): Promise<void> {
    if (this.synth) return;
    const context = new AudioContext();
    await context.audioWorklet.addModule(new URL(`${import.meta.env.BASE_URL}spessasynth_processor.min.js`, document.baseURI).href);
    const synth = new WorkletSynthesizer(context);
    await synth.isReady;
    for (const bank of banks) {
      await synth.soundBankManager.addSoundBank(copyBuffer(bank.bytes), `bank-${bank.bankOffset}`, bank.bankOffset);
    }
    const gain = context.createGain();
    synth.connect(gain);
    gain.connect(context.destination);
    this.context = context;
    this.synth = synth;
    this.gain = gain;
    this.sequencer = new Sequencer(synth, { skipToFirstNoteOn: true, initialPlaybackRate: 1 });
  }

  async addBank(bank: SoundBankBytes): Promise<void> {
    if (!this.synth) return;
    await this.synth.soundBankManager.addSoundBank(copyBuffer(bank.bytes), `bank-${bank.bankOffset}`, bank.bankOffset);
  }

  async start(midi: Uint8Array, settings: SongSettings, resume: boolean): Promise<void> {
    if (!this.sequencer || !this.context || !this.gain) throw new Error("The instruments are not ready.");
    if (this.context.state === "suspended") await this.context.resume();
    const rewritten = applySettings(parseMidi(midi), settings);
    const bytes = writeMidi(rewritten);
    let hash = 2166136261;
    for (let index = 0; index < bytes.length; index += 1) hash = Math.imul(hash ^ bytes[index], 16777619);
    const signature = `${hash}`;
    const time = resume && this.playing ? this.sequencer.currentTime : 0;
    this.gain.gain.value = Math.max(0, Math.min(1, settings.volume));
    if (this.loaded !== signature) {
      const binary = copyBuffer(bytes);
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("The song took too long to load.")), 20000);
        this.sequencer?.eventHandler.addEvent("songChange", "load", () => {
          window.clearTimeout(timeout);
          resolve();
        });
        this.sequencer?.eventHandler.addEvent("midiError", "load-error", () => {
          window.clearTimeout(timeout);
          reject(new Error("This MIDI file could not be played."));
        });
        this.sequencer?.loadNewSongList([{ binary, fileName: "song.mid" }]);
      });
      this.loaded = signature;
      this.song = rewritten;
    }
    this.sequencer.currentTime = time;
    this.sequencer.play();
    this.playing = true;
  }

  setVolume(volume: number): void {
    if (this.gain) this.gain.gain.value = Math.max(0, Math.min(1, volume));
  }

  stop(): void {
    this.sequencer?.pause();
    this.playing = false;
  }

  currentTick(): number {
    if (!this.sequencer || !this.song) return 0;
    return tickAtSeconds(this.song, this.sequencer.currentTime);
  }
}

export const player = new LivePlayer();
