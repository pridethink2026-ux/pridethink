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

  Fase 3 (lo que habrá que hacer para quitar el permiso temporal):
    1. La Cloud Function que revisa el video escribe en el momento
       `downloadReview: { status: "pending" | "ok" | "blocked" }` (ese
       campo hay que permitirlo en firestore.rules, solo desde el servidor).
    2. Aquí: VIDEO_DOWNLOAD_OPEN = true y VIDEO_DOWNLOAD_TESTERS = [].
  Desde ahí, para el autor:
    - "ok" → se descarga;
    - "pending" o sin el campo todavía → "revisando" (aviso, sin descarga);
    - "blocked" (o cualquier otro valor) → "no disponible, intenta más
      tarde".

  Las fotos con música (punto 131) no pasan por aquí: siguen igual.
*/

export const VIDEO_DOWNLOAD_OPEN = false;

// Permiso temporal de la fase 2: las dos cuentas de prueba que dio Rorby
// (2026-12-17). En la fase 3 esta lista queda vacía.
export const VIDEO_DOWNLOAD_TESTERS = ["t1vSspt4pVUtooMItiBqcHTuPaN2", "5nljx3LKGtV7z45J6XfjZibROCa2"];

// "hidden" (sin botón) | "allowed" | "reviewing" | "unavailable".
// Solo para momentos con video del propio autor (lo revisa el visor).
export function videoDownloadState(moment, uid) {
  if (!moment || !uid) return "hidden";
  if (!VIDEO_DOWNLOAD_OPEN) return VIDEO_DOWNLOAD_TESTERS.includes(uid) ? "allowed" : "hidden";
  const status = moment.downloadReview && moment.downloadReview.status;
  if (status === "ok") return "allowed";
  if (status === "pending" || !status) return "reviewing";
  return "unavailable";
}
