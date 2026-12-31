/*
  shopText.js — revisar textos de la Tienda en el servidor (2026-12-31)
  ---------------------------------------------------------------------
  ¿Un texto trae un contacto para vender fuera de Pridethink? Lo usan
  shopReview.js (nombre y descripción de la tienda, título, descripción y
  fabricante del producto, nombre y descripción del catálogo, y el texto
  que Vision lee en las fotos).

  classifyText(texto, { fromImage }) devuelve "ok", "block" o "doubt":
    - block: correo, enlace, @usuario, o un teléfono claro (con "+", con
      paréntesis, o cerca de palabras como "llama", "WhatsApp", "cel").
    - doubt (va a revisión a mano): 8 o más cifras que podrían ser un
      teléfono pero no está claro; el nombre de una red o app de mensajes
      sin nada más.
    - ok: lo demás. NO cuentan como teléfono: rangos de años
      ("2025-2026"), fechas ("31/12/2026"), tallas ("tallas 36 37 38 39
      40"), medidas ("30 x 40 cm", "1.5 m") ni modelos ("iPhone 15",
      "RTX 4090", "SM-G991B"). En las fotos, un código de barras (12 a 14
      cifras seguidas) tampoco.

  src/shopContact.js tiene la MISMA lógica para avisar en la app antes de
  guardar (solo "block"); una prueba compara las dos con los mismos
  ejemplos. Si cambias una, cambia la otra.
*/

const EMAIL = /[^\s@]+\s*(@|\(at\)|\barroba\b)\s*[^\s@]+\s*(\.|\bpunto\b)\s*[a-z]{2,}/i;
const TLDS =
  "com|net|org|mx|co|io|app|me|ly|link|shop|store|online|site|info|biz|us|es|ar|cl|pe|gg|tv|xyz|page|bio";
const LINK = new RegExp(
  `(https?:\\/\\/|www\\.|\\b(wa|t)\\.me\\b|[a-z0-9-]\\s*(\\.|\\bpunto\\b)\\s*(${TLDS})\\b)`,
  "i"
);
const HANDLE = /(^|[^\w])@[\w.]{2,}/;
const APPS = /\b(whats\s?app|wasap|wsp|telegram|instagram|insta|facebook|tiktok|snapchat|onlyfans|signal|wechat|discord|messenger)\b/i;
// Palabras que dicen "contáctame": con ellas, un número es un teléfono.
const CONTACT_WORDS =
  /\b(ll[aá]m(a|e|ame|enos|anos)|escr[ií]b(e|eme|enos|ame)|tel[eé]fono|tel|cel|celular|m[oó]vil|whats\s?app|wasap|wsp|contact(o|ame|anos)?|m[aá]ndame|n[uú]mero|inbox|dm|call|text|phone)\b/i;
// Palabras de tallas antes de una lista de números chicos.
const SIZE_WORDS = /\b(tallas?|sizes?|n[uú]meros|n[°º]s?|eu|us|uk)\b[\s:.]*$/i;
// Una unidad justo después del número: es una medida.
const UNIT_AFTER = /^\s*(cm|mm|m|km|kg|g|gr|mg|ml|l|lt|oz|lb|lbs|in|pulg|pulgadas|"|''|w|v|mah|gb|tb|mb|hz|%)\b/i;

// Grupos de cifras que pueden ser un teléfono: cifras con espacios,
// puntos, guiones, barras o paréntesis entre medio.
const NUMBER_RUN = /\+?\(?\d[\d\s().\-/]*\d\)?/g;

function digitsOf(s) {
  return (s.match(/\d/g) || []).length;
}

// Qué es un grupo de 8 o más cifras: "ok", "block" o "doubt".
function classifyNumber(run, before, after, fromImage) {
  const trimmed = run.trim();
  const groups = trimmed.split(/[^\d]+/).filter(Boolean);
  const digits = digitsOf(trimmed);
  // Rango de años o fecha.
  if (/^(19|20)\d{2}\s*[-–/]\s*(19|20)\d{2}$/.test(trimmed)) return "ok";
  if (/^\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{4}$/.test(trimmed)) return "ok";
  if (/^\d{4}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{1,2}$/.test(trimmed)) return "ok";
  // Medida: lleva una unidad justo después.
  if (UNIT_AFTER.test(after)) return "ok";
  // Tallas: todos los grupos de 1 o 2 cifras, después de "talla(s)".
  const smallGroups = groups.every((g) => g.length <= 2);
  if (smallGroups && SIZE_WORDS.test(before)) return "ok";
  // Código de barras en una foto.
  if (fromImage && groups.length === 1 && digits >= 12 && digits <= 14) return "ok";
  // Demasiadas cifras para un teléfono: un código o un número de serie.
  if (digits > 15) return "doubt";
  const near = `${before.slice(-25)} ${after.slice(0, 25)}`;
  if (trimmed.startsWith("+") || CONTACT_WORDS.test(near) || APPS.test(near)) return "block";
  if (/^\(\d{2,4}\)/.test(trimmed)) return "block";
  return "doubt";
}

function classifyText(text, { fromImage = false } = {}) {
  if (typeof text !== "string" || !text.trim()) return "ok";
  if (EMAIL.test(text) || LINK.test(text) || HANDLE.test(text)) return "block";
  let verdict = "ok";
  for (const m of text.matchAll(NUMBER_RUN)) {
    if (digitsOf(m[0]) < 8) continue;
    const before = text.slice(0, m.index);
    const after = text.slice(m.index + m[0].length);
    const v = classifyNumber(m[0], before, after, fromImage);
    if (v === "block") return "block";
    if (v === "doubt") verdict = "doubt";
  }
  if (APPS.test(text)) verdict = "doubt";
  return verdict;
}

module.exports = { classifyText };
