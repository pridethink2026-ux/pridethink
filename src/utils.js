import { useEffect, useState } from "react";
import { addDoc, collection, doc, serverTimestamp, setDoc, Timestamp } from "firebase/firestore";
import { db } from "./firebase";

/*
  utils.js
  --------
  Helpers compartidos entre pantallas: detección de pantalla angosta,
  creación de notificaciones (mismo patrón para likes, comentarios,
  mensajes y seguidores nuevos), tiempo relativo en el idioma activo, y
  hashtags.
*/

export function useIsMobile(breakpoint = 700) {
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < breakpoint : false
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < breakpoint);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [breakpoint]);
  return isMobile;
}

// iPhone o iPad (push.js, sonidos de las notas de voz en sound.js).
export function isIOS() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  // iPadOS se presenta como Mac: se distingue por la pantalla táctil.
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

// Crea una notificación para otra persona (nunca para ti mismo). Mismo
// patrón para likes, comentarios, mensajes nuevos, seguidores nuevos y
// menciones. "postId" es opcional (solo lo usan las menciones, para poder
// llevar directo al post/comentario donde ocurrió — ver Notifications.jsx).
// "productId"/"productTitle" son opcionales (solo el tipo "newProduct",
// punto 60): mismo criterio que "postId", solo se agregan al documento si
// vienen, y sirven para poder llevar directo al producto y mostrar su
// título sin tener que leerlo de nuevo — ver CreateProductScreen.jsx/
// MyStoreScreen.jsx (quién las crea) y Notifications.jsx (cómo se
// muestran y a dónde navegan).
// "momentId" es opcional (solo el tipo "momentLike", punto 66): mismo
// criterio, sirve para abrir ese momento al tocar la notificación.
//
// "expireAt" (punto 64): la política TTL de Firestore sobre el grupo de
// colecciones "items" borra sola cada notificación cuando llega esa fecha
// (30 días después de creada). Se calcula con el reloj del cliente porque
// "createdAt" es serverTimestamp() (un sentinel, no se le puede sumar
// nada acá). OJO: ese grupo "items" también incluye savedPosts/{uid}/items
// y savedProducts/{uid}/items — "expireAt" NUNCA debe escribirse ahí (las
// reglas de esas dos colecciones ya lo rechazan, ver sinExpiracion() en
// firestore.rules), o la TTL borraría los guardados.
const NOTIFICATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Revisión de seguridad (2026-12-31): cada aviso dice A QUÉ se refiere
// (postId, commentId, productId o momentId) para que firestore.rules
// compruebe que el me gusta, el comentario, la mención, el seguimiento o la
// estrella existen de verdad, y tiene un id FIJO (noticeId) para que el
// mismo aviso no se pueda mandar dos veces: si ya existe, las reglas lo
// rechazan (no hay "update" para quien lo manda). "newProduct" (productos
// de antes) sigue con id al azar; se va con la 1H.
export function noticeId(type, fromUid, { postId, commentId, productId, momentId } = {}) {
  if (type === "follow") return `follow_${fromUid}`;
  if (type === "like") {
    if (commentId) return `like_comment_${commentId}_${fromUid}`;
    if (productId) return `like_product_${productId}_${fromUid}`;
    if (postId) return `like_post_${postId}_${fromUid}`;
    return null;
  }
  if (type === "comment") return commentId ? `comment_${commentId}` : null;
  if (type === "mention") {
    if (commentId) return `mention_comment_${commentId}`;
    return postId ? `mention_post_${postId}` : null;
  }
  if (type === "momentLike") return momentId ? `momentLike_${momentId}_${fromUid}` : null;
  return null;
}

// Nunca lanza un error (punto 107, parte 3): el aviso es secundario. Si las
// reglas lo rechazan (por ejemplo, hay un bloqueo entre las dos personas) o
// falla la red, lo que se estaba haciendo (publicar, comentar, reaccionar)
// tiene que terminar igual.
export async function notify(
  targetUid,
  { type, fromUid, fromName, fromIdentity, postId, commentId, productId, productTitle, momentId }
) {
  if (!targetUid || targetUid === fromUid) return;
  const data = {
    type,
    fromUid,
    fromName,
    fromIdentity,
    createdAt: serverTimestamp(),
    expireAt: Timestamp.fromMillis(Date.now() + NOTIFICATION_TTL_MS),
    read: false,
  };
  if (postId) data.postId = postId;
  if (commentId) data.commentId = commentId;
  if (productId) data.productId = productId;
  if (productTitle) data.productTitle = productTitle;
  if (momentId) data.momentId = momentId;
  try {
    const id = noticeId(type, fromUid, { postId, commentId, productId, momentId });
    if (id) await setDoc(doc(db, "notifications", targetUid, "items", id), data);
    else if (type === "newProduct") await addDoc(collection(db, "notifications", targetUid, "items"), data);
  } catch (err) {
    console.warn("No se pudo crear la notificación:", err?.code || err);
  }
}

// Tiempo relativo en el idioma activo: "hace 5 min"/"5m ago", "hace 2 h"/"2h
// ago", "ayer"/"yesterday", o fecha si es más viejo. "t" es la función de
// LanguageContext.jsx (useLanguage().t) — quien llama a timeAgo() ya la
// tiene en su propio scope, así que no hace falta que timeAgo() sea un hook
// aparte. "common.localeCode" (es-ES/en-US en translations.js) es el locale
// que usa el fallback de fecha larga para que también respete el idioma.
export function timeAgo(timestamp, t) {
  if (!timestamp) return "";
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 5) return t("common.timeAgo.now");
  if (diffSec < 60) return t("common.timeAgo.secondsAgo", { n: diffSec });
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t("common.timeAgo.minutesAgo", { n: diffMin });
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return t("common.timeAgo.hoursAgo", { n: diffH });
  const diffD = Math.floor(diffH / 24);
  if (diffD === 1) return t("common.timeAgo.yesterday");
  if (diffD < 7) return t("common.timeAgo.daysAgo", { n: diffD });
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(t("common.localeCode"), {
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
  });
}

// Formatea users/{uid}.joinedAt ("Miembro desde") en el idioma activo —
// mismo principio que timeAgo(): "t" ya la tiene quien llama. "value" puede
// ser tres cosas: un Timestamp real (caso normal, tiene .toDate), un string
// ya formateado de cuentas viejas (de antes de este cambio, 2026-08-04,
// cuando joinedAt se guardaba pre-formateado en español con toLocaleDateString
// fijo — se muestra tal cual, no se puede "destraducir"), o el sentinel de
// serverTimestamp() todavía sin resolver justo después de escribirlo (no
// tiene .toDate ni es string — se muestra vacío un instante hasta que el
// onSnapshot en vivo trae el Timestamp real).
export function formatMonthYear(value, t) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (!value.toDate) return "";
  return value.toDate().toLocaleDateString(t("common.localeCode"), {
    year: "numeric",
    month: "long",
  });
}

// Mismo criterio que formatMonthYear(), para users/{uid}.identityUpdatedAt
// ("Última actualización"), que además incluye el día.
export function formatLongDate(value, t) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (!value.toDate) return "";
  return value.toDate().toLocaleDateString(t("common.localeCode"), {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

// Une texto normal y hashtags en una sola pieza: cada elemento del arreglo
// resultante es o un pedazo de texto plano, o un hashtag completo (con "#").
const HASHTAG_RE = /(#[\p{L}0-9_]+)/gu;

export function splitTextWithHashtags(text) {
  return (text || "").split(HASHTAG_RE);
}

// Extrae los hashtags de un texto en minúsculas y sin duplicados, para
// guardarlos en el post (posts/{id}.hashtags).
export function extractHashtags(text) {
  const matches = (text || "").match(HASHTAG_RE) || [];
  return Array.from(new Set(matches.map((h) => h.slice(1).toLowerCase())));
}

// Id de la conversación entre dos personas (el mismo sin importar quién
// escribe primero). Vive acá y no en Chat.jsx para que quien solo necesita
// el id (moments.js, SharePostModal.jsx, GiftFriendModal.jsx) no arrastre
// el chat entero al mismo archivo de JavaScript (punto 68, commit 8).
export function getChatId(uidA, uidB) {
  return [uidA, uidB].sort().join("_");
}
