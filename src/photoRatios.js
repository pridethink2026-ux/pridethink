/*
  photoRatios.js (punto 150)
  --------------------------
  Los posts no guardan las medidas de sus fotos (fase 3, pendiente), así que
  la proporción de una foto se conoce recién al cargarla. Aquí se recuerda,
  en este teléfono, la de las fotos que ya se vieron: la próxima vez el Muro
  reserva el lugar exacto desde el principio y no salta.
  Solo guarda un número por foto (con la dirección resumida, no la foto ni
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

// Ancho / alto de una foto ya vista, o null.
export function getPhotoRatio(url) {
  const ratio = load().get(hash(url));
  return ratio > 0 ? ratio : null;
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
