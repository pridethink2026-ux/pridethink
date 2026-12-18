/*
  momentVideoExport.js — punto 131 (descargar un Momento con música como video)
  ----------------------------------------------------------------------------
  Arma EN EL TELÉFONO un MP4 con la foto del momento y su música, para que
  el autor lo guarde o lo comparta en otras redes. Nada se sube: el video
  nunca sale del teléfono salvo que la persona lo comparta.

  - Video: H.264 de 720×1280 (vertical, como un Momento), 30 cuadros por
    segundo, con el índice al principio ("fast start"). Cada cuadro es la
    foto (ya trae su texto quemado), la línea del crédito de la música y la
    marca de Pridethink (logo + nombre), que cambia de esquina cada
    WATERMARK_STEP_SEC segundos.
  - Sin franjas negras (punto 132): el fondo es la misma foto agrandada y
    difuminada, como Instagram; una foto vertical llena toda la pantalla
    (se recorta lo que sobra a los lados). La marca y el crédito van DENTRO
    de la foto, cerca de sus bordes, con sombra suave, y siempre dentro de
    la zona segura (SAFE): lo que no tapan los botones de Instagram o
    WhatsApp ni se pierde si se recorta.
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
// Crédito, abajo dentro de la foto. Las esquinas de abajo de la marca van
// encima.
const CREDIT_FONT_PX = 22;
const CREDIT_LINE_PX = 30;
const INSET_PX = 16; // separación del borde de la foto
// Zona segura (punto 132): arriba ~14 % y abajo ~20 % los ocupan los botones
// y textos de Instagram (Reels/Historias) y WhatsApp (Estados); a los
// lados, un 7 %.
const SAFE = { left: 50, right: WIDTH - 50, top: 180, bottom: HEIGHT - 256 };
// Difuminado del fondo: se achica a 1/BLUR_SCALE y se vuelve a agrandar
// (ctx.filter no existe en todos los Safari).
const BLUR_SCALE = 24;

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

// La foto agrandada hasta cubrir todo el cuadro y difuminada: se achica
// mucho y se vuelve a agrandar con suavizado (dos pasadas), y se oscurece
// un poco para que la foto de adelante resalte.
function drawBlurredBackground(ctx, photo) {
  const cover = Math.max(WIDTH / photo.naturalWidth, HEIGHT / photo.naturalHeight);
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(WIDTH / BLUR_SCALE));
  small.height = Math.max(1, Math.round(HEIGHT / BLUR_SCALE));
  const sctx = small.getContext("2d");
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  const w = (photo.naturalWidth * cover) / BLUR_SCALE;
  const h = (photo.naturalHeight * cover) / BLUR_SCALE;
  sctx.drawImage(photo, (small.width - w) / 2, (small.height - h) / 2, w, h);
  const mid = document.createElement("canvas");
  mid.width = small.width * 4;
  mid.height = small.height * 4;
  const mctx = mid.getContext("2d");
  mctx.imageSmoothingEnabled = true;
  mctx.imageSmoothingQuality = "high";
  mctx.drawImage(small, 0, 0, mid.width, mid.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(mid, 0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

// Sombra suave para leer texto y logo sobre cualquier imagen.
function softShadow(ctx) {
  ctx.shadowColor = "rgba(0,0,0,0.75)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;
}

// Lo que no cambia entre cuadros: fondo difuminado, foto y crédito.
// Devuelve el canvas y `area`: el rectángulo donde van la marca y el
// crédito (la foto, achicada a la zona segura), con `marksBottom`, el
// borde de abajo para la marca (encima del crédito).
function drawBase(photo, credit) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  drawBlurredBackground(ctx, photo);

  // Vertical: llena todo el cuadro. Si no, entera y centrada.
  const vertical = photo.naturalHeight > photo.naturalWidth;
  const scale = vertical
    ? Math.max(WIDTH / photo.naturalWidth, HEIGHT / photo.naturalHeight)
    : Math.min(WIDTH / photo.naturalWidth, HEIGHT / photo.naturalHeight);
  const w = photo.naturalWidth * scale;
  const h = photo.naturalHeight * scale;
  const x = (WIDTH - w) / 2;
  const y = (HEIGHT - h) / 2;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(photo, x, y, w, h);

  // Dentro de la foto, cerca de sus bordes, y dentro de la zona segura.
  const area = {
    left: Math.max(x + INSET_PX, SAFE.left),
    right: Math.min(x + w - INSET_PX, SAFE.right),
    top: Math.max(y + INSET_PX, SAFE.top),
    bottom: Math.min(y + h - INSET_PX, SAFE.bottom),
  };
  area.marksBottom = area.bottom;

  if (credit) {
    ctx.font = `600 ${CREDIT_FONT_PX}px ${FONT}`;
    const lines = wrapText(ctx, credit, area.right - area.left, 2);
    const creditHeight = lines.length * CREDIT_LINE_PX;
    ctx.save();
    softShadow(ctx);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cx = (area.left + area.right) / 2;
    lines.forEach((text, i) => {
      ctx.fillText(text, cx, area.bottom - creditHeight + CREDIT_LINE_PX * (i + 0.5));
    });
    ctx.restore();
    area.marksBottom = area.bottom - creditHeight - 8;
  }
  return { canvas, area };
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
  softShadow(ctx);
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
// arriba der. → abajo izq. → …, dentro de `area` (drawBase). El canvas de
// la marca tiene 8 px de aire para la sombra, que pueden salir del área.
function watermarkPosition(t, mark, area) {
  const corner = Math.floor(t / WATERMARK_STEP_SEC) % 4;
  const left = area.left - 8;
  const right = Math.max(left, area.right + 8 - mark.width);
  const top = area.top - 8;
  const bottom = Math.max(top, area.marksBottom + 8 - mark.height);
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
        const [x, y] = watermarkPosition(t, mark, base.area);
        ctx.globalAlpha = 0.85;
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
