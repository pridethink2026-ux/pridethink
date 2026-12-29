/*
  visionCheck.js — punto 139 (fase 3 del punto 133): revisar imágenes con
  Google Cloud Vision, lado servidor.

  Hoy lo usa solo reviewMomentDownload (index.js): antes de dejar que el
  autor descargue un Momento de video con el logo de Pridethink, se mira si
  el video trae la marca de otra app (TikTok, Instagram, CapCut, Facebook…).

  Cómo:
  1. videoFrameGrids(): 8 cuadros del video (punto 145; antes 4), en DOS
     imágenes de 2 × 2: la primera con el principio y la mitad (5, 20, 35
     y 50 %), la segunda con el final (65, 80 y 92 %, y medio segundo
     antes del final, donde Instagram, CapCut y TikTok ponen su cierre).
     Vision cobra por imagen: 8 cuadros cuestan como 2. La duración se lee
     del ARCHIVO guardado (ffmpeg), no del dato que manda el teléfono, así
     los cuadros cubren el video completo que se publica. Punto 139, arreglo
     A: cada cuadro se saca por separado y, si no sale (el salto cayó donde
     no hay imagen: en los videos de Instagram el audio suele durar más que
     la imagen), se prueba un poco antes; el que no sale queda en negro.
     Con menos de MIN_FRAMES cuadros la revisión da "error" (no se
     descarga). Arreglo B: cada cuadro va a su tamaño real (hasta MAX_CELL
     de lado), sin achicarlo, para leer las marcas chicas.
  2. annotate(): una llamada a Vision por imagen con las revisiones pedidas
     (CHECKS). Vision se llama con la cuenta de servicio de la función
     (credenciales por defecto de Google Cloud): NO usa ninguna API key.
     Si falla cualquiera de las dos, la revisión da "error" (no se descarga).
  3. findOtherAppMarks(): decide con lo que Vision encontró en las dos
     imágenes juntas (un @usuario cuenta en todos los cuadros).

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

// Lado más largo de cada cuadro en la cuadrícula (un video de Momentos es
// de hasta 1280: va a su tamaño real). Cada cuadrícula es de 2 × 2 cuadros.
const MAX_CELL = 1280;
const FRAMES_PER_GRID = 4;
// Con menos cuadros que estos (de 8), la revisión se da por fallida
// ("error"): con dudas no se deja descargar (punto 145).
const MIN_FRAMES = 6;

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

// Tamaño de cada cuadro en la cuadrícula: el del video (width/height del
// documento), achicado solo si pasa de MAX_CELL; en números pares (lo pide
// el JPEG). Si faltan, 720 × 1280 (un Momento vertical).
function cellSize(width, height) {
  const w0 = width > 0 ? width : 720;
  const h0 = height > 0 ? height : 1280;
  const s = Math.min(1, MAX_CELL / Math.max(w0, h0));
  const even = (n) => Math.max(2, Math.round((n * s) / 2) * 2);
  return { w: even(w0), h: even(h0) };
}

async function fileHasData(file) {
  const st = await fs.stat(file).catch(() => null);
  return !!(st && st.size > 0);
}

// Un cuadro del video en `out` (JPEG de cell.w × cell.h; si el video tiene
// otra forma, centrado con negro alrededor). `seek`: ["-ss", segundos] o
// ["-sseof", segundos desde el final, negativo]. true si salió.
async function extractFrame(ffmpegPath, input, seek, cell, out) {
  await fs.rm(out, { force: true }).catch(() => {});
  const vf =
    `scale=${cell.w}:${cell.h}:force_original_aspect_ratio=decrease,` +
    `pad=${cell.w}:${cell.h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
  try {
    await run(
      ffmpegPath,
      ["-hide_banner", "-loglevel", "error", ...seek, "-i", input, "-frames:v", "1", "-vf", vf, "-q:v", "2", "-y", out],
      30000
    );
  } catch {
    return false;
  }
  return fileHasData(out);
}

// La duración del ARCHIVO, en segundos, leída por ffmpeg ("Duration:
// 00:01:17.00"). null si no se pudo leer. Punto 145: así los cuadros
// cubren el video que de verdad se publicó, aunque el dato del documento
// (lo manda el teléfono) diga otra cosa.
function fileDuration(ffmpegPath, input) {
  return new Promise((resolve) => {
    // Sin salida: ffmpeg termina con error, pero antes escribe la duración.
    execFile(ffmpegPath, ["-hide_banner", "-i", input], { timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (_err, _out, stderr) => {
      const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(String(stderr || ""));
      const sec = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
      resolve(Number.isFinite(sec) && sec > 0 ? sec : null);
    });
  });
}

// Los saltos de cada uno de los 8 cuadros, en orden de preferencia: si el
// primero no da imagen, el siguiente (un poco antes). Los 4 primeros van
// en la primera cuadrícula; los 4 últimos (el final) en la segunda.
function frameSeeks(duration) {
  const d = Math.max(0.5, Number(duration) || 0);
  const at = (t) => ["-ss", Math.max(0, t).toFixed(2)];
  return [
    [at(Math.min(1, d * 0.05)), at(0)],
    [at(d * 0.2), at(d * 0.15)],
    [at(d * 0.35), at(d * 0.3)],
    [at(d * 0.5), at(d * 0.42)],
    [at(d * 0.65), at(d * 0.58)],
    [at(d * 0.8), at(d * 0.72)],
    [at(d * 0.92), at(d * 0.86)],
    // El último, contado desde el final; si ahí ya no hay imagen, antes.
    [["-sseof", "-0.6"], ["-sseof", "-1.5"], ["-sseof", "-3"], at(d * 0.96), at(d * 0.75)],
  ];
}

// Una cuadrícula de 2 × 2 en JPEG con 4 cuadros (null = negro: no se
// repite otro, contaría dos veces).
async function buildGrid(ffmpegPath, frameFiles, cell, output) {
  const args = ["-hide_banner", "-loglevel", "error"];
  frameFiles.forEach((file) => {
    if (file) args.push("-i", file);
    else args.push("-f", "lavfi", "-i", `color=c=black:s=${cell.w}x${cell.h}:d=1`);
  });
  const cells = [0, 1, 2, 3].map((i) => `[${i}:v]format=yuvj420p,setsar=1[v${i}]`).join(";");
  const layout = `0_0|${cell.w}_0|0_${cell.h}|${cell.w}_${cell.h}`;
  const filter = `${cells};[v0][v1][v2][v3]xstack=inputs=4:layout=${layout}[out]`;
  args.push("-filter_complex", filter, "-map", "[out]", "-frames:v", "1", "-q:v", "3", "-y", output);
  await run(ffmpegPath, args, 60000);
  if (!(await fileHasData(output))) throw new Error("ffmpeg no armó la cuadrícula");
  return fs.readFile(output);
}

// Las dos cuadrículas en JPEG. downloadVideo(dest): baja el video a ese
// archivo (videoStorage.downloadVideoFile). duration: la del documento,
// solo si no se puede leer la del archivo.
// Devuelve { grids: [{ image, frameOffset }], cell: { w, h },
// frames: [índices 0..7 que salieron], duration: la usada }.
// Orden en cada cuadrícula: 0 arriba izq., 1 arriba der., 2 abajo izq.,
// 3 abajo der.; en la segunda, sumando frameOffset (4).
async function videoFrameGrids({ downloadVideo, duration, width, height }) {
  const ffmpegPath = require("ffmpeg-static");
  if (!ffmpegPath) throw new Error("ffmpeg no disponible");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vision-"));
  const input = path.join(dir, "video.mp4");
  const cell = cellSize(width, height);
  try {
    await downloadVideo(input);
    const realDuration = (await fileDuration(ffmpegPath, input)) || Number(duration) || 0;

    const frameFiles = [];
    const frames = [];
    const seeks = frameSeeks(realDuration);
    for (let i = 0; i < seeks.length; i++) {
      const file = path.join(dir, `frame${i}.jpg`);
      let ok = false;
      for (const seek of seeks[i]) {
        ok = await extractFrame(ffmpegPath, input, seek, cell, file);
        if (ok) break;
      }
      frameFiles.push(ok ? file : null);
      if (ok) frames.push(i);
    }
    if (frames.length < MIN_FRAMES) {
      throw new Error(`solo salieron ${frames.length} cuadros del video`);
    }

    const grids = [];
    for (let g = 0; g * FRAMES_PER_GRID < frameFiles.length; g++) {
      const frameOffset = g * FRAMES_PER_GRID;
      const image = await buildGrid(
        ffmpegPath,
        frameFiles.slice(frameOffset, frameOffset + FRAMES_PER_GRID),
        cell,
        path.join(dir, `grid${g}.jpg`)
      );
      grids.push({ image, frameOffset });
    }
    return { grids, cell, frames, duration: Math.round(realDuration * 10) / 10 };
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
// La marca con el @usuario (punto 139, arreglo C). Solo cuenta lo que está
// fuera del centro del cuadro (donde lo ponen esas apps). Se bloquea si:
// - el MISMO nombre sale en HANDLE_MIN_FRAMES o más cuadros, aunque Vision
//   lea el "@" como otra letra ("@thedark…", "sthedark…", "gthedark…"), y
//   el nombre parece un usuario: alguna vez salió con "@", o tiene "_",
//   "." o números, o es muy largo (LONG_NAME letras);
// - o un nombre así tiene el ícono de la app pegado al lado, en la misma
//   línea (Vision lee el ícono de Instagram como "o" o "ο").
// Punto 145 (el video de Los Simpson con @LOSFANSONS pasó: Vision leyó
// "blosfansons" y "glosfansons", con el "@" como "b" o "g"; el nombre es
// corto y sin números, así que no "parecía usuario"). Ahora también:
// - un nombre CORTO (SHORT_NAME letras o más), escrito con "@" o con una
//   letra que puede ser el "@" mal leído, con el ícono de la app al lado
//   ("handle_icon");
// - duda ("handle_doubt"): ese mismo nombre con "@" (o el "@" mal leído)
//   en DOUBT_MIN_FRAMES cuadros o más, o en HANDLE_MIN_FRAMES con el "@"
//   bien leído alguna vez o con un ícono de app en el mismo cuadro. Con
//   duda, no se deja descargar.
const HANDLE_MIN_FRAMES = 2;
const DOUBT_MIN_FRAMES = 3;
const LONG_NAME = 15;
const SHORT_NAME = 4;
const USER_CORE_RE = /^[\p{L}\p{N}._]{3,30}$/u;
const AT_MISREADS = new Set(["s", "g", "q", "o", "0", "a", "e", "b"]);
// "°" y "ס": como leyó Vision el ícono de Instagram en los videos de
// prueba del punto 145.
const ICON_GLYPHS = new Set(["o", "ο", "0", "©", "®", "(o", "(ο", "o)", "ο)", "(0", "j", "d", "♪", "♫", "°", "ס"]);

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
// ese cuadro (0..1 en cada eje). cell: el de videoFrameGrid.
function locate(cx, cy, cell) {
  const col = cx >= cell.w ? 1 : 0;
  const row = cy >= cell.h ? 1 : 0;
  return {
    frame: row * 2 + col,
    rx: (cx - col * cell.w) / cell.w,
    ry: (cy - row * cell.h) / cell.h,
  };
}

function isNearEdge(rx, ry) {
  return rx < 0.3 || rx > 0.7 || ry < 0.25 || ry > 0.75;
}

// Un nombre "parece usuario" si tiene "_", "." o números, o es muy largo.
// Siempre con al menos 3 letras (una hora o un año no cuentan).
function looksLikeUser(core) {
  if (!/\p{L}.*\p{L}.*\p{L}/u.test(core)) return false;
  return /[._\p{N}]/u.test(core) || core.length >= LONG_NAME;
}

// Las formas posibles del nombre de usuario de una palabra leída:
// [{ core, hadAt, misread }]. "@thedark…" → thedark… (con @); "sthedark…"
// → sthedark… y thedark… (misread: la "s" pudo ser el "@"). [] si no
// parece un nombre.
function handleCores(text) {
  const t = plain(text)
    .replace(/[^\p{L}\p{N}._@]/gu, "")
    .replace(/\.+$/, "");
  if (t.startsWith("@")) {
    const core = t.slice(1);
    return USER_CORE_RE.test(core) && /\p{L}/u.test(core) ? [{ core, hadAt: true, misread: false }] : [];
  }
  if (!USER_CORE_RE.test(t)) return [];
  const out = [{ core: t, hadAt: false, misread: false }];
  if (t.length > 4 && AT_MISREADS.has(t[0])) out.push({ core: t.slice(1), hadAt: false, misread: true });
  return out;
}

// Un nombre corto de usuario (punto 145): al menos SHORT_NAME caracteres y
// 3 letras.
function isShortName(core) {
  return core.length >= SHORT_NAME && /\p{L}.*\p{L}.*\p{L}/u.test(core);
}

// parts: [{ res, frameOffset }], una por cuadrícula (res: respuesta de
// annotate() con "otherAppMarks"); cell: el de videoFrameGrids. Se decide
// con las dos juntas. Devuelve { blocked, reason, found }:
// - reason "brand_text": se leyó el nombre de una de esas apps;
// - reason "brand_logo": Vision reconoció su logo;
// - reason "handle_repeated": el mismo @usuario cerca de los bordes en 2 o
//   más cuadros (ver HANDLE_MIN_FRAMES);
// - reason "handle_icon": un @usuario (también corto, punto 145) con el
//   ícono de la app al lado;
// - reason "handle_doubt" (punto 145): parece un @usuario repetido, pero
//   no es seguro; con duda no se descarga.
// El texto que la persona escribe en su Momento NO está en el archivo de
// video (se guarda aparte, en `texts`, y la app lo dibuja encima), así que
// Vision no lo ve y no puede bloquear por error un @ escrito por ella.
function findOtherAppMarks(parts, cell) {
  const fullText = parts
    .map(({ res }) => plain(res.textAnnotations && res.textAnnotations[0] && res.textAnnotations[0].description))
    .join("\n");
  const compact = fullText.replace(/[^\p{L}\p{N}]/gu, "");

  // Cada palabra con su cuadro (0..7) y si está cerca del borde.
  const placed = parts.flatMap(({ res, frameOffset }) =>
    wordsOf(res).map((w) => {
      const { frame, rx, ry } = locate((w.box.x0 + w.box.x1) / 2, (w.box.y0 + w.box.y1) / 2, cell);
      return { ...w, frame: frame + frameOffset, rx, ry, nearEdge: isNearEdge(rx, ry) };
    })
  );
  const wordSet = new Set(placed.map((w) => plain(w.text).replace(/[^\p{L}\p{N}]/gu, "")));

  const brandText = [
    ...BRAND_COMPACT.filter((b) => compact.includes(b)),
    ...BRAND_WORDS.filter((b) => wordSet.has(b)),
  ];
  const brandLogo = parts
    .flatMap(({ res }) => res.logoAnnotations || [])
    .filter((l) => (l.score || 0) >= LOGO_MIN_SCORE)
    .map((l) => plain(l.description))
    .filter((d) => LOGO_BRANDS.some((b) => d.replace(/\s+/g, "").includes(b)));

  const icons = placed.filter((w) => ICON_GLYPHS.has(plain(w.text).trim()));
  const iconFrames = new Set(icons.map((ic) => ic.frame));
  // ¿El ícono pegado al lado de la palabra, en la misma línea y el mismo cuadro?
  const iconNextTo = (w) => {
    const h = Math.max(1, w.box.y1 - w.box.y0);
    const cy = (w.box.y0 + w.box.y1) / 2;
    return icons.find((ic) => {
      if (ic === w || ic.frame !== w.frame) return false;
      if (Math.abs((ic.box.y0 + ic.box.y1) / 2 - cy) > h) return false;
      const gap = ic.box.x1 <= w.box.x0 ? w.box.x0 - ic.box.x1 : ic.box.x0 - w.box.x1;
      return gap >= -h * 0.5 && gap <= h * 2.5;
    });
  };

  // nombre → { frames, hadAt, prefixedFrames (con "@" o el "@" mal leído) }
  const cores = new Map();
  const handles = []; // para los registros
  let iconMatch = null;
  for (const w of placed) {
    const forms = handleCores(w.text);
    if (!forms.length || !w.nearEdge) continue;
    const userLike = forms.some((f) => f.hadAt || looksLikeUser(f.core));
    // Punto 145: también un nombre corto con "@" (o el "@" mal leído).
    const shortHandle = forms.some((f) => (f.hadAt || f.misread) && isShortName(f.core));
    if (userLike || shortHandle) {
      handles.push({ text: w.text, frame: w.frame, rx: Math.round(w.rx * 100) / 100, ry: Math.round(w.ry * 100) / 100 });
    }
    for (const f of forms) {
      const entry = cores.get(f.core) || { frames: new Set(), hadAt: false, prefixedFrames: new Set() };
      entry.frames.add(w.frame);
      entry.hadAt = entry.hadAt || f.hadAt;
      if (f.hadAt || f.misread) entry.prefixedFrames.add(w.frame);
      cores.set(f.core, entry);
    }
    if ((userLike || shortHandle) && !iconMatch) {
      const icon = iconNextTo(w);
      if (icon) iconMatch = { text: w.text, icon: icon.text, frame: w.frame };
    }
  }
  let repeated = null;
  let doubt = null;
  for (const [core, e] of cores) {
    if (!repeated && e.frames.size >= HANDLE_MIN_FRAMES && core.length >= 3 && (e.hadAt || looksLikeUser(core))) {
      repeated = { core, frames: [...e.frames] };
    }
    if (!doubt && isShortName(core)) {
      const pf = e.prefixedFrames;
      const withIcon = [...pf].some((f) => iconFrames.has(f));
      if (pf.size >= DOUBT_MIN_FRAMES || (pf.size >= HANDLE_MIN_FRAMES && (e.hadAt || withIcon))) {
        doubt = { core, frames: [...pf] };
      }
    }
  }

  const found = { brandText, brandLogo, handles, repeated, iconMatch, doubt };
  if (VISION_DEBUG_LOG) {
    logger.info("vision: lo que leyó", { text: fullText.slice(0, 800), ...found });
  }
  if (brandText.length) return { blocked: true, reason: "brand_text", found };
  if (brandLogo.length) return { blocked: true, reason: "brand_logo", found };
  if (repeated) return { blocked: true, reason: "handle_repeated", found };
  if (iconMatch) return { blocked: true, reason: "handle_icon", found };
  if (doubt) return { blocked: true, reason: "handle_doubt", found };
  return { blocked: false, reason: null, found };
}

// Todo junto, para un video: { blocked, reason, found, frames, duration }.
// Si falla cualquier cuadrícula, lanza (la revisión queda en "error").
async function checkVideoForOtherAppMarks({ downloadVideo, duration, width, height }) {
  const { grids, cell, frames, duration: used } = await videoFrameGrids({ downloadVideo, duration, width, height });
  const parts = [];
  for (const { image, frameOffset } of grids) {
    parts.push({ res: await annotate(image, ["otherAppMarks"]), frameOffset });
  }
  return { ...findOtherAppMarks(parts, cell), frames, duration: used };
}

module.exports = {
  CHECKS,
  videoFrameGrids,
  annotate,
  findOtherAppMarks,
  checkVideoForOtherAppMarks,
};
