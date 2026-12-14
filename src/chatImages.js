import { fetchImageCopy, shrinkImage } from "./imageCopy";

/*
  chatImages.js (punto 116, 2026-12-13)
  -------------------------------------
  Fotos de los mensajes del chat guardadas EN EL TELÉFONO (IndexedDB), para
  que al volver a abrir una conversación salgan al instante, sin internet.
  Mismo esquema que avatarImages.js (fotos de perfil), con reglas de
  privacidad propias (pedido de Rorby):
  - Solo las de la cuenta con la sesión iniciada: clave
    "{tu uid}|{chatId}|{messageId}". Solo fotos: los audios del chat no.
  - Se borran TODAS al cerrar sesión (clearChatImages, AuthProfile.jsx).
  - Se borran solas las que llevan MAX_UNSEEN_MS (30 días) sin verse: cada
    vez que se ve una se anota la fecha (como mucho una vez al día).
  - Límite de espacio: MAX_BYTES (40 MB); al pasarlo se borran las vistas
    hace más tiempo.
  - Al eliminar una conversación de tu lista (deleteChatForMe en
    chatMessages.js) se borran sus fotos del teléfono.
  Se guardan achicadas a SAVED_SIDE px (el globo del chat mide 240 px):
  unos 60-90 KB. Ver la foto en grande sigue bajando la original.

  Dos almacenes: "meta" (clave → { key, url, size, seenAt }), que se lee entero
  al abrir la app (preloadChatImages, Root.jsx) para saber al instante qué
  foto está guardada, y "blobs" (clave → imagen), que se lee de a una al
  mostrarla (loadChatImage). La caché del navegador de las fotos del chat
  sigue como antes (sin un año, ver firebaseStorage.js).
*/

const DB_NAME = "pt-chat-images";
const META = "meta";
const BLOBS = "blobs";
const MAX_UNSEEN_MS = 30 * 24 * 60 * 60 * 1000;
const SEEN_REFRESH_MS = 24 * 60 * 60 * 1000;
const MAX_BYTES = 40 * 1024 * 1024;
const SAVED_SIDE = 720;
// Imágenes ya abiertas en esta sesión (URLs de objeto), para no volver a
// leerlas al pasar de una conversación a otra.
const OPEN_MAX = 150;

let dbPromise = null;
let account = null;
let index = new Map(); // clave → { key, url, size, seenAt }
let preloadPromise = null;
const open = new Map(); // clave → URL de objeto
const saving = new Set();
let queue = Promise.resolve();

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("sin IndexedDB"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META);
      req.result.createObjectStore(BLOBS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

// work(meta, blobs) dentro de una transacción; devuelve el .result de lo
// que work devuelva (un pedido) al terminar.
function run(mode, work) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction([META, BLOBS], mode);
        const req = work(tx.objectStore(META), tx.objectStore(BLOBS));
        tx.oncomplete = () => resolve(req && "result" in req ? req.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

const keyOf = (acc, chatId, messageId) => `${acc}|${chatId}|${messageId}`;
const range = (prefix) => IDBKeyRange.bound(prefix, `${prefix}￿`);

function forgetKeys(keys) {
  keys.forEach((key) => {
    index.delete(key);
    const src = open.get(key);
    if (src) {
      URL.revokeObjectURL(src);
      open.delete(key);
    }
  });
}

function deleteKeys(keys) {
  if (keys.length === 0) return Promise.resolve();
  forgetKeys(keys);
  return run("readwrite", (meta, blobs) =>
    keys.forEach((key) => {
      meta.delete(key);
      blobs.delete(key);
    })
  ).catch(() => {});
}

// Si se pasa del límite de espacio, borra las vistas hace más tiempo.
function enforceLimit() {
  let total = 0;
  index.forEach((m) => (total += m.size || 0));
  if (total <= MAX_BYTES) return Promise.resolve();
  const oldest = [...index.entries()].sort((a, b) => a[1].seenAt - b[1].seenAt);
  const remove = [];
  for (const [key, m] of oldest) {
    if (total <= MAX_BYTES) break;
    total -= m.size || 0;
    remove.push(key);
  }
  return deleteKeys(remove);
}

// Al abrir la app (Root.jsx): lee qué fotos hay guardadas de esta cuenta y
// borra las vencidas. Nunca falla.
export function preloadChatImages(acc) {
  if (!acc) return Promise.resolve();
  if (account === acc && preloadPromise) return preloadPromise;
  account = acc;
  index = new Map();
  preloadPromise = run("readonly", (meta) => meta.getAll(range(`${acc}|`)))
    .then((values) => {
      if (account !== acc) return null;
      const now = Date.now();
      const expired = [];
      (values || []).forEach((m) => {
        if (!m || !m.key) return;
        if (now - (m.seenAt || 0) > MAX_UNSEEN_MS) expired.push(m.key);
        else index.set(m.key, m);
      });
      return deleteKeys(expired).then(enforceLimit);
    })
    .catch((err) => console.warn("fotos del chat: no se pudieron leer las guardadas", err && err.name));
  return preloadPromise;
}

// ¿Está guardada esta foto (y es la misma dirección)? Al instante.
export function hasChatImage(acc, chatId, messageId, url) {
  if (!acc || acc !== account) return false;
  const m = index.get(keyOf(acc, chatId, messageId));
  return !!m && m.url === url;
}

// La imagen guardada (URL de objeto) o null si no se pudo leer.
export async function loadChatImage(acc, chatId, messageId) {
  const key = keyOf(acc, chatId, messageId);
  if (open.has(key)) {
    touch(key);
    return open.get(key);
  }
  try {
    const blob = await run("readonly", (meta, blobs) => blobs.get(key));
    if (!blob || account !== acc) return null;
    const src = URL.createObjectURL(blob);
    open.set(key, src);
    if (open.size > OPEN_MAX) {
      // No se revoca: puede seguir en pantalla; solo deja de reusarse.
      open.delete(open.keys().next().value);
    }
    touch(key);
    return src;
  } catch {
    return null;
  }
}

// Anota que se vio hoy (para el vencimiento de 30 días).
function touch(key) {
  const m = index.get(key);
  if (!m || Date.now() - m.seenAt < SEEN_REFRESH_MS) return;
  m.seenAt = Date.now();
  run("readwrite", (meta) => meta.put(m, key)).catch(() => {});
}

// Guarda en el teléfono la foto de un mensaje que se acaba de ver (en
// segundo plano, de a una). La que está en pantalla no cambia.
export function saveChatImage(acc, chatId, messageId, url) {
  if (!acc || acc !== account || !chatId || !messageId || !url) return;
  const key = keyOf(acc, chatId, messageId);
  const known = index.get(key);
  if ((known && known.url === url) || saving.has(key)) return;
  saving.add(key);
  queue = queue
    .then(async () => {
      const blob = await shrinkImage(await fetchImageCopy(url), SAVED_SIDE, 0.82);
      if (account !== acc) return;
      const m = { key, url, size: blob.size, seenAt: Date.now() };
      await run("readwrite", (meta, blobs) => {
        meta.put(m, key);
        blobs.put(blob, key);
      });
      if (account !== acc) return;
      index.set(key, m);
      await enforceLimit();
    })
    .catch((err) => console.warn("fotos del chat: no se pudo guardar", err && (err.name || err.message)))
    .finally(() => saving.delete(key));
}

// Al eliminar una conversación de tu lista: borra sus fotos del teléfono.
export function deleteChatImages(acc, chatId) {
  if (!acc || !chatId) return Promise.resolve();
  const prefix = `${acc}|${chatId}|`;
  forgetKeys([...index.keys()].filter((key) => key.startsWith(prefix)));
  return run("readwrite", (meta, blobs) => {
    meta.delete(range(prefix));
    blobs.delete(range(prefix));
  }).catch(() => {});
}

// Al cerrar sesión: borra todas las fotos del chat guardadas en este
// teléfono (de todas las cuentas). Con tope de tiempo.
export async function clearChatImages() {
  account = null;
  index = new Map();
  preloadPromise = null;
  open.forEach((src) => URL.revokeObjectURL(src));
  open.clear();
  const pending = dbPromise;
  dbPromise = null;
  try {
    const db = pending ? await pending.catch(() => null) : null;
    if (db) db.close();
  } catch {
    // ya estaba cerrada
  }
  if (typeof indexedDB === "undefined") return;
  await Promise.race([
    new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    }),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
}
