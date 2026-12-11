const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

function deckFileName(originalName, now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, "-").replace("T", " ").slice(0, 19);
  const base = path.basename(originalName || "service.pptx").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/\.pptx$/i, "").trim() || "service";
  return `${stamp} ${base}.pptx`;
}

function findRepo(starts) {
  for (const start of starts) {
    if (!start) continue;
    let dir = path.resolve(start);
    for (let step = 0; step < 12; step += 1) {
      if (fs.existsSync(path.join(dir, ".git"))) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

function git(repo, args) {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      args,
      {
        cwd: repo,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Keno Worship",
          GIT_AUTHOR_EMAIL: "worship@keno.church",
          GIT_COMMITTER_NAME: "Keno Worship",
          GIT_COMMITTER_EMAIL: "worship@keno.church",
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          const detail = `${stderr || ""}`.trim() || error.message;
          reject(new Error(detail));
          return;
        }
        resolve(`${stdout || ""}`.trim());
      },
    );
  });
}

async function commitServiceDeck({ bytes, originalName, starts, now }) {
  const repo = findRepo(starts);
  if (!repo) throw new Error("The worship repository was not found, so the deck was not committed.");
  const name = deckFileName(originalName, now);
  const decks = path.join(repo, "decks");
  fs.mkdirSync(decks, { recursive: true });
  const destination = path.join(decks, name);
  fs.writeFileSync(destination, Buffer.from(bytes));
  const relative = path.join("decks", name);
  await git(repo, ["add", "--", relative]);
  await git(repo, ["commit", "-m", `Save service slide deck\n\n${relative}`, "--", relative]);
  const commit = await git(repo, ["rev-parse", "HEAD"]);
  return { repo, relative, commit };
}

module.exports = { commitServiceDeck, deckFileName, findRepo };
