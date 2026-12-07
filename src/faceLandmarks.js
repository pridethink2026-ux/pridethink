/*
  faceLandmarks.js — punto 110: detectar la cara y los labios EN EL TELÉFONO
  para el retoque de labios del editor de fotos.

  Usa MediaPipe Face Landmarker (Google, Apache 2.0), guardado DENTRO de la
  app en public/mediapipe/<versión>/ (ver LEEME.txt ahí: origen, licencia y
  el único cambio, que apaga el registro de uso que MediaPipe le manda a
  Google). Nada se descarga de otro sitio y la foto nunca sale del
  teléfono: entra al detector y salen solo los puntos de la cara.

  Pesa ~19 MB (motor 14,9 + modelo 3,8), así que se carga SOLO al tocar
  "Labios" (import dinámico que webpack no empaqueta) y se libera al
  cerrar el editor (releaseFaceLandmarker). El modelo corre en el
  procesador (CPU), no en la tarjeta gráfica. Igual MediaPipe abre un
  contexto WebGL chico propio (un OffscreenCanvas de 1×1) para pasarle la
  imagen; se va al cerrar el detector. Si el teléfono tuviera que cerrar
  el de los filtros por eso, photoFilters.js ya lo vuelve a crear solo.
  Para una sola foto tarda poco.

  Uso:
    const faces = await detectLips(canvas);  // [] si no hay caras
    const mask = buildLipMask(faces, w, h);   // canvas para photoFilters.js
*/

const MP_VERSION = "1.3.0";
const MP_BASE = `${process.env.PUBLIC_URL || ""}/mediapipe/${MP_VERSION}/`;

// Hasta cuántas caras se pintan.
export const MAX_FACES = 5;
// Más chica que esto (ancho de la boca / lado corto de la foto) no se
// pinta: en labios de pocos píxeles el color queda como una mancha.
const MIN_MOUTH = 0.03;
// Cara muy de perfil (una mejilla casi tapada): no se pinta.
const MIN_FRONTAL = 0.35;

// Contorno de los labios en los 478 puntos de MediaPipe, en orden (sale de
// FaceLandmarker.FACE_LANDMARKS_LIPS). Afuera: de la comisura izquierda
// (61) por abajo hasta la derecha (291) y de vuelta por arriba. Adentro:
// la abertura de la boca (78 → 308), que no se pinta (dientes, lengua).
const OUTER_LIP = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const INNER_LIP = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
const LEFT_CORNER = 61;
const RIGHT_CORNER = 291;
const NOSE_TIP = 1;
const LEFT_CHEEK = 234;
const RIGHT_CHEEK = 454;

let landmarkerPromise = null;

function loadFaceLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await import(/* webpackIgnore: true */ `${MP_BASE}vision_bundle.mjs`);
      return vision.FaceLandmarker.createFromOptions(
        {
          wasmLoaderPath: `${MP_BASE}vision_wasm_internal.js`,
          wasmBinaryPath: `${MP_BASE}vision_wasm_internal.wasm`,
        },
        {
          baseOptions: { modelAssetPath: `${MP_BASE}face_landmarker.task`, delegate: "CPU" },
          runningMode: "IMAGE",
          numFaces: MAX_FACES,
          minFaceDetectionConfidence: 0.6,
          minFacePresenceConfidence: 0.6,
        }
      );
    })();
    // Si falla (sin conexión, teléfono viejo), se puede volver a intentar.
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}

// Libera el detector (memoria del teléfono). La próxima vez se vuelve a
// cargar (los archivos ya quedan en la caché del navegador).
export function releaseFaceLandmarker() {
  const pending = landmarkerPromise;
  landmarkerPromise = null;
  if (pending) {
    pending
      .then((landmarker) => {
        try {
          landmarker.close();
        } catch {
          // ya estaba cerrado
        }
      })
      .catch(() => {});
  }
}

/*
  Busca las caras en `source` (canvas o imagen) y devuelve, por cada cara
  que se puede pintar, sus labios en píxeles de `source`:
    { outer: [[x, y], ...], inner: [[x, y], ...], left: [x, y], right: [x, y] }
  [] si no hay ninguna. Rechaza si el detector no se pudo cargar.
*/
export async function detectLips(source) {
  const landmarker = await loadFaceLandmarker();
  const w = source.width;
  const h = source.height;
  const result = landmarker.detect(source);
  const faces = [];
  (result.faceLandmarks || []).forEach((points) => {
    if (!points || points.length < 468) return;
    const px = (i) => [points[i].x * w, points[i].y * h];
    const left = px(LEFT_CORNER);
    const right = px(RIGHT_CORNER);
    const mouth = Math.hypot(right[0] - left[0], right[1] - left[1]);
    if (mouth < MIN_MOUTH * Math.min(w, h)) return;
    // De frente, la nariz queda más o menos a igual distancia de las dos
    // mejillas; de perfil, una distancia es mucho más chica que la otra.
    const nose = px(NOSE_TIP);
    const dl = Math.hypot(nose[0] - px(LEFT_CHEEK)[0], nose[1] - px(LEFT_CHEEK)[1]);
    const dr = Math.hypot(nose[0] - px(RIGHT_CHEEK)[0], nose[1] - px(RIGHT_CHEEK)[1]);
    if (Math.min(dl, dr) / Math.max(dl, dr, 1e-6) < MIN_FRONTAL) return;
    faces.push({ outer: OUTER_LIP.map(px), inner: INNER_LIP.map(px), left, right });
  });
  return faces;
}

// Contorno suave: curvas por los puntos medios de cada lado.
function smoothLoop(ctx, pts) {
  const n = pts.length;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(pts[n - 1], pts[0]);
  ctx.moveTo(start[0], start[1]);
  for (let i = 0; i < n; i++) {
    const m = mid(pts[i], pts[(i + 1) % n]);
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
  }
  ctx.closePath();
}

/*
  La máscara de los labios para photoFilters.js, del tamaño de la imagen
  donde se detectó (después se estira a cualquier tamaño: la vista previa
  y la foto final usan la misma). Fondo negro; en los labios, rojo = 255
  (dónde pintar) y verde = de 0 en la comisura izquierda a 255 en la
  derecha (para el tono Arcoíris). La abertura de la boca queda negra.
  `blurPx`: paso del difuminado del borde, en píxeles de la máscara
  (proporcional al ancho medio de las bocas; el programa toma 2 pasos a
  cada lado). null si no hay caras.
*/
export function buildLipMask(faces, width, height) {
  if (!faces || faces.length === 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  let mouthSum = 0;
  faces.forEach((face) => {
    const [lx, ly] = face.left;
    const [rx, ry] = face.right;
    mouthSum += Math.hypot(rx - lx, ry - ly);
    const gradient = ctx.createLinearGradient(lx, ly, rx, ry);
    gradient.addColorStop(0, "rgb(255,0,0)");
    gradient.addColorStop(1, "rgb(255,255,0)");
    ctx.beginPath();
    smoothLoop(ctx, face.outer);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.beginPath();
    smoothLoop(ctx, face.inner);
    ctx.fillStyle = "#000";
    ctx.fill();
  });
  const mouth = mouthSum / faces.length;
  return { canvas, blurPx: Math.max(0.75, mouth * 0.012) };
}
