import { useEffect, useMemo, useState } from "react";
import { player } from "../audio/live.ts";
import { renderSongAudio } from "../audio/render.ts";
import { applySettings, parseMidi, writeMidi } from "../engine/midi.ts";
import { defaultSettings, instrumentAtTick, type SongSettings } from "../engine/settings.ts";
import { loadDropboxToken, loadGithubToken, publishDeckToDropbox, publishDeckToGithub, rememberDropboxToken, rememberGithubToken } from "../export/publishDeck.ts";
import { buildServicePptx, playThroughLine } from "../export/pptx.ts";
import { GM_NAMES } from "../soundfont/gm.ts";
import { addRecordings, addSoundFont, allBanks, asset, instrumentChoices, type InstrumentChoice } from "../soundfont/library.ts";
import type { ServiceFile, ServiceSlide, ServiceSong } from "../service/types.ts";

const CHANNEL = "keno-worship";

function settingsKey(serviceId: string): string {
  return `keno-worship-settings:${serviceId}`;
}

function readSettings(service: ServiceFile): Record<string, SongSettings> {
  const saved = localStorage.getItem(settingsKey(service.id));
  const parsed = saved ? (JSON.parse(saved) as Record<string, SongSettings>) : {};
  const settings: Record<string, SongSettings> = {};
  for (const song of service.songs) {
    settings[song.id] = defaultSettings({
      tempoPercent: song.tempoPercent,
      volume: song.volume,
      instrument: song.instrument,
      instrumentBank: 0,
      ...parsed[song.id],
    });
  }
  return settings;
}

function choiceValue(program: number | null, bank: number): string {
  return program == null ? "as-written" : `${bank}:${program}`;
}

function noteFor(service: ServiceFile, slide: ServiceSlide, settings: Record<string, SongSettings>, choices: InstrumentChoice[]): string {
  const line = playThroughLine(service, slide.number);
  const song = service.songs.find((item) => slide.number >= item.slideStart && slide.number <= item.slideEnd + 1);
  if (!song) return line;
  const songSettings = settings[song.id];
  const sound = instrumentAtTick(songSettings, 0);
  const named = choices.find((choice) => choice.program === sound?.program && choice.bank === sound?.bank);
  const instrument = sound == null ? "As written" : named?.label ?? GM_NAMES[sound.program] ?? `Program ${sound.program}`;
  const key = songSettings.transpose === 0 ? "written key" : `${songSettings.transpose > 0 ? "+" : ""}${songSettings.transpose} semitones`;
  return [line, song.title, `Tempo: ${songSettings.tempoPercent}% of the written speed`, `Key: ${key}`, `Volume: ${Math.round(songSettings.volume * 100)}%`, `Instrument: ${instrument}`, slide.detail ? `This slide: ${slide.detail}` : ""].filter(Boolean).join("\n");
}

function Projector() {
  const [image, setImage] = useState("");
  const [black, setBlack] = useState(false);
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (event: MessageEvent<{ image?: string; black?: boolean }>) => {
      if (typeof event.data.image === "string") setImage(event.data.image);
      if (typeof event.data.black === "boolean") setBlack(event.data.black);
    };
    channel.postMessage({ type: "hello" });
    return () => channel.close();
  }, []);
  if (black || !image) return <div className="projector blank" />;
  return <img className="projector" src={image} alt="" />;
}

export function App() {
  if (new URLSearchParams(window.location.search).get("view") === "projector") return <Projector />;
  return <Operator />;
}

function Operator() {
  const [service, setService] = useState<ServiceFile | null>(null);
  const [settings, setSettings] = useState<Record<string, SongSettings>>({});
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState("Loading the December 13 service.");
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [black, setBlack] = useState(false);
  const [added, setAdded] = useState<InstrumentChoice[]>([]);
  const [error, setError] = useState("");
  const [tokenPrompt, setTokenPrompt] = useState("");
  const [dropboxPrompt, setDropboxPrompt] = useState("");
  const midiCache = useMemo(() => new Map<string, Uint8Array>(), []);

  useEffect(() => {
    fetch(asset("service/service.json"))
      .then((response) => response.json())
      .then((loaded: ServiceFile) => {
        setService(loaded);
        setSettings(readSettings(loaded));
        setStatus(`${loaded.church}. ${loaded.slides.length} slides, ${loaded.songs.length} songs.`);
      })
      .catch(() => setError("The December 13 service file could not be opened."));
    instrumentChoices().then(setAdded).catch(() => setAdded([]));
  }, []);

  useEffect(() => {
    if (!service) return;
    localStorage.setItem(settingsKey(service.id), JSON.stringify(settings));
  }, [service, settings]);

  const slide = service?.slides[index];
  const song = service?.songs.find((item) => slide && slide.number >= item.slideStart && slide.number <= item.slideEnd + 1) ?? null;
  const songSettings = song ? settings[song.id] : null;

  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    const publish = () => channel.postMessage({ image: slide ? asset(slide.image) : "", black });
    channel.onmessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === "hello") publish();
    };
    publish();
    return () => channel.close();
  }, [slide, black]);

  const choices = useMemo(() => {
    const bundled: InstrumentChoice[] = [];
    GM_NAMES.forEach((label, program) => {
      bundled.push({ id: `fluid-${program}`, label, group: "FluidR3 GM", program, bank: 0 });
      bundled.push({ id: `tim-${program}`, label, group: "TimGM6mb", program, bank: 1 });
    });
    return bundled.concat(added);
  }, [added]);

  function updateSong(patch: Partial<SongSettings>, restart: boolean) {
    if (!song || !songSettings) return;
    const next = { ...songSettings, ...patch };
    const all = { ...settings, [song.id]: next };
    setSettings(all);
    if (restart && playing) void playSong(song, next, true);
    if (!restart) player.setVolume(next.volume);
  }

  async function songMidi(item: ServiceSong): Promise<Uint8Array> {
    const cached = midiCache.get(item.id);
    if (cached) return cached;
    const response = await fetch(asset(item.file));
    if (!response.ok) throw new Error(`${item.title} could not be loaded.`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    midiCache.set(item.id, bytes);
    return bytes;
  }

  async function playSong(item: ServiceSong, nextSettings: SongSettings, resume: boolean) {
    setError("");
    setStatus("Loading the instrument files. The large FluidR3 soundfont takes a moment the first time.");
    const banks = await allBanks();
    await player.prepare(banks);
    for (const bank of banks.filter((entry) => entry.bankOffset >= 2)) await player.addBank(bank);
    setStatus(`Playing ${item.title}.`);
    await player.start(await songMidi(item), nextSettings, resume);
    setPlaying(true);
  }

  async function togglePlay() {
    if (!song || !songSettings) return;
    if (playing) {
      player.stop();
      setPlaying(false);
      setStatus("Music stopped.");
      return;
    }
    try {
      await playSong(song, songSettings, false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The song could not be played.");
    }
  }

  async function onInstrument(value: string) {
    if (!song || !songSettings) return;
    if (value === "as-written") {
      if (!playing) updateSong({ instrument: null, instrumentMarks: [] }, false);
      return;
    }
    const [bankText, programText] = value.split(":");
    const bank = Number(bankText);
    const program = Number(programText);
    if (playing) {
      const marks = [...songSettings.instrumentMarks, { tick: player.currentTick(), program, bank }];
      updateSong({ instrumentMarks: marks }, true);
      return;
    }
    updateSong({ instrument: program, instrumentBank: bank, instrumentMarks: [] }, false);
  }

  async function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const list = [...files];
    try {
      const wavs = list.filter((file) => /\.wav$/i.test(file.name));
      const fonts = list.filter((file) => /\.sf[23]$/i.test(file.name));
      if (wavs.length > 0) await addRecordings(wavs);
      for (const font of fonts) await addSoundFont(font);
      setAdded(await instrumentChoices());
      const banks = await allBanks();
      await player.prepare(banks);
      for (const bank of banks.filter((entry) => entry.bankOffset >= 2)) await player.addBank(bank);
      setStatus("The new instrument is in the list.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That instrument could not be added.");
    }
  }

  async function makePowerPoint() {
    if (!service) return;
    setBusy(true);
    setError("");
    try {
      const banks = await allBanks();
      const audio = new Map<string, Uint8Array>();
      for (const [position, item] of service.songs.entries()) {
        setStatus(`Recording ${item.title} (${position + 1} of ${service.songs.length}).`);
        const rewritten = writeMidi(applySettings(parseMidi(await songMidi(item)), settings[item.id]));
        audio.set(item.id, await renderSongAudio(rewritten, settings[item.id].volume, banks));
      }
      setStatus("Building the service PowerPoint.");
      const pictures = new Map<number, Blob>();
      for (const item of service.slides) {
        const response = await fetch(asset(item.image));
        pictures.set(item.number, await response.blob());
      }
      const notes = new Map<number, string>();
      for (const item of service.slides) notes.set(item.number, noteFor(service, item, settings, choices));
      const bytes = await buildServicePptx(service, notes, audio, pictures);
      let devicePath = "";
      if (window.keno) {
        const saved = await window.keno.saveFile(service.pptxName, bytes);
        if (!saved) {
          setStatus("The PowerPoint was not saved.");
          return;
        }
        devicePath = saved.path;
      } else {
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = service.pptxName;
        link.click();
        URL.revokeObjectURL(url);
        devicePath = service.pptxName;
      }
      setStatus("Sending the deck to the repository.");
      try {
        const token = tokenPrompt.trim() || (await loadGithubToken());
        if (!token) throw new Error("A GitHub token is needed before the deck can be committed.");
        if (tokenPrompt.trim()) rememberGithubToken(tokenPrompt);
        const published = await publishDeckToGithub({ bytes, originalName: service.pptxName, token });
        let dropboxNote = "";
        try {
          const dropboxToken = dropboxPrompt.trim() || (await loadDropboxToken());
          if (dropboxToken) {
            if (dropboxPrompt.trim()) rememberDropboxToken(dropboxPrompt);
            const copied = await publishDeckToDropbox({ bytes, originalName: service.pptxName, token: dropboxToken });
            dropboxNote = ` Dropbox copy: ${copied.path}.`;
          }
        } catch (dropboxError) {
          const message = dropboxError instanceof Error ? dropboxError.message : "Dropbox copy failed.";
          dropboxNote = ` Dropbox copy failed: ${message}`;
        }
        setError("");
        setStatus(`Saved ${devicePath}. Committed the next deck version: ${published.url}.${dropboxNote}`);
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "The deck was not committed.";
        if (window.keno?.commitLocal) {
          const local = await window.keno.commitLocal(service.pptxName, bytes);
          if (local?.commit) {
            setStatus(`Saved ${devicePath}. Committed ${local.commit.slice(0, 7)} in the local repository.`);
            return;
          }
        }
        setError(message);
        setStatus(`Saved ${devicePath} on this device. It was not committed to the repository.`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The PowerPoint could not be made.");
      setStatus("The PowerPoint was not made.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") setIndex((value) => (service ? Math.min(service.slides.length - 1, value + 1) : value));
      if (event.key === "ArrowLeft" || event.key === "PageUp") setIndex((value) => Math.max(0, value - 1));
      if (event.key === " ") {
        event.preventDefault();
        void togglePlay();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const sound = songSettings ? instrumentAtTick(songSettings, playing ? player.currentTick() : 0) : null;
  const groups = new Map<string, InstrumentChoice[]>();
  for (const choice of choices) {
    const list = groups.get(choice.group) ?? [];
    list.push(choice);
    groups.set(choice.group, list);
  }

  return (
    <div className="app">
      <header>
        <div>
          <p className="eyebrow">Keno Christian Church</p>
          <h1>Slide deck configuration</h1>
          <p className="deck-title">{service?.title ?? "December 13, 2026 — Advent Joy"}</p>
        </div>
        <div className="header-actions">
          <button type="button" onClick={() => (window.keno ? void window.keno.openProjector() : window.open("./?view=projector", "keno-projector", "width=1280,height=720"))}>Projector</button>
          <button type="button" onClick={() => setBlack((value) => !value)}>{black ? "Show slide" : "Black screen"}</button>
          <button type="button" className="primary" disabled={!service || busy} onClick={() => void makePowerPoint()}>{busy ? "Working…" : "Make service PowerPoint"}</button>
        </div>
      </header>
      <main>
        <section className="stage">
          {slide && !black ? <img src={asset(slide.image)} alt={`Slide ${slide.number}`} /> : <div className="blackout">Black</div>}
          <div className="stage-bar">
            <button type="button" onClick={() => setIndex((value) => Math.max(0, value - 1))} disabled={index === 0}>Previous</button>
            <span>Slide {slide?.number ?? 0} of {service?.slides.length ?? 0}</span>
            <button type="button" onClick={() => setIndex((value) => (service ? Math.min(service.slides.length - 1, value + 1) : value))} disabled={!service || index >= service.slides.length - 1}>Next</button>
          </div>
          <div className="film" role="list">
            {service?.slides.map((item, itemIndex) => (
              <button type="button" key={item.number} className={itemIndex === index ? "selected" : ""} onClick={() => setIndex(itemIndex)}>
                <img src={asset(item.image)} alt="" />
              </button>
            ))}
          </div>
        </section>
        <section className="song">
          <h2>{song ? song.title : "No song on this slide"}</h2>
          <p className="cue">{slide ? playThroughLine(service!, slide.number) : ""}</p>
          {slide?.detail ? <p className="detail">{slide.detail}</p> : null}
          {song && songSettings ? (
            <div className="controls">
              <label>Pitch
                <input type="range" min={-12} max={12} value={songSettings.transpose} onChange={(event) => updateSong({ transpose: Number(event.target.value) }, playing)} />
                <span>{songSettings.transpose > 0 ? `+${songSettings.transpose}` : songSettings.transpose}</span>
              </label>
              <label>Tempo
                <input type="range" min={60} max={160} value={songSettings.tempoPercent} onChange={(event) => updateSong({ tempoPercent: Number(event.target.value) }, playing)} />
                <span>{songSettings.tempoPercent}%</span>
              </label>
              <label>Volume
                <input type="range" min={0} max={100} value={Math.round(songSettings.volume * 100)} onChange={(event) => updateSong({ volume: Number(event.target.value) / 100 }, false)} />
                <span>{Math.round(songSettings.volume * 100)}%</span>
              </label>
              <label>Instrument
                <select value={choiceValue(sound?.program ?? null, sound?.bank ?? 0)} onChange={(event) => void onInstrument(event.target.value)}>
                  <option value="as-written">As written</option>
                  {[...groups.entries()].map(([group, items]) => (
                    <optgroup key={group} label={group}>
                      {items.map((item) => <option key={item.id} value={choiceValue(item.program, item.bank)}>{item.label}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <div className="play-row">
                <button type="button" className="primary" onClick={() => void togglePlay()}>{playing ? "Stop" : "Play"}</button>
                {songSettings.instrumentMarks.length > 0 ? <button type="button" onClick={() => updateSong({ instrumentMarks: [] }, playing)}>Clear mid-song changes</button> : null}
              </div>
              {songSettings.instrumentMarks.length > 0 ? <p className="detail">{songSettings.instrumentMarks.length} instrument change{songSettings.instrumentMarks.length === 1 ? "" : "s"} recorded in this song.</p> : <p className="detail">Change the instrument while the song is playing to switch it at that moment. The service recording follows the same change.</p>}
              <label className="add">Add instrument
                <input type="file" accept=".sf2,.sf3,.wav,audio/wav" multiple onChange={(event) => { void addFiles(event.target.files); event.target.value = ""; }} />
              </label>
            </div>
          ) : <p className="detail">Move to a song title to set its pitch, tempo, volume, and instrument.</p>}
          <p className="status">{status}</p>
          {error ? <p className="error">{error}</p> : null}
          {error ? (
            <label className="add">GitHub token
              <input type="password" value={tokenPrompt} placeholder="Paste a token, then save the deck again" onChange={(event) => setTokenPrompt(event.target.value)} />
            </label>
          ) : null}
        </section>
      </main>
    </div>
  );
}
