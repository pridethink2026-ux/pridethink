/*
  imageCopy.js (punto 116, 2026-12-13)
  ------------------------------------
  Lo que comparten avatarImages.js (fotos de perfil) y photoStore.js (fotos
  del chat, del Muro y de la Tienda) para guardar una copia de una foto de
  Storage en el teléfono.

  fetchImageCopy: descarga la foto con fetch() pidiendo permiso CORS (el
  bucket lo da solo a pridethink.vercel.app y localhost, ver CONTEXTO.md).
  cache: "no-store" porque Chrome (Android) guarda la foto que mostró un
  <img> SIN ese permiso, y si fetch() la sacara de ahí fallaría (pasaba con
  las fotos de perfil: se volvían a bajar en cada apertura). Cuesta una
  descarga más por foto, una sola vez.

  shrinkImage: la achica a "side" px de lado mayor, en JPEG. Si el navegador
  no puede, la deja tal cual.
*/

export async function fetchImageCopy(url) {
  const res = await fetch(url, { mode: "cors", credentials: "omit", cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

export async function shrinkImage(blob, side, quality = 0.85) {
  try {
    if (typeof createImageBitmap !== "function") return blob;
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, w, h);
    if (bitmap.close) bitmap.close();
    const small = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    return small || blob;
  } catch {
    return blob;
  }
}
