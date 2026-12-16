import { loadMusicLibrary } from "./musicLibrary";
import { createPhotoStore } from "./photoStore";

/*
  momentMusic.js (punto 124, 2026-12-15)
  --------------------------------------
  Canciones de los Momentos guardadas EN EL TELÉFONO (IndexedDB), para que
  la música no dependa de que Safari prepare el audio: en iPhone Safari no
  precarga audio (ignora preload) y la canción recién se pedía al abrir el
  momento, así que llegaba tarde. Android sí precarga; con esto los dos
  andan igual.

  Usa la caja común de photoStore.js (como las fotos de momentImages.js),
  aunque guarde MP3:
  - Base "pt-moment-music" (la misma del intento deshecho del punto 121,
    mismo formato). 80 MB como mucho (unas 35 canciones del catálogo, de
    ~2,2 MB; las de Musopen, ~0,7 MB); al llegar, se borran primero las
    escuchadas hace más tiempo. Se borran solas a los 30 días sin
    escucharse, y todas al cerrar sesión (AuthProfile.jsx). La lista se
    lee al abrir la app (Root.jsx).
  - Clave "{tu uid}|track|{id de la pista}", guardada con la dirección del
    archivo: si una pista se vuelve a cortar (fileVersion), la dirección
    cambia y se baja de nuevo.
  - trackAudio: la canción desde el teléfono (la baja y la guarda si hace
    falta). prefetchMomentMusic: la del momento siguiente, por detrás.
*/

const DAY_MS = 24 * 60 * 60 * 1000;
const GROUP = "track";

export const momentMusicStore = createPhotoStore({
  dbName: "pt-moment-music",
  maxBytes: 80 * 1024 * 1024,
  maxUnseenMs: 30 * DAY_MS,
  openMax: 10,
  label: "música de Momentos",
});

export const preloadMomentMusic = (acc) => momentMusicStore.preload(acc);
export const clearMomentMusic = () => momentMusicStore.clear();

const fileUrl = (track) => new URL(track.file, window.location.origin).href;

// La canción de una pista desde el teléfono (URL de objeto), o null si no
// se pudo bajar.
export const trackAudio = (acc, track) =>
  acc && track ? momentMusicStore.ensure(acc, GROUP, track.id, fileUrl(track)) : Promise.resolve(null);

// La canción de un momento que se va a ver después (el siguiente en el
// visor): se baja y se guarda por detrás. Nunca falla.
export function prefetchMomentMusic(acc, music) {
  if (!acc || !music || !music.trackId) return;
  loadMusicLibrary()
    .then((library) => {
      const track = library.tracks.find((tr) => tr.id === music.trackId);
      return track ? trackAudio(acc, track) : null;
    })
    .catch(() => {});
}
