import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import type { ServiceFile, ServiceSong } from "../service/types.ts";

const PIXEL_PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="), (char) => char.charCodeAt(0));

function timingXml(shapeId: string, slides: number): string {
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="5" presetID="1" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="clickEffect" grpId="0"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr><p:cTn id="6" dur="600000" fill="hold"/><p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl></p:cBhvr></p:cmd></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq><p:audio><p:cMediaNode vol="100000" numSld="${slides}" showWhenStopped="0"><p:cTn id="7" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:endCondLst><p:cond evt="onStopAudio" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst></p:cTn><p:tgtEl><p:spTgt spid="${shapeId}"/></p:tgtEl></p:cMediaNode></p:audio></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
}

function audioShape(shapeId: string): string {
  return `<p:pic><p:nvPicPr><p:cNvPr id="${shapeId}" name="Song audio"><a:hlinkClick r:id="" action="ppaction://media"/></p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr><a:audioFile r:link="rIdKenoAudio"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="rIdKenoMedia"/></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="rIdKenoIcon"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="45720" cy="45720"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

export function musicSlideCount(song: ServiceSong): number {
  // Audio starts on the first lyric slide. PowerPoint ends the clip when the
  // numbered slide in this count begins, so the count reaches the slide after
  // the blank. The blank still has music, and the next click finishes it.
  return Math.max(1, song.slideEnd - song.slideStart + 2);
}

export function playThroughLine(service: ServiceFile, slideNumber: number): string {
  const finished = service.songs.find((song) => slideNumber === song.slideEnd + 1);
  if (finished) return "The music is still playing on this blank slide. The next click, past this slide, finishes it.";
  const song = service.songs.find((item) => slideNumber >= item.slideStart && slideNumber <= item.slideEnd);
  if (!song) return "Advance this slide by hand.";
  if (slideNumber === song.slideStart) return "Song title. Advance by hand. The music has not started.";
  if (slideNumber === song.slideStart + 1) return "First words. The next click starts the music and this slide stays up. The click after that advances.";
  return "The music is playing. Advance the words by hand.";
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  const block = 0x8000;
  for (let index = 0; index < bytes.length; index += block) {
    text += String.fromCharCode(...bytes.subarray(index, index + block));
  }
  return btoa(text);
}

export async function buildServicePptx(service: ServiceFile, notes: Map<number, string>, audio: Map<string, Uint8Array>, slideBlobs: Map<number, Blob>): Promise<Uint8Array> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "KENO", width: 13.333, height: 7.5 });
  pptx.layout = "KENO";
  pptx.title = service.title;
  pptx.author = service.church;
  for (const slide of service.slides) {
    const page = pptx.addSlide();
    const blob = slideBlobs.get(slide.number);
    if (blob) {
      const data = `data:${blob.type || "image/jpeg"};base64,${await blobToBase64(blob)}`;
      page.addImage({ data, x: 0, y: 0, w: 13.333, h: 7.5 });
    }
    page.addNotes(notes.get(slide.number) ?? playThroughLine(service, slide.number));
  }
  const raw = (await pptx.write({ outputType: "arraybuffer" })) as ArrayBuffer;
  const zip = await JSZip.loadAsync(raw);
  zip.file("ppt/media/keno-pixel.png", PIXEL_PNG);
  let types = await zip.file("[Content_Types].xml")!.async("string");
  if (!types.includes('Extension="mp3"')) types = types.replace("</Types>", '<Default Extension="mp3" ContentType="audio/mpeg"/></Types>');
  if (!types.includes('Extension="png"')) types = types.replace("</Types>", '<Default Extension="png" ContentType="image/png"/></Types>');
  zip.file("[Content_Types].xml", types);

  for (const song of service.songs) {
    const mp3 = audio.get(song.id);
    if (!mp3) continue;
    const media = `song-${song.id}.mp3`;
    zip.file(`ppt/media/${media}`, mp3);
    const slideNumber = song.slideStart + 1;
    const slidePath = `ppt/slides/slide${slideNumber}.xml`;
    const relPath = `ppt/slides/_rels/slide${slideNumber}.xml.rels`;
    let slideXml = await zip.file(slidePath)!.async("string");
    let relXml = await zip.file(relPath)!.async("string");
    relXml = relXml.replace(
      "</Relationships>",
      `<Relationship Id="rIdKenoAudio" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/audio" Target="../media/${media}"/>` +
        `<Relationship Id="rIdKenoMedia" Type="http://schemas.microsoft.com/office/2007/relationships/media" Target="../media/${media}"/>` +
        `<Relationship Id="rIdKenoIcon" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/keno-pixel.png"/></Relationships>`,
    );
    slideXml = slideXml.replace("</p:spTree>", `${audioShape("400")}</p:spTree>`);
    slideXml = slideXml.replace("</p:sld>", `<p:bldLst><p:bldP spid="400" grpId="0"/></p:bldLst>${timingXml("400", musicSlideCount(song))}</p:sld>`);
    zip.file(slidePath, slideXml);
    zip.file(relPath, relXml);
  }
  return zip.generateAsync({ type: "uint8array" });
}
