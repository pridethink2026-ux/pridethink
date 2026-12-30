/*
  jpegMeta.js — punto 151, Tienda parte 1C
  ----------------------------------------
  Las fotos de la Tienda no deben llevar datos de la cámara ni la
  ubicación (GPS). El editor (ImageEditor.jsx) vuelve a dibujar cada foto
  en un canvas y la exporta como JPEG nuevo, y los navegadores no copian
  esos datos al exportar. jpegHasMetadata() lo comprueba antes de subir:
  recorre los bloques del principio del JPEG y avisa si hay un bloque
  APP1 (donde van EXIF, con el GPS, y XMP).
*/

// true si el JPEG trae un bloque APP1 (EXIF o XMP) antes de la imagen.
export async function jpegHasMetadata(blob) {
  const bytes = new Uint8Array(await blob.slice(0, 256 * 1024).arrayBuffer());
  return bytesHaveMetadata(bytes);
}

export function bytesHaveMetadata(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return false; // no es un bloque: ya es la imagen
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i += 1; // relleno
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return false; // empieza la imagen o termina
    if (marker === 0xe1) return true; // APP1: EXIF / XMP
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (length < 2) return false;
    i += 2 + length;
  }
  return false;
}

const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

// 20 letras y números al azar (como un id de Firestore), para el nombre de
// cada foto: no dice nada de quién la subió ni cuándo.
export function randomFileId() {
  const values = new Uint8Array(20);
  crypto.getRandomValues(values);
  let id = "";
  values.forEach((v) => {
    id += ALNUM[v % ALNUM.length];
  });
  return id;
}
