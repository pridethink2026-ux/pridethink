/*
  shopContact.js — punto 151, Tienda Fase 1, parte 1A
  ---------------------------------------------------
  Decisión de Ernesto (2026-12-30): el nombre y la descripción de una
  tienda no pueden tener teléfonos, correos, enlaces ni @usuarios (toda
  venta pasa dentro de Pridethink). Por ahora SOLO lo revisa la app, para
  avisar antes de guardar; el filtro del servidor va en su propia fase
  (las reglas solo cierran los caracteres @ / : < > del nombre).

  findContactInfo(texto) devuelve qué encontró ("email", "link", "phone",
  "handle" o "app") o null. Es a propósito estricto: es mejor pedir que
  se cambie una frase que dejar pasar un contacto.
*/

const EMAIL = /[^\s@]+\s*(@|\(at\)|\barroba\b)\s*[^\s@]+\s*(\.|\bpunto\b)\s*[a-z]{2,}/i;

// http://, www., wa.me/t.me y "algo.com" (o con espacios: "algo . com",
// "algo punto com").
const TLDS =
  "com|net|org|mx|co|io|app|me|ly|link|shop|store|online|site|info|biz|us|es|ar|cl|pe|gg|tv|xyz|page|bio";
const LINK = new RegExp(
  `(https?:\\/\\/|www\\.|\\b(wa|t)\\.me\\b|[a-z0-9-]\\s*(\\.|\\bpunto\\b)\\s*(${TLDS})\\b)`,
  "i"
);

// 8 o más dígitos seguidos, aunque estén separados por espacios, puntos,
// guiones o paréntesis (un número de teléfono).
const PHONE = /(\+?\d[\s().-]*){8,}/;

// @usuario
const HANDLE = /(^|[^\w])@[\w.]{2,}/;

// Nombres de apps de mensajes o redes para llevar la venta afuera.
const APPS = /\b(whats\s?app|wasap|wsp|telegram|instagram|facebook|tiktok|snapchat|onlyfans)\b/i;

export function findContactInfo(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  if (EMAIL.test(text)) return "email";
  if (LINK.test(text)) return "link";
  // Un rango de años ("2025-2026") no es un teléfono.
  if (PHONE.test(text.replace(/\b(19|20)\d\d\s*[-–]\s*(19|20)\d\d\b/g, " "))) return "phone";
  if (HANDLE.test(text)) return "handle";
  if (APPS.test(text)) return "app";
  return null;
}
