/*
  photoRatios.js (punto 150)
  --------------------------
  La proporción de las fotos del Muro, para reservar su lugar exacto antes
  de que carguen y que nada salte. Sale de dos lados:
  - Fotos nuevas (fase 3): sus medidas van al final del nombre del archivo
    ("img_0_{hora}_819x1024.jpg", MultiImageUploader.jsx con sizeInName).
  - Fotos ya vistas en este teléfono: se recuerda la medida real, y esa
    manda sobre la del nombre. Es lo único que hay para las viejas.
  Lo recordado solo guarda un número por foto (con la dirección resumida, no la foto ni
  la dirección), de las últimas MAX_ITEMS. Se borra al cerrar sesión, junto
  con las fotos del Muro (clearWallImages en wallImages.js).
*/

const STORAGE_KEY = "pt-photo-ratios";
const MAX_ITEMS = 600;
const SAVE_DELAY_MS = 1000;

let ratios = null; // Map(resumen de la dirección -> ancho / alto)
let saveTimer = null;

// Resumen corto (53 bits) de la dirección de la foto.
function hash(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

function load() {
  if (ratios) return ratios;
  try {
    ratios = new Map(JSON.parse(window.localStorage.getItem(STORAGE_KEY)) || []);
  } catch {
    ratios = new Map(); // sin permiso o dañado: se empieza de cero
  }
  return ratios;
}

function save() {
  saveTimer = null;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...ratios]));
  } catch {
    // Sin espacio o sin permiso: queda solo en memoria.
  }
}

// Una proporción normal (ancho / alto): ni rota ni disparatada.
export const isNormalRatio = (ratio) => ratio >= 0.1 && ratio <= 10;

// Lo que se agrega al nombre de una foto nueva, o "" si no hay medidas
// normales.
export function sizeSuffix(size) {
  return size && isNormalRatio(size.width / size.height) ? `_${size.width}x${size.height}` : "";
}

// La proporción que dice el nombre del archivo, o null (fotos viejas,
// medidas raras).
function ratioInName(url) {
  const match = /_(\d{1,5})x(\d{1,5})\.jpg(?:\?|$)/.exec(url);
  const ratio = match ? match[1] / match[2] : 0;
  return isNormalRatio(ratio) ? ratio : null;
}

// Ancho / alto de una foto, o null si todavía no se sabe.
export function getPhotoRatio(url) {
  const ratio = load().get(hash(url));
  return ratio > 0 ? ratio : ratioInName(url);
}

export function rememberPhotoRatio(url, ratio) {
  const map = load();
  const key = hash(url);
  const rounded = Math.round(ratio * 10000) / 10000;
  if (!(rounded > 0) || map.get(key) === rounded) return;
  map.delete(key);
  map.set(key, rounded);
  while (map.size > MAX_ITEMS) map.delete(map.keys().next().value);
  if (!saveTimer) saveTimer = setTimeout(save, SAVE_DELAY_MS);
}

// Una foto o un video más alto que 5:7 no se ve entero en el Muro
// (.pt-post-media[data-tall] en index.css). El margen evita recortar unos
// pocos píxeles de una que ya es casi 5:7.
export const isTall = (ratio) => ratio < 5 / 7 - 0.005;

// Qué parte de lo escondido va arriba (0 a 1); el resto, abajo: así no se
// cortan cabezas. Un quinto, y nunca más del 5 % de la imagen, ni siquiera
// con el marco más bajo posible (3:4). Se usa como object-position.
export function cropShare(ratio) {
  const mostHidden = 1 - (4 / 3) * ratio;
  return mostHidden > 0.25 ? 0.05 / mostHidden : 0.2;
}

export function clearPhotoRatios() {
  clearTimeout(saveTimer);
  saveTimer = null;
  ratios = new Map();
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Sin permiso: no había nada guardado.
  }
}
