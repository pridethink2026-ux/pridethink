import { collection, getDocsFromServer, limit, orderBy, query, startAfter, where } from "firebase/firestore";

/*
  productPages.js — punto 151, Tienda partes 1G (lista por páginas) y
  búsqueda (opción A de Ernesto, 2026-12-30)
  -------------------------------------------------------------------
  Productos de tienda PUBLICADOS, de 24 en 24, del más nuevo al más viejo.
  Sin React (lo usa useProductPages.js y las pruebas del emulador, que
  importan este mismo archivo).

  SIN REPETIR NI SALTARSE NINGUNO: orderBy("createdAt", "desc") y la página
  siguiente arranca DESPUÉS del último documento de la anterior
  (startAfter con el documento, no con la fecha): Firestore desempata por
  el id, así que dos productos con la misma hora tampoco se repiten ni se
  pierden. createdAt nunca cambia (firestore.rules).

  getDocsFromServer y no getDocs: con la caché del teléfono (firebase.js),
  sin señal getDocs podría devolver una página incompleta o vacía y
  parecería que "no hay más". Así, sin señal da error y la app ofrece
  "Reintentar".

  Pide una de más (25) para saber si hay otra página sin hacer otra
  consulta.

  BÚSQUEDA: cada producto guarda "searchWords", las palabras ENTERAS de
  su TÍTULO en minúsculas y sin acentos (la ñ se queda: "año" no es
  "ano"), sin repetir y sin palabras vacías ("de", "la", "the"…), hasta
  SEARCH_WORDS_MAX (30; un título de 100 letras tiene como mucho 33
  palabras de 2 letras). firestore.rules comprueba que todas sean palabras
  del título (así nadie mete palabras que no están en su título). Solo
  palabras enteras, no comienzos ("taz" no encuentra "taza"): revisar
  comienzos una por una en las reglas pasaba el tope de 1000 operaciones
  que Firestore permite por escritura.
  Firestore solo deja buscar UNA palabra por consulta (array-contains), así
  que con varias palabras: se busca en Firestore la más larga (la que
  menos productos suele tener) y las demás se revisan en el teléfono en
  cada producto que llega; si con eso no se juntan 24, se pide la página
  siguiente de Firestore, hasta SEARCH_SCAN_MAX páginas por vez. Así nunca
  se salta ninguno (se recorre en orden todo lo que tiene esa palabra) y
  cada producto mostrado tiene TODAS las palabras.

  Índices compuestos (firestore.indexes.json): status + createdAt, status +
  category + createdAt, shopId + status + createdAt, status + searchWords
  + createdAt y status + category + searchWords + createdAt.
*/

export const PRODUCT_PAGE_SIZE = 24;
export const SEARCH_WORDS_MAX = 30; // igual que palabrasDeBusquedaValidas en firestore.rules
export const SEARCH_SCAN_MAX = 8; // páginas de Firestore por cada "ver más" al buscar

// Palabras que no sirven para buscar (no se guardan ni se buscan).
const STOP_WORDS = new Set([
  "de", "la", "el", "los", "las", "un", "una", "y", "o", "en", "con", "para", "por", "del", "al", "su",
  "the", "and", "of", "for", "with", "to", "in", "an", "or",
]);

// Igual que palabrasDeTitulo en firestore.rules: minúsculas, sin acentos
// (la ñ se queda) y todo lo que no sea letra o número pasa a espacio.
export function normalizeSearchText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[áàâäã]/g, "a")
    .replace(/[éèêë]/g, "e")
    .replace(/[íìîï]/g, "i")
    .replace(/[óòôöõ]/g, "o")
    .replace(/[úùûü]/g, "u")
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();
}

function usefulWords(text) {
  return normalizeSearchText(text)
    .split(" ")
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

// Lo que se guarda en "searchWords" (ver arriba).
export function buildSearchWords(title) {
  return [...new Set(usefulWords(title))].slice(0, SEARCH_WORDS_MAX);
}

// Las palabras de lo que se escribió en el buscador, sin repetir.
// [] = no hay nada que buscar.
export function parseSearchQuery(text) {
  return [...new Set(usefulWords(text))];
}

// ¿El producto tiene TODAS las palabras buscadas (enteras) en su título?
export function productMatchesWords(product, words) {
  const titleWords = new Set(usefulWords(product.title));
  return words.every((q) => titleWords.has(q));
}

export function productPageQuery(db, { shopId = null, category = null, searchWord = null, cursor = null, pageSize = PRODUCT_PAGE_SIZE } = {}) {
  const parts = [];
  if (shopId) parts.push(where("shopId", "==", shopId));
  parts.push(where("status", "==", "published"));
  if (category) parts.push(where("category", "==", category));
  if (searchWord) parts.push(where("searchWords", "array-contains", searchWord));
  parts.push(orderBy("createdAt", "desc"));
  if (cursor) parts.push(startAfter(cursor));
  parts.push(limit(pageSize + 1));
  return query(collection(db, "products"), ...parts);
}

async function fetchRawPage(db, options, pageSize) {
  const snap = await getDocsFromServer(productPageQuery(db, { ...options, pageSize }));
  const docs = snap.docs.slice(0, pageSize);
  return {
    items: docs.map((d) => ({ id: d.id, ...d.data() })),
    cursor: docs.length > 0 ? docs[docs.length - 1] : options.cursor || null,
    hasMore: snap.docs.length > pageSize,
  };
}

// { items: [{ id, ...datos }], cursor (el último documento revisado), hasMore }
// options: { shopId, category, words (de parseSearchQuery), cursor, pageSize }
export async function fetchProductPage(db, options = {}) {
  const pageSize = options.pageSize || PRODUCT_PAGE_SIZE;
  const words = options.words || [];
  if (words.length === 0) return fetchRawPage(db, { ...options, words: undefined }, pageSize);

  // La más larga va a Firestore; el resto se revisa aquí.
  const searchWord = [...words].sort((a, b) => b.length - a.length)[0];
  const others = words.filter((w) => w !== searchWord);
  const items = [];
  let cursor = options.cursor || null;
  let hasMore = true;
  for (let scanned = 0; scanned < SEARCH_SCAN_MAX && hasMore && items.length < pageSize; scanned += 1) {
    const raw = await fetchRawPage(db, { shopId: options.shopId, category: options.category, searchWord, cursor }, pageSize);
    for (const p of raw.items) if (productMatchesWords(p, others)) items.push(p);
    cursor = raw.cursor;
    hasMore = raw.hasMore;
  }
  // Si se juntaron más de 24 en la última página de Firestore, se muestran
  // todos (no se cortan: el cursor ya pasó por ellos).
  return { items, cursor, hasMore };
}
