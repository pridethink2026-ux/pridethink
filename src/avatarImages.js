import { useCallback, useSyncExternalStore } from "react";

/*
  avatarImages.js (punto 116, paso 6, 2026-12-13)
  -----------------------------------------------
  Fotos de perfil guardadas EN EL TELÉFONO (IndexedDB), como Instagram: al
  abrir la app, cada avatar ya visto sale de acá, entero y sin internet.
  Reemplaza a avatarMemory.js (que solo recordaba la dirección y dependía
  de la caché del navegador, que el iPhone no conservaba).

  - Base "pt-avatar-images", almacén "images": clave "{tu uid}|{uid}" →
    { account, uid, url, blob, savedAt }. Una lista por cuenta, hasta
    AVATAR_IMAGES_MAX personas (se borran las guardadas hace más tiempo).
  - Se guarda achicada a SAVED_SIDE px en JPEG (el avatar más grande mide
    72 px; con pantallas 2x alcanza), unos 5-10 KB cada una.
  - preloadAvatarImages(cuenta): Root.jsx la llama apenas sabe quién
    entró; lee todo y deja cada imagen lista en memoria (URL de objeto).
    Root espera hasta PRELOAD_WAIT_MS a que termine antes de mostrar la app.
  - Avatar.jsx: useStoredAvatar(cuenta, uid) da { url, src } (url: la
    dirección de Storage de la foto guardada; src: la imagen local). Al
    cargar de internet una foto que no está guardada, la guarda
    (saveAvatarImage), en segundo plano y de a una.
  - AllUsersContext.jsx: syncAvatarImages olvida las que ya no son la foto
    de esa persona (la cambió o la quitó).
  - Al cerrar sesión, clearAvatarImages borra la base entera (AuthProfile).
  Para copiar la foto se usa fetch(): las direcciones de descarga de
  Firebase ya responden Access-Control-Allow-Origin: * (comprobado el
  2026-12-13), así que no hace falta configurar CORS en el bucket. Solo
  fotos de perfil: nunca fotos del chat. Si IndexedDB no está o falla,
  todo sigue como antes (de internet).
*/

const DB_NAME = "pt-avatar-images";
const STORE = "images";
const AVATAR_IMAGES_MAX = 300;
const SAVED_SIDE = 160;
export const PRELOAD_WAIT_MS = 400;
// avatarMemory.js (paso 5) guardaba direcciones en localStorage con esta
// clave: se limpian al pasar a este archivo.
const OLD_MEMORY_PREFIX = "pt-avatars-";

let dbPromise = null;
let account = null;
// uid → { url, src, savedAt }; el mismo objeto mientras no cambie (para
// useSyncExternalStore).
let entries = new Map();
const listeners = new Map(); // uid → Set de funciones
let preloadPromise = null;
const saving = new Set(); // uids que se están guardando
let saveQueue = Promise.resolve();

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("sin IndexedDB"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function run(mode, work) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const result = work(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(result && "result" in result ? result.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

const keyOf = (acc, uid) => `${acc}|${uid}`;
const rangeOf = (acc) => IDBKeyRange.bound(`${acc}|`, `${acc}|￿`);

function notify(uid) {
  const set = listeners.get(uid);
  if (set) set.forEach((fn) => fn());
}

function setEntry(uid, entry) {
  if (entry) entries.set(uid, entry);
  else entries.delete(uid);
  notify(uid);
}

function clearOldMemory() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(OLD_MEMORY_PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Sin localStorage: no había nada.
  }
}

// Lee las fotos guardadas de esta cuenta y las deja listas en memoria. La
// promesa nunca falla (sin IndexedDB, simplemente no hay ninguna).
export function preloadAvatarImages(acc) {
  if (!acc) return Promise.resolve();
  if (account === acc && preloadPromise) return preloadPromise;
  account = acc;
  entries = new Map();
  clearOldMemory();
  preloadPromise = run("readonly", (store) => store.getAll(rangeOf(acc)))
    .then((rows) => {
      if (account !== acc) return;
      (rows || []).forEach((row) => {
        if (!row || !row.blob || !row.url) return;
        setEntry(row.uid, { url: row.url, src: URL.createObjectURL(row.blob), savedAt: row.savedAt || 0 });
      });
    })
    .catch((err) => console.warn("avatares: no se pudieron leer los guardados", err && err.name));
  return preloadPromise;
}

// La foto guardada de "uid" ({ url, src }) o null, en vivo.
export function useStoredAvatar(acc, uid) {
  const subscribe = useCallback(
    (fn) => {
      if (!uid) return () => {};
      let set = listeners.get(uid);
      if (!set) listeners.set(uid, (set = new Set()));
      set.add(fn);
      return () => {
        set.delete(fn);
        if (set.size === 0) listeners.delete(uid);
      };
    },
    [uid]
  );
  const get = () => (acc && uid && acc === account ? entries.get(uid) || null : null);
  return useSyncExternalStore(subscribe, get, get);
}

// Achica la foto a SAVED_SIDE px (JPEG). Si el navegador no puede, se
// guarda tal cual.
async function shrink(blob) {
  try {
    if (typeof createImageBitmap !== "function") return blob;
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, SAVED_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
    if (bitmap.close) bitmap.close();
    const small = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return small || blob;
  } catch {
    return blob;
  }
}

// Guarda en el teléfono la foto "url" de "uid" (en segundo plano, de a una).
// La imagen en pantalla no cambia: la guardada se usa desde la próxima vez.
export function saveAvatarImage(acc, uid, url) {
  if (!acc || !uid || !url || acc !== account) return;
  const known = entries.get(uid);
  if ((known && known.url === url) || saving.has(uid)) return;
  saving.add(uid);
  saveQueue = saveQueue
    .then(async () => {
      const res = await fetch(url, { mode: "cors", credentials: "omit" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await shrink(await res.blob());
      if (account !== acc) return;
      const savedAt = Date.now();
      await run("readwrite", (store) => store.put({ account: acc, uid, url, blob, savedAt }, keyOf(acc, uid)));
      if (account !== acc) return;
      // No se revoca la URL de objeto anterior: puede seguir en pantalla.
      setEntry(uid, { url, src: URL.createObjectURL(blob), savedAt });
      await trim(acc);
    })
    .catch((err) => console.warn("avatares: no se pudo guardar", err && (err.name || err.message)))
    .finally(() => saving.delete(uid));
}

// Deja como mucho AVATAR_IMAGES_MAX: borra las guardadas hace más tiempo.
async function trim(acc) {
  if (entries.size <= AVATAR_IMAGES_MAX) return;
  const oldest = [...entries.entries()]
    .sort((a, b) => a[1].savedAt - b[1].savedAt)
    .slice(0, entries.size - AVATAR_IMAGES_MAX)
    .map(([uid]) => uid);
  await run("readwrite", (store) => oldest.forEach((uid) => store.delete(keyOf(acc, uid))));
  oldest.forEach((uid) => setEntry(uid, null));
}

// Con los perfiles ya cargados: olvida las fotos guardadas que ya no son
// la de esa persona (la cambió o la quitó). La nueva se guarda sola cuando
// Avatar.jsx la carga.
export function syncAvatarImages(acc, users) {
  if (!acc || acc !== account) return;
  const stale = users.filter((user) => {
    const known = entries.get(user.uid);
    return known && known.url !== user.photoURL;
  });
  if (stale.length === 0) return;
  stale.forEach((user) => setEntry(user.uid, null));
  run("readwrite", (store) => stale.forEach((user) => store.delete(keyOf(acc, user.uid)))).catch(() => {});
}

// Al cerrar sesión: borra todas las fotos guardadas en este teléfono (de
// todas las cuentas). Con tope de tiempo, para no trabar la salida.
export async function clearAvatarImages() {
  account = null;
  entries = new Map();
  preloadPromise = null;
  clearOldMemory();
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
