/*
  avatarMemory.js (punto 116, 2026-12-13)
  ---------------------------------------
  Recuerda en el teléfono qué foto de perfil tiene cada persona
  ({ uid: photoURL }), para que al abrir la app cada avatar la muestre al
  instante, antes de que lleguen los perfiles (AllUsersContext), y sin
  iniciales ni fundido si esa foto ya cargó antes en este teléfono (la
  imagen la guarda el navegador: Cache-Control de un año, ver
  IMAGE_UPLOAD_METADATA en firebaseStorage.js). Solo direcciones, nunca
  la imagen.

  - Una lista por cuenta (localStorage "pt-avatars-{tu uid}"), de hasta
    AVATAR_MEMORY_MAX personas (se olvidan las que hace más que no se ven).
  - Avatar.jsx anota una foto recién cuando terminó de cargar (así "está
    en la lista" quiere decir "ya está guardada en este teléfono").
  - AllUsersContext.jsx la pone al día con los perfiles: si alguien cambió
    o quitó su foto, se olvida la vieja (syncAvatarMemory).
  - Al cerrar sesión se borran todas (clearAvatarMemory, AuthProfile.jsx).
  Si localStorage falla (modo privado), queda solo en memoria.
*/

const KEY_PREFIX = "pt-avatars-";
const AVATAR_MEMORY_MAX = 300;
const SAVE_DELAY_MS = 500;

let current = { account: null, map: new Map() };
let saveTimer = null;

function load(account) {
  if (current.account === account) return current.map;
  const map = new Map();
  try {
    const raw = localStorage.getItem(KEY_PREFIX + account);
    const data = raw ? JSON.parse(raw) : null;
    if (data && typeof data === "object") {
      Object.entries(data).forEach(([uid, url]) => {
        if (typeof url === "string" && url) map.set(uid, url);
      });
    }
  } catch {
    // Sin localStorage o con datos rotos: se empieza vacía.
  }
  current = { account, map };
  return map;
}

function scheduleSave() {
  if (saveTimer) return;
  const { account, map } = current;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (current.account !== account) return;
    try {
      localStorage.setItem(KEY_PREFIX + account, JSON.stringify(Object.fromEntries(map)));
    } catch {
      // Sin espacio o sin localStorage: queda en memoria.
    }
  }, SAVE_DELAY_MS);
}

// La foto recordada de "uid" para la cuenta "account" (null si no hay).
export function getRememberedPhoto(account, uid) {
  if (!account || !uid) return null;
  return load(account).get(uid) || null;
}

// Anota que la foto "url" de "uid" ya cargó en este teléfono.
export function rememberPhoto(account, uid, url) {
  if (!account || !uid || !url) return;
  const map = load(account);
  if (map.get(uid) === url) return;
  map.delete(uid); // al final = la más reciente
  map.set(uid, url);
  while (map.size > AVATAR_MEMORY_MAX) map.delete(map.keys().next().value);
  scheduleSave();
}

// Olvida la foto de "uid" (cambió, la quitó o ya no carga).
export function forgetPhoto(account, uid) {
  if (!account || !uid) return;
  if (load(account).delete(uid)) scheduleSave();
}

// Con los perfiles ya cargados: olvida las fotos que cambiaron o se
// quitaron. La nueva se anota sola cuando Avatar.jsx termina de cargarla
// (así la lista solo tiene fotos que ya están en el teléfono).
export function syncAvatarMemory(account, users) {
  if (!account) return;
  const map = load(account);
  let changed = false;
  users.forEach((user) => {
    const known = map.get(user.uid);
    if (!known || known === user.photoURL) return;
    map.delete(user.uid);
    changed = true;
  });
  if (changed) scheduleSave();
}

// Al cerrar sesión: borra las listas de todas las cuentas de este teléfono.
export function clearAvatarMemory() {
  clearTimeout(saveTimer);
  saveTimer = null;
  current = { account: null, map: new Map() };
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(KEY_PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Sin localStorage: no había nada guardado.
  }
}
