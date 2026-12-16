import { createPhotoStore } from "./photoStore";

/*
  momentImages.js (punto 123, 2026-12-15)
  ---------------------------------------
  Fotos de los Momentos guardadas EN EL TELÉFONO (IndexedDB), para que al
  abrir un momento la foto salga de ahí y no se vuelva a descargar (en
  iPhone la caché de Safari se vacía seguido y la foto se dibujaba de
  arriba hacia abajo). Usa la caja común de photoStore.js, igual que el
  Muro, el chat y la Tienda (ver ahí las reglas). Propio de esta caja:
  - Base "pt-moment-images" (la misma del intento deshecho del punto 121,
    con el mismo formato: lo que haya quedado de ahí se reutiliza o se
    borra solo). 60 MB como mucho; al llegar, se borran primero las vistas
    hace más tiempo.
  - Se borran solas a los 2 días sin verse (los momentos duran 24 h), y
    todas al cerrar sesión (AuthProfile.jsx).
  - Clave "{tu uid}|moment|{id del momento}"; se guarda con la dirección
    de la foto, que nunca cambia.
  - Se guarda al terminar de verla desde internet (MomentViewer, con
    useSavedPhoto) y al precargar la siguiente (prepareMomentPhoto).
  La lista de las guardadas se lee al abrir la app (Root.jsx).
*/

const DAY_MS = 24 * 60 * 60 * 1000;

export const momentPhotoStore = createPhotoStore({
  dbName: "pt-moment-images",
  maxBytes: 60 * 1024 * 1024,
  maxUnseenMs: 2 * DAY_MS,
  label: "fotos de Momentos",
});

export const MOMENT_PHOTO_GROUP = "moment";

export const preloadMomentImages = (acc) => momentPhotoStore.preload(acc);
export const clearMomentImages = () => momentPhotoStore.clear();

// Deja lista la foto de un momento que se va a ver después (el siguiente
// en el visor). Si ya está guardada, la abre y la decodifica, así sale al
// instante; si no, la baja y la guarda en el teléfono (de a una, por
// detrás). Devuelve la <img> preparada (hay que guardarla, para que el
// navegador no la suelte) o null.
export async function prepareMomentPhoto(acc, moment) {
  if (!acc || !moment || moment.video || !moment.imageURL) return null;
  const url = moment.imageURL;
  if (!momentPhotoStore.has(acc, MOMENT_PHOTO_GROUP, moment.id, url)) {
    momentPhotoStore.save(acc, MOMENT_PHOTO_GROUP, moment.id, url);
    return null;
  }
  const src = await momentPhotoStore.load(acc, MOMENT_PHOTO_GROUP, moment.id);
  if (!src) return null;
  const img = new Image();
  img.src = src;
  if (img.decode) await img.decode().catch(() => {});
  return img;
}
