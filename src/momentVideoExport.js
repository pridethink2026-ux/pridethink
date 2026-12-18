/*
  momentVideoExport.js — punto 131 (descargar un Momento con música como video)
  ----------------------------------------------------------------------------
  Arma EN EL TELÉFONO un MP4 con la foto del momento y su música, para que
  el autor lo guarde o lo comparta en otras redes. Nada se sube: el video
  nunca sale del teléfono salvo que la persona lo comparta.

  - Video: H.264 de 720×1280 (vertical, como un Momento), 30 cuadros por
    segundo, con el índice al principio ("fast start"). Cada cuadro es la
    foto (ya trae su texto quemado) sobre negro, la línea del crédito de la
    música abajo y la marca de Pridethink (logo + nombre), que cambia de
    esquina cada WATERMARK_STEP_SEC segundos.
  - Duración: la del tramo de la música, MOMENT_DURATION_MS (17 s) desde
    music.startSec.
  - Audio (decisión de Rorby, 2026-12-17):
      A) AAC si el teléfono puede codificarlo (canEncodeAudio): el MP3 se
         decodifica entero (decodeAudioData), se toma el tramo y se le
         ponen los mismos fundidos de 0,4 s que en el visor.
      B) Si no puede (hay iPhones sin AAC, punto 101): se COPIAN los
         cuadros del MP3 tal cual dentro del MP4, sin recodificar (sin
         fundidos). Si este MP4 no lo aceptan Instagram o WhatsApp, el paso
         siguiente es C: versiones .m4a (AAC) de cada pista, generadas con
         ffmpeg, que se copiarían igual que en B.
  - La foto y el MP3 se bajan con fetch() y el CORS del bucket (punto 116),
    con cache "no-store" (ver imageCopy.js: Chrome guarda lo que mostró un
    <img> o un <audio> sin ese permiso). Las clásicas de Musopen están en
    la app (public/music/).
  - Usa Mediabunny (WebCodecs), como videoCompress.js; se carga con
    import() solo al descargar.

  Uso:
    const job = exportMomentVideo({ imageURL, audioUrl, startSec, credit,
                                    onProgress });  // progress 0..1
    const { blob, audioMode } = await job.promise;  // audioMode "aac" | "mp3"
    job.cancel();
  Errores (error.code): "unsupported" | "network" | "failed" | "canceled".
*/

import { MOMENT_DURATION_MS } from "./moments";

const WIDTH = 720;
const HEIGHT = 1280;
const FPS = 30;
const SEGMENT_SEC = MOMENT_DURATION_MS / 1000;
const VIDEO_BITRATE = 1500000;
const AUDIO_BITRATE = 128000;
const SAMPLE_RATE = 44100;
const FADE_SEC = 0.4; // como en el visor (useMomentMusic.js)
const WATERMARK_STEP_SEC = 4;
const LOGO_URL = "/logo-icon.png";
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
// Franja del crédito, abajo. Las esquinas de abajo de la marca van encima.
const CREDIT_FONT_PX = 22;
const CREDIT_LINE_PX = 30;
const CREDIT_PAD_PX = 14;
const MARGIN_PX = 28;

function exportError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

async function fetchBlob(url) {
  let res;
  try {
    res = await fetch(url, { mode: "cors", credentials: "omit", cache: "no-store" });
  } catch {
    throw exportError("network");
  }
  if (!res.ok) throw exportError("network");
  return res.blob();
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(exportError("failed"));
    };
    img.src = url;
  });
}

// El logo es opcional: si no carga, la marca va solo con el nombre.
function loadLogo() {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = LOGO_URL;
  });
}

// Corta el texto en líneas que entren en maxWidth (como mucho maxLines; la
// última se acorta con "…").
function wrapText(ctx, text, maxWidth, maxLines) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const tryLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(tryLine).width <= maxWidth || !line) line = tryLine;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = `${kept[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`;
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.trimEnd()}…`;
  return kept;
}

// Lo que no cambia entre cuadros: foto sobre negro y crédito abajo.
// Devuelve el canvas y la altura de la franja del crédito.
function drawBase(photo, credit) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const scale = Math.min(WIDTH / photo.naturalWidth, HEIGHT / photo.naturalHeight);
  const w = photo.naturalWidth * scale;
  const h = photo.naturalHeight * scale;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(photo, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);

  let creditHeight = 0;
  if (credit) {
    ctx.font = `500 ${CREDIT_FONT_PX}px ${FONT}`;
    const lines = wrapText(ctx, credit, WIDTH - 2 * MARGIN_PX, 2);
    creditHeight = lines.length * CREDIT_LINE_PX + 2 * CREDIT_PAD_PX;
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(0, HEIGHT - creditHeight, WIDTH, creditHeight);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((text, i) => {
      ctx.fillText(text, WIDTH / 2, HEIGHT - creditHeight + CREDIT_PAD_PX + CREDIT_LINE_PX * (i + 0.5));
    });
  }
  return { canvas, creditHeight };
}

// La marca (logo + "Pridethink") ya dibujada, para pegarla en cada cuadro.
function drawWatermark(logo) {
  const logoSize = 44;
  const gap = 10;
  const fontPx = 28;
  const measure = document.createElement("canvas").getContext("2d");
  measure.font = `700 ${fontPx}px ${FONT}`;
  const textWidth = Math.ceil(measure.measureText("Pridethink").width);
  const pad = 8; // aire para la sombra
  const canvas = document.createElement("canvas");
  canvas.width = (logo ? logoSize + gap : 0) + textWidth + 2 * pad;
  canvas.height = logoSize + 2 * pad;
  const ctx = canvas.getContext("2d");
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 1;
  let x = pad;
  if (logo) {
    ctx.drawImage(logo, x, pad, logoSize, logoSize);
    x += logoSize + gap;
  }
  ctx.font = `700 ${fontPx}px ${FONT}`;
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.fillText("Pridethink", x, pad + logoSize / 2);
  return canvas;
}

// Esquina de la marca en el segundo `t`: arriba izq. → abajo der. →
// arriba der. → abajo izq. → …
function watermarkPosition(t, mark, creditHeight) {
  const corner = Math.floor(t / WATERMARK_STEP_SEC) % 4;
  const left = MARGIN_PX - 8;
  const right = WIDTH - MARGIN_PX + 8 - mark.width;
  const top = MARGIN_PX + 24;
  const bottom = HEIGHT - creditHeight - MARGIN_PX - mark.height + 8;
  return [
    [left, top],
    [right, bottom],
    [right, top],
    [left, bottom],
  ][corner];
}

function decodeAudio(arrayBuffer) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) return Promise.reject(exportError("unsupported"));
  const ctx = new Offline(2, SAMPLE_RATE, SAMPLE_RATE);
  // Forma con callbacks: la única que entienden los Safari viejos.
  return new Promise((resolve, reject) => {
    const done = ctx.decodeAudioData(arrayBuffer, resolve, () => reject(exportError("failed")));
    if (done && done.catch) done.catch(() => reject(exportError("failed")));
  }).then((decoded) => ({ ctx, decoded }));
}

// A) El tramo decodificado, en estéreo, con fundido al empezar y al terminar.
async function audioSegment(blob, startSec) {
  const { ctx, decoded } = await decodeAudio(await blob.arrayBuffer());
  const rate = decoded.sampleRate;
  const length = Math.round(SEGMENT_SEC * rate);
  const from = Math.round(startSec * rate);
  const out = ctx.createBuffer(2, length, rate);
  const fade = Math.round(FADE_SEC * rate);
  for (let ch = 0; ch < 2; ch++) {
    const src = decoded.getChannelData(Math.min(ch, decoded.numberOfChannels - 1));
    const dst = out.getChannelData(ch);
    const available = Math.max(0, Math.min(length, src.length - from));
    dst.set(src.subarray(from, from + available));
    for (let i = 0; i < Math.min(fade, length); i++) {
      const g = i / fade;
      dst[i] *= g;
      dst[length - 1 - i] *= g;
    }
  }
  return out;
}

export function exportMomentVideo({ imageURL, audioUrl, startSec, credit, onProgress }) {
  let canceled = false;
  let output = null;
  let input = null;
  const report = (p) => {
    if (onProgress && !canceled) onProgress(Math.min(1, Math.max(0, p)));
  };
  const check = () => {
    if (canceled) throw exportError("canceled");
  };

  const run = async () => {
    if (typeof window.VideoEncoder !== "function") throw exportError("unsupported");
    const mb = await import("mediabunny");
    check();

    const videoQuality = new mb.Quality({ bitrate: VIDEO_BITRATE });
    const canVideo = await mb.canEncodeVideo("avc", {
      width: WIDTH,
      height: HEIGHT,
      quality: videoQuality,
      frameRate: FPS,
    });
    if (!canVideo) throw exportError("unsupported");
    const audioQuality = new mb.Quality({ bitrate: AUDIO_BITRATE });
    const canAac = await mb
      .canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: SAMPLE_RATE, quality: audioQuality })
      .catch(() => false);
    check();

    const [photoBlob, audioBlob, logo] = await Promise.all([
      fetchBlob(imageURL),
      fetchBlob(audioUrl),
      loadLogo(),
    ]);
    check();
    report(0.1);
    const photo = await loadImage(photoBlob);
    const base = drawBase(photo, credit);
    const mark = drawWatermark(logo);

    output = new mb.Output({
      format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
      target: new mb.BufferTarget(),
    });
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext("2d");
    const videoSource = new mb.CanvasSource(canvas, { codec: "avc", quality: videoQuality });
    output.addVideoTrack(videoSource, { frameRate: FPS });

    // Audio: A (AAC) o B (copiar el MP3).
    let audioMode;
    let addAudio;
    if (canAac) {
      audioMode = "aac";
      const segment = await audioSegment(audioBlob, startSec);
      check();
      const source = new mb.AudioBufferSource({ codec: "aac", quality: audioQuality });
      output.addAudioTrack(source);
      addAudio = async () => {
        await source.add(segment);
      };
    } else {
      if (!output.format.getSupportedAudioCodecs().includes("mp3")) throw exportError("unsupported");
      input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(audioBlob) });
      const track = await input.getPrimaryAudioTrack();
      if (!track || (await track.getCodec()) !== "mp3") throw exportError("unsupported");
      const decoderConfig = await track.getDecoderConfig();
      const sink = new mb.EncodedPacketSink(track);
      const first = await sink.getPacket(startSec);
      if (!first) throw exportError("failed");
      audioMode = "mp3";
      const source = new mb.EncodedAudioPacketSource("mp3");
      output.addAudioTrack(source);
      addAudio = async () => {
        const zero = first.timestamp;
        let firstAdded = true;
        for await (const packet of sink.packets(first)) {
          check();
          const ts = packet.timestamp - zero;
          if (ts >= SEGMENT_SEC) break;
          await source.add(packet.clone({ timestamp: ts }), firstAdded ? { decoderConfig } : undefined);
          firstAdded = false;
        }
      };
    }

    await output.start();
    check();
    report(0.2);

    const addVideo = async () => {
      const frames = Math.round(SEGMENT_SEC * FPS);
      for (let i = 0; i < frames; i++) {
        check();
        const t = i / FPS;
        ctx.drawImage(base.canvas, 0, 0);
        const [x, y] = watermarkPosition(t, mark, base.creditHeight);
        ctx.globalAlpha = 0.75;
        ctx.drawImage(mark, x, y);
        ctx.globalAlpha = 1;
        await videoSource.add(t, 1 / FPS);
        if (i % 15 === 0) report(0.2 + 0.75 * (i / frames));
      }
    };
    // Audio y video a la vez: Mediabunny los intercala en el MP4.
    await Promise.all([addAudio(), addVideo()]);
    check();
    await output.finalize();
    const buffer = output.target.buffer;
    if (!buffer) throw exportError("failed");
    report(1);
    return { blob: new Blob([buffer], { type: "video/mp4" }), audioMode };
  };

  const promise = run()
    .catch((err) => {
      if (canceled) throw exportError("canceled");
      if (err && err.code) throw err;
      // eslint-disable-next-line no-console
      console.warn("exportMomentVideo:", err);
      throw exportError("failed");
    })
    .finally(() => {
      if (input) input.dispose();
    });

  return {
    promise,
    cancel: () => {
      canceled = true;
      if (output && output.state !== "finalized" && output.state !== "canceled") {
        output.cancel().catch(() => {});
      }
    },
  };
}
