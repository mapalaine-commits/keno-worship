import assert from "node:assert/strict";
import test from "node:test";
import { musicSlideCount } from "./pptx.ts";
import type { ServiceSong } from "../service/types.ts";

test("music keeps playing on the blank slide and stops on the click after it", () => {
  const song = { slideStart: 3, slideEnd: 11 } as ServiceSong;
  assert.equal(musicSlideCount(song), 10);
});
