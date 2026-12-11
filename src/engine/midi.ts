import { instrumentAtTick, type SongSettings } from "./settings.ts";

export type MidiEvent = {
  tick: number;
  kind: "chan" | "meta" | "sysex";
  status: number;
  type?: number;
  data: Uint8Array;
};

export type MidiSong = {
  format: number;
  division: number;
  tracks: MidiEvent[][];
};

function readVlq(bytes: Uint8Array, offset: number): [number, number] {
  let value = 0;
  let position = offset;
  let piece = 0;
  do {
    if (position >= bytes.length) throw new Error("MIDI file ended during a time value.");
    piece = bytes[position];
    position += 1;
    value = (value << 7) | (piece & 0x7f);
  } while (piece & 0x80);
  return [value, position];
}

function writeVlq(value: number): number[] {
  if (value < 0) value = 0;
  const bytes = [value & 0x7f];
  let rest = value >> 7;
  while (rest > 0) {
    bytes.push((rest & 0x7f) | 0x80);
    rest >>= 7;
  }
  return bytes.reverse();
}

function parseTrack(bytes: Uint8Array): MidiEvent[] {
  const events: MidiEvent[] = [];
  let position = 0;
  let tick = 0;
  let running = 0;
  while (position < bytes.length) {
    const [delta, afterDelta] = readVlq(bytes, position);
    position = afterDelta;
    tick += delta;
    let status = bytes[position] ?? 0;
    if (status < 0x80) {
      if (running === 0) throw new Error("MIDI running status is missing.");
      status = running;
    } else {
      position += 1;
      if (status < 0xf0) running = status;
      if (status === 0xff) running = 0;
    }
    if (status === 0xff) {
      const type = bytes[position] ?? 0;
      position += 1;
      const [length, afterLength] = readVlq(bytes, position);
      position = afterLength;
      events.push({ tick, kind: "meta", status, type, data: bytes.slice(position, position + length) });
      position += length;
      continue;
    }
    if (status === 0xf0 || status === 0xf7) {
      const [length, afterLength] = readVlq(bytes, position);
      position = afterLength;
      events.push({ tick, kind: "sysex", status, data: bytes.slice(position, position + length) });
      position += length;
      continue;
    }
    const kind = status & 0xf0;
    const length = kind === 0xc0 || kind === 0xd0 ? 1 : 2;
    events.push({ tick, kind: "chan", status, data: bytes.slice(position, position + length) });
    position += length;
  }
  return events;
}

export function parseMidi(bytes: Uint8Array): MidiSong {
  if (bytes.length < 14) throw new Error("MIDI file is too short.");
  const header = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (header !== "MThd") throw new Error("MIDI file is missing its header.");
  const format = (bytes[8] << 8) | bytes[9];
  const trackCount = (bytes[10] << 8) | bytes[11];
  const division = (bytes[12] << 8) | bytes[13];
  let position = 14;
  const tracks: MidiEvent[][] = [];
  for (let index = 0; index < trackCount; index += 1) {
    const tag = String.fromCharCode(bytes[position], bytes[position + 1], bytes[position + 2], bytes[position + 3]);
    if (tag !== "MTrk") throw new Error("MIDI track is missing.");
    const length = (bytes[position + 4] << 24) | (bytes[position + 5] << 16) | (bytes[position + 6] << 8) | bytes[position + 7];
    position += 8;
    tracks.push(parseTrack(bytes.slice(position, position + length)));
    position += length;
  }
  return { format, division, tracks };
}

function tempoValue(data: Uint8Array): number {
  return ((data[0] ?? 0) << 16) | ((data[1] ?? 0) << 8) | (data[2] ?? 0);
}

function scaleTempo(data: Uint8Array, tempoPercent: number): Uint8Array {
  const scaled = Math.max(1, Math.round(tempoValue(data) * (100 / tempoPercent)));
  return new Uint8Array([(scaled >> 16) & 0xff, (scaled >> 8) & 0xff, scaled & 0xff]);
}

function cloneEvent(event: MidiEvent): MidiEvent {
  return { tick: event.tick, kind: event.kind, status: event.status, type: event.type, data: new Uint8Array(event.data) };
}

export function applySettings(song: MidiSong, settings: SongSettings): MidiSong {
  const tracks = song.tracks.map((track) =>
    track.map((event) => {
      const next = cloneEvent(event);
      if (next.kind === "meta" && next.type === 0x51 && next.data.length === 3 && settings.tempoPercent !== 100) {
        next.data = scaleTempo(next.data, settings.tempoPercent);
      }
      if (next.kind === "chan" && settings.transpose !== 0) {
        const message = next.status & 0xf0;
        const channel = next.status & 0x0f;
        if (channel !== 9 && (message === 0x80 || message === 0x90 || message === 0xa0) && next.data.length > 0) {
          const note = Math.max(0, Math.min(127, next.data[0] + settings.transpose));
          next.data = new Uint8Array(next.data);
          next.data[0] = note;
        }
      }
      return next;
    }),
  );

  const points = new Map<number, { program: number; bank: number }>();
  const base = instrumentAtTick(settings, 0);
  if (base) points.set(0, base);
  for (const mark of settings.instrumentMarks) {
    const choice = instrumentAtTick(settings, mark.tick);
    if (choice) points.set(mark.tick, choice);
  }
  const changes = [...points.entries()].sort((left, right) => left[0] - right[0]);
  if (changes.length === 0) return { format: song.format, division: song.division, tracks };

  const channels = new Set<number>();
  for (const track of tracks) {
    for (const event of track) {
      if (event.kind !== "chan") continue;
      const channel = event.status & 0x0f;
      if (channel !== 9) channels.add(channel);
    }
  }
  if (channels.size === 0) channels.add(0);

  const injected: MidiEvent[] = [];
  for (const [tick, choice] of changes) {
    for (const channel of channels) {
      injected.push({ tick, kind: "chan", status: 0xb0 | channel, data: new Uint8Array([0, choice.bank & 0x7f]) });
      injected.push({ tick, kind: "chan", status: 0xb0 | channel, data: new Uint8Array([32, 0]) });
      injected.push({ tick, kind: "chan", status: 0xc0 | channel, data: new Uint8Array([choice.program & 0x7f]) });
    }
  }

  if (song.format === 0) {
    const merged = [...injected, ...(tracks[0] ?? [])].sort((left, right) => left.tick - right.tick);
    return { format: 0, division: song.division, tracks: [merged] };
  }
  return { format: song.format, division: song.division, tracks: [injected, ...tracks] };
}

function encodeTrack(events: MidiEvent[]): Uint8Array {
  const body: number[] = [];
  let previous = 0;
  const list = events.some((event) => event.kind === "meta" && event.type === 0x2f)
    ? events
    : [...events, { tick: events.at(-1)?.tick ?? 0, kind: "meta" as const, status: 0xff, type: 0x2f, data: new Uint8Array() }];
  for (const event of list) {
    body.push(...writeVlq(event.tick - previous));
    previous = event.tick;
    if (event.kind === "meta") {
      body.push(0xff, event.type ?? 0, ...writeVlq(event.data.length), ...event.data);
    } else if (event.kind === "sysex") {
      body.push(event.status, ...writeVlq(event.data.length), ...event.data);
    } else {
      body.push(event.status, ...event.data);
    }
  }
  return Uint8Array.from(body);
}

export function writeMidi(song: MidiSong): Uint8Array {
  const tracks = song.tracks.map(encodeTrack);
  const length = 14 + tracks.reduce((sum, track) => sum + 8 + track.length, 0);
  const bytes = new Uint8Array(length);
  bytes.set([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, song.format, (song.tracks.length >> 8) & 0xff, song.tracks.length & 0xff, (song.division >> 8) & 0xff, song.division & 0xff]);
  let position = 14;
  for (const track of tracks) {
    bytes.set([0x4d, 0x54, 0x72, 0x6b, (track.length >>> 24) & 0xff, (track.length >>> 16) & 0xff, (track.length >>> 8) & 0xff, track.length & 0xff], position);
    position += 8;
    bytes.set(track, position);
    position += track.length;
  }
  return bytes;
}

export function tickAtSeconds(song: MidiSong, seconds: number): number {
  const tempos: { tick: number; microseconds: number }[] = [];
  for (const track of song.tracks) {
    for (const event of track) {
      if (event.kind === "meta" && event.type === 0x51 && event.data.length === 3) {
        tempos.push({ tick: event.tick, microseconds: tempoValue(event.data) });
      }
    }
  }
  tempos.sort((left, right) => left.tick - right.tick);
  if (tempos.length === 0 || tempos[0].tick > 0) tempos.unshift({ tick: 0, microseconds: 500000 });
  let elapsed = 0;
  for (let index = 0; index < tempos.length; index += 1) {
    const start = tempos[index].tick;
    const next = index + 1 < tempos.length ? tempos[index + 1].tick : Number.POSITIVE_INFINITY;
    const microseconds = Math.max(1, tempos[index].microseconds);
    const span = ((next - start) * microseconds) / song.division / 1_000_000;
    if (!Number.isFinite(next) || elapsed + span >= seconds) {
      const remaining = Math.max(0, seconds - elapsed);
      return Math.max(0, Math.round(start + (remaining * 1_000_000 * song.division) / microseconds));
    }
    elapsed += span;
  }
  return 0;
}
