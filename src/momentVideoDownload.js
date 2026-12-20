/*
  momentVideoDownload.js — punto 137 (fase 2): quién puede descargar un
  Momento de VIDEO, y en qué estado está esa descarga.

  Un video solo se descarga si pasó la revisión de la fase 3 (marcas de
  TikTok / Instagram / CapCut… con Cloud Vision): así nadie baja con el
  logo de Pridethink un video que no es suyo.

  - VIDEO_DOWNLOAD_OPEN = false cerraría la descarga de videos para todos
    (el botón ⬇ ni aparece), salvo las cuentas de VIDEO_DOWNLOAD_TESTERS,
    que ven el estado real de la revisión.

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

  Abierto a todos los autores desde el 2026-12-20 (punto 139, paso 5,
  decisión de Rorby: la app todavía no está lanzada, así que no se
  esperaron las 24 h). Un momento de video publicado antes de la función
  no tiene downloadReview y queda en "revisando" hasta que vence.
  VIDEO_DOWNLOAD_TESTERS ya no tiene a nadie: sirve solo si algún día se
  vuelve a cerrar (VIDEO_DOWNLOAD_OPEN = false) y se quiere probar con
  algunas cuentas.

  Las fotos con música (punto 131) no pasan por aquí: siguen igual.
*/

export const VIDEO_DOWNLOAD_OPEN = true;

// Cuentas que ven la descarga aunque esté cerrada (para probar). Vacía
// desde que se abrió a todos (2026-12-20).
export const VIDEO_DOWNLOAD_TESTERS = [];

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
