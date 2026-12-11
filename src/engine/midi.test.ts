import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applySettings, parseMidi, tickAtSeconds, writeMidi } from "./midi.ts";
import { defaultSettings } from "./settings.ts";

function noteOn(note: number): Uint8Array {
  const body = [0x00, 0x90, note, 0x40, 0x00, 0xff, 0x2f, 0x00];
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0];
  const track = [0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body];
  return Uint8Array.from([...header, ...track]);
}

test("transpose moves pitched notes and leaves the file readable", () => {
  const song = parseMidi(noteOn(60));
  const next = parseMidi(writeMidi(applySettings(song, defaultSettings({ transpose: 2 }))));
  const note = next.tracks.flat().find((event) => event.kind === "chan" && (event.status & 0xf0) === 0x90);
  assert.equal(note?.data[0], 62);
});

test("tempo percent stretches the tempo meta event", () => {
  const body = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, 0x00, 0xff, 0x2f, 0x00];
  const bytes = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body]);
  const next = parseMidi(writeMidi(applySettings(parseMidi(bytes), defaultSettings({ tempoPercent: 50 }))));
  const tempo = next.tracks.flat().find((event) => event.type === 0x51);
  const value = ((tempo?.data[0] ?? 0) << 16) | ((tempo?.data[1] ?? 0) << 8) | (tempo?.data[2] ?? 0);
  assert.equal(value, 500000 * 2);
});

test("a quarter note at 120 bpm is 480 ticks", () => {
  const song = parseMidi(noteOn(60));
  assert.equal(tickAtSeconds(song, 0.5), 480);
});

test("the six service MIDI files parse", () => {
  for (const name of ["01-joyful.mid", "02-emmanuel.mid", "03-majesty.mid", "04-shepherds.mid", "05-holy-night.mid", "06-trust.mid"]) {
    const song = parseMidi(readFileSync(new URL(`../../public/songs/${name}`, import.meta.url)));
    assert.ok(song.tracks.length > 0, name);
    const rewritten = parseMidi(writeMidi(applySettings(song, defaultSettings({ transpose: -1, tempoPercent: 112, instrument: 52 }))));
    assert.ok(rewritten.tracks.flat().some((event) => event.kind === "chan" && (event.status & 0xf0) === 0xc0));
  }
});
