/*
  photoFilters.js — punto 105 (filtros y ajustes), parte 1: el motor.
  Punto 106, parte 1: "Belleza" (suavizar la piel sin perder los bordes).

  Filtros de color (como el Instagram de los inicios) y ajustes con
  barritas, para fotos del Muro, videos del Muro y Momentos. Este archivo
  solo dibuja: los editores (ImageEditor.jsx, VideoTrimmer.jsx) y la
  compresión de video (videoCompress.js) lo usan.

  LA ELECCIÓN ("look") es un objeto chico, que se puede guardar o pasar
  como opción tal cual:
    { filter: "warm", intensity: 100, brightness: 0, contrast: 0,
      saturation: 0, warmth: 0, beauty: 0 }
  - filter: uno de FILTER_IDS ("original" = sin filtro).
  - intensity: 0..100, cuánto del filtro se aplica (100 = completo).
  - brightness, contrast, saturation, warmth: -100..100 (0 = sin cambio).
  - beauty: 0..100 (0 = apagado), ver BELLEZA abajo.
  - effect + effectIntensity (punto 109): uno de EFFECT_IDS ("none" = sin
    efecto) y 0..100; ver EFECTOS PRIDE abajo. Solo los pide el editor de
    fotos; un look sin estos campos queda "none" (videos: igual que antes).
  - lipColor + lipIntensity (punto 110): ver LABIOS abajo.
  Los ajustes se suman ENCIMA del filtro, y el efecto encima de todo.

  POR QUÉ WEBGL: `ctx.filter` del canvas no funciona en todos los iPhone,
  y recorrer los píxeles en JavaScript es demasiado lento para video. Un
  programa chico en la tarjeta gráfica del teléfono lo hace, igual en la
  vista previa, las miniaturas, la foto final y cada cuadro del video: lo
  que se ve es lo que se publica.

  BELLEZA (punto 106): filtro bilateral. Cada píxel se promedia con sus
  vecinos, pero solo con los de color PARECIDO: la piel (poros, granitos)
  se alisa, y en un borde (ojo contra piel, pelo contra fondo) los vecinos
  del otro lado son muy distintos y casi no cuentan, así que el borde
  queda nítido. Sin detección de cara: se aplica a toda la imagen (con
  valores altos también se alisan un poco texturas finas). Para que sea
  liviano en video va en DOS pasadas (horizontal y después vertical, 13
  muestras cada una, en vez de 13×13 = 169): una aproximación conocida
  que en piel se ve igual. El radio es una proporción del lado corto de
  la imagen (BEAUTY_SPACING), así se ve igual en la vista previa chica, la
  foto de 1080 px y el video de 720p. La segunda pasada ya mezcla con el
  original según la barrita. Orden: primero Belleza (sobre los colores
  originales), después el filtro y los ajustes. Con beauty = 0 no hay
  pasadas extra: todo es exactamente como antes del punto 106.

  UN SOLO CONTEXTO WEBGL para toda la app (iPhone limita cuántos puede
  haber abiertos a la vez): se crea la primera vez y se reutiliza. Si el
  teléfono lo cierra (falta de memoria), se vuelve a crear en el próximo
  uso. Si WebGL no está o falla, las funciones devuelven null y quien las
  llama sigue SIN filtro (nunca se rompe una publicación por esto).

  Uso:
    if (isLookSupported()) ...               // mostrar o no los filtros
    const canvas = applyLook(source, look);  // canvas 2D nuevo, o null
    renderLook(source, look, w, h)           // canvas WebGL compartido
                                             // (vista previa / video:
                                             // copiarlo antes del próximo uso)
  `source`: <img>, <canvas>, <video>, ImageBitmap o VideoFrame.
*/

export const FILTER_IDS = [
  "original",
  "warm",
  "cool",
  "bw",
  "vintage",
  "vivid",
  "soft",
  "sunset",
  "drama",
];

export const ADJUSTMENT_IDS = ["brightness", "contrast", "saturation", "warmth"];

/*
  EFECTOS PRIDE (punto 109): originales, con los colores de las banderas.
  Van en su propia pestaña (solo en el editor de FOTOS por ahora; los
  videos después) y se suman ENCIMA del filtro y los ajustes, en una
  pasada más (EFFECT_SHADER). El orden de esta lista es el número que
  recibe el programa (uEffect). Todos se ven igual en la miniatura, la
  vista previa y la foto final: los tamaños son proporción del lado corto.
  - prisma: haz de luz diagonal desde arriba a la izquierda que se abre
    en las 6 franjas; pinta sobre todo las partes claras.
  - prideMap: los tonos pasan a la bandera según su luz (sombras violeta
    y azul, medios verde y amarillo, luces naranja y rojo).
  - transPastel: sombras celestes, medios rosados, luces blancas.
  - biNeon: azul, lavanda y magenta, con brillo en las luces.
  - lesbian: rosa oscuro en las sombras, rosa en los medios y naranja en
    las luces.
  - glitter: destellos en forma de estrella en los puntos más brillantes,
    cada uno de un color de la bandera.
  - stainedGlass: piezas de vidrio irregulares teñidas con los colores de
    la bandera y unidas por líneas de plomo.
  - prideOutline: los bordes brillan como neón y su color da la vuelta al
    arcoíris según la dirección del borde; el resto se oscurece.
*/
export const EFFECT_IDS = [
  "none",
  "prisma",
  "prideMap",
  "transPastel",
  "biNeon",
  "lesbian",
  "glitter",
  "stainedGlass",
  "prideOutline",
];

/*
  LABIOS (punto 110, solo fotos): un tono para los labios, con su
  barrita (`lipIntensity`, 0..100, empieza en 60). Dónde están los labios
  NO va en el look: lo detecta faceLandmarks.js y llega a renderLook como
  máscara (5.º argumento). Sin máscara no se pinta nada. Va primero (después
  de Belleza), como un maquillaje: el filtro y el efecto van encima.
  Natural: el tono se sombrea con la luz del propio labio (se ven las
  líneas y el volumen), los brillos se conservan y el borde se difumina.
  `hex` null = Arcoíris: las 6 franjas de una comisura a la otra.
*/
export const LIP_COLORS = [
  { id: "nude", hex: "#C98B86" },
  { id: "coral", hex: "#E86A5C" },
  { id: "red", hex: "#B3122E" },
  { id: "wine", hex: "#6E1A2E" },
  { id: "mauve", hex: "#A8667E" },
  { id: "transPink", hex: "#F5A9B8" },
  { id: "transBlue", hex: "#5BCEFA" },
  { id: "biMagenta", hex: "#D60270" },
  { id: "lesbianOrange", hex: "#EF7627" },
  { id: "rainbow", hex: null },
];
const LIP_COLOR_IDS = ["none", ...LIP_COLORS.map((c) => c.id)];
export const DEFAULT_LIP_INTENSITY = 60;

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const DEFAULT_LOOK = Object.freeze({
  filter: "original",
  intensity: 100,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  beauty: 0,
  effect: "none",
  effectIntensity: 100,
  lipColor: "none",
  lipIntensity: DEFAULT_LIP_INTENSITY,
});

/*
  Cada filtro, en las unidades del programa (al 100 % de intensidad):
  - brightness: curva de luz (-1..1; mueve los tonos medios, sin quemar
    los blancos ni ensuciar los negros).
  - contrast: -1..1.  saturation: -1 (gris) .. 1 (el doble).
  - warmth: -1 (azulado) .. 1 (anaranjado).
  - tint + tintAmount: un color que se mezcla encima.
  - fade: levanta los negros (efecto de foto vieja).
  - vignette: oscurece las esquinas.
*/
const FILTERS = {
  original: {},
  warm: { warmth: 0.45, saturation: 0.1, brightness: 0.05 },
  cool: { warmth: -0.45, saturation: 0.05, contrast: 0.05 },
  bw: { saturation: -1, contrast: 0.15 },
  vintage: {
    saturation: -0.3,
    contrast: -0.1,
    warmth: 0.3,
    fade: 0.08,
    tint: [1.0, 0.9, 0.7],
    tintAmount: 0.08,
    vignette: 0.35,
  },
  vivid: { saturation: 0.45, contrast: 0.15 },
  soft: { contrast: -0.2, saturation: -0.1, brightness: 0.1, fade: 0.05 },
  sunset: { warmth: 0.5, saturation: 0.15, tint: [1.0, 0.55, 0.3], tintAmount: 0.12, vignette: 0.2 },
  drama: { contrast: 0.35, saturation: -0.25, brightness: -0.08, vignette: 0.4 },
};

// Cuánto mueve cada barrita (de -100 a 100) en las unidades del programa.
const SLIDER_SCALE = { brightness: 0.5, contrast: 0.5, saturation: 1, warmth: 0.6 };

// Belleza: distancia entre muestras, como fracción del lado corto (6
// muestras por lado: radio ≈ 2 % del lado corto), y cuánta diferencia de
// color todavía cuenta como "parecido" (0..1 por canal), según la barrita.
const BEAUTY_SPACING = 0.0035;
const BEAUTY_RANGE_MIN = 0.06;
const BEAUTY_RANGE_MAX = 0.12;

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// Un look válido y completo a partir de cualquier cosa (incluso null).
export function normalizeLook(look) {
  const src = look && typeof look === "object" ? look : {};
  const out = {
    filter: FILTER_IDS.includes(src.filter) ? src.filter : "original",
    intensity: Math.round(clampNumber(src.intensity, 0, 100, 100)),
  };
  ADJUSTMENT_IDS.forEach((id) => {
    out[id] = Math.round(clampNumber(src[id], -100, 100, 0));
  });
  out.beauty = Math.round(clampNumber(src.beauty, 0, 100, 0));
  out.effect = EFFECT_IDS.includes(src.effect) ? src.effect : "none";
  out.effectIntensity = Math.round(clampNumber(src.effectIntensity, 0, 100, 100));
  out.lipColor = LIP_COLOR_IDS.includes(src.lipColor) ? src.lipColor : "none";
  out.lipIntensity = Math.round(clampNumber(src.lipIntensity, 0, 100, DEFAULT_LIP_INTENSITY));
  return out;
}

// true si el look no cambia nada: entonces no hace falta dibujar (en video,
// la compresión queda idéntica a la de antes).
export function isNeutralLook(look) {
  const l = normalizeLook(look);
  const noFilter = l.filter === "original" || l.intensity === 0;
  const noEffect = l.effect === "none" || l.effectIntensity === 0;
  const noLips = l.lipColor === "none" || l.lipIntensity === 0;
  return noFilter && noEffect && noLips && l.beauty === 0 && ADJUSTMENT_IDS.every((id) => l[id] === 0);
}

// El look pasado a los valores que recibe el programa: filtro escalado por
// la intensidad, más las barritas.
function lookUniforms(look) {
  const l = normalizeLook(look);
  const f = FILTERS[l.filter] || {};
  const k = l.intensity / 100;
  const tint = f.tint || [1, 1, 1];
  return {
    brightness: (f.brightness || 0) * k + (l.brightness / 100) * SLIDER_SCALE.brightness,
    contrast: (f.contrast || 0) * k + (l.contrast / 100) * SLIDER_SCALE.contrast,
    saturation: (f.saturation || 0) * k + (l.saturation / 100) * SLIDER_SCALE.saturation,
    warmth: (f.warmth || 0) * k + (l.warmth / 100) * SLIDER_SCALE.warmth,
    tint,
    tintAmount: (f.tintAmount || 0) * k,
    fade: (f.fade || 0) * k,
    vignette: (f.vignette || 0) * k,
    beauty: l.beauty / 100,
    effect: l.effectIntensity > 0 ? EFFECT_IDS.indexOf(l.effect) : 0,
    effectAmount: l.effectIntensity / 100,
    lipColor: l.lipColor === "none" ? null : LIP_COLORS.find((c) => c.id === l.lipColor),
    lipAmount: l.lipIntensity / 100,
  };
}

// ---------------------------------------------------------------------
// WebGL
// ---------------------------------------------------------------------

const VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const PRECISION = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const COLOR_SHADER = `${PRECISION}
varying vec2 vUv;
uniform sampler2D uImage;
uniform float uBrightness;
uniform float uContrast;
uniform float uSaturation;
uniform float uWarmth;
uniform vec3 uTint;
uniform float uTintAmount;
uniform float uFade;
uniform float uVignette;

void main() {
  vec3 c = texture2D(uImage, vUv).rgb;
  // Luz: curva (gamma), así los blancos y negros quedan en su lugar.
  c = pow(max(c, vec3(0.0)), vec3(exp(-uBrightness)));
  // Contraste alrededor del gris medio.
  c = (c - 0.5) * (1.0 + uContrast) + 0.5;
  // Saturación.
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, 1.0 + uSaturation);
  // Calidez: más rojo y menos azul (o al revés).
  c += vec3(0.1, 0.02, -0.1) * uWarmth;
  // Color encima y negros levantados.
  c = mix(c, uTint * max(luma, 0.15) * 1.4, uTintAmount);
  c = uFade + c * (1.0 - uFade);
  // Esquinas más oscuras.
  float d = length(vUv - 0.5) * 1.4142;
  c *= 1.0 - uVignette * smoothstep(0.45, 1.0, d);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

// Belleza: una pasada del bilateral en la dirección uStep (horizontal o
// vertical). uAmount mezcla el resultado con uOriginal (la 1.ª pasada usa
// 1.0; la 2.ª, la barrita).
const BILATERAL_SHADER = `${PRECISION}
varying vec2 vUv;
uniform sampler2D uImage;
uniform sampler2D uOriginal;
uniform vec2 uStep;
uniform float uRange;
uniform float uAmount;

void main() {
  vec3 center = texture2D(uImage, vUv).rgb;
  vec3 sum = center;
  float wsum = 1.0;
  float inv = 1.0 / (2.0 * uRange * uRange);
  for (int i = 1; i <= 6; i++) {
    float fi = float(i);
    // Peso por distancia (campana de 6 muestras).
    float ws = exp(-fi * fi / 18.0);
    vec3 a = texture2D(uImage, vUv + uStep * fi).rgb;
    vec3 b = texture2D(uImage, vUv - uStep * fi).rgb;
    vec3 da = a - center;
    vec3 db = b - center;
    // Peso por parecido de color: casi 0 del otro lado de un borde.
    float wa = ws * exp(-dot(da, da) * inv);
    float wb = ws * exp(-dot(db, db) * inv);
    sum += a * wa + b * wb;
    wsum += wa + wb;
  }
  vec3 smoothed = sum / wsum;
  vec3 original = texture2D(uOriginal, vUv).rgb;
  gl_FragColor = vec4(mix(original, smoothed, uAmount), 1.0);
}
`;

// Labios (punto 110): uMask es la máscara de faceLandmarks.js (rojo =
// dónde, verde = posición de comisura a comisura). Se difumina el borde
// con 5×5 muestras (paso uMaskStep); la posición se promedia solo donde
// hay labio, así el Arcoíris no se ensucia en el borde.
const LIPS_SHADER = `${PRECISION}
varying vec2 vUv;
uniform sampler2D uImage;
uniform sampler2D uMask;
uniform vec2 uMaskStep;
uniform vec3 uColor;
uniform float uRainbow;
uniform float uAmount;

vec3 flagColor(float i) {
  i = mod(i, 6.0);
  if (i < 0.5) return vec3(0.894, 0.012, 0.012);
  if (i < 1.5) return vec3(1.0, 0.549, 0.0);
  if (i < 2.5) return vec3(1.0, 0.929, 0.0);
  if (i < 3.5) return vec3(0.0, 0.502, 0.149);
  if (i < 4.5) return vec3(0.0, 0.302, 1.0);
  return vec3(0.459, 0.027, 0.529);
}

void main() {
  vec3 c = texture2D(uImage, vUv).rgb;
  float cov = 0.0;
  float pos = 0.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec4 m = texture2D(uMask, vUv + vec2(float(i), float(j)) * uMaskStep);
      cov += m.r;
      pos += m.r * m.g;
    }
  }
  pos = pos / max(cov, 0.0001);
  cov = cov / 25.0;
  if (cov < 0.002) {
    gl_FragColor = vec4(c, 1.0);
    return;
  }
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 col = uColor;
  if (uRainbow > 0.5) {
    // Las 6 franjas, con el paso de una a otra suavizado.
    float x = clamp(pos * 6.0, 0.0, 5.999);
    float k = floor(x);
    col = mix(flagColor(k), flagColor(min(k + 1.0, 5.0)), smoothstep(0.6, 1.0, x - k));
  }
  // El tono sombreado con la luz del labio (líneas y volumen), y los
  // brillos se conservan.
  vec3 painted = col * clamp(l * 1.9, 0.0, 1.25);
  painted = mix(painted, c, smoothstep(0.6, 0.95, l) * 0.55);
  gl_FragColor = vec4(mix(c, painted, cov * uAmount * 0.85), 1.0);
}
`;

// Efectos Pride (punto 109): una pasada encima del color. uImage es la foto
// ya con filtro y ajustes. uAspect = (ancho, alto) / lado corto: `p` mide
// en "lados cortos", así los dibujos tienen el mismo tamaño relativo en la
// miniatura, la vista previa y la foto final. uEdgeStep: paso en píxeles
// para detectar bordes (crece con la foto, para que se vea igual).
const EFFECT_SHADER = `${PRECISION}
varying vec2 vUv;
uniform sampler2D uImage;
uniform float uEffect;
uniform float uAmount;
uniform vec2 uAspect;
uniform vec2 uTexel;
uniform float uEdgeStep;

float lumaOf(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// Número "al azar" fijo para cada celda (sin sin(), que en teléfonos con
// poca precisión se repite).
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Las 6 franjas de la bandera del orgullo.
vec3 flagColor(float i) {
  i = mod(i, 6.0);
  if (i < 0.5) return vec3(0.894, 0.012, 0.012);
  if (i < 1.5) return vec3(1.0, 0.549, 0.0);
  if (i < 2.5) return vec3(1.0, 0.929, 0.0);
  if (i < 3.5) return vec3(0.0, 0.502, 0.149);
  if (i < 4.5) return vec3(0.0, 0.302, 1.0);
  return vec3(0.459, 0.027, 0.529);
}

// Franjas con el paso de una a otra suavizado (x de 0 a 6).
vec3 flagBands(float x) {
  x = clamp(x, 0.0, 5.999);
  float i = floor(x);
  float f = x - i;
  return mix(flagColor(i), flagColor(min(i + 1.0, 5.0)), smoothstep(0.75, 1.0, f));
}

// Degradados por luz (t de 0 = sombra a 1 = luz), paradas parejas.
vec3 grad4(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  t = clamp(t, 0.0, 1.0) * 3.0;
  if (t < 1.0) return mix(a, b, t);
  if (t < 2.0) return mix(b, c, t - 1.0);
  return mix(c, d, t - 2.0);
}
vec3 grad5(float t, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e) {
  t = clamp(t, 0.0, 1.0) * 4.0;
  if (t < 1.0) return mix(a, b, t);
  if (t < 2.0) return mix(b, c, t - 1.0);
  if (t < 3.0) return mix(c, d, t - 2.0);
  return mix(d, e, t - 3.0);
}
vec3 grad6(float t, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e, vec3 f) {
  t = clamp(t, 0.0, 1.0) * 5.0;
  if (t < 1.0) return mix(a, b, t);
  if (t < 2.0) return mix(b, c, t - 1.0);
  if (t < 3.0) return mix(c, d, t - 2.0);
  if (t < 4.0) return mix(d, e, t - 3.0);
  return mix(e, f, t - 4.0);
}

vec3 hsv(float h, float s, float v) {
  vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), k, s);
}

float lumaAt(vec2 uv) { return lumaOf(texture2D(uImage, uv).rgb); }

// Bordes (Sobel) con paso s, en coordenadas de textura; grad = dirección.
float sobel(vec2 uv, vec2 s, out vec2 grad) {
  float tl = lumaAt(uv + s * vec2(-1.0, 1.0));
  float tc = lumaAt(uv + s * vec2(0.0, 1.0));
  float tr = lumaAt(uv + s * vec2(1.0, 1.0));
  float ml = lumaAt(uv + s * vec2(-1.0, 0.0));
  float mr = lumaAt(uv + s * vec2(1.0, 0.0));
  float bl = lumaAt(uv + s * vec2(-1.0, -1.0));
  float bc = lumaAt(uv + s * vec2(0.0, -1.0));
  float br = lumaAt(uv + s * vec2(1.0, -1.0));
  float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
  float gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);
  grad = vec2(gx, gy);
  return length(grad);
}

// Destello de 4 puntas (más 4 chicas en diagonal); d en "radios".
float starShape(vec2 d) {
  float ax = abs(d.x);
  float ay = abs(d.y);
  float rays = max(0.0, 1.0 - ax) * exp(-ay * 26.0) + max(0.0, 1.0 - ay) * exp(-ax * 26.0);
  vec2 e = vec2(d.x + d.y, d.x - d.y) * 0.7071;
  float diag = max(0.0, 1.0 - abs(e.x) * 1.8) * exp(-abs(e.y) * 40.0)
             + max(0.0, 1.0 - abs(e.y) * 1.8) * exp(-abs(e.x) * 40.0);
  float core = exp(-dot(d, d) * 60.0);
  return rays * 0.9 + diag * 0.35 + core * 1.2;
}

void main() {
  vec3 c = texture2D(uImage, vUv).rgb;
  float l = lumaOf(c);
  vec2 p = vUv * uAspect; // origen abajo a la izquierda
  vec3 res = c;

  if (uEffect < 1.5) {
    // Prisma: el haz nace arriba a la izquierda y se abre al avanzar.
    vec2 q = vec2(p.x, uAspect.y - p.y);
    float along = dot(q, vec2(0.7071, 0.7071));
    float across = dot(q, vec2(0.7071, -0.7071));
    float width = 0.1 + 0.32 * along;
    float t = across / width * 0.5 + 0.5;
    float inside = smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.9, 1.0, t));
    float fall = exp(-along * 0.5);
    float hl = smoothstep(0.25, 0.85, l);
    float k = inside * (0.25 + 0.75 * hl) * fall;
    vec3 band = flagBands(t * 6.0);
    // Teñir (para que se vean las franjas también sobre lo muy claro) y
    // después un poco de luz encima.
    vec3 colored = mix(c, band * (0.55 + 0.6 * l), k * 0.7);
    res = 1.0 - (1.0 - colored) * (1.0 - band * k * 0.25);
    // Un poco de luz blanca donde nace el haz.
    res += vec3(1.0) * exp(-along * 5.0) * 0.12 * hl;
  } else if (uEffect < 2.5) {
    // Mapa Orgullo.
    float t = smoothstep(0.03, 0.97, l);
    vec3 m = grad6(t,
      vec3(0.30, 0.02, 0.36), vec3(0.0, 0.302, 1.0), vec3(0.0, 0.502, 0.149),
      vec3(1.0, 0.929, 0.0), vec3(1.0, 0.549, 0.0), vec3(0.894, 0.012, 0.012));
    res = mix(c, m, 0.9);
  } else if (uEffect < 3.5) {
    // Trans Pastel (negros un poco levantados, como un pastel).
    vec3 m = grad4(l,
      vec3(0.10, 0.22, 0.32), vec3(0.357, 0.808, 0.98),
      vec3(0.961, 0.663, 0.722), vec3(1.0));
    res = mix(c, 0.05 + m * 0.95, 0.9);
  } else if (uEffect < 4.5) {
    // Bi Neón, con un brillo magenta alrededor de las luces.
    vec3 m = grad5(smoothstep(0.02, 0.95, l),
      vec3(0.04, 0.01, 0.12), vec3(0.0, 0.22, 0.66), vec3(0.608, 0.31, 0.588),
      vec3(0.839, 0.008, 0.439), vec3(1.0, 0.80, 0.93));
    float glow = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7854;
      vec2 off = vec2(cos(a), sin(a)) * 0.018 / uAspect;
      glow += max(lumaAt(vUv + off) - 0.6, 0.0);
    }
    m += vec3(0.85, 0.15, 0.6) * glow * 0.35;
    res = mix(c, m, 0.9);
  } else if (uEffect < 5.5) {
    // Lésbico: rosa oscuro, rosa y naranja (con una leve inclinación
    // hacia el naranja arriba).
    float t = smoothstep(0.02, 0.97, l) + (vUv.y - 0.5) * 0.08;
    vec3 m = grad5(t,
      vec3(0.22, 0.0, 0.12), vec3(0.639, 0.008, 0.384), vec3(0.82, 0.384, 0.643),
      vec3(1.0, 0.604, 0.337), vec3(1.0, 0.93, 0.86));
    res = mix(c, m, 0.9);
  } else if (uEffect < 6.5) {
    // Purpurina: una posible estrella por celda, solo donde la foto
    // brilla; se miran las celdas vecinas porque las puntas salen afuera.
    float cells = 22.0;
    vec2 g = p * cells;
    vec2 id = floor(g);
    vec2 f = g - id;
    vec3 add = vec3(0.0);
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        vec2 cid = id + o;
        vec2 jitter = vec2(hash(cid), hash(cid + 17.31)) * 0.7 + 0.15;
        float b = lumaAt((cid + jitter) / cells / uAspect);
        float prob = smoothstep(0.55, 0.95, b);
        if (hash(cid + 41.7) < prob * 0.6) {
          float size = 0.55 + 0.45 * hash(cid + 5.13);
          float s = starShape((f - o - jitter) / size);
          vec3 col = mix(flagColor(floor(hash(cid + 9.77) * 6.0)), vec3(1.0), 0.3);
          add += col * s;
        }
      }
    }
    res = 1.0 - (1.0 - c) * (1.0 - clamp(add, 0.0, 1.0));
  } else if (uEffect < 7.5) {
    // Vitral: celdas de Voronoi (la más cercana y la segunda, para el plomo).
    float cells = 9.0;
    vec2 g = p * cells;
    vec2 id = floor(g);
    vec2 f = g - id;
    float f1 = 8.0;
    float f2 = 8.0;
    vec2 best = id;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        vec2 cid = id + o;
        vec2 pt = o + vec2(hash(cid + 3.1), hash(cid + 27.9)) * 0.85 + 0.075;
        float d = length(pt - f);
        if (d < f1) { f2 = f1; f1 = d; best = cid; }
        else if (d < f2) { f2 = d; }
      }
    }
    vec3 glass = flagColor(floor(hash(best + 11.3) * 6.0));
    // La foto se sigue viendo a través del vidrio.
    vec3 tinted = mix(c, glass * (0.25 + 1.1 * l), 0.55);
    tinted *= 1.0 + 0.2 * (1.0 - smoothstep(0.0, 0.55, f1));
    float lead = 1.0 - smoothstep(0.035, 0.07, f2 - f1);
    res = mix(tinted, vec3(0.05, 0.04, 0.06), lead);
  } else {
    // Contorno Orgullo: borde fino y un halo más ancho.
    vec2 g1;
    vec2 g2;
    float m1 = sobel(vUv, uTexel * uEdgeStep, g1);
    float m2 = sobel(vUv, uTexel * uEdgeStep * 3.0, g2);
    vec3 col1 = hsv(atan(g1.y, g1.x) / 6.2831853 + 0.5, 0.85, 1.0);
    vec3 col2 = hsv(atan(g2.y, g2.x) / 6.2831853 + 0.5, 0.85, 1.0);
    float e1 = smoothstep(0.1, 0.45, m1);
    float e2 = smoothstep(0.1, 0.6, m2) * 0.45;
    res = c * 0.35 + col1 * e1 * 1.3 + col2 * e2;
  }

  gl_FragColor = vec4(clamp(mix(c, res, uAmount), 0.0, 1.0), 1.0);
}
`;

let renderer = null; // ver createRenderer
let unsupported = false; // WebGL no existe o el programa no compila

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    // eslint-disable-next-line no-console
    console.warn("photoFilters:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

// Un programa (vértices de siempre + `fragment`), con aPos en el lugar 0
// para que los dos programas compartan el mismo rectángulo.
function makeProgram(gl, fragment, uniformNames) {
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragment);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, "aPos");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const uniforms = {};
  uniformNames.forEach((name) => {
    uniforms[name] = gl.getUniformLocation(program, name);
  });
  return { program, uniforms };
}

// Medidas cualquiera (no potencia de 2): sin mipmaps y sin repetir.
function makeTexture(gl) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

// Una textura intermedia donde se puede dibujar (para las pasadas de
// Belleza). Se agranda o achica con la imagen (ver sizeTarget).
function makeTarget(gl) {
  const texture = makeTexture(gl);
  const framebuffer = gl.createFramebuffer();
  return { texture, framebuffer, w: 0, h: 0 };
}

function sizeTarget(gl, target, w, h) {
  if (target.w === w && target.h === h) return true;
  gl.bindTexture(gl.TEXTURE_2D, target.texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  target.w = ok ? w : 0;
  target.h = ok ? h : 0;
  return ok;
}

function createRenderer() {
  const canvas = document.createElement("canvas");
  const gl =
    canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      // Para poder copiar el canvas (drawImage, toBlob) después de dibujar.
      preserveDrawingBuffer: true,
    }) || null;
  if (!gl) return null;

  const color = makeProgram(gl, COLOR_SHADER, [
    "uImage",
    "uBrightness",
    "uContrast",
    "uSaturation",
    "uWarmth",
    "uTint",
    "uTintAmount",
    "uFade",
    "uVignette",
  ]);
  if (!color) return null;
  // Si Belleza no compila en algún teléfono, los filtros siguen andando
  // (Belleza simplemente no se aplica).
  const bilateral = makeProgram(gl, BILATERAL_SHADER, [
    "uImage",
    "uOriginal",
    "uStep",
    "uRange",
    "uAmount",
  ]);
  // Efectos Pride (punto 109): igual que Belleza, si no compila en algún
  // teléfono los filtros siguen andando y la pestaña Pride no aparece.
  const effect = makeProgram(gl, EFFECT_SHADER, [
    "uImage",
    "uEffect",
    "uAmount",
    "uAspect",
    "uTexel",
    "uEdgeStep",
  ]);
  // Labios (punto 110): si no compila, el botón Labios no aparece.
  const lips = makeProgram(gl, LIPS_SHADER, [
    "uImage",
    "uMask",
    "uMaskStep",
    "uColor",
    "uRainbow",
    "uAmount",
  ]);

  // Un rectángulo que cubre todo el canvas (dos triángulos).
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const source = makeTexture(gl);
  // La imagen viene de arriba hacia abajo; WebGL la lee de abajo hacia
  // arriba. Solo afecta lo que se sube (la foto o el cuadro), no las
  // texturas intermedias.
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

  const r = {
    canvas,
    gl,
    color,
    bilateral,
    source,
    passA: bilateral ? makeTarget(gl) : null,
    passB: bilateral ? makeTarget(gl) : null,
    effect,
    // El color se dibuja acá cuando después va un efecto encima.
    effectInput: effect ? makeTarget(gl) : null,
    lips,
    lipMask: lips ? makeTexture(gl) : null,
    lipsOut: lips ? makeTarget(gl) : null,
    lost: false,
  };
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    r.lost = true;
  });
  return r;
}

function getRenderer() {
  if (unsupported || typeof document === "undefined") return null;
  if (renderer && !renderer.lost && !renderer.gl.isContextLost()) return renderer;
  renderer = null;
  try {
    renderer = createRenderer();
  } catch (e) {
    renderer = null;
  }
  if (!renderer) unsupported = true;
  return renderer;
}

// ¿Se pueden mostrar los filtros en este teléfono?
export function isLookSupported() {
  return !!getRenderer();
}

// ¿Se pueden mostrar los efectos Pride (punto 109) en este teléfono?
export function isEffectSupported() {
  const r = getRenderer();
  return !!(r && r.effect && r.effectInput);
}

// ¿Se puede pintar los labios (punto 110) en este teléfono? (Además hace
// falta que cargue el detector: eso lo dice faceLandmarks.js al usarlo.)
export function isLipsSupported() {
  const r = getRenderer();
  return !!(r && r.lips && r.lipMask && r.lipsOut);
}

// Labios: pinta `inputTexture` con la máscara en lipsOut y devuelve esa
// textura, o null si no se pudo (entonces se sigue sin labios).
function renderLips(r, inputTexture, v, mask, w, h) {
  const { gl, lips, lipsOut, lipMask } = r;
  if (!lips || !sizeTarget(gl, lipsOut, w, h)) return null;
  const color = v.lipColor.hex ? hexToRgb(v.lipColor.hex) : [1, 1, 1];
  const u = lips.uniforms;
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, lipMask);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask.canvas);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, inputTexture);
  gl.bindFramebuffer(gl.FRAMEBUFFER, lipsOut.framebuffer);
  gl.useProgram(lips.program);
  gl.viewport(0, 0, w, h);
  gl.uniform1i(u.uImage, 0);
  gl.uniform1i(u.uMask, 1);
  gl.uniform2f(u.uMaskStep, mask.blurPx / mask.canvas.width, mask.blurPx / mask.canvas.height);
  gl.uniform3f(u.uColor, color[0], color[1], color[2]);
  gl.uniform1f(u.uRainbow, v.lipColor.hex ? 0 : 1);
  gl.uniform1f(u.uAmount, v.lipAmount);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return lipsOut.texture;
}

function sourceSize(source) {
  const w = source.displayWidth || source.videoWidth || source.naturalWidth || source.width || 0;
  const h = source.displayHeight || source.videoHeight || source.naturalHeight || source.height || 0;
  return { w, h };
}

// Belleza en dos pasadas: devuelve la textura con el resultado, o null si
// no se pudo (entonces se sigue sin Belleza).
function renderBeauty(r, amount, w, h) {
  const { gl, bilateral, passA, passB } = r;
  if (!bilateral || !sizeTarget(gl, passA, w, h) || !sizeTarget(gl, passB, w, h)) return null;
  const spacing = Math.max(1, Math.min(w, h) * BEAUTY_SPACING);
  const u = bilateral.uniforms;
  gl.useProgram(bilateral.program);
  gl.uniform1i(u.uImage, 0);
  gl.uniform1i(u.uOriginal, 1);
  gl.uniform1f(u.uRange, BEAUTY_RANGE_MIN + (BEAUTY_RANGE_MAX - BEAUTY_RANGE_MIN) * amount);
  gl.viewport(0, 0, w, h);
  // El original queda en la unidad 1 para las dos pasadas.
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, r.source);
  gl.activeTexture(gl.TEXTURE0);

  // 1.ª pasada: horizontal, sin mezclar.
  gl.bindFramebuffer(gl.FRAMEBUFFER, passA.framebuffer);
  gl.bindTexture(gl.TEXTURE_2D, r.source);
  gl.uniform2f(u.uStep, spacing / w, 0);
  gl.uniform1f(u.uAmount, 1);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  // 2.ª pasada: vertical, mezclada con el original según la barrita.
  gl.bindFramebuffer(gl.FRAMEBUFFER, passB.framebuffer);
  gl.bindTexture(gl.TEXTURE_2D, passA.texture);
  gl.uniform2f(u.uStep, 0, spacing / h);
  gl.uniform1f(u.uAmount, amount);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return passB.texture;
}

/*
  Dibuja `source` con el look en el canvas WebGL COMPARTIDO, a width x
  height (por defecto, el tamaño de la fuente), y lo devuelve.
  `lipMask` (opcional, punto 110): { canvas, blurPx } de buildLipMask
  (faceLandmarks.js), hecha sobre el MISMO recorte que `source` (puede
  tener otro tamaño: se estira). El mismo
  canvas se reutiliza en la próxima llamada: quien lo necesite guardar lo
  copia antes (applyLook ya lo hace). null si no se pudo.
*/
export function renderLook(source, look, width, height, lipMask) {
  const r = getRenderer();
  if (!r || !source) return null;
  const size = sourceSize(source);
  const w = Math.max(1, Math.round(width || size.w));
  const h = Math.max(1, Math.round(height || size.h));
  if (!size.w || !size.h) return null;
  const { gl } = r;
  try {
    if (r.canvas.width !== w) r.canvas.width = w;
    if (r.canvas.height !== h) r.canvas.height = h;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, r.source);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const v = lookUniforms(look);

    // Belleza primero (sobre los colores originales); sin ella, el color
    // se aplica directo sobre la imagen.
    const afterBeauty = (v.beauty > 0 && renderBeauty(r, v.beauty, w, h)) || r.source;
    // Labios (punto 110): solo con tono elegido Y máscara de la foto.
    const input =
      (v.lipColor && v.lipAmount > 0 && lipMask && lipMask.canvas && renderLips(r, afterBeauty, v, lipMask, w, h)) ||
      afterBeauty;

    // Con un efecto (punto 109), el color va a una textura intermedia y el
    // efecto lo dibuja en el canvas. Si no se puede, sale sin efecto.
    const withEffect = v.effect > 0 && r.effect && r.effectInput && sizeTarget(gl, r.effectInput, w, h);

    const u = r.color.uniforms;
    gl.useProgram(r.color.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, withEffect ? r.effectInput.framebuffer : null);
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, input);
    gl.uniform1i(u.uImage, 0);
    gl.uniform1f(u.uBrightness, v.brightness);
    gl.uniform1f(u.uContrast, v.contrast);
    gl.uniform1f(u.uSaturation, v.saturation);
    gl.uniform1f(u.uWarmth, v.warmth);
    gl.uniform3f(u.uTint, v.tint[0], v.tint[1], v.tint[2]);
    gl.uniform1f(u.uTintAmount, v.tintAmount);
    gl.uniform1f(u.uFade, v.fade);
    gl.uniform1f(u.uVignette, v.vignette);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (withEffect) {
      const e = r.effect.uniforms;
      const side = Math.min(w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(r.effect.program);
      gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, r.effectInput.texture);
      gl.uniform1i(e.uImage, 0);
      gl.uniform1f(e.uEffect, v.effect);
      gl.uniform1f(e.uAmount, v.effectAmount);
      gl.uniform2f(e.uAspect, w / side, h / side);
      gl.uniform2f(e.uTexel, 1 / w, 1 / h);
      gl.uniform1f(e.uEdgeStep, Math.max(1, side / 600));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) return null;
    return r.canvas;
  } catch (e) {
    // Por ejemplo, una fuente que el navegador no deja leer como textura.
    return null;
  }
}

/*
  Como renderLook, pero devuelve un canvas 2D NUEVO (propio de quien lo
  pide), o null si no se pudo. Con un look neutro igual dibuja (copia).
*/
export function applyLook(source, look, width, height, lipMask) {
  const glCanvas = renderLook(source, look, width, height, lipMask);
  if (!glCanvas) return null;
  const out = document.createElement("canvas");
  out.width = glCanvas.width;
  out.height = glCanvas.height;
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(glCanvas, 0, 0);
  return out;
}
