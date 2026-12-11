import assert from "node:assert/strict";
import test from "node:test";
import { trimLeadingSilence } from "./silence.ts";

test("leading silence is removed and a short pre-roll stays", () => {
  const left = new Float32Array(44100);
  const right = new Float32Array(44100);
  left[22050] = 0.2;
  const trimmed = trimLeadingSilence(left, right, 44100);
  assert.ok(trimmed.left.length < left.length);
  assert.ok(Math.abs(trimmed.left[Math.floor(0.02 * 44100)] ?? 0) > 0.1);
});

test("a sound that starts immediately is left alone", () => {
  const left = new Float32Array([0.2, 0, 0]);
  const right = new Float32Array([0.2, 0, 0]);
  const trimmed = trimLeadingSilence(left, right, 44100);
  assert.equal(trimmed.left.length, 3);
});
