import { createPhotoStore } from "./photoStore";
import { clearPhotoRatios } from "./photoRatios";

/*
  wallImages.js (punto 116, 2026-12-13)
  -------------------------------------
  Fotos de las publicaciones del Muro y de los productos de la Tienda
  guardadas EN EL TELÉFONO (IndexedDB), para que salgan al instante al
  volver a verlas. Usa la caja común de photoStore.js (ver ahí las reglas).
  Propio de esta caja (pedido de Rorby):
  - Base "pt-wall-images", una sola para el Muro y la Tienda: entre las dos,
    como mucho 150 MB por teléfono; al llegar, se borran primero las vistas
    hace más tiempo.
  - Se borran solas a los 30 días sin verse, y todas al cerrar sesión.
  - Clave "{tu uid}|{grupo}|{dirección de la foto}", con grupo
    postGroup(postId) o productGroup(productId). Al mostrar un post o un
    producto, keepOnly borra las copias de ese grupo que ya no están entre
    sus fotos (el autor la cambió o la quitó); la nueva baja de internet y
    se guarda.
  - Sin achicar (se suben a 1024 px como mucho): se ven igual de nítidas.
  - Solo las que ya se vieron (se guardan al terminar de cargar). Ver una
    foto en pantalla completa (ImageViewer) sigue bajando de internet.
*/

export const wallPhotoStore = createPhotoStore({
  dbName: "pt-wall-images",
  maxBytes: 150 * 1024 * 1024,
  label: "fotos del Muro y la Tienda",
});

export const postGroup = (postId) => `post:${postId}`;
export const productGroup = (productId) => `product:${productId}`;

export const preloadWallImages = (acc) => wallPhotoStore.preload(acc);
export const clearWallImages = () => {
  clearPhotoRatios();
  return wallPhotoStore.clear();
};
