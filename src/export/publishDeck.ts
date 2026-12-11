const REPO = "mapalaine-commits/keno-worship";
const API = "https://api.github.com";

export function deckFileName(originalName: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-").replace("T", " ").slice(0, 19);
  const base = (originalName || "service.pptx").split(/[/\\]/).pop()?.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/\.pptx$/i, "").trim() || "service";
  return `${stamp} ${base}.pptx`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const block = 0x8000;
  for (let index = 0; index < bytes.length; index += block) {
    binary += String.fromCharCode(...bytes.subarray(index, index + block));
  }
  return btoa(binary);
}

type RequestFn = (url: string, init: RequestInit) => Promise<Response>;

async function readError(response: Response): Promise<string> {
  const text = await response.text();
  return text.replace(/\s+/g, " ").slice(0, 240);
}

export async function loadGithubToken(): Promise<string | null> {
  const saved = localStorage.getItem("keno-github-token")?.trim();
  if (saved) return saved;
  try {
    const response = await fetch(new URL("github-token.txt", document.baseURI).href);
    if (!response.ok) return null;
    const token = (await response.text()).trim();
    if (!token || token.startsWith("<") || token.startsWith("{")) return null;
    return token;
  } catch {
    return null;
  }
}

export function rememberGithubToken(token: string): void {
  localStorage.setItem("keno-github-token", token.trim());
}

const DROPBOX_FOLDER = "/Keno Worship";

export async function loadDropboxToken(): Promise<string | null> {
  const saved = localStorage.getItem("keno-dropbox-token")?.trim();
  if (saved) return saved;
  try {
    const response = await fetch(new URL("dropbox-token.txt", document.baseURI).href);
    if (!response.ok) return null;
    const token = (await response.text()).trim();
    if (!token || token.startsWith("<") || token.startsWith("{")) return null;
    return token;
  } catch {
    return null;
  }
}

export function rememberDropboxToken(token: string): void {
  localStorage.setItem("keno-dropbox-token", token.trim());
}

export async function publishDeckToDropbox(options: {
  bytes: Uint8Array;
  originalName: string;
  token: string;
  now?: Date;
  request?: RequestFn;
}): Promise<{ path: string; name: string }> {
  const request = options.request ?? ((url, init) => fetch(url, init));
  const token = options.token.trim();
  if (!token) throw new Error("A Dropbox token is needed before the deck can be copied there.");
  const name = deckFileName(options.originalName, options.now);
  const path = `${DROPBOX_FOLDER}/${name}`;
  const response = await request("https://content.dropboxapi.com/2/files/upload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/octet-stream",
      "Dropbox-API-Arg": JSON.stringify({ path, mode: "add", autorename: true, mute: false }),
    },
    body: options.bytes,
  });
  if (!response.ok) throw new Error(`Dropbox returned ${response.status}: ${await readError(response)}`);
  const saved = await response.json();
  return { path: (saved.path_display as string) || path, name: (saved.name as string) || name };
}

export async function publishDeckToGithub(options: {
  bytes: Uint8Array;
  originalName: string;
  token: string;
  now?: Date;
  request?: RequestFn;
}): Promise<{ commit: string; path: string; url: string }> {
  const request = options.request ?? ((url, init) => fetch(url, init));
  const token = options.token.trim();
  if (!token) throw new Error("A GitHub token is needed before the deck can be committed.");
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "keno-worship",
  };
  const call = async (path: string, method: string, body?: unknown) => {
    const response = await request(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!response.ok) throw new Error(`GitHub returned ${response.status} for ${path}: ${await readError(response)}`);
    return response.json();
  };

  const now = options.now ?? new Date();
  const path = `decks/${deckFileName(options.originalName, now)}`;
  const ref = await call(`/repos/${REPO}/git/ref/heads/main`, "GET");
  const parent = ref.object.sha as string;
  const parentCommit = await call(`/repos/${REPO}/git/commits/${parent}`, "GET");
  const blob = await call(`/repos/${REPO}/git/blobs`, "POST", { content: bytesToBase64(options.bytes), encoding: "base64" });
  const tree = await call(`/repos/${REPO}/git/trees`, "POST", {
    base_tree: parentCommit.tree.sha,
    tree: [{ path, mode: "100644", type: "blob", sha: blob.sha }],
  });
  const commit = await call(`/repos/${REPO}/git/commits`, "POST", {
    message: `Save service slide deck\n\n${path}`,
    tree: tree.sha,
    parents: [parent],
    author: { name: "Keno Worship", email: "worship@keno.church", date: now.toISOString() },
  });
  await call(`/repos/${REPO}/git/refs/heads/main`, "PATCH", { sha: commit.sha });
  return { commit: commit.sha as string, path, url: `https://github.com/${REPO}/commit/${commit.sha}` };
}
