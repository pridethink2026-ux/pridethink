import { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  doc,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "./firebase";
import { findContactInfo } from "./shopContact";

/*
  shopCatalogs.js — catálogos de una tienda (2026-12-31)
  -------------------------------------------------------
  Un catálogo agrupa productos de UNA tienda. Vive en catalogs/{id} con
  exactamente estos campos: shopId, name, description, productCount,
  createdAt y updatedAt. Nunca lleva el uid ni el nombre de la persona.
  Solo el dueño de la tienda lo lee (firestore.rules), y un producto solo
  puede estar en un catálogo de su misma tienda.

  Nombre y descripción: sin teléfonos, correos, enlaces ni @usuarios
  (findContactInfo, el mismo aviso que en los productos). Por ahora lo
  revisa solo la app, igual que en los productos.
*/

export const CATALOG_NAME_MAX = 60;
export const CATALOG_DESCRIPTION_MAX = 500;

// Devuelve la clave de translations.js del error, o null si está bien.
export function validateCatalog({ name, description }) {
  const n = (name || "").trim();
  const d = (description || "").trim();
  if (!n) return "store.mine.catalogErrorName";
  if (n.length > CATALOG_NAME_MAX) return "store.mine.catalogErrorNameLong";
  if (d.length > CATALOG_DESCRIPTION_MAX) return "store.mine.catalogErrorDescriptionLong";
  if (findContactInfo(n)) return "store.mine.catalogErrorContactName";
  if (findContactInfo(d)) return "store.mine.catalogErrorContactDescription";
  return null;
}

export function createShopCatalog(shop, { name, description }) {
  return addDoc(collection(db, "catalogs"), {
    shopId: shop.id,
    name: name.trim(),
    description: (description || "").trim(),
    productCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// Suma o resta productos a la cuenta del catálogo.
export function changeCatalogCount(catalogId, delta) {
  return updateDoc(doc(db, "catalogs", catalogId), {
    productCount: increment(delta),
    updatedAt: serverTimestamp(),
  });
}

// Los catálogos de mi tienda, en vivo y del más nuevo al más viejo.
export function useShopCatalogs(shopId) {
  const [catalogs, setCatalogs] = useState([]);
  useEffect(() => {
    if (!shopId) {
      setCatalogs([]);
      return undefined;
    }
    const q = query(collection(db, "catalogs"), where("shopId", "==", shopId));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setCatalogs(list);
      },
      () => setCatalogs([])
    );
  }, [shopId]);
  return catalogs;
}
