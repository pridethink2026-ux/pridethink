import { connectStorageEmulator, getStorage } from "firebase/storage";
import { USE_EMULATOR, app } from "./firebase";

// Cloud Storage aparte de firebase.js (punto 68, commit 8): firebase.js lo
// usa la pantalla de entrada, y así el SDK de Storage (fotos, notas de
// voz, momentos) solo viaja en los archivos de la app con sesión.
export const storage = getStorage(app);
// Modo emulador (ver firebase.js): Storage local, nunca el real.
if (USE_EMULATOR) connectStorageEmulator(storage, "127.0.0.1", 9199);

// Punto 116 (paso 2): caché del navegador para las fotos que se suben
// (perfil, Muro, Momentos y Tienda), igual que los videos
// (videoStorage.js): un año. Cada foto tiene su propio nombre y nunca se
// reescribe, así que no queda una versión vieja guardada. "private": solo
// el navegador de quien la ve, no cachés intermedias. Sin esto, Storage
// le dice al navegador que no la guarde y cada apertura la vuelve a pedir.
// Las fotos del CHAT no lo usan, por privacidad (Chat.jsx): quedan como
// antes, sin guardarse un año en el teléfono de quien las ve.
export const IMAGE_UPLOAD_METADATA = {
  contentType: "image/jpeg",
  cacheControl: "private, max-age=31536000, immutable",
};
