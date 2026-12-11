import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { buildServicePptx, musicSlideCount } from "./pptx.ts";
import type { ServiceFile, ServiceSong } from "../service/types.ts";

test("music keeps playing on the blank slide and stops on the click after it", () => {
  const song = { slideStart: 3, slideEnd: 11 } as ServiceSong;
  assert.equal(musicSlideCount(song), 10);
});

test("music starts when the first lyrics slide appears", async () => {
  const service = {
    id: "demo",
    church: "Keno Christian Church",
    title: "Demo",
    pptxName: "demo.pptx",
    slides: [
      { number: 1, image: "slides/001.jpg", cue: "", detail: "", songId: "song" },
      { number: 2, image: "slides/002.jpg", cue: "", detail: "", songId: "song" },
      { number: 3, image: "slides/003.jpg", cue: "", detail: "", songId: "song" },
    ],
    songs: [{ id: "song", title: "Song", file: "songs/song.mid", slideStart: 1, slideEnd: 2, tempoPercent: 100, volume: 1, instrument: null, instrumentName: "As written" }],
  } as ServiceFile;
  const pptx = await buildServicePptx(service, new Map(), new Map([["song", new Uint8Array([1, 2, 3])]]), new Map());
  const zip = await JSZip.loadAsync(pptx);
  const firstLyrics = await zip.file("ppt/slides/slide2.xml")!.async("string");
  assert.match(firstLyrics, /nodeType="withEffect"/);
  assert.doesNotMatch(firstLyrics, /nodeType="clickEffect"/);
  assert.match(firstLyrics, /<p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="0"\/>/);
});
