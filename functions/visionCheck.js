/*
  visionCheck.js — punto 139 (fase 3 del punto 133): revisar imágenes con
  Google Cloud Vision, lado servidor.

  Hoy lo usa solo reviewMomentDownload (index.js): antes de dejar que el
  autor descargue un Momento de video con el logo de Pridethink, se mira si
  el video trae la marca de otra app (TikTok, Instagram, CapCut, Facebook…).

  Cómo:
  1. videoFrameGrid(): 4 cuadros del video (al 10 %, a la mitad, al 80 % y
     medio segundo antes del final, donde CapCut y TikTok ponen su cierre),
     cada uno achicado a un cuadro de CELL × CELL, juntos en UNA imagen de
     2 × 2. Vision cobra por imagen, así que 4 cuadros cuestan como 1.
  2. annotate(): una sola llamada a Vision con las revisiones pedidas
     (CHECKS). Vision se llama con la cuenta de servicio de la función
     (credenciales por defecto de Google Cloud): NO usa ninguna API key.
  3. findOtherAppMarks(): decide con lo que Vision encontró.

  Preparado para SafeSearch (punto 8, NO activo): se suma la entrada
  "safeSearch" en CHECKS (SAFE_SEARCH_DETECTION), una función que lea
  safeSearchAnnotation (desnudos, violencia, sangre) y se pide
  checks: ["otherAppMarks", "safeSearch"] con la MISMA imagen. Para fotos
  (Muro, chat, Tienda) se llama a annotate() con la foto en lugar de la
  cuadrícula. Cada revisión de más es una unidad de Vision más por imagen.

  Los cuadros se sacan con ffmpeg (paquete ffmpeg-static) desde el archivo
  guardado, nunca desde lo que mande el teléfono.
*/

const os = require("os");
const path = require("path");
const fs = require("fs/promises");
const { execFile } = require("child_process");
const logger = require("firebase-functions/logger");

const CELL = 960; // lado de cada cuadro en la cuadrícula
const GRID = CELL * 2;

// Revisiones disponibles: qué se le pide a Vision para cada una.
const CHECKS = {
  otherAppMarks: [{ type: "TEXT_DETECTION" }, { type: "LOGO_DETECTION", maxResults: 10 }],
  // Punto 8 (para después; no se usa todavía):
  // safeSearch: [{ type: "SAFE_SEARCH_DETECTION" }],
};

// Registros con lo que Vision leyó, para ajustar las reglas mientras se
// prueba. Pasar a false cuando ya funcione bien.
const VISION_DEBUG_LOG = true;

// ---------------------------------------------------------------------------
// Cuadros del video
// ---------------------------------------------------------------------------

function run(cmd, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = String(stderr || "").slice(-500);
        reject(err);
      } else resolve();
    });
  });
}

// Dónde queda la imagen dentro de su cuadro de CELL × CELL (achicada sin
// deformar y centrada, con negro alrededor). width/height: los del
// documento; si faltan, se asume que llena el cuadro.
function contentRect(width, height) {
  if (!(width > 0 && height > 0)) return { x: 0, y: 0, w: CELL, h: CELL };
  const s = Math.min(CELL / width, CELL / height);
  const w = width * s;
  const h = height * s;
  return { x: (CELL - w) / 2, y: (CELL - h) / 2, w, h };
}

// La cuadrícula de 2 × 2 en JPEG. downloadVideo(dest): baja el video a ese
// archivo (videoStorage.downloadVideoFile). duration en segundos.
// Devuelve { image: Buffer, rect } (rect: contentRect, el mismo en las 4).
async function videoFrameGrid({ downloadVideo, duration, width, height }) {
  const ffmpegPath = require("ffmpeg-static");
  if (!ffmpegPath) throw new Error("ffmpeg no disponible");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vision-"));
  const input = path.join(dir, "video.mp4");
  const output = path.join(dir, "grid.jpg");
  try {
    await downloadVideo(input);
    const d = Math.max(0.5, Number(duration) || 0);
    const args = ["-hide_banner", "-loglevel", "error"];
    [Math.min(1, d * 0.1), d * 0.5, d * 0.8].forEach((t) => {
      args.push("-ss", Math.max(0, Math.min(t, d - 0.6)).toFixed(2), "-i", input);
    });
    // El último, contado desde el final (no depende de que la duración del
    // documento sea exacta).
    args.push("-sseof", "-0.6", "-i", input);
    const cells = [0, 1, 2, 3]
      .map(
        (i) =>
          `[${i}:v]scale=${CELL}:${CELL}:force_original_aspect_ratio=decrease,` +
          `pad=${CELL}:${CELL}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuvj420p[v${i}]`
      )
      .join(";");
    const filter = `${cells};[v0][v1][v2][v3]xstack=inputs=4:layout=0_0|${CELL}_0|0_${CELL}|${CELL}_${CELL}[out]`;
    args.push("-filter_complex", filter, "-map", "[out]", "-frames:v", "1", "-q:v", "3", "-y", output);
    await run(ffmpegPath, args, 60000);
    const image = await fs.readFile(output);
    return { image, rect: contentRect(width, height) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Vision
// ---------------------------------------------------------------------------

let client = null;
function visionClient() {
  if (!client) {
    // Se carga recién aquí: las demás funciones no pagan lo que tarda.
    const { ImageAnnotatorClient } = require("@google-cloud/vision");
    client = new ImageAnnotatorClient(); // cuenta de servicio de la función
  }
  return client;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Una llamada a Vision con las revisiones `checks` (claves de CHECKS), con
// 2 reintentos (a los 2 s y a los 5 s). Lanza un error si sigue fallando.
async function annotate(image, checks) {
  const features = checks.flatMap((c) => {
    if (!CHECKS[c]) throw new Error(`revisión desconocida: ${c}`);
    return CHECKS[c];
  });
  let lastErr;
  for (const wait of [0, 2000, 5000]) {
    if (wait) await sleep(wait);
    try {
      const [res] = await visionClient().annotateImage({ image: { content: image }, features });
      if (res && res.error && res.error.code) {
        const err = new Error(res.error.message || "vision error");
        err.code = res.error.code;
        throw err;
      }
      return res || {};
    } catch (err) {
      lastErr = err;
      logger.warn("vision: intento fallido", { code: err.code, err: String(err.message || err).slice(0, 200) });
    }
  }
  throw lastErr;
}

// ---------------------------------------------------------------------------
// ¿Trae la marca de otra app?
// ---------------------------------------------------------------------------

// Nombres que se buscan dentro del texto aunque vengan pegados o partidos
// ("Tik Tok"): largos, no aparecen por casualidad.
const BRAND_COMPACT = ["tiktok", "capcut", "instagram", "facebook", "douyin", "抖音"];
// Cortos: solo como palabra entera ("kwai", no "kwaii…"; "likee", no "like everyone").
const BRAND_WORDS = ["kwai", "likee", "reels"];
const LOGO_BRANDS = ["tiktok", "capcut", "instagram", "facebook", "kwai", "likee", "douyin"];
const LOGO_MIN_SCORE = 0.7;
// Un @usuario cuenta si está fuera del centro del cuadro (donde lo ponen
// esas apps) y aparece en al menos HANDLE_MIN_FRAMES de los 4 cuadros.
const HANDLE_MIN_FRAMES = 2;
const HANDLE_RE = /^@[\p{L}\p{N}._]{2,30}$/u;

function plain(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

function boxOf(annotation) {
  const v = (annotation.boundingPoly && annotation.boundingPoly.vertices) || [];
  const xs = v.map((p) => p.x || 0);
  const ys = v.map((p) => p.y || 0);
  if (!xs.length) return null;
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

// Las palabras que leyó Vision (sin la primera, que es todo el texto
// junto), con "@" + palabra de al lado unidos cuando OCR los separa.
function wordsOf(res) {
  const words = (res.textAnnotations || [])
    .slice(1)
    .map((a) => ({ text: String(a.description || ""), box: boxOf(a) }))
    .filter((w) => w.text && w.box);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    if (w.text === "@" && next) {
      const h = w.box.y1 - w.box.y0 || 1;
      if (next.box.x0 - w.box.x1 < h * 0.8 && Math.abs(next.box.y0 - w.box.y0) < h) {
        out.push({
          text: `@${next.text}`,
          box: { x0: w.box.x0, x1: next.box.x1, y0: Math.min(w.box.y0, next.box.y0), y1: Math.max(w.box.y1, next.box.y1) },
        });
        i += 1;
        continue;
      }
    }
    out.push(w);
  }
  return out;
}

// De qué cuadro (0..3) es un punto de la cuadrícula, y dónde cae dentro de
// la imagen de ese cuadro (0..1 en cada eje).
function locate(cx, cy, rect) {
  const col = cx >= CELL ? 1 : 0;
  const row = cy >= CELL ? 1 : 0;
  return {
    frame: row * 2 + col,
    rx: (cx - col * CELL - rect.x) / rect.w,
    ry: (cy - row * CELL - rect.y) / rect.h,
  };
}

// res: respuesta de annotate() con "otherAppMarks"; rect: el de
// videoFrameGrid. Devuelve { blocked, reason, found }:
// - reason "brand_text": se leyó el nombre de una de esas apps;
// - reason "brand_logo": Vision reconoció su logo;
// - reason "handle": un @usuario cerca de los bordes en 2 o más cuadros.
// El texto que la persona escribe en su Momento NO está en el archivo de
// video (se guarda aparte, en `texts`, y la app lo dibuja encima), así que
// Vision no lo ve y no puede bloquear por error un @ escrito por ella.
function findOtherAppMarks(res, rect) {
  const fullText = plain(res.textAnnotations && res.textAnnotations[0] && res.textAnnotations[0].description);
  const compact = fullText.replace(/[^\p{L}\p{N}]/gu, "");
  const words = wordsOf(res);
  const wordSet = new Set(words.map((w) => plain(w.text).replace(/[^\p{L}\p{N}]/gu, "")));

  const brandText = [
    ...BRAND_COMPACT.filter((b) => compact.includes(b)),
    ...BRAND_WORDS.filter((b) => wordSet.has(b)),
  ];
  const brandLogo = (res.logoAnnotations || [])
    .filter((l) => (l.score || 0) >= LOGO_MIN_SCORE)
    .map((l) => plain(l.description))
    .filter((d) => LOGO_BRANDS.some((b) => d.replace(/\s+/g, "").includes(b)));

  const handleFrames = new Set();
  const handles = [];
  for (const w of words) {
    if (!HANDLE_RE.test(w.text)) continue;
    const { frame, rx, ry } = locate((w.box.x0 + w.box.x1) / 2, (w.box.y0 + w.box.y1) / 2, rect);
    const nearEdge = rx < 0.3 || rx > 0.7 || ry < 0.25 || ry > 0.75;
    handles.push({ text: w.text, frame, nearEdge, rx: Math.round(rx * 100) / 100, ry: Math.round(ry * 100) / 100 });
    if (nearEdge) handleFrames.add(frame);
  }

  const found = { brandText, brandLogo, handles };
  if (VISION_DEBUG_LOG) {
    logger.info("vision: lo que leyó", { text: fullText.slice(0, 300), ...found });
  }
  if (brandText.length) return { blocked: true, reason: "brand_text", found };
  if (brandLogo.length) return { blocked: true, reason: "brand_logo", found };
  if (handleFrames.size >= HANDLE_MIN_FRAMES) return { blocked: true, reason: "handle", found };
  return { blocked: false, reason: null, found };
}

// Todo junto, para un video: { blocked, reason, found }.
async function checkVideoForOtherAppMarks({ downloadVideo, duration, width, height }) {
  const { image, rect } = await videoFrameGrid({ downloadVideo, duration, width, height });
  const res = await annotate(image, ["otherAppMarks"]);
  return findOtherAppMarks(res, rect);
}

module.exports = {
  CHECKS,
  GRID,
  videoFrameGrid,
  annotate,
  findOtherAppMarks,
  checkVideoForOtherAppMarks,
};
