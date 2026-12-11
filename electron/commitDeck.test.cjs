const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { commitServiceDeck, deckFileName } = require("./commitDeck.cjs");

function git(repo, args) {
  execFileSync("git", args, {
    cwd: repo,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  });
}

test("deck names keep the service title and stay safe for Windows", () => {
  const name = deckFileName("Keno service - December 13 2026 Advent Joy.pptx", new Date("2026-12-13T15:04:05.123Z"));
  assert.equal(name, "2026-12-13 15-04-05 Keno service - December 13 2026 Advent Joy.pptx");
  assert.equal(name.includes(":"), false);
});

test("each saved deck is a new commit and the first version stays", async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "keno-deck-"));
  git(repo, ["init", "-b", "main"]);
  fs.writeFileSync(path.join(repo, "service.json"), "{\"id\":\"2026-12-13\"}\n");
  git(repo, ["add", "service.json"]);
  git(repo, ["commit", "-m", "Add the December 13 service"]);
  const first = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo }).toString().trim();

  const firstDeck = await commitServiceDeck({
    bytes: Buffer.from("deck-one"),
    originalName: "Keno service - December 13 2026 Advent Joy.pptx",
    starts: [repo],
    now: new Date("2026-12-14T18:00:00.000Z"),
  });
  const secondDeck = await commitServiceDeck({
    bytes: Buffer.from("deck-two"),
    originalName: "Keno service - December 13 2026 Advent Joy.pptx",
    starts: [repo],
    now: new Date("2026-12-21T18:00:00.000Z"),
  });

  const log = execFileSync("git", ["log", "--format=%s"], { cwd: repo }).toString().trim().split("\n");
  assert.deepEqual(log, ["Save service slide deck", "Save service slide deck", "Add the December 13 service"]);
  assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo }).toString().trim(), secondDeck.commit);
  assert.notEqual(firstDeck.commit, secondDeck.commit);
  assert.equal(execFileSync("git", ["rev-parse", "HEAD~2"], { cwd: repo }).toString().trim(), first);
  assert.equal(fs.readFileSync(path.join(repo, "service.json"), "utf8"), "{\"id\":\"2026-12-13\"}\n");
  assert.equal(fs.readFileSync(path.join(repo, firstDeck.relative)).toString(), "deck-one");
  assert.equal(fs.readFileSync(path.join(repo, secondDeck.relative)).toString(), "deck-two");
});
