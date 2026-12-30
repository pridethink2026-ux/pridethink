/*
  Pruebas de las reglas de la Tienda, parte 1A (crear la tienda; punto 151).
  Los datos se arman igual que src/shops.js (createShop / updateShop /
  setShopLogo) y src/ShopLogoPicker.jsx.
*/
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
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
import { deleteObject, ref, uploadBytes } from "firebase/storage";
import { FAKE_JPEG, autoId, getTestEnv, logoUrl, uid } from "./helpers.mjs";

let env;
before(async () => {
  env = await getTestEnv();
});
after(async () => {
  await env.cleanup();
});

const dbOf = (who) => (who ? env.authenticatedContext(who).firestore() : env.unauthenticatedContext().firestore());
const storageOf = (who) => (who ? env.authenticatedContext(who).storage() : env.unauthenticatedContext().storage());

// Igual que createShop() en shops.js. `parts` permite dejar fuera alguno de
// los 4 documentos; `over` cambia campos de shops/{shopId}.
function createShopBatch(db, owner, shopId, name, { parts = ["shop", "owner", "byOwner", "name"], over = {}, ownerUid = owner, byOwnerUid = owner } = {}) {
  const nameKey = name.toLowerCase();
  const batch = writeBatch(db);
  if (parts.includes("shop")) {
    batch.set(doc(db, "shops", shopId), {
      name,
      nameKey,
      description: "Hecho a mano",
      logoUrl: "",
      status: "active",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...over,
    });
  }
  if (parts.includes("owner")) batch.set(doc(db, "shopOwners", shopId), { ownerUid, createdAt: serverTimestamp() });
  if (parts.includes("byOwner")) batch.set(doc(db, "shopByOwner", byOwnerUid), { shopId, createdAt: serverTimestamp() });
  if (parts.includes("name")) batch.set(doc(db, "shopNames", nameKey), { shopId });
  return batch.commit();
}

// Crea una tienda de verdad (debe pasar) y devuelve sus datos.
async function makeShop(owner, name = `Tienda ${uid("n")}`) {
  const shopId = autoId();
  await assertSucceeds(createShopBatch(dbOf(owner), owner, shopId, name));
  return { shopId, name, nameKey: name.toLowerCase() };
}

// Igual que updateShop() en shops.js.
function renameBatch(db, shop, newName) {
  const newKey = newName.toLowerCase();
  const batch = writeBatch(db);
  if (newKey !== shop.nameKey) {
    batch.set(doc(db, "shopNames", newKey), { shopId: shop.shopId });
    batch.delete(doc(db, "shopNames", shop.nameKey));
  }
  batch.update(doc(db, "shops", shop.shopId), {
    name: newName,
    nameKey: newKey,
    description: "Nueva descripción",
    updatedAt: serverTimestamp(),
  });
  return batch.commit();
}

describe("Tienda 1A — lo que DEBE PASAR", () => {
  it("crear mi tienda con los 4 documentos", async () => {
    const ana = uid("ana");
    const { shopId } = await makeShop(ana);
    await assertSucceeds(getDoc(doc(dbOf(ana), "shopOwners", shopId)));
    await assertSucceeds(getDoc(doc(dbOf(ana), "shopByOwner", ana)));
  });

  it("otra persona con sesión ve la tienda pública y pregunta por un nombre", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const beto = uid("beto");
    await assertSucceeds(getDoc(doc(dbOf(beto), "shops", shop.shopId)));
    await assertSucceeds(getDoc(doc(dbOf(beto), "shopNames", shop.nameKey)));
    await assertSucceeds(getDoc(doc(dbOf(beto), "shopNames", "un nombre libre")));
  });

  it("los documentos públicos y el nombre NO llevan el uid en ningún campo", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    let pub;
    let nameDoc;
    await env.withSecurityRulesDisabled(async (ctx) => {
      pub = (await getDoc(doc(ctx.firestore(), "shops", shop.shopId))).data();
      nameDoc = (await getDoc(doc(ctx.firestore(), "shopNames", shop.nameKey))).data();
    });
    const text = JSON.stringify(pub) + JSON.stringify(nameDoc) + shop.shopId + shop.nameKey;
    assert.ok(!text.includes(ana), "el uid aparece en un documento público");
    assert.deepEqual(Object.keys(nameDoc), ["shopId"]);
    assert.deepEqual(
      Object.keys(pub).sort(),
      ["createdAt", "description", "logoUrl", "name", "nameKey", "status", "updatedAt"]
    );
  });

  it("editar la descripción", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    await assertSucceeds(renameBatch(dbOf(ana), shop, shop.name));
  });

  it("cambiar el nombre (reserva el nuevo y libera el viejo)", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    await assertSucceeds(renameBatch(dbOf(ana), shop, `Otra ${uid("n")}`));
    // El viejo quedó libre: otra tienda lo puede usar.
    const beto = uid("beto");
    await assertSucceeds(createShopBatch(dbOf(beto), beto, autoId(), shop.name));
  });

  it("cambiar solo mayúsculas del nombre", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana, `luna ${uid("n")}`);
    await assertSucceeds(renameBatch(dbOf(ana), shop, shop.name.toUpperCase()));
  });

  it("subir mi logo, guardarlo y después quitarlo y borrarlo", async () => {
    const ana = uid("ana");
    const { shopId } = await makeShop(ana);
    const file = `logo-${Date.now()}.jpg`;
    const fileRef = ref(storageOf(ana), `shopLogos/${shopId}/${file}`);
    await assertSucceeds(uploadBytes(fileRef, FAKE_JPEG, { contentType: "image/jpeg" }));
    await assertSucceeds(
      updateDoc(doc(dbOf(ana), "shops", shopId), { logoUrl: logoUrl(shopId, file), updatedAt: serverTimestamp() })
    );
    await assertSucceeds(updateDoc(doc(dbOf(ana), "shops", shopId), { logoUrl: "", updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteObject(fileRef));
  });
});

describe("Tienda 1A — lo que DEBE FALLAR", () => {
  it("sin sesión: crear, leer, preguntar un nombre o subir un logo", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    await assertFails(createShopBatch(dbOf(null), "nadie", autoId(), `Sin sesion ${uid("n")}`));
    await assertFails(getDoc(doc(dbOf(null), "shops", shop.shopId)));
    await assertFails(getDoc(doc(dbOf(null), "shopNames", shop.nameKey)));
    await assertFails(
      uploadBytes(ref(storageOf(null), `shopLogos/${shop.shopId}/logo-1.jpg`), FAKE_JPEG, { contentType: "image/jpeg" })
    );
  });

  it("crear una segunda tienda", async () => {
    const ana = uid("ana");
    await makeShop(ana);
    await assertFails(createShopBatch(dbOf(ana), ana, autoId(), `Segunda ${uid("n")}`));
  });

  it("crear la tienda a medias (sin alguno de los 4 documentos)", async () => {
    const all = ["shop", "owner", "byOwner", "name"];
    for (const missing of all) {
      const ana = uid("ana");
      const parts = all.filter((p) => p !== missing);
      await assertFails(createShopBatch(dbOf(ana), ana, autoId(), `Medias ${uid("n")}`, { parts }), `falta ${missing}`);
    }
    // Cada documento solo, tampoco.
    for (const only of all) {
      const ana = uid("ana");
      await assertFails(createShopBatch(dbOf(ana), ana, autoId(), `Solo ${uid("n")}`, { parts: [only] }), `solo ${only}`);
    }
  });

  it("poner a otra persona como dueña", async () => {
    const ana = uid("ana");
    const beto = uid("beto");
    // Ana escribe a Beto como dueño (con su propio shopByOwner)...
    await assertFails(createShopBatch(dbOf(ana), ana, autoId(), `Ajena ${uid("n")}`, { ownerUid: beto }));
    // ...o escribe el shopByOwner de Beto.
    await assertFails(
      createShopBatch(dbOf(ana), ana, autoId(), `Ajena ${uid("n")}`, { ownerUid: beto, byOwnerUid: beto })
    );
  });

  it("leer quién es el dueño de otra tienda", async () => {
    const ana = uid("ana");
    const { shopId } = await makeShop(ana);
    const beto = uid("beto");
    await assertFails(getDoc(doc(dbOf(beto), "shopOwners", shopId)));
    await assertFails(getDoc(doc(dbOf(beto), "shopByOwner", ana)));
    await assertFails(getDocs(collection(dbOf(beto), "shopOwners")));
    await assertFails(getDocs(query(collection(dbOf(beto), "shopOwners"), where("ownerUid", "==", ana))));
  });

  it("editar la tienda de otra persona o cambiarle el logo", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const beto = uid("beto");
    await assertFails(renameBatch(dbOf(beto), shop, shop.name));
    await assertFails(
      updateDoc(doc(dbOf(beto), "shops", shop.shopId), { logoUrl: logoUrl(shop.shopId), updatedAt: serverTimestamp() })
    );
    // Storage: subir o borrar en la carpeta de la tienda de Ana.
    const file = `logo-${Date.now()}.jpg`;
    await assertFails(
      uploadBytes(ref(storageOf(beto), `shopLogos/${shop.shopId}/${file}`), FAKE_JPEG, { contentType: "image/jpeg" })
    );
    await assertSucceeds(
      uploadBytes(ref(storageOf(ana), `shopLogos/${shop.shopId}/${file}`), FAKE_JPEG, { contentType: "image/jpeg" })
    );
    await assertFails(deleteObject(ref(storageOf(beto), `shopLogos/${shop.shopId}/${file}`)));
  });

  it("usar un nombre ocupado (aunque cambien las mayúsculas)", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const beto = uid("beto");
    await assertFails(createShopBatch(dbOf(beto), beto, autoId(), shop.name.toUpperCase()));
    const betoShop = await makeShop(beto);
    await assertFails(renameBatch(dbOf(beto), betoShop, shop.name));
  });

  it("liberar el nombre de otra persona, o el propio sin cambiar de nombre", async () => {
    const ana = uid("ana");
    const shop = await makeShop(ana);
    const beto = uid("beto");
    await assertFails(deleteDoc(doc(dbOf(beto), "shopNames", shop.nameKey)));
    await assertFails(deleteDoc(doc(dbOf(ana), "shopNames", shop.nameKey)));
    await assertFails(setDoc(doc(dbOf(beto), "shopNames", shop.nameKey), { shopId: "otra" }));
  });

  it("cambiar el estado, la fecha de creación o agregar campos", async () => {
    const ana = uid("ana");
    const { shopId } = await makeShop(ana);
    const db = dbOf(ana);
    const ref1 = doc(db, "shops", shopId);
    await assertFails(updateDoc(ref1, { status: "suspended", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref1, { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref1, { ownerUid: ana, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref1, { description: "sin updatedAt" }));
    // Al crear: otro estado, un campo extra o un id que no es automático.
    const beto = uid("beto");
    await assertFails(createShopBatch(dbOf(beto), beto, autoId(), `Estado ${uid("n")}`, { over: { status: "verified" } }));
    const caro = uid("caro");
    await assertFails(createShopBatch(dbOf(caro), caro, autoId(), `Extra ${uid("n")}`, { over: { ownerUid: caro } }));
    const dani = uid("dani");
    await assertFails(createShopBatch(dbOf(dani), dani, "mi-tienda", `Id ${uid("n")}`));
    // Nombres que no valen: corto, con @ o con espacios dobles.
    for (const bad of ["ab", "luna@tienda", "luna  tienda", " luna"]) {
      const eva = uid("eva");
      await assertFails(createShopBatch(dbOf(eva), eva, autoId(), bad), `nombre "${bad}"`);
    }
    // Borrar la tienda o sus documentos privados.
    await assertFails(deleteDoc(ref1));
    await assertFails(deleteDoc(doc(db, "shopOwners", shopId)));
    await assertFails(deleteDoc(doc(db, "shopByOwner", ana)));
    await assertFails(updateDoc(doc(db, "shopOwners", shopId), { ownerUid: "otra" }));
  });

  it("poner un logo de otro sitio, de otra tienda o al crear", async () => {
    const ana = uid("ana");
    const { shopId } = await makeShop(ana);
    const otherShop = autoId();
    const db = dbOf(ana);
    for (const bad of [
      "https://evil.example.com/logo.jpg",
      logoUrl(otherShop),
      logoUrl(shopId, "foto.png"),
      logoUrl(shopId).replace("pridethink-prototipo", "otro-bucket"),
    ]) {
      await assertFails(updateDoc(doc(db, "shops", shopId), { logoUrl: bad, updatedAt: serverTimestamp() }), bad);
    }
    const beto = uid("beto");
    const newId = autoId();
    await assertFails(createShopBatch(dbOf(beto), beto, newId, `Con logo ${uid("n")}`, { over: { logoUrl: logoUrl(newId) } }));
  });

  it("subir a la carpeta del logo un archivo con otro nombre, tipo o peso", async () => {
    const ana = uid("ana");
    const { shopId } = await makeShop(ana);
    const st = storageOf(ana);
    await assertFails(uploadBytes(ref(st, `shopLogos/${shopId}/otro.jpg`), FAKE_JPEG, { contentType: "image/jpeg" }));
    await assertFails(uploadBytes(ref(st, `shopLogos/${shopId}/logo-1.jpg`), FAKE_JPEG, { contentType: "image/png" }));
    const big = new Uint8Array(1024 * 1024 + 10);
    await assertFails(uploadBytes(ref(st, `shopLogos/${shopId}/logo-2.jpg`), big, { contentType: "image/jpeg" }));
    // Y en la carpeta de una tienda que no existe.
    await assertFails(uploadBytes(ref(st, `shopLogos/${autoId()}/logo-3.jpg`), FAKE_JPEG, { contentType: "image/jpeg" }));
  });

  it("listar los nombres o las tiendas por dueño", async () => {
    const ana = uid("ana");
    await makeShop(ana);
    await assertFails(getDocs(collection(dbOf(ana), "shopNames")));
    await assertFails(getDocs(collection(dbOf(ana), "shopByOwner")));
  });
});
