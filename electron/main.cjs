const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { commitServiceDeck } = require("./commitDeck.cjs");

const dist = path.join(__dirname, "..", "dist");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".mid": "audio/midi",
  ".sf2": "application/octet-stream",
  ".sf3": "application/octet-stream",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
};

function resolveFile(urlPath) {
  const requestPath = decodeURIComponent(urlPath.split("?")[0]);
  const safe = path.normalize(requestPath).replace(/^(\.\.[/\\])+/, "");
  if (safe.startsWith(`${path.sep}instruments${path.sep}`) || safe.startsWith("/instruments/")) {
    const name = path.basename(safe);
    const bundled = path.join(process.resourcesPath, "instruments", name);
    if (fs.existsSync(bundled)) return bundled;
  }
  const relative = safe.replace(/^[/\\]/, "");
  if (relative === "" || relative === "index.html") return path.join(dist, "index.html");
  const candidate = path.join(dist, relative);
  if (candidate.startsWith(dist) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  return null;
}

function startServer() {
  const server = http.createServer((request, response) => {
    try {
      const file = resolveFile(request.url || "/");
      if (!file) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Not found");
        return;
      }
      response.writeHead(200, { "Content-Type": types[path.extname(file).toLowerCase()] || "application/octet-stream" });
      fs.createReadStream(file).pipe(response);
    } catch (error) {
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(error instanceof Error ? error.message : "The page could not be opened.");
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(`http://127.0.0.1:${address.port}/`);
    });
  });
}

let baseUrl = "";

function openWindow(url, options) {
  const window = new BrowserWindow({
    width: options.width,
    height: options.height,
    title: options.title,
    backgroundColor: "#11100e",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.loadURL(url);
  return window;
}

app.whenReady().then(async () => {
  baseUrl = await startServer();
  openWindow(baseUrl, { width: 1440, height: 900, title: "Keno Worship" });
});

app.on("window-all-closed", () => app.quit());

ipcMain.handle("open-projector", () => {
  openWindow(`${baseUrl}?view=projector`, { width: 1280, height: 720, title: "Keno Worship projector" });
});

ipcMain.handle("save-file", async (_event, payload) => {
  const chosen = await dialog.showSaveDialog({
    defaultPath: payload.name,
    filters: [{ name: "PowerPoint", extensions: ["pptx"] }],
  });
  if (chosen.canceled || !chosen.filePath) return null;
  const bytes = Buffer.from(payload.data);
  fs.writeFileSync(chosen.filePath, bytes);
  try {
    const committed = await commitServiceDeck({
      bytes,
      originalName: payload.name || path.basename(chosen.filePath),
      starts: [process.env.KENO_REPO, process.cwd(), path.dirname(process.execPath), app.getAppPath()],
    });
    return { path: chosen.filePath, commit: committed.commit, relative: committed.relative };
  } catch (error) {
    return { path: chosen.filePath, commit: null, error: error instanceof Error ? error.message : "The deck was not committed." };
  }
});
