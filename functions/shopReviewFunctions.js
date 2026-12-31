/*
  shopReviewFunctions.js — las funciones de la revisión de la Tienda
  ------------------------------------------------------------------
  ESCRITAS, SIN PUBLICAR (2026-12-31). La lógica está en shopReview.js
  (se prueba en el emulador con Vision simulado). Aquí van las piezas
  reales: Vision (cuenta de servicio de la función, sin API key, igual
  que visionCheck.js de los Momentos, que NO se toca), Storage y el
  lector de QR (ffmpeg-static, que ya usan los Momentos, pasa la foto a
  gris y jsQR busca el código).

  Funciones (se publican por nombre, sin tocar las 8 de Rorby):
    - reviewShopProduct   products/{productId}: status "review".
    - reviewShopProfile   shops/{shopId}: nombre, descripción o logo nuevos.
    - reviewShopCatalog   catalogs/{catalogId}: nombre o descripción nuevos.
    - retryShopReviews    cada hora: errores, el límite del día anterior y
                          lo publicado antes de que existiera la revisión.
*/

const os = require("os");
const path = require("path");
const fs = require("fs/promises");
const { execFile } = require("child_process");
const { getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const logger = require("firebase-functions/logger");
const review = require("./shopReview");

// Máximo de instancias bajo (además del límite diario de fotos por tienda
// y del de todo el proyecto, en shopReview.js): un abuso no dispara el
// gasto. Lo que no alcance a entrar se reintenta solo.
const OPTIONS = { memory: "512MiB", timeoutSeconds: 120, concurrency: 4, maxInstances: 3 };
const QR_MAX_SIDE = 1200;

// --- Vision --------------------------------------------------------------

let client = null;
function visionClient() {
  if (!client) {
    const { ImageAnnotatorClient } = require("@google-cloud/vision");
    client = new ImageAnnotatorClient();
  }
  return client;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Una llamada por foto: texto, logos y SafeSearch (3 unidades de Vision).
// Con 2 reintentos, como annotate() de visionCheck.js.
async function annotatePhoto(image) {
  const features = [{ type: "TEXT_DETECTION" }, { type: "LOGO_DETECTION", maxResults: 10 }, { type: "SAFE_SEARCH_DETECTION" }];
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
      logger.warn("tienda vision: intento fallido", { code: err.code, err: String(err.message || err).slice(0, 200) });
    }
  }
  throw lastErr;
}

// --- QR ------------------------------------------------------------------

// Pasadas del lector: la foto tal cual y, si no encuentra nada, con más
// contraste (QR gris sobre gris) y enfocada (QR algo borroso). Probado con
// QR reales (reporte-revision-tienda.txt).
// Las extra no buscan el QR invertido (blanco sobre negro): eso ya lo hace
// la primera, y así tardan la mitad.
const QR_PASSES = [
  ["", "attemptBoth"],
  [",eq=contrast=3", "dontInvert"],
  [",unsharp=9:9:3", "dontInvert"],
];

// La foto en gris (PGM) con ffmpeg, a lo más QR_MAX_SIDE de lado.
function toGray(input, output, extra = "") {
  const ffmpeg = require("ffmpeg-static");
  const scale = `scale='min(${QR_MAX_SIDE},iw)':'min(${QR_MAX_SIDE},ih)':force_original_aspect_ratio=decrease,format=gray${extra}`;
  return new Promise((resolve, reject) => {
    execFile(ffmpeg, ["-v", "error", "-y", "-i", input, "-vf", scale, "-frames:v", "1", "-f", "image2", "-c:v", "pgm", output], { timeout: 30000 }, (err) =>
      err ? reject(err) : resolve()
    );
  });
}

function parsePgm(buf) {
  // "P5\n<ancho> <alto>\n255\n" y los bytes.
  const header = buf.slice(0, 64).toString("latin1");
  const m = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(header);
  if (!m) throw new Error("pgm inválido");
  const width = Number(m[1]);
  const height = Number(m[2]);
  return { width, height, pixels: buf.slice(m[0].length, m[0].length + width * height) };
}

async function decodeQr(image) {
  const jsQR = require("jsqr");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "qr-"));
  try {
    const input = path.join(dir, "in");
    const output = path.join(dir, "out.pgm");
    await fs.writeFile(input, image);
    for (const [extra, inversionAttempts] of QR_PASSES) {
      await toGray(input, output, extra);
      const { width, height, pixels } = parsePgm(await fs.readFile(output));
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let i = 0; i < width * height; i += 1) {
        rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = pixels[i];
        rgba[i * 4 + 3] = 255;
      }
      const code = jsQR(rgba, width, height, { inversionAttempts });
      if (code) return code.data;
    }
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// --- Storage -------------------------------------------------------------

const storage = {
  async meta(filePath) {
    const [m] = await getStorage().bucket().file(filePath).getMetadata();
    return { md5: m.md5Hash };
  },
  async download(filePath) {
    const [buf] = await getStorage().bucket().file(filePath).download();
    return buf;
  },
};

const deps = () => ({ vision: { annotatePhoto }, storage, qr: { decode: decodeQr }, now: () => new Date() });

// --- Funciones -----------------------------------------------------------

function logResult(what, id, r) {
  if (r.status !== "ignored") logger.info(`tienda revisión: ${what}`, { id, status: r.status, kind: r.kind, where: r.where });
}

exports.reviewShopProduct = onDocumentWritten({ document: "products/{productId}", ...OPTIONS }, async (event) => {
  const after = event.data && event.data.after.exists ? event.data.after.data() : null;
  if (!review.productNeedsReview(after)) return;
  logResult("producto", event.params.productId, await review.reviewProduct(getFirestore(), deps(), event.params.productId));
});

exports.reviewShopProfile = onDocumentWritten({ document: "shops/{shopId}", ...OPTIONS, maxInstances: 2 }, async (event) => {
  if (!event.data || !event.data.after.exists) return;
  logResult("tienda", event.params.shopId, await review.reviewShop(getFirestore(), deps(), event.params.shopId));
});

exports.reviewShopCatalog = onDocumentWritten({ document: "catalogs/{catalogId}", ...OPTIONS, memory: "256MiB", maxInstances: 2 }, async (event) => {
  if (!event.data || !event.data.after.exists) return;
  logResult("catálogo", event.params.catalogId, await review.reviewCatalog(getFirestore(), deps(), event.params.catalogId));
});

exports.retryShopReviews = onSchedule({ schedule: "every 60 minutes", ...OPTIONS, timeoutSeconds: 540, concurrency: 1, maxInstances: 1 }, async () => {
  const counts = await review.retryReviews(getFirestore(), deps());
  logger.info("tienda revisión: reintentos", counts);
});

exports._test = { parsePgm, decodeQr };
