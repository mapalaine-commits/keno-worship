import assert from "node:assert/strict";
import test from "node:test";
import { deckFileName, publishDeckToDropbox, publishDeckToGithub } from "./publishDeck.ts";

test("deck file names stay safe and distinct", () => {
  const name = deckFileName("Keno service - December 13 2026 Advent Joy.pptx", new Date("2026-12-14T18:00:00.000Z"));
  assert.equal(name, "2026-12-14 18-00-00 Keno service - December 13 2026 Advent Joy.pptx");
  assert.equal(name.includes(":"), false);
});

test("publishing a deck commits it on main without touching the first version", async () => {
  const calls: { url: string; method: string; body?: string }[] = [];
  const request = async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method ?? "GET", body: typeof init.body === "string" ? init.body : undefined });
    const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
    if (url.endsWith("/git/ref/heads/main") && init.method === "GET") return json({ object: { sha: "parent-sha" } });
    if (url.endsWith("/git/commits/parent-sha")) return json({ tree: { sha: "tree-sha" } });
    if (url.endsWith("/git/blobs")) return json({ sha: "blob-sha" });
    if (url.endsWith("/git/trees")) return json({ sha: "new-tree" });
    if (url.endsWith("/git/commits") && init.method === "POST") return json({ sha: "new-commit" });
    if (url.endsWith("/git/refs/heads/main") && init.method === "PATCH") return json({ ref: "refs/heads/main" });
    return new Response("missing", { status: 500 });
  };
  const result = await publishDeckToGithub({
    bytes: new TextEncoder().encode("deck"),
    originalName: "Keno service - December 13 2026 Advent Joy.pptx",
    token: "token",
    now: new Date("2026-12-14T18:00:00.000Z"),
    request,
  });
  assert.equal(result.commit, "new-commit");
  assert.equal(result.path, "decks/2026-12-14 18-00-00 Keno service - December 13 2026 Advent Joy.pptx");
  assert.equal(result.url, "https://github.com/mapalaine-commits/keno-worship/commit/new-commit");
  const tree = JSON.parse(calls.find((call) => call.url.endsWith("/git/trees"))?.body ?? "{}");
  assert.equal(tree.base_tree, "tree-sha");
  assert.equal(tree.tree[0].path, result.path);
  const commit = JSON.parse(calls.find((call) => call.url.endsWith("/git/commits") && call.method === "POST")?.body ?? "{}");
  assert.deepEqual(commit.parents, ["parent-sha"]);
});

test("a Dropbox copy is uploaded into the Keno Worship folder", async () => {
  let arg = "";
  const request = async (_url: string, init: RequestInit) => {
    arg = new Headers(init.headers).get("Dropbox-API-Arg") ?? "";
    return new Response(JSON.stringify({ name: "deck.pptx", path_display: "/Keno Worship/deck.pptx" }), { status: 200 });
  };
  const result = await publishDeckToDropbox({
    bytes: new Uint8Array([1, 2, 3]),
    originalName: "Keno service - December 13 2026 Advent Joy.pptx",
    token: "token",
    now: new Date("2026-12-14T18:00:00.000Z"),
    request,
  });
  assert.equal(result.path, "/Keno Worship/deck.pptx");
  assert.match(arg, /\/Keno Worship\/2026-12-14 18-00-00 Keno service - December 13 2026 Advent Joy.pptx/);
});
