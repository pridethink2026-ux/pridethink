import { doc, getDoc, serverTimestamp } from "firebase/firestore";
import { db } from "./firebase";

/*
  limits.js — punto 107, parte 5A (límites de envío).

  Cada cuenta tiene un documento privado, limits/{uid}, con la hora de su
  último post, momento, comentario y mensaje de chat, y un contador por hora
  de posts y de momentos. Se actualiza EN EL MISMO BATCH que el post,
  momento, comentario o mensaje: firestore.rules (limitesValidos) rechaza la
  actualización, y con ella el batch entero, si no pasó el tiempo mínimo o
  se llegó al tope.

  Este archivo además revisa lo mismo ANTES de intentar, para mostrar un
  aviso claro ("Espera X segundos") en vez de un error de permisos, y para
  no subir un video que después no se va a poder publicar.

  Tiempos decididos el 2026-12-05 (tienen que coincidir con firestore.rules):
  posts y momentos 30 s y 20 por hora cada uno; comentarios 5 s; chat 1 s.
*/

// Tope por hora de posts y de momentos (tiene que coincidir con
// topePorHora en firestore.rules).
export const HOURLY_MAX = 20;

const KINDS = {
  post: { last: "lastPostAt", start: "postHourStart", count: "postHourCount", waitSeconds: 30 },
  moment: { last: "lastMomentAt", start: "momentHourStart", count: "momentHourCount", waitSeconds: 30 },
  comment: { last: "lastCommentAt", waitSeconds: 5 },
  message: { last: "lastMessageAt", waitSeconds: 1 },
};

const HOUR_MS = 60 * 60 * 1000;
// La ventana de una hora empieza de nuevo recién 2 minutos después de lo
// que dice el reloj del teléfono: si está adelantado respecto al servidor,
// seguir en la misma ventana nunca falla (las reglas lo aceptan).
const NEW_WINDOW_MARGIN_MS = 2 * 60 * 1000;

// Cuándo salió bien el último envío de cada tipo desde este teléfono (en
// memoria). Sirve para saber si un rechazo de las reglas fue por el límite.
const lastLocalSend = {};

// type: "wait" (falta esperar `seconds`) u "hourly" (tope por hora; se
// puede volver a publicar en `seconds`).
export class SendLimitError extends Error {
  constructor(kind, type, seconds) {
    super(`límite de envío: ${kind} (${type})`);
    this.kind = kind;
    this.type = type;
    this.seconds = Math.max(1, Math.ceil(seconds));
  }
}

const limitsRef = (uid) => doc(db, "limits", uid);
const millis = (ts) => (ts && ts.toMillis ? ts.toMillis() : 0);

// Para posts y momentos: lee limits/{uid}, revisa la espera y el tope, y
// devuelve lo que hay que sumar al batch:
//   batch.set(limit.ref, limit.data, { merge: true })
// Lanza SendLimitError si no se puede todavía. También sirve solo para
// revisar antes de subir un video (se descarta lo que devuelve).
export async function prepareHourlyLimit(uid, kind) {
  const cfg = KINDS[kind];
  const snap = await getDoc(limitsRef(uid));
  const current = snap.exists() ? snap.data() : {};
  const now = Date.now();

  const sinceLast = now - millis(current[cfg.last]);
  if (sinceLast < cfg.waitSeconds * 1000) {
    throw new SendLimitError(kind, "wait", (cfg.waitSeconds * 1000 - sinceLast) / 1000);
  }

  const start = millis(current[cfg.start]);
  const count = Number.isInteger(current[cfg.count]) ? current[cfg.count] : 0;
  const newWindow = !start || now - start > HOUR_MS + NEW_WINDOW_MARGIN_MS;
  if (!newWindow && count >= HOURLY_MAX) {
    throw new SendLimitError(kind, "hourly", (start + HOUR_MS + NEW_WINDOW_MARGIN_MS - now) / 1000);
  }

  const data = { [cfg.last]: serverTimestamp() };
  if (newWindow) {
    data[cfg.start] = serverTimestamp();
    data[cfg.count] = 1;
  } else {
    data[cfg.count] = count + 1;
  }
  return { ref: limitsRef(uid), data };
}

// Para comentarios y mensajes: solo la hora, sin leer nada (las reglas
// comparan con la hora anterior guardada). Con `check`, avisa antes de
// intentar si desde este teléfono no pasó el tiempo mínimo.
export function simpleLimit(uid, kind, { check = true } = {}) {
  const cfg = KINDS[kind];
  if (check) {
    const sinceLast = Date.now() - (lastLocalSend[kind] || 0);
    if (sinceLast < cfg.waitSeconds * 1000) {
      throw new SendLimitError(kind, "wait", (cfg.waitSeconds * 1000 - sinceLast) / 1000);
    }
  }
  return { ref: limitsRef(uid), data: { [cfg.last]: serverTimestamp() } };
}

// Después de un batch que salió bien.
export function markSent(kind) {
  lastLocalSend[kind] = Date.now();
}

// ¿Este error de Firestore fue, casi seguro, por el límite de tiempo? Solo
// si las reglas lo rechazaron y desde este teléfono se envió algo del mismo
// tipo hace menos de la espera (más 1 s de margen por la demora de la red).
export function isLikelyWaitLimit(err, kind) {
  if (err instanceof SendLimitError) return true;
  if (!err || err.code !== "permission-denied") return false;
  const sinceLast = Date.now() - (lastLocalSend[kind] || 0);
  return sinceLast < KINDS[kind].waitSeconds * 1000 + 1000;
}

// El texto del aviso, o null si el error no es de un límite.
export function sendLimitMessage(t, err) {
  if (!(err instanceof SendLimitError)) return null;
  if (err.type === "hourly") {
    return t("limits.hourly", { max: HOURLY_MAX, minutes: Math.max(1, Math.ceil(err.seconds / 60)) });
  }
  return err.seconds <= 1 ? t("limits.waitOne") : t("limits.wait", { seconds: err.seconds });
}
