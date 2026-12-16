import { doc, getDoc } from "firebase/firestore";
import { db } from "./firebase";
import { loadMusicLibrary } from "./musicLibrary";
import { createPhotoStore } from "./photoStore";

/*
  momentMedia.js (punto 121, 2026-12-15)
  --------------------------------------
  Momentos al instante: la foto y la canción de un momento se bajan ANTES
  de abrirlo y se guardan EN EL TELÉFONO (IndexedDB, cajas de
  photoStore.js), así el visor (MomentViewer.jsx, useMomentMusic.js) no
  depende de que Safari tenga algo en su caché ni prepare el audio. En
  iPhone Safari no precarga audio (ignora preload) y su caché de fotos se
  vacía seguido; en Android sí precarga, por eso ahí ya andaba.

  Dos cajas, solo de la cuenta con la sesión iniciada:
  - Fotos ("pt-moment-images"): 60 MB como mucho; se borran a los 2 días
    sin verse (los momentos duran 24 h).
  - Canciones ("pt-moment-music"): la canción entera (catálogo ~2,2 MB,
    Musopen ~0,7 MB), clave = id de la pista, dirección = la del archivo
    (con fileVersion, así una pista vuelta a cortar se baja de nuevo). 80 MB
    como mucho; se borran a los 30 días sin escucharse.
  Las dos se borran al cerrar sesión (AuthProfile.jsx).

  Precarga (prefetchMoment / prefetchMomentData), de a uno, detrás de lo
  que el visor pide para el momento que se está viendo (ese va directo,
  sin cola):
  - MomentsStrip.jsx: al ver el Muro, el próximo momento sin ver de las
    primeras personas de la tira.
  - MomentViewer.jsx: el siguiente momento y el primero de la persona
    siguiente.
  Los datos del momento (moments/{id}) leídos al precargar se recuerdan en
  memoria (readMoment) para que el visor no los vuelva a pedir. Solo los de
  foto: los de video pueden cambiar de estado (aprobado), y esos se leen
  siempre.
*/

const DAY_MS = 24 * 60 * 60 * 1000;
const PHOTO_GROUP = "moment";
const MUSIC_GROUP = "track";

export const momentPhotoStore = createPhotoStore({
  dbName: "pt-moment-images",
  maxBytes: 60 * 1024 * 1024,
  maxUnseenMs: 2 * DAY_MS,
  openMax: 40,
  label: "fotos de Momentos",
});

export const momentMusicStore = createPhotoStore({
  dbName: "pt-moment-music",
  maxBytes: 80 * 1024 * 1024,
  maxUnseenMs: 30 * DAY_MS,
  openMax: 10,
  label: "música de Momentos",
});

// Al abrir la tira: qué hay guardado (para que has()/peek() contesten).
export function preloadMomentMedia(acc) {
  return Promise.all([momentPhotoStore.preload(acc), momentMusicStore.preload(acc)]);
}

const docs = new Map(); // "{acc}|{id}" → { data, at } (solo momentos de foto)

// Al cerrar sesión (AuthProfile.jsx).
export async function clearMomentMedia() {
  docs.clear();
  await Promise.all([momentPhotoStore.clear(), momentMusicStore.clear()]);
}

// ---------------------------------------------------------------------------
// Datos del momento
// ---------------------------------------------------------------------------

// Los datos de moments/{id} (o null si no existe). Falla si no se pudo leer.
// Lo leído se recuerda DOC_KEEP_MS: alcanza para abrirlo después de
// precargarlo sin pagar otra lectura, y un momento borrado no sigue
// apareciendo toda la sesión.
const DOC_KEEP_MS = 10 * 60 * 1000;

export async function readMoment(acc, id) {
  const key = `${acc}|${id}`;
  const kept = docs.get(key);
  if (kept && Date.now() - kept.at < DOC_KEEP_MS) return kept.data;
  docs.delete(key);
  const snap = await getDoc(doc(db, "moments", id));
  if (!snap.exists()) return null;
  const data = { id: snap.id, ...snap.data() };
  if (!data.video) docs.set(key, { data, at: Date.now() });
  return data;
}

// ---------------------------------------------------------------------------
// Foto
// ---------------------------------------------------------------------------

const photoArgs = (acc, moment) => [acc, PHOTO_GROUP, moment.id, moment.imageURL];

const hasPhoto = (moment) => !!moment && !moment.video && !!moment.imageURL;

// Ya abierta en esta sesión: la URL de objeto al instante. Si no, null.
export const peekMomentPhoto = (acc, moment) =>
  hasPhoto(moment) ? momentPhotoStore.peek(...photoArgs(acc, moment)) : null;

// ¿Está guardada o bajándose? Entonces conviene esperarla (milisegundos si
// está guardada) en vez de pedirla otra vez a internet.
export const momentPhotoComing = (acc, moment) =>
  hasPhoto(moment) &&
  (momentPhotoStore.has(...photoArgs(acc, moment)) || momentPhotoStore.pending(acc, PHOTO_GROUP, moment.id));

// La foto desde el teléfono (la baja y la guarda si hace falta), o null.
export const ensureMomentPhoto = (acc, moment) =>
  hasPhoto(moment) ? momentPhotoStore.ensure(...photoArgs(acc, moment)) : Promise.resolve(null);

// Una foto que se terminó de ver desde internet: se guarda para la próxima.
export const saveMomentPhoto = (acc, moment) => {
  if (hasPhoto(moment)) momentPhotoStore.save(...photoArgs(acc, moment));
};

// ---------------------------------------------------------------------------
// Canción
// ---------------------------------------------------------------------------

const absolute = (file) => new URL(file, window.location.origin).href;

// La canción de una pista desde el teléfono (URL de objeto), o null.
export const ensureTrackAudio = (acc, track) =>
  track ? momentMusicStore.ensure(acc, MUSIC_GROUP, track.id, absolute(track.file)) : Promise.resolve(null);

export const peekTrackAudio = (acc, track) =>
  track ? momentMusicStore.peek(acc, MUSIC_GROUP, track.id, absolute(track.file)) : null;

async function ensureMusicOf(acc, music) {
  if (!music || !music.trackId) return;
  const library = await loadMusicLibrary();
  const track = library.tracks.find((tr) => tr.id === music.trackId);
  if (track) await ensureTrackAudio(acc, track);
}

// ---------------------------------------------------------------------------
// Precarga, de a uno
// ---------------------------------------------------------------------------

let chain = Promise.resolve();
const queued = new Set();

function enqueue(key, work) {
  if (queued.has(key)) return;
  queued.add(key);
  chain = chain
    .then(work)
    .catch((err) => console.warn("Momentos: no se pudo precargar", err && (err.code || err.name || err.message)))
    .finally(() => queued.delete(key));
}

async function fetchMedia(acc, moment) {
  if (!moment || moment.video) return;
  await ensureMomentPhoto(acc, moment);
  await ensureMusicOf(acc, moment.music);
}

// Un momento del que solo se sabe el id (del índice de la tira).
export function prefetchMoment(acc, id) {
  if (!acc || !id) return;
  enqueue(`${acc}|${id}`, async () => fetchMedia(acc, await readMoment(acc, id)));
}

// Un momento del que ya se tienen los datos (el siguiente en el visor).
export function prefetchMomentData(acc, moment) {
  if (!acc || !moment) return;
  enqueue(`${acc}|${moment.id}`, () => fetchMedia(acc, moment));
}
