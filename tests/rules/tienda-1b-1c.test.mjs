/*
  Pruebas de las reglas de la Tienda, partes 1B y 1C (productos de tienda
  sin datos personales y fotos sin uid; punto 151). Los productos se arman
  igual que src/shopProducts.js (saveShopProduct / syncShopNameInProducts)
  y las fotos como MultiImageUploader.jsx con randomNames.
  Al final: los productos de antes siguen funcionando igual.
*/
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { deleteObject, ref, uploadBytes } from "firebase/storage";
import { FAKE_JPEG, approveAsServer, autoId, getTestEnv, uid } from "./helpers.mjs";
import { importSrc } from "../../scripts/import-src.mjs";
import { readFileSync } from "node:fs";

const { buildSearchWords } = await importSrc("productPages");

let env;

// assertFails con una etiqueta, para saber qué paso no falló.
async function failsAt(label, promise) {
  try {
    await assertFails(promise);
  } catch (err) {
    throw new Error(`${label}: ${err.message}`);
  }
}
before(async () => {
  env = await getTestEnv();
});
after(async () => {
  await env.cleanup();
});

const dbOf = (who) => (who ? env.authenticatedContext(who).firestore() : env.unauthenticatedContext().firestore());
const storageOf = (who) => (who ? env.authenticatedContext(who).storage() : env.unauthenticatedContext().storage());

// Crea una tienda con los 4 documentos (como createShop en shops.js).
async function makeShop(owner, name = `Tienda ${uid("n")}`) {
  const db = dbOf(owner);
  const shopId = autoId();
  const nameKey = name.toLowerCase();
  const batch = writeBatch(db);
  batch.set(doc(db, "shops", shopId), {
    name,
    nameKey,
    description: "",
    logoUrl: "",
    status: "active",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "shopOwners", shopId), { ownerUid: owner, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopByOwner", owner), { shopId, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopNames", nameKey), { shopId });
  await assertSucceeds(batch.commit());
  return { shopId, name, nameKey, owner };
}

// Dirección de descarga de una foto de producto, como getDownloadURL.
function photoUrl(shopId, productId, fileName = `${autoId()}.jpg`) {
  return (
    "https://firebasestorage.googleapis.com/v0/b/pridethink-prototipo.firebasestorage.app/o/" +
    `shopImages%2F${shopId}%2F${productId}%2F${fileName}?alt=media&token=0a1b2c3d-4e5f-6789-abcd-ef0123456789`
  );
}

// Producto de tienda completo, igual que saveShopProduct() en shopProducts.js
// (las palabras de búsqueda salen del título final, salvo que la prueba
// las cambie a propósito).
function productData(shop, productId, over = {}) {
  const data = baseProductData(shop, productId, over);
  return "searchWords" in over ? data : { ...data, searchWords: buildSearchWords(data.title) };
}

function baseProductData(shop, productId, over) {
  return {
    shopId: shop.shopId,
    shopName: shop.name,
    title: "Taza pintada a mano",
    description: "Cerámica, 350 ml",
    category: "Artesanías",
    condition: "new",
    manufacturer: "",
    isPersonalDesign: true,
    quantity: 3,
    priceCents: 1250,
    currency: "USD",
    freeShipping: false,
    weightOz: 14.5,
    lengthIn: 6,
    widthIn: 6,
    heightIn: 5.5,
    tier: "standard",
    catalogId: null,
    status: "draft",
    imageUrls: [photoUrl(shop.shopId, productId)],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...over,
  };
}

async function makeProduct(owner, shop, over = {}) {
  const productId = autoId();
  // Revisión en el servidor: la app crea en "review" y el servidor publica.
  const published = over.status === "published";
  const data = productData(shop, productId, published ? { ...over, status: "review" } : over);
  await assertSucceeds(setDoc(doc(dbOf(owner), "products", productId), data));
  if (published) await approveAsServer(env, productId);
  return productId;
}

// Un producto como los de antes (CreateProductScreen.jsx).
function oldProductData(seller, over = {}) {
  return {
    title: "Pulsera",
    description: "",
    category: "Joyería",
    quantity: 1,
    condition: "new",
    manufacturer: "",
    isPersonalDesign: false,
    price: 12.5,
    currency: "USD",
    sellerId: seller,
    sellerName: "Ana",
    sellerIdentity: "",
    catalogId: null,
    isPublished: true,
    tier: "standard",
    imageUrl: "",
    imageUrls: [],
    updatedAt: serverTimestamp(),
    isOfficialBrand: false,
    giftCount: 0,
    viewCount: 0,
    createdAt: serverTimestamp(),
    ...over,
  };
}

describe("Tienda 1B/1C — lo que DEBE PASAR", () => {
  it("crear un producto (borrador) con foto, sin foto y con 5 fotos", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    await makeProduct(ana, shop);
    await makeProduct(ana, shop, { imageUrls: [] });
    const id = autoId();
    const five = [0, 1, 2, 3, 4].map(() => photoUrl(shop.shopId, id));
    await assertSucceeds(setDoc(doc(dbOf(ana), "products", id), productData(shop, id, { imageUrls: five })));
  });

  it("el producto y la dirección de sus fotos NO llevan el uid ni datos personales", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop, { status: "published" });
    let data;
    await env.withSecurityRulesDisabled(async (ctx) => {
      data = (await getDoc(doc(ctx.firestore(), "products", id))).data();
    });
    assert.ok(!JSON.stringify(data).includes(ana), "el uid aparece en el producto");
    for (const k of ["sellerId", "sellerName", "sellerIdentity", "sellerPhotoURL", "photoURL", "displayName", "identity"]) {
      assert.ok(!(k in data), `el producto tiene ${k}`);
    }
    assert.ok(data.imageUrls[0].includes(`shopImages%2F${shop.shopId}%2F${id}%2F`));
  });

  it("el dueño ve sus borradores (consulta por shopId) y los edita", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop);
    const db = dbOf(ana);
    const snap = await assertSucceeds(getDocs(query(collection(db, "products"), where("shopId", "==", shop.shopId))));
    assert.equal(snap.size, 1);
    await assertSucceeds(getDoc(doc(db, "products", id)));
    await assertSucceeds(
      updateDoc(doc(db, "products", id), { title: "Taza grande", searchWords: buildSearchWords("Taza grande"), priceCents: 1800, freeShipping: true, updatedAt: serverTimestamp() })
    );
  });

  it("publicar, despublicar y borrar el producto", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop);
    const db = dbOf(ana);
    // Publicar = mandar a revisión; publicar directo lo hace solo el servidor.
    await assertFails(updateDoc(doc(db, "products", id), { status: "published", updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, "products", id), { status: "review", updatedAt: serverTimestamp() }));
    await approveAsServer(env, id);
    await assertSucceeds(updateDoc(doc(db, "products", id), { status: "draft", updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(db, "products", id)));
  });

  it("otra persona ve el producto publicado, la lista y la tienda", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop, { status: "published" });
    const db = dbOf(uid("beto"));
    await assertSucceeds(getDoc(doc(db, "products", id)));
    await assertSucceeds(getDocs(query(collection(db, "products"), where("status", "==", "published"))));
    const inShop = await assertSucceeds(
      getDocs(query(collection(db, "products"), where("shopId", "==", shop.shopId), where("status", "==", "published")))
    );
    assert.equal(inShop.size, 1);
  });

  it("cambiar el nombre de la tienda actualiza sus productos en el mismo batch (30 productos)", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const ids = [];
    for (let i = 0; i < 30; i += 1) ids.push(await makeProduct(ana, shop));
    const db = dbOf(ana);
    const newName = `Nueva ${uid("n")}`;
    const newKey = newName.toLowerCase();
    const batch = writeBatch(db);
    batch.set(doc(db, "shopNames", newKey), { shopId: shop.shopId });
    batch.delete(doc(db, "shopNames", shop.nameKey));
    batch.update(doc(db, "shops", shop.shopId), { name: newName, nameKey: newKey, updatedAt: serverTimestamp() });
    for (const id of ids) batch.update(doc(db, "products", id), { shopName: newName, updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });

  it("y si alguno quedó con el nombre viejo, se arregla después (sin cambiar el nombre)", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop);
    const db = dbOf(ana);
    const newName = `Nueva ${uid("n")}`;
    const newKey = newName.toLowerCase();
    const batch = writeBatch(db);
    batch.set(doc(db, "shopNames", newKey), { shopId: shop.shopId });
    batch.delete(doc(db, "shopNames", shop.nameKey));
    batch.update(doc(db, "shops", shop.shopId), { name: newName, nameKey: newKey, updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
    await assertSucceeds(updateDoc(doc(db, "products", id), { shopName: newName, updatedAt: serverTimestamp() }));
  });

  it("subir una foto con nombre aleatorio a mi tienda y borrarla", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const r = ref(storageOf(ana), `shopImages/${shop.shopId}/${autoId()}/${autoId()}.jpg`);
    await assertSucceeds(uploadBytes(r, FAKE_JPEG, { contentType: "image/jpeg" }));
    await assertSucceeds(deleteObject(r));
  });
});

// 2026-12-31: categoría "Autos y motos". La lista de la app (storeData.js)
// y la de las reglas tienen que ser la misma.
describe("Categoría Autos y motos", () => {
  const fromApp = [...readFileSync(new URL("../../src/storeData.js", import.meta.url), "utf8").matchAll(/\{ key: "([^"]+)", emoji:/g)].map((m) => m[1]);
  const rulesText = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  const block = rulesText.match(/function categoriaDeProductoValida\(cat\) \{[\s\S]*?\];/)[0];
  const fromRules = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]);

  it("la lista de la app y la de las reglas son iguales y traen Autos y motos", () => {
    assert.ok(fromApp.includes("Autos y motos"));
    assert.deepEqual([...fromApp].sort(), [...fromRules].sort());
  });

  it("DEBE PASAR: crear, publicar y cambiar a Autos y motos", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop, { category: "Autos y motos", title: "Casco de moto" });
    await assertSucceeds(updateDoc(doc(dbOf(ana), "products", id), { status: "review", updatedAt: serverTimestamp() }));
    await approveAsServer(env, id);
    const other = await makeProduct(ana, shop);
    await assertSucceeds(updateDoc(doc(dbOf(ana), "products", other), { category: "Autos y motos", updatedAt: serverTimestamp() }));
    // Otra persona lo ve en la lista de esa categoría.
    const list = await getDocs(query(collection(dbOf(uid("beto")), "products"), where("status", "==", "published"), where("category", "==", "Autos y motos")));
    assert.ok(list.docs.some((d) => d.id === id));
  });

  it("DEBE PASAR: todas las categorías de la app", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    for (const category of fromApp) await makeProduct(ana, shop, { category });
  });

  it("DEBE FALLAR: una categoría inventada, al crear o al editar", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    for (const category of ["Motos", "autos y motos", "Autos y Motos", "Autos y motos ", "Repuestos", "", 7]) {
      const id = autoId();
      await failsAt(`crear con ${JSON.stringify(category)}`, setDoc(doc(dbOf(ana), "products", id), productData(shop, id, { category })));
    }
    const id = await makeProduct(ana, shop);
    await failsAt("editar a una inventada", updateDoc(doc(dbOf(ana), "products", id), { category: "Motos", updatedAt: serverTimestamp() }));
  });
});

describe("Tienda 1B/1C — lo que DEBE FALLAR", () => {
  it("sin sesión: crear o leer", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop, { status: "published" });
    const db = dbOf(null);
    await assertFails(getDoc(doc(db, "products", id)));
    const nid = autoId();
    await assertFails(setDoc(doc(db, "products", nid), productData(shop, nid)));
  });

  it("crear un producto en la tienda de otra persona", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = autoId();
    await assertFails(setDoc(doc(dbOf(uid("beto")), "products", id), productData(shop, id)));
  });

  it("poner datos personales, vistas, regalos, reacciones u otro campo", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const db = dbOf(ana);
    for (const extra of [
      { sellerId: ana },
      { sellerName: "Ana" },
      { sellerIdentity: "x" },
      { photoURL: "https://x" },
      { viewCount: 0 },
      { giftCount: 0 },
      { reactions: {} },
      { isPublished: true },
      { isOfficialBrand: false },
      { price: 12.5 },
      { imageUrl: "" },
    ]) {
      const id = autoId();
      await assertFails(setDoc(doc(db, "products", id), productData(shop, id, extra)), JSON.stringify(extra));
    }
  });

  it("dejar fuera un campo obligatorio (envío gratis, peso, medidas…)", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const db = dbOf(ana);
    for (const k of ["freeShipping", "weightOz", "lengthIn", "widthIn", "heightIn", "priceCents", "shopName", "status", "imageUrls", "searchWords"]) {
      const id = autoId();
      const data = productData(shop, id);
      delete data[k];
      await assertFails(setDoc(doc(db, "products", id), data), k);
    }
  });

  it("precio con decimales, muy bajo, muy alto o como texto", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const db = dbOf(ana);
    for (const priceCents of [1250.5, 12.5, 49, 0, -100, 1000001, "1250"]) {
      const id = autoId();
      await assertFails(setDoc(doc(db, "products", id), productData(shop, id, { priceCents })), String(priceCents));
    }
  });

  it("envío gratis sin responder bien, paquete sin peso o demasiado grande", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const db = dbOf(ana);
    for (const over of [
      { freeShipping: "si" },
      { freeShipping: null },
      { weightOz: 0 },
      { weightOz: 2000 },
      { lengthIn: 0 },
      { heightIn: 200 },
      { widthIn: "6" },
    ]) {
      const id = autoId();
      await assertFails(setDoc(doc(db, "products", id), productData(shop, id, over)), JSON.stringify(over));
    }
  });

  it("un nombre de tienda que no es el suyo, otro estado o un título vacío", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const db = dbOf(ana);
    for (const over of [{ shopName: "Otra tienda" }, { status: "sold" }, { title: "" }, { currency: "MXN" }, { category: "Armas" }]) {
      const id = autoId();
      await assertFails(setDoc(doc(db, "products", id), productData(shop, id, over)), JSON.stringify(over));
    }
  });

  it("fotos de otra tienda, de otro producto, de otro sitio, con nombre no aleatorio o más de 5", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const other = await makeShop(uid("beto"));
    const db = dbOf(ana);
    const id = autoId();
    for (const url of [
      photoUrl(other.shopId, id),
      photoUrl(shop.shopId, autoId()),
      photoUrl(shop.shopId, id, "img_0_1767000000000.jpg"),
      `https://example.com/shopImages%2F${shop.shopId}%2F${id}%2F${autoId()}.jpg?alt=media&token=abc`,
      `https://firebasestorage.googleapis.com/v0/b/pridethink-prototipo.firebasestorage.app/o/productImages%2F${ana}%2F${id}%2Fimg_0.jpg?alt=media&token=abc`,
    ]) {
      await assertFails(setDoc(doc(db, "products", id), productData(shop, id, { imageUrls: [url] })), url);
    }
    const six = [0, 1, 2, 3, 4, 5].map(() => photoUrl(shop.shopId, id));
    await assertFails(setDoc(doc(db, "products", id), productData(shop, id, { imageUrls: six })));
  });

  it("crear un producto si la tienda no está activa (la pausó Pridethink)", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), "shops", shop.shopId), { status: "paused" });
    });
    const id = autoId();
    await assertFails(setDoc(doc(dbOf(ana), "products", id), productData(shop, id)));
  });

  it("otra persona lee un borrador o lista los productos de una tienda sin el filtro de publicados", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop);
    const db = dbOf(uid("beto"));
    await assertFails(getDoc(doc(db, "products", id)));
    await assertFails(getDocs(query(collection(db, "products"), where("shopId", "==", shop.shopId))));
  });

  it("otra persona edita, borra, suma una vista o reacciona a mi producto", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop, { status: "published" });
    const beto = uid("beto");
    const db = dbOf(beto);
    await assertFails(updateDoc(doc(db, "products", id), { title: "Robada", updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db, "products", id)));
    await assertFails(updateDoc(doc(db, "products", id), { viewCount: increment(1) }));
    await assertFails(updateDoc(doc(db, "products", id), { giftCount: increment(1) }));
    await assertFails(updateDoc(doc(db, "products", id), { [`reactions.${beto}`]: "like" }));
  });

  it("el dueño cambia la tienda o la fecha de creación, agrega un campo o deja el nombre viejo", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop);
    const db = dbOf(ana);
    await assertFails(updateDoc(doc(db, "products", id), { shopId: autoId(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "products", id), { createdAt: new Date(2020, 0, 1), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "products", id), { sellerId: ana, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "products", id), { viewCount: 5, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "products", id), { title: "Sin hora", searchWords: buildSearchWords("Sin hora") }));
    // Cambia el nombre de la tienda: ya no se puede guardar con el viejo.
    const newName = `Nueva ${uid("n")}`;
    const newKey = newName.toLowerCase();
    const batch = writeBatch(db);
    batch.set(doc(db, "shopNames", newKey), { shopId: shop.shopId });
    batch.delete(doc(db, "shopNames", shop.nameKey));
    batch.update(doc(db, "shops", shop.shopId), { name: newName, nameKey: newKey, updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
    await assertFails(updateDoc(doc(db, "products", id), { title: "Otra", searchWords: buildSearchWords("Otra"), updatedAt: serverTimestamp() }));
  });

  it("un producto de los de antes, con o sin datos de tienda (1H: ya no se crean)", async () => {
    const ana = uid("ana");
    const victim = await makeShop(uid("beto"));
    const db = dbOf(ana);
    for (const extra of [
      {},
      { shopId: victim.shopId, status: "published" },
      { shopId: victim.shopId },
      { shopName: victim.name },
      { status: "published" },
      { priceCents: 1250 },
    ]) {
      await assertFails(setDoc(doc(db, "products", autoId()), oldProductData(ana, extra)), JSON.stringify(extra));
    }
    // Y uno viejo que quede en la base no se puede convertir.
    const oldId = autoId();
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "products", oldId), oldProductData(ana)));
    await assertFails(updateDoc(doc(db, "products", oldId), { shopId: victim.shopId, status: "published", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "products", oldId), { status: "published", updatedAt: serverTimestamp() }));
  });

  it("subir fotos a la tienda de otra persona, con otro nombre, otro tipo o muy pesadas; borrar las de otra tienda", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const beto = uid("beto");
    const pid = autoId();
    const st = storageOf(beto);
    await failsAt("paso 1", uploadBytes(ref(st, `shopImages/${shop.shopId}/${pid}/${autoId()}.jpg`), FAKE_JPEG, { contentType: "image/jpeg" }));
    const mine = storageOf(ana);
    await failsAt("paso 2", uploadBytes(ref(mine, `shopImages/${shop.shopId}/${pid}/img_0.jpg`), FAKE_JPEG, { contentType: "image/jpeg" }));
    await failsAt("paso 3", uploadBytes(ref(mine, `shopImages/${shop.shopId}/${pid}/${autoId()}.png`), FAKE_JPEG, { contentType: "image/png" }));
    await failsAt("paso 4", uploadBytes(ref(mine, `shopImages/${shop.shopId}/${pid}/${autoId()}.jpg`), FAKE_JPEG, { contentType: "image/png" }));
    const big = new Uint8Array(3 * 1024 * 1024 + 10);
    await failsAt("paso 5", uploadBytes(ref(mine, `shopImages/${shop.shopId}/${pid}/${autoId()}.jpg`), big, { contentType: "image/jpeg" }));
    await failsAt("paso 6", uploadBytes(ref(storageOf(null), `shopImages/${shop.shopId}/${pid}/${autoId()}.jpg`), FAKE_JPEG, { contentType: "image/jpeg" }));
    const r = ref(mine, `shopImages/${shop.shopId}/${pid}/${autoId()}.jpg`);
    await assertSucceeds(uploadBytes(r, FAKE_JPEG, { contentType: "image/jpeg" }));
    await failsAt("paso 7", deleteObject(ref(st, r.fullPath)));
    // Nunca se reescribe un archivo (tampoco un logo de la 1A).
    await failsAt("paso 8", uploadBytes(r, FAKE_JPEG, { contentType: "image/jpeg" }));
    const logo = ref(mine, `shopLogos/${shop.shopId}/logo-${Date.now()}.jpg`);
    await assertSucceeds(uploadBytes(logo, FAKE_JPEG, { contentType: "image/jpeg" }));
    await failsAt("paso 9", uploadBytes(logo, FAKE_JPEG, { contentType: "image/jpeg" }));
  });
});

describe("1H: los productos de antes ya no funcionan", () => {
  it("nadie los crea, lista, ve, suma vistas, reacciona, regala, edita ni borra", async () => {
    const ana = uid("ana");
    const beto = uid("beto");
    const anaDb = dbOf(ana);
    const betoDb = dbOf(beto);
    await assertFails(setDoc(doc(anaDb, "products", autoId()), oldProductData(ana)));
    // Uno que haya quedado en la base (antes de que Ernesto lo borre).
    const id = autoId();
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "products", id), oldProductData(ana)));
    await assertFails(getDocs(query(collection(betoDb, "products"), where("isPublished", "==", true))));
    await assertFails(getDocs(query(collection(anaDb, "products"), where("sellerId", "==", ana))));
    await assertFails(getDoc(doc(betoDb, "products", id)));
    await assertFails(getDoc(doc(anaDb, "products", id)));
    await assertFails(updateDoc(doc(betoDb, "products", id), { viewCount: increment(1) }));
    await assertFails(updateDoc(doc(betoDb, "products", id), { [`reactions.${beto}`]: "like" }));
    await assertFails(updateDoc(doc(betoDb, "products", id), { [`reactions.${beto}`]: deleteField() }));
    await assertFails(updateDoc(doc(betoDb, "products", id), { giftCount: increment(1) }));
    await assertFails(updateDoc(doc(anaDb, "products", id), { title: "Pulsera roja", price: 15, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(anaDb, "products", id), { isPublished: false, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(anaDb, "products", id)));
    // Los regalos de productos (giftShares) también se cerraron.
    await assertFails(setDoc(doc(anaDb, "giftShares", autoId()), { senderId: ana, recipientId: beto, productId: id, createdAt: serverTimestamp() }));
    // Y la Tienda nueva, en la misma colección, sigue igual.
    const shop = await makeShop(uid("caro"));
    await makeProduct(shop.owner, shop, { status: "published" });
    await assertSucceeds(getDocs(query(collection(betoDb, "products"), where("status", "==", "published"))));
  });

  it("las fotos de antes (productImages/{uid}/…) ya no se suben", async () => {
    const ana = uid("ana");
    const r = ref(storageOf(ana), `productImages/${ana}/${autoId()}/img_0_1767000000000.jpg`);
    await assertFails(uploadBytes(r, FAKE_JPEG, { contentType: "image/jpeg" }));
  });
});
