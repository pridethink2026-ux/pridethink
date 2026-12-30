import { collection, getDocsFromServer, limit, orderBy, query, startAfter, where } from "firebase/firestore";

/*
  productPages.js — punto 151, Tienda parte 1G (lista por páginas)
  ----------------------------------------------------------------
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

  Filtros en la consulta (revisan TODOS los productos, no solo los
  cargados): categoría y tienda. Necesitan índices compuestos
  (firestore.indexes.json): status + createdAt, status + category +
  createdAt, shopId + status + createdAt.
*/

export const PRODUCT_PAGE_SIZE = 24;

export function productPageQuery(db, { shopId = null, category = null, cursor = null, pageSize = PRODUCT_PAGE_SIZE } = {}) {
  const parts = [];
  if (shopId) parts.push(where("shopId", "==", shopId));
  parts.push(where("status", "==", "published"));
  if (category) parts.push(where("category", "==", category));
  parts.push(orderBy("createdAt", "desc"));
  if (cursor) parts.push(startAfter(cursor));
  parts.push(limit(pageSize + 1));
  return query(collection(db, "products"), ...parts);
}

// { items: [{ id, ...datos }], cursor (el último documento), hasMore }
export async function fetchProductPage(db, options = {}) {
  const pageSize = options.pageSize || PRODUCT_PAGE_SIZE;
  const snap = await getDocsFromServer(productPageQuery(db, { ...options, pageSize }));
  const docs = snap.docs.slice(0, pageSize);
  return {
    items: docs.map((d) => ({ id: d.id, ...d.data() })),
    cursor: docs.length > 0 ? docs[docs.length - 1] : options.cursor || null,
    hasMore: snap.docs.length > pageSize,
  };
}
