import { useEffect, useState } from "react";
import { collection, doc, getDoc, onSnapshot, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "./firebase";
import { findContactInfo } from "./shopContact";
import { syncShopNameInProducts } from "./shopProducts";

/*
  shops.js — punto 151, Tienda Fase 1, parte 1A (crear la tienda)
  ---------------------------------------------------------------
  Se vende con un NOMBRE DE TIENDA, sin datos personales (decisión de
  Ernesto). Lo público nunca guarda el uid del dueño:

    shops/{shopId}         público (cualquiera con sesión lo lee):
                           { name, nameKey, description, logoUrl, status,
                             createdAt, updatedAt }
    shopOwners/{shopId}    privado, lo lee solo el dueño: { ownerUid, createdAt }
    shopByOwner/{uid}      privado, lo lee solo el dueño: { shopId, createdAt }
                           (una tienda por cuenta: nunca se cambia ni se borra)
    shopNames/{nameKey}    { shopId }: reserva el nombre (no hay dos tiendas
                           con el mismo). Se puede pedir uno por su nombre,
                           no listarlos.

  shopId es un id aleatorio de Firestore: no se puede sacar el uid de él.
  Las cuatro cosas se crean en UN batch y firestore.rules comprueba que
  coincidan entre sí (getAfter). "status" lo crea la app en "active" y
  solo Pridethink lo cambia (consola). Pridethink ve al dueño de una
  tienda abriendo shopOwners/{shopId} en la consola.

  nameKey = el nombre en minúsculas (firestore.rules: name.lower()), así
  "Luna" y "luna" no pueden ser dos tiendas.

  Teléfonos, correos, enlaces y @usuarios: la app avisa antes de guardar
  (shopContact.js); el filtro del servidor va en su fase.
*/

// INTERRUPTOR de las partes 1A, 1B y 1C (decisión de Ernesto,
// 2026-12-30): APAGADO para todos. Apagado, no se ve la tarjeta "Crea tu
// tienda", no se lee nada de las colecciones de tiendas, los productos se
// crean como antes y la lista no muestra los productos de tienda.
// Encendido: para publicar hace falta la tienda y los productos nuevos son
// de tienda (shopProducts.js). Para probarlo en tu
// computadora, arrancar la app con la variable REACT_APP_SHOPS_1A=1
// (PowerShell: $env:REACT_APP_SHOPS_1A="1"; npm start). Vercel no la
// tiene, así que la app publicada sigue igual. Al terminar la 1B se
// cambia esta línea a `true` (o se quita el interruptor).
export const SHOPS_ENABLED = process.env.REACT_APP_SHOPS_1A === "1";

export const SHOP_NAME_MIN = 3;
export const SHOP_NAME_MAX = 40;
export const SHOP_DESCRIPTION_MAX = 500;
// Mismos caracteres que cierra firestore.rules (nombreDeTiendaValido).
const NAME_FORBIDDEN = /[@/:<>]/;

export class ShopNameTakenError extends Error {
  constructor() {
    super("nombre de tienda ocupado");
  }
}

// Sin espacios al principio ni al final y sin espacios dobles.
export function normalizeShopName(name) {
  return (name || "").replace(/\s+/g, " ").trim();
}

export function shopNameKey(name) {
  return normalizeShopName(name).toLowerCase();
}

export function normalizeShopDescription(description) {
  return (description || "").trim();
}

// Devuelve la clave de translations.js del primer problema, o null.
export function validateShop({ name, description }) {
  const n = normalizeShopName(name);
  const d = normalizeShopDescription(description);
  if (n.length < SHOP_NAME_MIN || n.length > SHOP_NAME_MAX) return "store.shop.errorNameLength";
  if (NAME_FORBIDDEN.test(n) || /^__.*__$/.test(n)) return "store.shop.errorNameChars";
  if (findContactInfo(n)) return "store.shop.errorContactName";
  if (d.length > SHOP_DESCRIPTION_MAX) return "store.shop.errorDescriptionLength";
  if (findContactInfo(d)) return "store.shop.errorContactDescription";
  return null;
}

async function nameIsFree(nameKey, myShopId = null) {
  const snap = await getDoc(doc(db, "shopNames", nameKey));
  return !snap.exists() || snap.data().shopId === myShopId;
}

// Crea la tienda de `uid`. Devuelve el shopId. Lanza ShopNameTakenError si
// el nombre ya es de otra tienda.
export async function createShop(uid, { name, description }) {
  const cleanName = normalizeShopName(name);
  const nameKey = shopNameKey(name);
  if (!(await nameIsFree(nameKey))) throw new ShopNameTakenError();

  const shopRef = doc(collection(db, "shops"));
  const batch = writeBatch(db);
  batch.set(shopRef, {
    name: cleanName,
    nameKey,
    description: normalizeShopDescription(description),
    logoUrl: "",
    status: "active",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "shopOwners", shopRef.id), { ownerUid: uid, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopByOwner", uid), { shopId: shopRef.id, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopNames", nameKey), { shopId: shopRef.id });
  await batch.commit();
  return shopRef.id;
}

// Cambia nombre y descripción. Si cambia el nombre (no solo mayúsculas y
// minúsculas), reserva el nuevo y libera el viejo en el mismo batch.
export async function updateShop(shop, { name, description }) {
  const cleanName = normalizeShopName(name);
  const nameKey = shopNameKey(name);
  const batch = writeBatch(db);
  if (nameKey !== shop.nameKey) {
    if (!(await nameIsFree(nameKey, shop.id))) throw new ShopNameTakenError();
    batch.set(doc(db, "shopNames", nameKey), { shopId: shop.id });
    batch.delete(doc(db, "shopNames", shop.nameKey));
  }
  batch.update(doc(db, "shops", shop.id), {
    name: cleanName,
    nameKey,
    description: normalizeShopDescription(description),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  // 1B: el nombre nuevo también en sus productos (ver shopProducts.js). Si
  // falla, "Mi tienda" lo vuelve a intentar al abrirse.
  if (cleanName !== shop.name) {
    syncShopNameInProducts({ id: shop.id, name: cleanName }).catch((err) =>
      console.error("tienda: no se pudo actualizar el nombre en los productos", err.code || err.message)
    );
  }
}

// logoUrl: la dirección de descarga de shopLogos/{shopId}/logo-{hora}.jpg,
// o "" para quitarlo (ShopLogoPicker.jsx).
export function setShopLogo(shopId, logoUrl) {
  return updateDoc(doc(db, "shops", shopId), { logoUrl, updatedAt: serverTimestamp() });
}

// Mi tienda, en vivo: { loading, shop } (shop = { id, ...datos } o null).
// Primero shopByOwner/{uid} (privado) y después shops/{shopId}.
export function useMyShop(uid) {
  const [shopId, setShopId] = useState(undefined); // undefined = cargando
  const [shop, setShop] = useState(undefined);

  useEffect(() => {
    setShopId(undefined);
    if (!uid) return undefined;
    return onSnapshot(
      doc(db, "shopByOwner", uid),
      (snap) => setShopId(snap.exists() ? snap.data().shopId : null),
      (err) => {
        console.error("tienda: no se pudo leer shopByOwner", err.code);
        setShopId(null);
      }
    );
  }, [uid]);

  useEffect(() => {
    setShop(undefined);
    if (shopId === undefined) return undefined;
    if (!shopId) {
      setShop(null);
      return undefined;
    }
    return onSnapshot(
      doc(db, "shops", shopId),
      (snap) => setShop(snap.exists() ? { id: snap.id, ...snap.data() } : null),
      (err) => {
        console.error("tienda: no se pudo leer la tienda", err.code);
        setShop(null);
      }
    );
  }, [shopId]);

  return { loading: !uid || shop === undefined, shop: shop || null };
}

// Una tienda cualquiera (la página pública de la tienda, el producto), en
// vivo. undefined = cargando, null = no existe o no se pudo leer.
export function useShop(shopId) {
  const [shop, setShop] = useState(undefined);
  useEffect(() => {
    setShop(undefined);
    if (!shopId) {
      setShop(null);
      return undefined;
    }
    return onSnapshot(
      doc(db, "shops", shopId),
      (snap) => setShop(snap.exists() ? { id: snap.id, ...snap.data() } : null),
      () => setShop(null)
    );
  }, [shopId]);
  return shop;
}
