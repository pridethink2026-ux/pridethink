import { useEffect, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { deleteObject, listAll, ref } from "firebase/storage";
import { db } from "./firebase";
import { storage } from "./firebaseStorage";
import { findContactInfo } from "./shopContact";
import { buildSearchWords } from "./productPages";

/*
  shopProducts.js — punto 151, Tienda Fase 1, partes 1B y 1C
  ----------------------------------------------------------
  Productos de una TIENDA, sin datos personales. Viven en
  products/{productId} (desde la 1H, 2026-12-31, son los únicos):
    - guardan "shopId" y "shopName" (el nombre de la tienda), NUNCA
      sellerId, el nombre personal, la identidad ni la foto de perfil;
    - "status" ("draft" | "review" | "published"). La app nunca publica:
      manda a "review" y el SERVIDOR lo pasa a "published" cuando revisó
      esos textos y fotos exactos (functions/shopReview.js). "review" y
      "approvedHash" los escribe solo el servidor;
    - precio en centavos enteros ("priceCents", de 50 a 1 000 000 =
      $0.50 a $10,000) y "currency" USD;
    - "freeShipping" (respuesta obligatoria a "¿Ofreces envío gratis?") y
      el paquete ya empacado: "weightOz" (onzas) y "lengthIn", "widthIn",
      "heightIn" (pulgadas), que Shippo va a pedir para la guía;
    - fotos en shopImages/{shopId}/{productId}/{20 letras y números}.jpg
      (sin uid en la dirección), JPEG vuelto a dibujar por el editor, sin
      EXIF ni ubicación (MultiImageUploader con randomNames lo comprueba);
    - sin vistas, regalos ni reacciones.
  firestore.rules (productoDeTiendaValido) exige la lista CERRADA de
  campos de PRODUCT_FIELDS, todos presentes y bien tipados.

  CAMBIO DE NOMBRE DE LA TIENDA: las reglas exigen que "shopName" sea el
  nombre ACTUAL de la tienda en cada escritura del dueño. Al guardar un
  nombre nuevo, updateShop() (shops.js) llama a syncShopNameInProducts(),
  que actualiza sus productos de a 200 por batch. Si eso se corta (sin
  señal, se cerró la app), "Mi tienda" lo vuelve a llamar al abrirse y
  arregla los que quedaron con el nombre viejo; además, la página del
  producto y la de la tienda muestran siempre el nombre en vivo de
  shops/{shopId}.
*/

export const PRODUCT_TITLE_MIN = 3;
export const PRODUCT_TITLE_MAX = 100;
export const PRODUCT_DESCRIPTION_MAX = 2000;
export const PRODUCT_MANUFACTURER_MAX = 100;
export const PRODUCT_QUANTITY_MAX = 9999;
export const PRICE_MIN_CENTS = 50;
export const PRICE_MAX_CENTS = 1000000;
export const WEIGHT_MAX_OZ = 1120; // 70 lb, el máximo de USPS
export const SIDE_MAX_IN = 108;
export const PRODUCT_PHOTOS_MAX = 5;

// La lista cerrada (igual que camposDeProductoDeTienda en firestore.rules).
export const PRODUCT_FIELDS = [
  "shopId", "shopName", "title", "description", "category", "condition",
  "manufacturer", "isPersonalDesign", "quantity", "priceCents", "currency",
  "freeShipping", "weightOz", "lengthIn", "widthIn", "heightIn", "tier",
  "catalogId", "status", "imageUrls", "searchWords", "createdAt", "updatedAt",
];

export function isShopProduct(product) {
  return !!product && typeof product.shopId === "string";
}

export function isProductPublished(product) {
  return !!product && product.status === "published";
}

// Publicado o esperando la revisión del servidor (el dueño lo ve en
// "Publicados" con su estado).
export function isProductListed(product) {
  return !!product && (product.status === "published" || product.status === "review");
}

const sameMoment = (a, b) => !!a && !!b && (typeof a.isEqual === "function" ? a.isEqual(b) : String(a) === String(b));

// El mensaje para el dueño sobre la revisión de un producto, una tienda o
// un catálogo: { key, where } o null. "where" son las partes a corregir
// (["title", "photo2"]); nunca lo que se encontró.
export function reviewNoticeOf(item, { waiting = false } = {}) {
  if (!item) return null;
  const r = item.review;
  const current = r && sameMoment(r.updatedAt, item.updatedAt);
  if (current && r.status === "blocked") {
    return { key: r.kind === "safety" ? "store.review.blockedSafety" : "store.review.blockedContact", where: r.where || [] };
  }
  if (current && r.status === "doubt") return { key: "store.review.doubt", where: [] };
  if (current && r.status === "limit") return { key: "store.review.limit", where: [] };
  return waiting ? { key: "store.review.pending", where: [] } : null;
}

// "el título y la foto 2"
export function reviewWhereText(where, t) {
  const parts = (where || []).map((w) => {
    const photo = /^photo(\d+)$/.exec(w);
    if (photo) return t("store.review.where.photo", { n: photo[1] });
    return t(`store.review.where.${w}`);
  });
  if (parts.length <= 1) return parts[0] || "";
  return `${parts.slice(0, -1).join(", ")} ${t("store.review.and")} ${parts[parts.length - 1]}`;
}

export function shopImagesPath(shopId, productId) {
  return `shopImages/${shopId}/${productId}`;
}

// "$12.50" para los de tienda; los de antes, como siempre se mostraron.
export function formatProductPrice(product) {
  if (!product) return "";
  if (Number.isInteger(product.priceCents)) return `$${(product.priceCents / 100).toFixed(2)}`;
  return `$${product.price ?? ""}`;
}

// Texto del precio ("12", "12.5", "12,50", "$ 12.50") a centavos enteros,
// sin pasar por decimales de coma flotante. null si no es un precio.
export function parsePriceCents(text) {
  const clean = String(text ?? "").replace(/[\s$]/g, "");
  const m = clean.match(/^(\d{1,7})(?:[.,](\d{1,2}))?$/);
  if (!m) return null;
  const cents = parseInt(m[1], 10) * 100 + parseInt((m[2] || "0").padEnd(2, "0"), 10);
  return cents;
}

export function centsToInput(cents) {
  return Number.isInteger(cents) ? (cents / 100).toFixed(2) : "";
}

// Medida o peso escrito ("14", "14.5", "14,5") a número con 1 decimal.
// null si está vacío o no es un número.
export function parseMeasure(text) {
  const clean = String(text ?? "").trim().replace(",", ".");
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(parseFloat(clean) * 10) / 10;
}

// Peso en libras + onzas (los dos campos del formulario) a onzas.
export function weightToOz(lbText, ozText) {
  const lbEmpty = String(lbText ?? "").trim() === "";
  const ozEmpty = String(ozText ?? "").trim() === "";
  if (lbEmpty && ozEmpty) return null;
  const lb = lbEmpty ? 0 : parseMeasure(lbText);
  const oz = ozEmpty ? 0 : parseMeasure(ozText);
  if (lb === null || oz === null) return null;
  return Math.round((lb * 16 + oz) * 10) / 10;
}

export function ozToWeightInputs(weightOz) {
  if (typeof weightOz !== "number") return { lb: "", oz: "" };
  const lb = Math.floor(weightOz / 16);
  const oz = Math.round((weightOz - lb * 16) * 10) / 10;
  return { lb: lb ? String(lb) : "", oz: oz ? String(oz) : "" };
}

function inRange(value, min, max) {
  return typeof value === "number" && value >= min && value <= max;
}

// Revisa el formulario (ya convertido con buildProductFields). Devuelve
// null o { key, vars } (clave de translations.js) del primer problema.
export function validateShopProduct(f) {
  if (f.title.length < PRODUCT_TITLE_MIN || f.title.length > PRODUCT_TITLE_MAX) {
    return { key: "store.product.errorTitle", vars: { min: PRODUCT_TITLE_MIN, max: PRODUCT_TITLE_MAX } };
  }
  if (findContactInfo(f.title)) return { key: "store.product.errorContactTitle" };
  if (f.description.length > PRODUCT_DESCRIPTION_MAX) {
    return { key: "store.product.errorDescription", vars: { max: PRODUCT_DESCRIPTION_MAX } };
  }
  if (findContactInfo(f.description)) return { key: "store.product.errorContactDescription" };
  if (findContactInfo(f.manufacturer)) return { key: "store.product.errorContactManufacturer" };
  if (!f.category) return { key: "store.product.errorCategory" };
  if (!Number.isInteger(f.priceCents) || f.priceCents < PRICE_MIN_CENTS || f.priceCents > PRICE_MAX_CENTS) {
    return { key: "store.product.errorPrice", vars: { min: "$0.50", max: "$10,000" } };
  }
  if (!Number.isInteger(f.quantity) || f.quantity < 0 || f.quantity > PRODUCT_QUANTITY_MAX) {
    return { key: "store.product.errorQuantity", vars: { max: PRODUCT_QUANTITY_MAX } };
  }
  if (typeof f.freeShipping !== "boolean") return { key: "store.product.errorFreeShipping" };
  if (!inRange(f.weightOz, 0.1, WEIGHT_MAX_OZ)) return { key: "store.product.errorWeight", vars: { max: 70 } };
  if (![f.lengthIn, f.widthIn, f.heightIn].every((v) => inRange(v, 0.1, SIDE_MAX_IN))) {
    return { key: "store.product.errorSize", vars: { max: SIDE_MAX_IN } };
  }
  return null;
}

// Del estado del formulario (textos) a los campos que se guardan (menos
// shopId, shopName, status, createdAt y updatedAt).
export function buildProductFields(form) {
  return {
    title: String(form.title || "").trim().replace(/\s+/g, " "),
    description: String(form.description || "").trim(),
    category: form.category || "",
    condition: form.condition === "used" ? "used" : "new",
    manufacturer: String(form.manufacturer || "").trim(),
    isPersonalDesign: !!form.isPersonalDesign,
    quantity: /^\d+$/.test(String(form.quantity ?? "").trim()) ? parseInt(form.quantity, 10) : NaN,
    priceCents: parsePriceCents(form.price),
    currency: "USD",
    freeShipping: typeof form.freeShipping === "boolean" ? form.freeShipping : null,
    weightOz: weightToOz(form.weightLb, form.weightOz),
    lengthIn: parseMeasure(form.lengthIn),
    widthIn: parseMeasure(form.widthIn),
    heightIn: parseMeasure(form.heightIn),
    tier: form.tier === "prime" ? "prime" : "standard",
    catalogId: form.catalogId || null,
    imageUrls: Array.isArray(form.imageUrls) ? form.imageUrls.slice(0, PRODUCT_PHOTOS_MAX) : [],
    // Búsqueda (productPages.js): sale del título, nunca se escribe a mano.
    searchWords: buildSearchWords(form.title),
  };
}

// Del producto guardado al estado del formulario (para editar).
export function productToForm(p) {
  const weight = ozToWeightInputs(p.weightOz);
  return {
    title: p.title || "",
    description: p.description || "",
    category: p.category || "",
    condition: p.condition || "new",
    manufacturer: p.manufacturer || "",
    isPersonalDesign: !!p.isPersonalDesign,
    quantity: String(p.quantity ?? "1"),
    price: centsToInput(p.priceCents),
    freeShipping: typeof p.freeShipping === "boolean" ? p.freeShipping : null,
    weightLb: weight.lb,
    weightOz: weight.oz,
    lengthIn: p.lengthIn != null ? String(p.lengthIn) : "",
    widthIn: p.widthIn != null ? String(p.widthIn) : "",
    heightIn: p.heightIn != null ? String(p.heightIn) : "",
    tier: p.tier || "standard",
    catalogId: p.catalogId || "",
    imageUrls: Array.isArray(p.imageUrls) ? p.imageUrls : [],
  };
}

// Guarda (crea o edita) un producto de la tienda. `fields` viene de
// buildProductFields y ya pasó validateShopProduct.
// Devuelve el estado que quedó: "draft", "review" o "published".
export async function saveShopProduct({ shop, productId, isNew, fields, status }) {
  const data = {
    ...fields,
    shopId: shop.id,
    shopName: shop.name,
    status: status === "published" ? "review" : "draft",
    updatedAt: serverTimestamp(),
  };
  const productRef = doc(db, "products", productId);
  if (isNew) {
    await setDoc(productRef, { ...data, createdAt: serverTimestamp() });
    return data.status;
  }
  // Ya publicado y sin cambios en lo revisado (por ejemplo, solo el
  // precio o la cantidad): sigue publicado, sin volver a revisión.
  if (status === "published") {
    const current = await getDoc(productRef);
    if (current.exists() && current.data().status === "published" && !changesReviewedContent(current.data(), data)) {
      data.status = "published";
    }
  }
  // shopId y createdAt no cambian (updateDoc deja los que había).
  delete data.shopId;
  await updateDoc(productRef, data);
  return data.status;
}

// Lo que revisa el servidor (igual que cambioLoRevisado en firestore.rules).
export function changesReviewedContent(before, after) {
  const urls = (p) => JSON.stringify(Array.isArray(p.imageUrls) ? p.imageUrls : []);
  return (
    (before.title || "") !== (after.title || "") ||
    (before.description || "") !== (after.description || "") ||
    (before.manufacturer || "") !== (after.manufacturer || "") ||
    (before.shopName || "") !== (after.shopName || "") ||
    urls(before) !== urls(after)
  );
}

// Publicar o pasar a borrador. Lleva el nombre actual de la tienda y las
// palabras de búsqueda (si el producto se había quedado con el nombre
// viejo o era de antes de la búsqueda, se arregla aquí también).
// Publicar es mandar a revisión (el servidor lo publica).
export function setShopProductStatus(product, shop, status) {
  return updateDoc(doc(db, "products", product.id), {
    status: status === "published" ? "review" : "draft",
    shopName: shop.name,
    searchWords: buildSearchWords(product.title),
    updatedAt: serverTimestamp(),
  });
}

// Borra el producto y después sus fotos (si algo falla con las fotos, la
// función cleanupDeletedShopProductImages las borra de respaldo).
export async function deleteShopProduct(product) {
  await deleteDoc(doc(db, "products", product.id));
  try {
    const folder = await listAll(ref(storage, shopImagesPath(product.shopId, product.id)));
    await Promise.all(folder.items.map((item) => deleteObject(item).catch(() => {})));
  } catch (err) {
    console.error("tienda: no se pudieron borrar las fotos", err.code || err.message);
  }
}

// Pone el nombre actual de la tienda en sus productos que tengan otro (ver
// el docstring) y, de paso, las palabras de búsqueda a los que no las
// tienen o las tienen distintas (productos creados antes de la búsqueda).
// De a 200 por batch. Devuelve cuántos cambió.
export async function syncShopNameInProducts(shop) {
  if (!shop?.id || !shop.name) return 0;
  const snap = await getDocs(query(collection(db, "products"), where("shopId", "==", shop.id)));
  const sameWords = (a, b) => Array.isArray(a) && a.length === b.length && a.every((w, i) => w === b[i]);
  const stale = snap.docs
    .map((d) => ({ ref: d.ref, data: d.data(), words: buildSearchWords(d.data().title) }))
    .filter((x) => x.data.shopName !== shop.name || !sameWords(x.data.searchWords, x.words));
  for (let i = 0; i < stale.length; i += 200) {
    const batch = writeBatch(db);
    stale
      .slice(i, i + 200)
      .forEach((x) => {
        const update = { shopName: shop.name, searchWords: x.words, updatedAt: serverTimestamp() };
        // Con otro nombre de tienda, uno publicado vuelve a revisión.
        if (x.data.status === "published" && x.data.shopName !== shop.name) update.status = "review";
        batch.update(x.ref, update);
      });
    await batch.commit();
  }
  return stale.length;
}

function sortNewestFirst(list) {
  return list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

// Productos de una tienda, en vivo. publishedOnly: solo los publicados
// (lo que ve cualquiera); sin él, también los borradores (solo el dueño
// puede pedirlo: las reglas lo rechazan a los demás).
export function useShopProducts(shopId, { publishedOnly = false } = {}) {
  const [state, setState] = useState({ loading: true, products: [] });
  useEffect(() => {
    if (!shopId) {
      setState({ loading: false, products: [] });
      return undefined;
    }
    setState({ loading: true, products: [] });
    const filters = [where("shopId", "==", shopId)];
    if (publishedOnly) filters.push(where("status", "==", "published"));
    return onSnapshot(
      query(collection(db, "products"), ...filters),
      (snap) => setState({ loading: false, products: sortNewestFirst(snap.docs.map((d) => ({ id: d.id, ...d.data() }))) }),
      (err) => {
        console.error("tienda: no se pudieron leer los productos", err.code);
        setState({ loading: false, products: [] });
      }
    );
  }, [shopId, publishedOnly]);
  return state;
}
