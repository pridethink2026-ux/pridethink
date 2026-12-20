/*
  momentVideoDownload.js — punto 137 (fase 2): quién puede descargar un
  Momento de VIDEO, y en qué estado está esa descarga.

  La descarga de videos queda TRANCADA hasta que exista la revisión de la
  fase 3 (detectar marcas de TikTok / Instagram / CapCut con Cloud Vision):
  así nadie baja con el logo de Pridethink un video que no es suyo.

  - VIDEO_DOWNLOAD_OPEN = false: la descarga de videos está cerrada para
    todos. El botón ⬇ ni siquiera aparece en los momentos con video.
  - Permiso temporal (solo para probar la fase 2): las cuentas de
    VIDEO_DOWNLOAD_TESTERS (las de prueba de Rorby) sí ven el botón y
    descargan sin esperar la revisión.

  Fase 3 (punto 139): la Cloud Function reviewMomentDownload
  (functions/index.js) revisa el video con Cloud Vision y escribe en el
  momento `downloadReview: { status: "ok" | "blocked" | "error" }`. Solo
  el servidor puede escribirlo: firestore.rules no deja editar un momento
  (allow update: if false) ni crearlo con ese campo.
  Para el autor:
    - "ok" → se descarga;
    - sin el campo todavía → "revisando" (aviso, sin descarga);
    - "blocked" → "no disponible" (tiene la marca de otra app);
    - "error" (Vision falló; se reintenta cada hora) → "intenta más tarde".

  Mientras se prueba la fase 3, VIDEO_DOWNLOAD_OPEN sigue en false y las
  cuentas de VIDEO_DOWNLOAD_TESTERS ven el estado REAL de la revisión. Para
  abrirlo a todos (24 h después de publicar la función, para que ya no
  quede ningún momento de antes sin revisar): VIDEO_DOWNLOAD_OPEN = true y
  VIDEO_DOWNLOAD_TESTERS = [].

  Las fotos con música (punto 131) no pasan por aquí: siguen igual.
*/

export const VIDEO_DOWNLOAD_OPEN = false;

// Cuentas de prueba de Rorby (2026-12-17). Al abrir la descarga a todos,
// esta lista queda vacía.
export const VIDEO_DOWNLOAD_TESTERS = ["t1vSspt4pVUtooMItiBqcHTuPaN2", "5nljx3LKGtV7z45J6XfjZibROCa2"];

// "hidden" (sin botón) | "allowed" | "reviewing" | "unavailable" | "retry".
// Solo para momentos con video del propio autor (lo revisa el visor).
export function videoDownloadState(moment, uid) {
  if (!moment || !uid) return "hidden";
  if (!VIDEO_DOWNLOAD_OPEN && !VIDEO_DOWNLOAD_TESTERS.includes(uid)) return "hidden";
  const status = moment.downloadReview && moment.downloadReview.status;
  if (status === "ok") return "allowed";
  if (!status || status === "pending") return "reviewing";
  if (status === "error") return "retry";
  return "unavailable";
}
