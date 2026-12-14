import { createPhotoStore } from "./photoStore";

/*
  chatImages.js (punto 116, 2026-12-13)
  -------------------------------------
  Fotos de los mensajes del chat guardadas EN EL TELÉFONO (IndexedDB), para
  que al volver a abrir una conversación salgan al instante, sin internet.
  Usa la caja común de photoStore.js (ver ahí las reglas: solo la cuenta
  con sesión, vencimiento, límite, borrado al cerrar sesión). Propio del
  chat:
  - Clave "{tu uid}|{chatId}|{messageId}" (base "pt-chat-images", la misma
    de antes de photoStore.js: lo ya guardado se conserva).
  - Solo fotos: los audios del chat no se guardan.
  - Límite de 40 MB y 30 días sin verse.
  - Al eliminar una conversación de tu lista (deleteChatForMe en
    chatMessages.js) se borran sus fotos del teléfono.
  - Se guardan achicadas a 720 px (el globo del chat mide 240 px): unos
    60-90 KB. Ver la foto en grande sigue bajando la original.
  La caché del navegador de las fotos del chat sigue como antes (sin un
  año, ver firebaseStorage.js).
*/

export const chatPhotoStore = createPhotoStore({
  dbName: "pt-chat-images",
  maxBytes: 40 * 1024 * 1024,
  side: 720,
  quality: 0.82,
  label: "fotos del chat",
});

export const preloadChatImages = (acc) => chatPhotoStore.preload(acc);
export const deleteChatImages = (acc, chatId) => chatPhotoStore.deleteGroup(acc, chatId);
export const clearChatImages = () => chatPhotoStore.clear();
