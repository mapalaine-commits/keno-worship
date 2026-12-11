import { SoundBankLoader } from "spessasynth_core";
import type { SoundBankBytes } from "../audio/render.ts";
import { recordingsToSoundFont } from "./build.ts";

export type LibraryBank = SoundBankBytes & { id: string; label: string };

export type InstrumentChoice = {
  id: string;
  label: string;
  group: string;
  program: number | null;
  bank: number;
};

type Catalog = { banks: { id: string; file: string; bankOffset: number; label: string; group: string }[] };
type StoredInstrument = { id: string; name: string; bankOffset: number; bytes: ArrayBuffer; presets: { program: number; bank: number; name: string }[] };

const memory = new Map<string, StoredInstrument>();
let libraryPromise: Promise<LibraryBank[]> | null = null;
let nextBank = 2;

export function asset(path: string): string {
  return `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;
}

export async function loadLibrary(): Promise<LibraryBank[]> {
  if (!libraryPromise) {
    libraryPromise = (async () => {
      const catalog = (await (await fetch(asset("instruments/catalog.json"))).json()) as Catalog;
      const banks: LibraryBank[] = [];
      for (const entry of catalog.banks) {
        const response = await fetch(asset(`instruments/${entry.file}`));
        if (!response.ok) throw new Error(`The instrument file ${entry.file} is missing.`);
        banks.push({ id: entry.id, label: entry.label, bankOffset: entry.bankOffset, bytes: new Uint8Array(await response.arrayBuffer()) });
      }
      return banks;
    })();
  }
  return libraryPromise;
}

export async function allBanks(): Promise<SoundBankBytes[]> {
  const library = await loadLibrary();
  const added = await addedInstruments();
  return [...library.map(({ bankOffset, bytes }) => ({ bankOffset, bytes })), ...added.map(({ bankOffset, bytes }) => ({ bankOffset, bytes: new Uint8Array(bytes) }))];
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("keno-added-instruments", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("instruments", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function addedInstruments(): Promise<StoredInstrument[]> {
  if (memory.size > 0) return [...memory.values()];
  const db = await database();
  const records = await new Promise<StoredInstrument[]>((resolve, reject) => {
    const request = db.transaction("instruments").objectStore("instruments").getAll();
    request.onsuccess = () => resolve(request.result as StoredInstrument[]);
    request.onerror = () => reject(request.error);
  });
  for (const record of records) {
    memory.set(record.id, record);
    nextBank = Math.max(nextBank, record.bankOffset + 1);
  }
  return records;
}

async function store(record: StoredInstrument): Promise<void> {
  memory.set(record.id, record);
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction("instruments", "readwrite").objectStore("instruments").put(record);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function presetsIn(bytes: Uint8Array): { program: number; bank: number; name: string }[] {
  const bank = SoundBankLoader.fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return bank.presets
    .filter((preset) => !preset.isGMGSDrum)
    .slice(0, 128)
    .map((preset) => ({ program: preset.program, bank: preset.bankMSB, name: preset.name || `Program ${preset.program}` }));
}

export async function addSoundFont(file: File): Promise<StoredInstrument> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const presets = presetsIn(bytes);
  if (presets.length === 0) throw new Error(`${file.name} does not contain a playable instrument.`);
  const record: StoredInstrument = { id: crypto.randomUUID(), name: file.name.replace(/\.(sf2|sf3)$/i, ""), bankOffset: nextBank, bytes: bytes.buffer, presets };
  nextBank += 1;
  await store(record);
  return record;
}

export async function addRecordings(files: File[]): Promise<StoredInstrument> {
  const decoded = await Promise.all(files.map(async (file) => ({ fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
  const name = files.length === 1 ? files[0].name.replace(/\.wav$/i, "") : "Recorded instrument";
  const bytes = recordingsToSoundFont(name, decoded);
  const record: StoredInstrument = { id: crypto.randomUUID(), name, bankOffset: nextBank, bytes: bytes.buffer, presets: [{ program: 0, bank: 0, name }] };
  nextBank += 1;
  await store(record);
  return record;
}

export async function instrumentChoices(): Promise<InstrumentChoice[]> {
  const added = await addedInstruments();
  const choices: InstrumentChoice[] = [];
  for (const record of added) {
    for (const preset of record.presets) {
      choices.push({
        id: `${record.id}:${preset.bank}:${preset.program}`,
        label: preset.name,
        group: record.name,
        program: preset.program,
        bank: record.bankOffset + preset.bank,
      });
    }
  }
  return choices;
}
