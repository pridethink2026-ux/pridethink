/*
  Pruebas de los catálogos de una tienda (2026-12-31). El catálogo lleva
  el shopId (nunca el uid), con una lista cerrada de campos y sin cuenta
  de productos (la app los cuenta), y un producto solo puede estar en un
  catálogo de su misma tienda. Los documentos se
  arman igual que src/shopCatalogs.js y src/shopProducts.js.
*/
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { autoId, getTestEnv, uid } from "./helpers.mjs";
import { importSrc } from "../../scripts/import-src.mjs";

const { buildSearchWords } = await importSrc("productPages");
const { findContactInfo } = await importSrc("shopContact");

let env;
before(async () => {
  env = await getTestEnv();
});
after(async () => {
  await env.cleanup();
});

const dbOf = (who) => (who ? env.authenticatedContext(who).firestore() : env.unauthenticatedContext().firestore());
const asAdmin = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));

// assertFails / assertSucceeds con una etiqueta, para saber qué caso fue.
const labeled = (check) => async (label, promise) => {
  try {
    return await check(promise);
  } catch (err) {
    throw new Error(`${label}: ${err.message}`);
  }
};
const fails = labeled(assertFails);
const passes = labeled(assertSucceeds);

async function makeShop(owner, name = `Tienda ${uid("n")}`) {
  const shopId = autoId();
  const nameKey = name.toLowerCase();
  const db = dbOf(owner);
  const batch = writeBatch(db);
  batch.set(doc(db, "shops", shopId), {
    name, nameKey, description: "", logoUrl: "", status: "active", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "shopOwners", shopId), { ownerUid: owner, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopByOwner", owner), { shopId, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopNames", nameKey), { shopId });
  await assertSucceeds(batch.commit());
  return { shopId, name, nameKey, owner };
}

// Como createShopCatalog() en shopCatalogs.js.
const catalogData = (shop, over = {}) => ({
  shopId: shop.shopId,
  name: "Verano",
  description: "Lo de esta temporada",
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...over,
});

async function makeCatalog(shop, over = {}) {
  const id = autoId();
  await assertSucceeds(setDoc(doc(dbOf(shop.owner), "catalogs", id), catalogData(shop, over)));
  return id;
}

const productData = (shop, over = {}) => ({
  shopId: shop.shopId, shopName: shop.name, title: "Taza", description: "", category: "Artesanías", condition: "new",
  manufacturer: "", isPersonalDesign: true, quantity: 3, priceCents: 1250, currency: "USD", freeShipping: false,
  weightOz: 14.5, lengthIn: 6, widthIn: 6, heightIn: 5.5, tier: "standard", catalogId: null, status: "draft",
  imageUrls: [], searchWords: buildSearchWords("Taza"), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  ...over,
});

async function makeProduct(shop, over = {}) {
  const id = autoId();
  await assertSucceeds(setDoc(doc(dbOf(shop.owner), "products", id), productData(shop, over)));
  return id;
}

const touch = (over) => ({ ...over, updatedAt: serverTimestamp() });

describe("Catálogos — lo que DEBE PASAR", () => {
  it("el dueño crea, lista, lee, renombra y borra; el documento no lleva el uid", async () => {
    const shop = await makeShop(uid("ana"));
    const db = dbOf(shop.owner);
    const id = await makeCatalog(shop);
    const list = await assertSucceeds(getDocs(query(collection(db, "catalogs"), where("shopId", "==", shop.shopId))));
    assert.deepEqual(list.docs.map((d) => d.id), [id]);
    const data = (await assertSucceeds(getDoc(doc(db, "catalogs", id)))).data();
    assert.deepEqual(Object.keys(data).sort(), ["createdAt", "description", "name", "shopId", "updatedAt"]);
    assert.ok(!JSON.stringify(data).includes(shop.owner), "el uid aparece en el catálogo");
    await assertSucceeds(updateDoc(doc(db, "catalogs", id), touch({ name: "Invierno", description: "" })));
    await assertSucceeds(deleteDoc(doc(db, "catalogs", id)));
  });

  it("los tamaños justos: nombre de 1 y de 60, descripción vacía y de 500", async () => {
    const shop = await makeShop(uid("ana"));
    await makeCatalog(shop, { name: "a", description: "" });
    await makeCatalog(shop, { name: "a".repeat(60), description: "b".repeat(500) });
  });

  it("un producto entra en un catálogo de su tienda, cambia a otro y sale", async () => {
    const shop = await makeShop(uid("ana"));
    const db = dbOf(shop.owner);
    const a = await makeCatalog(shop);
    const b = await makeCatalog(shop, { name: "Otro" });
    const pid = await makeProduct(shop, { catalogId: a });
    await passes("cambiar a b", updateDoc(doc(db, "products", pid), touch({ catalogId: b })));
    await passes("sin catálogo", updateDoc(doc(db, "products", pid), touch({ catalogId: null })));
    await passes("volver a a", updateDoc(doc(db, "products", pid), touch({ catalogId: a })));
    // Mi tienda cuenta los productos de cada catálogo con la consulta por
    // tienda que ya hace (también los borradores).
    const mine = await getDocs(query(collection(db, "products"), where("shopId", "==", shop.shopId)));
    assert.equal(mine.docs.filter((d) => d.data().catalogId === a).length, 1);
    assert.equal(mine.docs.filter((d) => d.data().catalogId === b).length, 0);
  });

  it("un producto cuyo catálogo ya no existe se puede seguir editando", async () => {
    const shop = await makeShop(uid("ana"));
    const db = dbOf(shop.owner);
    const cat = await makeCatalog(shop);
    const pid = await makeProduct(shop, { catalogId: cat });
    await assertSucceeds(deleteDoc(doc(db, "catalogs", cat)));
    await assertSucceeds(updateDoc(doc(db, "products", pid), touch({ quantity: 9 })));
  });

  it("renombrar la tienda con 30 productos en 30 catálogos distintos, en un batch", async () => {
    const shop = await makeShop(uid("ana"));
    const db = dbOf(shop.owner);
    const ids = await Promise.all(
      Array.from({ length: 30 }, async () => makeProduct(shop, { catalogId: await makeCatalog(shop) }))
    );
    const name = `Nueva ${uid("n")}`;
    const nameKey = name.toLowerCase();
    const batch = writeBatch(db);
    batch.set(doc(db, "shopNames", nameKey), { shopId: shop.shopId });
    batch.delete(doc(db, "shopNames", shop.nameKey));
    batch.update(doc(db, "shops", shop.shopId), touch({ name, nameKey }));
    for (const id of ids) batch.update(doc(db, "products", id), touch({ shopName: name }));
    await assertSucceeds(batch.commit());
  });
});

describe("Catálogos — lo que DEBE FALLAR", () => {
  it("otra persona (con su propia tienda) o sin sesión: leer, listar, crear, editar, sumar o borrar", async () => {
    const shop = await makeShop(uid("ana"));
    const id = await makeCatalog(shop);
    const beto = uid("beto");
    await makeShop(beto);
    for (const [who, db] of [["otra persona", dbOf(beto)], ["sin sesión", dbOf(null)]]) {
      const ref = doc(db, "catalogs", id);
      await fails(`${who}: leer`, getDoc(ref));
      await fails(`${who}: listar los de la tienda`, getDocs(query(collection(db, "catalogs"), where("shopId", "==", shop.shopId))));
      await fails(`${who}: listar todos`, getDocs(collection(db, "catalogs")));
      await fails(`${who}: crear`, setDoc(doc(db, "catalogs", autoId()), catalogData(shop)));
      await fails(`${who}: editar`, updateDoc(ref, touch({ name: "Robado" })));
      await fails(`${who}: borrar`, deleteDoc(ref));
    }
  });

  it("un campo de más (uid, nombre personal…), al crear o al editar", async () => {
    const shop = await makeShop(uid("ana"));
    const db = dbOf(shop.owner);
    const id = await makeCatalog(shop);
    for (const extra of [{ sellerId: shop.owner }, { ownerUid: shop.owner }, { sellerName: "Ana" }, { imageUrl: "" }, { expireAt: new Date() }, { productCount: 0 }]) {
      const label = Object.keys(extra)[0];
      await fails(`crear con ${label}`, setDoc(doc(db, "catalogs", autoId()), catalogData(shop, extra)));
      await fails(`editar con ${label}`, updateDoc(doc(db, "catalogs", id), touch(extra)));
    }
    const old = { name: "Viejo", description: "", sellerId: shop.owner, productCount: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await fails("con la forma de antes", setDoc(doc(db, "catalogs", autoId()), old));
  });

  it("un campo de menos, al crear o al editar", async () => {
    const shop = await makeShop(uid("ana"));
    const db = dbOf(shop.owner);
    const id = await makeCatalog(shop);
    for (const field of Object.keys(catalogData(shop))) {
      const data = catalogData(shop);
      delete data[field];
      await fails(`crear sin ${field}`, setDoc(doc(db, "catalogs", autoId()), data));
      await fails(`quitar ${field}`, updateDoc(doc(db, "catalogs", id), { ...touch({}), [field]: deleteField() }));
    }
  });

  it("nombre vacío, de espacios o de 61; descripción de 501; otros tipos", async () => {
    const shop = await makeShop(uid("ana"));
    const db = dbOf(shop.owner);
    const id = await makeCatalog(shop);
    for (const bad of [
      { name: "" }, { name: "   " }, { name: "a".repeat(61) }, { name: 7 }, { name: null }, { name: ["a"] },
      { description: "b".repeat(501) }, { description: null }, { description: { a: 1 } },
      { updatedAt: new Date(2020, 0, 1) },
    ]) {
      const label = JSON.stringify(bad).slice(0, 50);
      await fails(`crear ${label}`, setDoc(doc(db, "catalogs", autoId()), catalogData(shop, bad)));
      await fails(`editar ${label}`, updateDoc(doc(db, "catalogs", id), { ...touch({}), ...bad }));
    }
    await fails("crear con otra fecha", setDoc(doc(db, "catalogs", autoId()), catalogData(shop, { createdAt: new Date(2020, 0, 1) })));
    await fails("un id que no es automático", setDoc(doc(db, "catalogs", "mi-catalogo"), catalogData(shop)));
  });

  it("pasar el catálogo a otra tienda, cambiar su fecha, una tienda que no existe o el uid como shopId", async () => {
    const shop = await makeShop(uid("ana"));
    const other = await makeShop(uid("beto"));
    const db = dbOf(shop.owner);
    const id = await makeCatalog(shop);
    await fails("cambiar de tienda", updateDoc(doc(db, "catalogs", id), touch({ shopId: other.shopId })));
    await fails("cambiar la fecha", updateDoc(doc(db, "catalogs", id), touch({ createdAt: new Date(2020, 0, 1) })));
    await fails("tienda que no existe", setDoc(doc(db, "catalogs", autoId()), catalogData({ shopId: autoId() })));
    await fails("uid como shopId", setDoc(doc(db, "catalogs", autoId()), catalogData({ shopId: shop.owner })));
  });

  it("alguien sin tienda crea un catálogo con la tienda de otra persona", async () => {
    const shop = await makeShop(uid("ana"));
    await assertFails(setDoc(doc(dbOf(uid("sinTienda")), "catalogs", autoId()), catalogData(shop)));
  });

  it("crear un catálogo con la tienda en pausa", async () => {
    const shop = await makeShop(uid("ana"));
    await asAdmin((db) => updateDoc(doc(db, "shops", shop.shopId), { status: "paused" }));
    await assertFails(setDoc(doc(dbOf(shop.owner), "catalogs", autoId()), catalogData(shop)));
  });

  it("un producto en un catálogo de otra tienda, de los de antes, que no existe o mal escrito", async () => {
    const shop = await makeShop(uid("ana"));
    const db = dbOf(shop.owner);
    const mine = await makeCatalog(shop);
    const foreign = await makeCatalog(await makeShop(uid("beto")));
    const old = autoId();
    await asAdmin((adb) => setDoc(doc(adb, "catalogs", old), { name: "Viejo", description: "", sellerId: shop.owner, productCount: 0 }));
    const plain = await makeProduct(shop);
    const inMine = await makeProduct(shop, { catalogId: mine });
    for (const [label, catalogId] of [["de otra tienda", foreign], ["de los de antes", old], ["que no existe", autoId()], ["con barra", `x/${mine}`], ["vacío", ""], ["número", 7]]) {
      await fails(`crear: ${label}`, setDoc(doc(db, "products", autoId()), productData(shop, { catalogId })));
      await fails(`editar uno sin catálogo: ${label}`, updateDoc(doc(db, "products", plain), touch({ catalogId })));
      await fails(`cambiar de catálogo: ${label}`, updateDoc(doc(db, "products", inMine), touch({ catalogId })));
    }
  });
});

describe("Catálogos — el aviso de contactos (lo revisa la app)", () => {
  // validateCatalog tal como está en src/shopCatalogs.js (ese archivo usa
  // React y Firebase, así que se toma solo esta parte).
  const source = readFileSync(new URL("../../src/shopCatalogs.js", import.meta.url), "utf8");
  const limits = source.match(/export const CATALOG_\w+_MAX = \d+;/g).join("\n").replaceAll("export ", "");
  const body = source.match(/export function validateCatalog[\s\S]*?\r?\n\}/)[0].replace("export ", "");
  const validateCatalog = new Function("findContactInfo", `${limits}\n${body}\nreturn validateCatalog;`)(findContactInfo);

  it("avisa de teléfono, correo, enlace y @usuario, en el nombre y en la descripción", () => {
    for (const contact of ["Llama al +56 9 1234 5678", "ana@correo.com", "www.mitienda.com", "sígueme @anita", "escríbeme al WhatsApp 312456789"]) {
      assert.equal(validateCatalog({ name: contact, description: "" }), "store.mine.catalogErrorContactName", contact);
      assert.equal(validateCatalog({ name: "Verano", description: contact }), "store.mine.catalogErrorContactDescription", contact);
    }
  });

  it("lo dudoso (una red nombrada sola) no lo frena la app: lo revisa el equipo", () => {
    assert.equal(validateCatalog({ name: "Estilo Instagram", description: "" }), null);
  });

  it("deja pasar textos normales y revisa los tamaños", () => {
    assert.equal(validateCatalog({ name: "Verano 2025-2026", description: "Zapatillas Nike, talla 42" }), null);
    assert.equal(validateCatalog({ name: "  ", description: "" }), "store.mine.catalogErrorName");
    assert.equal(validateCatalog({ name: "a".repeat(61), description: "" }), "store.mine.catalogErrorNameLong");
    assert.equal(validateCatalog({ name: "a", description: "b".repeat(501) }), "store.mine.catalogErrorDescriptionLong");
  });

  it("todos sus mensajes existen en español y en inglés", () => {
    const texts = readFileSync(new URL("../../src/translations.js", import.meta.url), "utf8");
    for (const key of new Set([...source.matchAll(/"(store\.mine\.catalogError\w+)"/g)].map((m) => m[1]))) {
      assert.equal(texts.split(`"${key}":`).length - 1, 2, key);
    }
  });
});
