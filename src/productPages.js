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
  VARIANTES (del lado de quien busca, sin cambiar lo guardado ni las
  reglas): cada palabra buscada se prueba también en singular y plural,
  en español e inglés ("tazas" ↔ "taza", "luz" ↔ "luces", "box" ↔
  "boxes", "candy" ↔ "candies") y con o sin ñ ("muneca" ↔ "muñeca"):
  searchVariants. Un producto tiene la palabra si alguna palabra de su
  título es una de sus variantes.
  Firestore solo deja buscar UNA palabra por consulta, así que con varias
  palabras: se busca en Firestore la más larga (la que menos productos
  suele tener) con TODAS sus variantes a la vez (array-contains-any, hasta
  30; usa el mismo índice que array-contains) y las demás se revisan en el
  teléfono en cada producto que llega; si con eso no se juntan 24, se pide la página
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

export const SEARCH_VARIANTS_MAX = 30; // tope de array-contains-any

// Singular y plural de una palabra ya normalizada, en español e inglés.
// Sobran variantes que no son palabras ("flore" de "flores"): no hacen
// daño, ningún título las tiene.
function pluralVariants(w) {
  const out = [w];
  const last = w[w.length - 1];
  if ("aeiou".includes(last)) out.push(`${w}s`); // taza → tazas, vela → velas
  else if (last === "z") out.push(`${w.slice(0, -1)}ces`); // luz → luces
  else if (last === "y") out.push(`${w}s`, `${w.slice(0, -1)}ies`); // toy → toys, candy → candies
  else if (/(s|x|sh|ch)$/.test(w)) out.push(`${w}es`); // box → boxes, glass → glasses
  else out.push(`${w}es`, `${w}s`); // flor → flores, mug → mugs
  if (w.endsWith("ces")) out.push(`${w.slice(0, -3)}z`); // luces → luz
  if (w.endsWith("ies")) out.push(`${w.slice(0, -3)}y`); // candies → candy
  if (w.endsWith("es")) out.push(w.slice(0, -2)); // flores → flor, boxes → box
  if (w.endsWith("s")) out.push(w.slice(0, -1)); // tazas → taza, mugs → mug
  return out;
}

// Con y sin ñ: "muneca" → "muñeca" (cada n por separado y todas juntas),
// "muñeca" → "muneca" (por si el vendedor la escribió sin ñ).
function enieVariants(w) {
  const out = [w];
  if (w.includes("ñ")) out.push(w.replace(/ñ/g, "n"));
  const ns = [...w].map((c, i) => (c === "n" ? i : -1)).filter((i) => i >= 0);
  if (ns.length > 0 && ns.length <= 4) {
    for (const i of ns) out.push(`${w.slice(0, i)}ñ${w.slice(i + 1)}`);
    if (ns.length > 1) out.push(w.replace(/n/g, "ñ"));
  }
  return out;
}

// Todas las formas en que una palabra buscada puede estar en un título
// (ver arriba). La palabra tal cual va primero; hasta 30, de 2 letras o más.
export function searchVariants(word) {
  const out = new Set([word]);
  for (const e of enieVariants(word)) for (const v of pluralVariants(e)) if (v.length >= 2) out.add(v);
  return [...out].slice(0, SEARCH_VARIANTS_MAX);
}

// ¿El producto tiene TODAS las palabras buscadas (enteras, o alguna de sus
// variantes) en su título?
export function productMatchesWords(product, words) {
  const titleWords = new Set(usefulWords(product.title));
  return words.every((q) => searchVariants(q).some((v) => titleWords.has(v)));
}

// searchAny: lista de palabras (las variantes de una buscada); el producto
// tiene que tener al menos una.
export function productPageQuery(db, { shopId = null, category = null, searchAny = null, cursor = null, pageSize = PRODUCT_PAGE_SIZE } = {}) {
  const parts = [];
  if (shopId) parts.push(where("shopId", "==", shopId));
  parts.push(where("status", "==", "published"));
  if (category) parts.push(where("category", "==", category));
  if (searchAny && searchAny.length > 0) parts.push(where("searchWords", "array-contains-any", searchAny));
  parts.push(orderBy("createdAt", "desc"));
  if (cursor) parts.push(startAfter(cursor));
  parts.push(limit(pageSize + 1));
  return query(collection(db, "products"), ...parts);
}

async function fetchRawPage(db, options, pageSize) {
  const snap = await getDocsFromServer(productPageQuery(db, { ...options, pageSize }));
  const docs = snap.docs.slice(0, pageSize);
  return {
    items: docs.map((d) => ({ ...d.data(), id: d.id })), // el id del documento siempre gana
    cursor: docs.length > 0 ? docs[docs.length - 1] : options.cursor || null,
    hasMore: snap.docs.length > pageSize,
  };
}

// { items: [{ id, ...datos }], cursor (el último documento revisado), hasMore }
// options: { shopId, category, words (de parseSearchQuery), hiddenShopIds
// (Set o lista: tiendas que oculté, 1F-1), cursor, pageSize }
// Con búsqueda o con tiendas ocultas, lo que no sirve se descarta aquí y,
// si no se juntan 24, se pide la página siguiente sola (hasta
// SEARCH_SCAN_MAX por vez; el final de la lista sigue pidiendo).
export async function fetchProductPage(db, options = {}) {
  const pageSize = options.pageSize || PRODUCT_PAGE_SIZE;
  const words = options.words || [];
  const hidden = new Set(options.hiddenShopIds || []);
  const base = { shopId: options.shopId, category: options.category };
  if (words.length === 0 && hidden.size === 0) return fetchRawPage(db, { ...base, cursor: options.cursor }, pageSize);

  // La más larga va a Firestore; el resto se revisa aquí.
  const searchWord = words.length > 0 ? [...words].sort((a, b) => b.length - a.length)[0] : null;
  const searchAny = searchWord ? searchVariants(searchWord) : null;
  const others = words.filter((w) => w !== searchWord);
  const keep = (p) => !hidden.has(p.shopId) && productMatchesWords(p, others);
  const items = [];
  let cursor = options.cursor || null;
  let hasMore = true;
  for (let scanned = 0; scanned < SEARCH_SCAN_MAX && hasMore && items.length < pageSize; scanned += 1) {
    const raw = await fetchRawPage(db, { ...base, searchAny, cursor }, pageSize);
    for (const p of raw.items) if (keep(p)) items.push(p);
    cursor = raw.cursor;
    hasMore = raw.hasMore;
  }
  // Si se juntaron más de 24 en la última página de Firestore, se muestran
  // todos (no se cortan: el cursor ya pasó por ellos).
  return { items, cursor, hasMore };
}
