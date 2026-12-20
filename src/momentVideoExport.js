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

  Momentos de VIDEO (punto 137, fase 2): exportMomentVideoClip, más abajo.

  Punto 143: los dos terminan con un cierre de OUTRO_SEC (2 s) DESPUÉS del
  momento entero (momentOutro.js): el logo con su halo, "Pridethink" y el
  nombre del autor (`authorName`). La música sigue sonando y baja hasta el
  silencio durante el cierre; con AAC suena además la campanita de
  Pridethink. Copiando el MP3, el volumen se baja cuadro por cuadro sin
  recodificar, y sin campanita.
*/

import { MOMENT_DURATION_MS } from "./moments";
import { drawMomentTexts, waitForMomentTextFont } from "./MomentTextEditor";
// Punto 143: el cierre de 2 s al final de los dos tipos de video.
import { OUTRO_SEC, CHIME_AT, makeOutro, outroGain, addOutroChime, mp3PacketWithGain } from "./momentOutro";

const WIDTH = 720;
const HEIGHT = 1280;
const FPS = 30;
const SEGMENT_SEC = MOMENT_DURATION_MS / 1000;
// Punto 138: 5 Mbps (antes 1,5 Mbps en modo variable, que en la práctica
// salía a menos de 1 Mbps y se veían cuadritos). Se pide en modo constante
// para que el codificador no lo baje; si el teléfono no puede, variable.
const VIDEO_BITRATE = 5000000;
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

// La calidad del video: VIDEO_BITRATE constante si el teléfono puede; si
// no, variable. null si no puede codificar H.264 a 720×1280.
async function pickVideoQuality(mb) {
  for (const bitrateMode of ["constant", "variable"]) {
    const quality = new mb.Quality({ bitrate: VIDEO_BITRATE, bitrateMode });
    const ok = await mb
      .canEncodeVideo("avc", { width: WIDTH, height: HEIGHT, quality, frameRate: FPS })
      .catch(() => false);
    if (ok) return quality;
  }
  return null;
}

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

// La imagen agrandada hasta cubrir todo el cuadro y difuminada: se achica
// mucho y se vuelve a agrandar con suavizado (dos pasadas), y se oscurece
// un poco para que la de adelante resalte. Se dibuja en el canvas (nada de
// CSS backdrop-filter). `src` es la foto o un cuadro del video (punto 137),
// de srcW × srcH. `blur` (opcional) son los dos canvas chicos, para no
// crearlos en cada cuadro del video.
function makeBlurCanvases() {
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(WIDTH / BLUR_SCALE));
  small.height = Math.max(1, Math.round(HEIGHT / BLUR_SCALE));
  const mid = document.createElement("canvas");
  mid.width = small.width * 4;
  mid.height = small.height * 4;
  return { small, mid };
}

function drawBlurredBackground(ctx, src, srcW, srcH, blur = makeBlurCanvases()) {
  const { small, mid } = blur;
  const cover = Math.max(WIDTH / srcW, HEIGHT / srcH);
  const sctx = small.getContext("2d");
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  const w = (srcW * cover) / BLUR_SCALE;
  const h = (srcH * cover) / BLUR_SCALE;
  sctx.drawImage(src, (small.width - w) / 2, (small.height - h) / 2, w, h);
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

// Dónde va la foto o el video en el cuadro (punto 132): vertical, llena
// todo (se recorta lo que sobra a los lados); si no, entera y centrada.
// `area`: el rectángulo para la marca y el crédito, dentro de la imagen,
// cerca de sus bordes y dentro de la zona segura.
function layoutFor(srcW, srcH) {
  const vertical = srcH > srcW;
  const scale = vertical ? Math.max(WIDTH / srcW, HEIGHT / srcH) : Math.min(WIDTH / srcW, HEIGHT / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  const x = (WIDTH - w) / 2;
  const y = (HEIGHT - h) / 2;
  const area = {
    left: Math.max(x + INSET_PX, SAFE.left),
    right: Math.min(x + w - INSET_PX, SAFE.right),
    top: Math.max(y + INSET_PX, SAFE.top),
    bottom: Math.min(y + h - INSET_PX, SAFE.bottom),
  };
  area.marksBottom = area.bottom;
  return { box: { x, y, w, h }, area };
}

// La línea del crédito, abajo dentro de `area`; sube marksBottom para que
// la marca vaya encima.
function drawCredit(ctx, credit, area) {
  ctx.font = `600 ${CREDIT_FONT_PX}px ${FONT}`;
  const lines = wrapText(ctx, credit, area.right - area.left, 2);
  const creditHeight = lines.length * CREDIT_LINE_PX;
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const cx = (area.left + area.right) / 2;
  lines.forEach((text, i) => {
    outlinedText(ctx, text, cx, area.bottom - creditHeight + CREDIT_LINE_PX * (i + 0.5), 3);
  });
  ctx.restore();
  area.marksBottom = area.bottom - creditHeight - 8;
}

// Sombra suave para leer texto y logo sobre cualquier imagen.
function softShadow(ctx) {
  ctx.shadowColor = "rgba(0,0,0,0.75)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;
}

// Punto 138: texto blanco sólido con un borde oscuro suave (y la sombra
// detrás del borde), para que se lea también sobre un cielo claro. Usa la
// fuente, alineación y línea base que ya tenga `ctx`.
function outlinedText(ctx, text, x, y, lineWidth) {
  ctx.save();
  softShadow(ctx);
  ctx.lineJoin = "round";
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.strokeText(text, x, y);
  ctx.restore();
  ctx.fillStyle = "#fff";
  ctx.fillText(text, x, y);
}

// Camino de un rectángulo redondeado (sin ctx.roundRect, que falta en
// Safari viejos).
function roundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// El logo achicado por mitades hasta `size` (de un salto, Safari lo
// achica sin suavizar y se ve dentado).
function scaledLogo(logo, size) {
  let src = logo;
  let w = logo.naturalWidth || logo.width;
  let h = logo.naturalHeight || logo.height;
  while (w / 2 >= size && h / 2 >= size) {
    const step = document.createElement("canvas");
    step.width = Math.round(w / 2);
    step.height = Math.round(h / 2);
    const sctx = step.getContext("2d");
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = "high";
    sctx.drawImage(src, 0, 0, step.width, step.height);
    src = step;
    w = step.width;
    h = step.height;
  }
  return src;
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
  drawBlurredBackground(ctx, photo, photo.naturalWidth, photo.naturalHeight);

  const { box, area } = layoutFor(photo.naturalWidth, photo.naturalHeight);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(photo, box.x, box.y, box.w, box.h);
  if (credit) drawCredit(ctx, credit, area);
  return { canvas, area };
}

// La marca (logo + "Pridethink") ya dibujada, para pegarla en cada cuadro.
// Punto 138: se pega opaca (antes al 85 %); el logo, que es un cuadro
// blanco, lleva sombra y un borde oscuro fino para no perderse en un fondo
// claro, y "Pridethink" el borde oscuro de outlinedText.
function drawWatermark(logo) {
  const logoSize = 46;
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
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  let x = pad;
  if (logo) {
    const radius = logoSize * 0.22;
    // Sombra: un cuadro redondeado oscuro debajo del logo.
    ctx.save();
    softShadow(ctx);
    roundedRectPath(ctx, x, pad, logoSize, logoSize, radius);
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.restore();
    // El logo recortado a ese mismo cuadro, y su borde.
    ctx.save();
    roundedRectPath(ctx, x, pad, logoSize, logoSize, radius);
    ctx.clip();
    ctx.drawImage(scaledLogo(logo, logoSize), x, pad, logoSize, logoSize);
    ctx.restore();
    roundedRectPath(ctx, x + 0.75, pad + 0.75, logoSize - 1.5, logoSize - 1.5, radius);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.stroke();
    x += logoSize + gap;
  }
  ctx.font = `700 ${fontPx}px ${FONT}`;
  ctx.textBaseline = "middle";
  outlinedText(ctx, "Pridethink", x, pad + logoSize / 2, 4);
  return canvas;
}

// Las cuatro esquinas de la marca dentro de `area` (drawBase / layoutFor),
// en el orden en que se turnan: arriba izq. → abajo der. → arriba der. →
// abajo izq. El canvas de la marca tiene 8 px de aire para la sombra, que
// pueden salir del área.
function watermarkCorners(mark, area) {
  const left = area.left - 8;
  const right = Math.max(left, area.right + 8 - mark.width);
  const top = area.top - 8;
  const bottom = Math.max(top, area.marksBottom + 8 - mark.height);
  return [
    [left, top],
    [right, bottom],
    [right, top],
    [left, bottom],
  ];
}

// Esquina de la marca en el segundo `t`. `allowed` (opcional): los índices
// de las esquinas que se pueden usar (punto 138: las que no tapan el texto
// del momento); vacío o sin dar, las cuatro.
function watermarkPosition(t, mark, area, allowed) {
  const corners = watermarkCorners(mark, area);
  const use = allowed && allowed.length ? allowed : [0, 1, 2, 3];
  return corners[use[Math.floor(t / WATERMARK_STEP_SEC) % use.length]];
}

// Punto 138: las esquinas donde la marca no taparía el texto del momento.
// `textLayer`: un canvas de WIDTH × HEIGHT con SOLO el texto (sin el
// crédito). Una esquina "tapa" si debajo de la marca hay más de unos pocos
// puntos de texto. Si todas tapan, devuelve [] (se usan las cuatro).
function cornersFreeOfText(textLayer, mark, area) {
  const data = textLayer.getContext("2d").getImageData(0, 0, WIDTH, HEIGHT).data;
  const free = [];
  watermarkCorners(mark, area).forEach(([cx, cy], i) => {
    const x0 = Math.max(0, Math.floor(cx));
    const y0 = Math.max(0, Math.floor(cy));
    const x1 = Math.min(WIDTH, Math.ceil(cx + mark.width));
    const y1 = Math.min(HEIGHT, Math.ceil(cy + mark.height));
    let hits = 0;
    for (let y = y0; y < y1 && hits <= 20; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        if (data[(y * WIDTH + x) * 4 + 3] > 128 && ++hits > 20) break;
      }
    }
    if (hits <= 20) free.push(i);
  });
  return free;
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
// `lengthSec`: 17 s en las fotos; lo que dura el video en un momento con
// video (punto 137). `loop` (punto 142, sonidos de naturaleza): si el
// sonido se acaba antes, vuelve a empezar desde el principio, sin fundido
// en la unión (son loops hechos para repetirse sin corte), hasta cubrir
// `lengthSec`.
// Punto 143: con `outroSec`, el tramo sigue outroSec más (el cierre) y en
// vez del fundido de 0,4 s al final baja con outroGain durante esos
// segundos hasta el silencio.
async function audioSegment(blob, startSec, lengthSec = SEGMENT_SEC, loop = false, outroSec = 0) {
  const { ctx, decoded } = await decodeAudio(await blob.arrayBuffer());
  const rate = decoded.sampleRate;
  const body = Math.round(lengthSec * rate);
  const length = body + Math.round(outroSec * rate);
  const from = Math.round(startSec * rate);
  const out = ctx.createBuffer(2, length, rate);
  const fade = Math.round(FADE_SEC * rate);
  for (let ch = 0; ch < 2; ch++) {
    const src = decoded.getChannelData(Math.min(ch, decoded.numberOfChannels - 1));
    const dst = out.getChannelData(ch);
    const available = Math.max(0, Math.min(length, src.length - from));
    dst.set(src.subarray(from, from + available));
    if (loop && src.length > 0) {
      for (let at = available; at < length; at += src.length) {
        const n = Math.min(src.length, length - at);
        dst.set(src.subarray(0, n), at);
      }
    }
    for (let i = 0; i < Math.min(fade, length); i++) dst[i] *= i / fade;
    if (length > body) {
      for (let i = body; i < length; i++) dst[i] *= outroGain((i - body) / (length - body));
    } else {
      for (let i = 0; i < Math.min(fade, length); i++) dst[length - 1 - i] *= i / fade;
    }
  }
  return out;
}

// Punto 143: el cuadro MP3 copiado `packet`, con su tiempo `ts` en el video
// y el volumen bajado si ya está en el cierre (que empieza en `outroAt`).
function mp3OutroPacket(packet, ts, outroAt) {
  if (ts < outroAt) return packet.clone({ timestamp: ts });
  const data = mp3PacketWithGain(packet.data, outroGain((ts - outroAt) / OUTRO_SEC));
  return packet.clone({ timestamp: ts, data });
}

// Punto 143: los cuadros del cierre, desde el segundo `at` del video.
async function addOutroFrames(videoSource, ctx, drawOutro, at, check, onFrame) {
  const frames = Math.round(OUTRO_SEC * FPS);
  for (let i = 0; i < frames; i++) {
    check();
    drawOutro(ctx, i / FPS);
    await videoSource.add(at + i / FPS, 1 / FPS);
    if (onFrame) onFrame(i / frames);
  }
}

export function exportMomentVideo({ imageURL, audioUrl, startSec, credit, authorName = "", onProgress }) {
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

    const videoQuality = await pickVideoQuality(mb);
    if (!videoQuality) throw exportError("unsupported");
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
    const drawOutro = makeOutro({ width: WIDTH, height: HEIGHT, safe: SAFE, font: FONT, logo, name: authorName });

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
      const segment = await audioSegment(audioBlob, startSec, SEGMENT_SEC, false, OUTRO_SEC);
      addOutroChime(segment, SEGMENT_SEC + CHIME_AT);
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
          if (ts >= SEGMENT_SEC + OUTRO_SEC) break;
          await source.add(mp3OutroPacket(packet, ts, SEGMENT_SEC), firstAdded ? { decoderConfig } : undefined);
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
        ctx.drawImage(mark, x, y);
        await videoSource.add(t, 1 / FPS);
        if (i % 15 === 0) report(0.2 + 0.68 * (i / frames));
      }
      await addOutroFrames(videoSource, ctx, drawOutro, SEGMENT_SEC, check, (p) => report(0.88 + 0.07 * p));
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

/*
  Punto 137 (fase 2): descargar un Momento de VIDEO, armado en el teléfono
  igual que el de foto: 720×1280, fondo difuminado del mismo video (sin
  franjas negras: cada cuadro se dibuja agrandado y difuminado detrás,
  en el canvas), el video encima (vertical: llena todo; si no, entero y
  centrado), su texto (`texts`, el mismo dato que dibuja el visor), la
  marca de Pridethink que cambia de esquina y, con música, el crédito ♪.

  Audio:
  - Con música y AAC: el tramo de la música (lo que dura el video, desde
    startSec, con los fundidos del visor). Si el video tenía sonido
    original, se mezcla con la música. Si el teléfono no puede leer ese
    sonido, sale solo la música y `musicOnly` = true (la hoja avisa).
  - Con música y sin AAC (algunos iPhone): se copian los cuadros del MP3
    (como en las fotos); no se puede mezclar: solo la música, musicOnly.
  - Sin música: el sonido original copiado tal cual (sin recodificar), o
    sin audio si el video no tenía (o se le quitó, originalMuted).

  Punto 142: con `loop` (sonidos de naturaleza), la música se repite desde
  el principio, sin fundido en la unión, hasta cubrir el video (en AAC y
  también copiando el MP3).

  Punto 143: después del video va el cierre de 2 s. Con música, la música
  sigue y baja hasta el silencio (el sonido original termina con el video,
  con un fundido de 0,4 s). Sin música y con AAC: el sonido original se
  recodifica para ponerle ese fundido y la campanita del cierre (o solo la
  campanita si no tiene sonido); si no se puede leer, o sin AAC, se copia
  tal cual y el cierre queda en silencio.

  Uso:
    const job = exportMomentVideoClip({ videoURL, texts, audioUrl, startSec,
                                        loop, credit, onProgress });
    const { blob, audioMode, musicOnly } = await job.promise;
  audioMode: "aac" | "mp3" | "original" | "none". Mismos errores que
  exportMomentVideo.
*/

// El sonido original del video sumado al tramo de música (los dos
// decodificados al mismo ritmo, SAMPLE_RATE). null si no se pudo leer.
// Punto 143: el sonido original solo cubre `durationSec` (lo que dura el
// video, no el cierre) y termina con un fundido de FADE_SEC.
async function decodeOriginalSound(videoBlob) {
  try {
    const { ctx, decoded } = await decodeAudio(await videoBlob.arrayBuffer());
    return decoded && decoded.length > 0 ? { ctx, decoded } : null;
  } catch {
    return null;
  }
}

function addOriginalSound(dstBuffer, original, durationSec) {
  const rate = dstBuffer.sampleRate;
  const fade = Math.round(FADE_SEC * rate);
  for (let ch = 0; ch < dstBuffer.numberOfChannels; ch++) {
    const dst = dstBuffer.getChannelData(ch);
    const src = original.getChannelData(Math.min(ch, original.numberOfChannels - 1));
    const n = Math.min(dst.length, src.length, Math.round(durationSec * rate));
    for (let i = 0; i < n; i++) {
      const g = n - i < fade ? (n - i) / fade : 1;
      const v = dst[i] + src[i] * g;
      dst[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
  }
}

async function mixOriginalSound(musicBuffer, videoBlob, durationSec) {
  const result = await decodeOriginalSound(videoBlob);
  if (!result || result.decoded.sampleRate !== musicBuffer.sampleRate) return null;
  addOriginalSound(musicBuffer, result.decoded, durationSec);
  return musicBuffer;
}

// Punto 143, sin música: el sonido original (si se puede leer) con su
// fundido final, el silencio del cierre y la campanita, para codificar en
// AAC. null si no se pudo leer (entonces se copia tal cual, sin cierre de
// sonido). Si el video no tiene sonido (`videoBlob` null), solo la
// campanita.
async function originalWithOutro(videoBlob, durationSec) {
  let ctx;
  let decoded = null;
  if (videoBlob) {
    const result = await decodeOriginalSound(videoBlob);
    if (!result) return null;
    ({ ctx, decoded } = result);
  } else {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Offline) return null;
    ctx = new Offline(2, SAMPLE_RATE, SAMPLE_RATE);
  }
  const out = ctx.createBuffer(2, Math.round((durationSec + OUTRO_SEC) * SAMPLE_RATE), SAMPLE_RATE);
  if (decoded) {
    if (decoded.sampleRate !== SAMPLE_RATE) return null;
    addOriginalSound(out, decoded, durationSec);
  }
  addOutroChime(out, durationSec + CHIME_AT);
  return out;
}

export function exportMomentVideoClip({
  videoURL,
  texts,
  audioUrl,
  startSec = 0,
  loop = false,
  credit,
  authorName = "",
  onProgress,
}) {
  let canceled = false;
  let output = null;
  const inputs = [];
  const report = (p) => {
    if (onProgress && !canceled) onProgress(Math.min(1, Math.max(0, p)));
  };
  const check = () => {
    if (canceled) throw exportError("canceled");
  };

  const run = async () => {
    if (typeof window.VideoEncoder !== "function" || typeof window.VideoDecoder !== "function") {
      throw exportError("unsupported");
    }
    const mb = await import("mediabunny");
    check();

    const videoQuality = await pickVideoQuality(mb);
    if (!videoQuality) throw exportError("unsupported");
    const audioQuality = new mb.Quality({ bitrate: AUDIO_BITRATE });
    const canAac = await mb
      .canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: SAMPLE_RATE, quality: audioQuality })
      .catch(() => false);
    check();

    const hasTexts = Array.isArray(texts) && texts.length > 0;
    const [videoBlob, musicBlob, logo] = await Promise.all([
      fetchBlob(videoURL),
      audioUrl ? fetchBlob(audioUrl) : Promise.resolve(null),
      loadLogo(),
      hasTexts ? waitForMomentTextFont() : Promise.resolve(),
    ]);
    check();
    report(0.05);

    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(videoBlob) });
    inputs.push(input);
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw exportError("failed");
    if (!(await videoTrack.canDecode())) throw exportError("unsupported");
    const originalTrack = await input.getPrimaryAudioTrack();
    const srcW = videoTrack.displayWidth;
    const srcH = videoTrack.displayHeight;
    if (!(srcW > 0 && srcH > 0)) throw exportError("failed");
    const firstTs = await videoTrack.getFirstTimestamp();
    const duration = Math.max(0.5, (await videoTrack.computeDuration()) - firstTs);
    check();

    // Lo que no cambia entre cuadros: el texto y el crédito, en una capa
    // transparente que se pega encima de cada cuadro.
    const { box, area } = layoutFor(srcW, srcH);
    const overlay = document.createElement("canvas");
    overlay.width = WIDTH;
    overlay.height = HEIGHT;
    const octx = overlay.getContext("2d");
    // El texto va primero en su propia capa, para ver qué esquinas de la
    // marca lo taparían (punto 138).
    let textLayer = null;
    if (hasTexts) {
      textLayer = document.createElement("canvas");
      textLayer.width = WIDTH;
      textLayer.height = HEIGHT;
      drawMomentTexts(textLayer.getContext("2d"), texts, box);
      octx.drawImage(textLayer, 0, 0);
    }
    if (credit) drawCredit(octx, credit, area);
    const mark = drawWatermark(logo);
    const markCorners = textLayer ? cornersFreeOfText(textLayer, mark, area) : null;
    textLayer = null;
    const drawOutro = makeOutro({ width: WIDTH, height: HEIGHT, safe: SAFE, font: FONT, logo, name: authorName });

    output = new mb.Output({
      format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
      target: new mb.BufferTarget(),
    });
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext("2d");
    const videoSource = new mb.CanvasSource(canvas, { codec: "avc", quality: videoQuality });
    // Sin frameRate: cada cuadro conserva el tiempo que tenía en el video.
    output.addVideoTrack(videoSource);

    let audioMode = "none";
    let musicOnly = false;
    let addAudio = async () => {};
    if (musicBlob && canAac) {
      // A) Música (y sonido original mezclado, si se puede) en AAC.
      const segment = await audioSegment(musicBlob, startSec, duration, loop, OUTRO_SEC);
      check();
      let final = segment;
      if (originalTrack) {
        const mixed = await mixOriginalSound(segment, videoBlob, duration);
        if (mixed) final = mixed;
        else musicOnly = true;
      }
      addOutroChime(final, duration + CHIME_AT);
      check();
      audioMode = "aac";
      const source = new mb.AudioBufferSource({ codec: "aac", quality: audioQuality });
      output.addAudioTrack(source);
      addAudio = async () => {
        await source.add(final);
      };
    } else if (musicBlob) {
      // B) Sin AAC: los cuadros del MP3 copiados (sin mezcla posible).
      if (!output.format.getSupportedAudioCodecs().includes("mp3")) throw exportError("unsupported");
      const musicInput = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(musicBlob) });
      inputs.push(musicInput);
      const track = await musicInput.getPrimaryAudioTrack();
      if (!track || (await track.getCodec()) !== "mp3") throw exportError("unsupported");
      const decoderConfig = await track.getDecoderConfig();
      const sink = new mb.EncodedPacketSink(track);
      const first = await sink.getPacket(startSec);
      if (!first) throw exportError("failed");
      audioMode = "mp3";
      musicOnly = !!originalTrack;
      const source = new mb.EncodedAudioPacketSource("mp3");
      output.addAudioTrack(source);
      addAudio = async () => {
        const zero = first.timestamp;
        let firstAdded = true;
        // Punto 142: con `loop`, al acabarse el sonido se vuelve a copiar
        // desde su primer cuadro, corrido en el tiempo (`offset`), hasta
        // cubrir el video.
        let offset = 0;
        let start = first;
        for (;;) {
          let last = null;
          for await (const packet of sink.packets(start)) {
            check();
            const ts = packet.timestamp - zero + offset;
            if (ts >= duration + OUTRO_SEC) return;
            await source.add(mp3OutroPacket(packet, ts, duration), firstAdded ? { decoderConfig } : undefined);
            firstAdded = false;
            last = packet;
          }
          if (!loop || !last) return;
          const head = await sink.getFirstPacket();
          if (!head) return;
          const next = offset + last.timestamp + last.duration - head.timestamp;
          if (!(next > offset)) return; // sin avance: no repetir para siempre
          offset = next;
          start = head;
        }
      };
    }
    // Punto 143, sin música y con AAC: el sonido original con fundido final
    // de 0,4 s y la campanita en el cierre (o solo la campanita si el video
    // no tiene sonido). Si el sonido original no se puede leer, se copia
    // tal cual, como antes (el cierre queda en silencio).
    const outroOnly = !musicBlob && canAac ? await originalWithOutro(originalTrack ? videoBlob : null, duration) : null;
    check();
    if (outroOnly) {
      audioMode = "aac";
      const source = new mb.AudioBufferSource({ codec: "aac", quality: audioQuality });
      output.addAudioTrack(source);
      addAudio = async () => {
        await source.add(outroOnly);
      };
    } else if (!musicBlob && originalTrack) {
      // Sin música: el sonido original, copiado tal cual.
      const codec = await originalTrack.getCodec();
      if (!codec || !output.format.getSupportedAudioCodecs().includes(codec)) throw exportError("unsupported");
      const decoderConfig = await originalTrack.getDecoderConfig();
      const sink = new mb.EncodedPacketSink(originalTrack);
      audioMode = "original";
      const source = new mb.EncodedAudioPacketSource(codec);
      output.addAudioTrack(source);
      addAudio = async () => {
        let firstAdded = true;
        for await (const packet of sink.packets()) {
          check();
          const ts = packet.timestamp - firstTs;
          if (ts < 0) continue;
          if (ts >= duration) break;
          await source.add(packet.clone({ timestamp: ts }), firstAdded ? { decoderConfig } : undefined);
          firstAdded = false;
        }
      };
    }

    await output.start();
    check();
    report(0.1);

    const frames = new mb.CanvasSink(videoTrack, { poolSize: 2 });
    const blur = makeBlurCanvases();
    const addVideo = async () => {
      for await (const frame of frames.canvases()) {
        check();
        const t = frame.timestamp - firstTs;
        if (t >= duration) break;
        drawBlurredBackground(ctx, frame.canvas, srcW, srcH, blur);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(frame.canvas, box.x, box.y, box.w, box.h);
        ctx.drawImage(overlay, 0, 0);
        const [x, y] = watermarkPosition(Math.max(0, t), mark, area, markCorners);
        ctx.drawImage(mark, x, y);
        // Punto 143: el último cuadro no se mete en el cierre.
        const at = Math.max(0, t);
        const frameDuration = Math.min(frame.duration > 0 ? frame.duration : 1 / FPS, duration - at);
        await videoSource.add(at, frameDuration > 0 ? frameDuration : 1 / FPS);
        report(0.1 + 0.78 * Math.min(1, t / duration));
      }
      await addOutroFrames(videoSource, ctx, drawOutro, duration, check, (p) => report(0.88 + 0.07 * p));
    };
    await Promise.all([addAudio(), addVideo()]);
    check();
    await output.finalize();
    const buffer = output.target.buffer;
    if (!buffer) throw exportError("failed");
    report(1);
    return { blob: new Blob([buffer], { type: "video/mp4" }), audioMode, musicOnly };
  };

  const promise = run()
    .catch((err) => {
      if (canceled) throw exportError("canceled");
      if (err && err.code) throw err;
      // eslint-disable-next-line no-console
      console.warn("exportMomentVideoClip:", err);
      throw exportError("failed");
    })
    .finally(() => {
      inputs.forEach((input) => input.dispose());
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
