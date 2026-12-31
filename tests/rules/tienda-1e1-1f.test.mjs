/*
  Pruebas de las reglas de la Tienda 1E-1 (seguir tiendas) y 1F (ocultar
  tiendas y reportar tiendas o productos); punto 151. Los datos se arman
  igual que src/shopSocial.js.
*/
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import {
  Timestamp,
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
import { autoId, getTestEnv, uid } from "./helpers.mjs";

let env;
before(async () => {
  env = await getTestEnv();
});
after(async () => {
  await env.cleanup();
});

const dbOf = (who) => (who ? env.authenticatedContext(who).firestore() : env.unauthenticatedContext().firestore());

// Una tienda de verdad (con las reglas), igual que createShop() en shops.js.
async function makeShop(owner, { status = "active" } = {}) {
  const db = dbOf(owner);
  const shopId = autoId();
  const name = `Tienda ${uid("n")}`;
  const batch = writeBatch(db);
  batch.set(doc(db, "shops", shopId), { name, nameKey: name.toLowerCase(), description: "", logoUrl: "", status: "active", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(db, "shopOwners", shopId), { ownerUid: owner, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopByOwner", owner), { shopId, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopNames", name.toLowerCase()), { shopId });
  await assertSucceeds(batch.commit());
  if (status !== "active") {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "shops", shopId), { status }));
  }
  return { id: shopId, name };
}

// Un producto de tienda (sin reglas: ya se prueban en tienda-1b-1c).
async function makeProduct(shop, { status = "published", title = "Taza azul" } = {}) {
  const id = autoId();
  await env.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), "products", id), { shopId: shop.id, shopName: shop.name, title, status, createdAt: serverTimestamp() })
  );
  return { id, title, shopId: shop.id, shopName: shop.name };
}

const followRef = (db, me, shopId) => doc(db, "shopFollows", `${me}_${shopId}`);
const follow = (me, shopId, over = {}) =>
  setDoc(followRef(dbOf(me), me, shopId), { followerUid: me, shopId, notify: true, createdAt: serverTimestamp(), ...over });
const hideRef = (db, me, shopId) => doc(db, "hiddenShops", me, "items", shopId);
const hide = (me, shopId, over = {}) => setDoc(hideRef(dbOf(me), me, shopId), { createdAt: serverTimestamp(), ...over });

// Igual que reportShopTarget() en shopSocial.js: reporte + contador de la
// hora en el mismo batch. `limit`: "new" (ventana nueva), "next" (suma 1
// a la ventana que hay), "none" (sin tocar el contador) o un objeto.
async function report(me, target, { limit = "auto", over = {}, id = null } = {}) {
  const db = dbOf(me);
  const limitRef = doc(db, "reportLimits", me);
  const batch = writeBatch(db);
  const data = {
    reporterUid: me,
    targetType: target.type,
    targetId: target.id,
    reason: target.type === "shop" ? "fraud" : "counterfeit",
    details: "",
    createdAt: serverTimestamp(),
    status: "pending",
    shopId: target.shopId,
    shopName: target.shopName,
    ...(target.type === "product" ? { productTitle: target.title } : {}),
    ...over,
  };
  for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k];
  batch.set(doc(db, "reports", id || `${me}_${target.type}_${target.id}`), data);
  let mode = limit;
  let current = null;
  if (mode === "auto" || mode === "next") {
    let snap;
    await env.withSecurityRulesDisabled(async (ctx) => {
      snap = await getDoc(doc(ctx.firestore(), "reportLimits", me));
    });
    current = snap.exists() ? snap.data() : null;
    if (mode === "auto") mode = current ? "next" : "new";
  }
  if (mode === "new") batch.set(limitRef, { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() });
  else if (mode === "next") batch.set(limitRef, { windowStart: current.windowStart, count: current.count + 1, lastAt: serverTimestamp() });
  else if (typeof mode === "object") batch.set(limitRef, mode);
  return batch.commit();
}
const shopTarget = (shop) => ({ type: "shop", id: shop.id, shopId: shop.id, shopName: shop.name });
const productTarget = (p) => ({ type: "product", id: p.id, shopId: p.shopId, shopName: p.shopName, title: p.title });

describe("Tienda 1E-1 — seguir una tienda", () => {
  it("DEBE PASAR: seguir, verlo yo, buscar los míos, cambiar avisos y dejar de seguir", async () => {
    const shop = await makeShop(uid("dueno"));
    const ana = uid("ana");
    await assertSucceeds(follow(ana, shop.id));
    const db = dbOf(ana);
    const snap = await assertSucceeds(getDoc(followRef(db, ana, shop.id)));
    assert.equal(snap.data().notify, true);
    const mine = await assertSucceeds(getDocs(query(collection(db, "shopFollows"), where("followerUid", "==", ana))));
    assert.equal(mine.size, 1);
    await assertSucceeds(updateDoc(followRef(db, ana, shop.id), { notify: false }));
    await assertSucceeds(deleteDoc(followRef(db, ana, shop.id)));
    await assertSucceeds(follow(ana, shop.id, { notify: false }));
  });

  it("DEBE FALLAR: el dueño no ve quién lo sigue ni puede seguirse; nadie lee seguimientos ajenos", async () => {
    const owner = uid("dueno");
    const shop = await makeShop(owner);
    const ana = uid("ana");
    await assertSucceeds(follow(ana, shop.id));
    // El dueño no puede listar ni leer a sus seguidores.
    await assertFails(getDocs(query(collection(dbOf(owner), "shopFollows"), where("shopId", "==", shop.id))));
    await assertFails(getDoc(followRef(dbOf(owner), ana, shop.id)));
    // Otra persona tampoco.
    await assertFails(getDoc(followRef(dbOf(uid("beto")), ana, shop.id)));
    await assertFails(getDocs(query(collection(dbOf(uid("beto")), "shopFollows"), where("followerUid", "==", ana))));
    // Seguir mi propia tienda.
    await assertFails(follow(owner, shop.id));
    // Sin sesión.
    await assertFails(setDoc(doc(dbOf(null), "shopFollows", `x_${shop.id}`), { followerUid: "x", shopId: shop.id, notify: true, createdAt: serverTimestamp() }));
  });

  it("DEBE FALLAR: en nombre de otro, id equivocado, tienda que no existe o en pausa, campos de más o raros", async () => {
    const shop = await makeShop(uid("dueno"));
    const ana = uid("ana");
    const beto = uid("beto");
    const db = dbOf(ana);
    await assertFails(setDoc(followRef(db, beto, shop.id), { followerUid: beto, shopId: shop.id, notify: true, createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, "shopFollows", `${ana}_otra`), { followerUid: ana, shopId: shop.id, notify: true, createdAt: serverTimestamp() }));
    await assertFails(follow(ana, autoId()));
    const paused = await makeShop(uid("dueno"), { status: "paused" });
    await assertFails(follow(ana, paused.id));
    await assertFails(follow(ana, shop.id, { ownerUid: "x" }));
    await assertFails(follow(ana, shop.id, { notify: "si" }));
    await assertFails(setDoc(followRef(db, ana, shop.id), { followerUid: ana, shopId: shop.id, createdAt: serverTimestamp() }));
    await assertFails(follow(ana, shop.id, { createdAt: Timestamp.fromMillis(0) }));
    // Ya siguiendo: no se cambia la tienda ni la fecha; otro no lo borra.
    await assertSucceeds(follow(ana, shop.id));
    await assertFails(updateDoc(followRef(db, ana, shop.id), { shopId: autoId() }));
    await assertFails(updateDoc(followRef(db, ana, shop.id), { notify: "no" }));
    await assertFails(deleteDoc(followRef(dbOf(beto), ana, shop.id)));
    await assertFails(updateDoc(followRef(dbOf(beto), ana, shop.id), { notify: false }));
  });

  it("ajustes privados (Avisos de tiendas): solo los míos, y bien formados", async () => {
    const ana = uid("ana");
    const ref = (who) => doc(dbOf(who), "shopPrefs", ana);
    await assertSucceeds(setDoc(ref(ana), { shopNotices: false, updatedAt: serverTimestamp() }));
    await assertSucceeds(getDoc(ref(ana)));
    await assertFails(getDoc(ref(uid("beto"))));
    await assertFails(setDoc(ref(uid("beto")), { shopNotices: true, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref(ana), { shopNotices: "no", updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref(ana), { shopNotices: true, updatedAt: serverTimestamp(), extra: 1 }));
  });
});

describe("Tienda 1F-1 — ocultar una tienda", () => {
  it("DEBE PASAR: ocultar (dejando de seguir en el mismo batch), ver mi lista y volver a mostrar", async () => {
    const shop = await makeShop(uid("dueno"));
    const ana = uid("ana");
    await assertSucceeds(follow(ana, shop.id));
    const db = dbOf(ana);
    const batch = writeBatch(db);
    batch.set(hideRef(db, ana, shop.id), { createdAt: serverTimestamp() });
    batch.delete(followRef(db, ana, shop.id));
    await assertSucceeds(batch.commit());
    const list = await assertSucceeds(getDocs(collection(db, "hiddenShops", ana, "items")));
    assert.deepEqual(list.docs.map((d) => d.id), [shop.id]);
    await assertSucceeds(deleteDoc(hideRef(db, ana, shop.id)));
  });

  it("DEBE FALLAR: ocultar mi tienda, en la lista de otro, una que no existe, con campos de más; leer la lista ajena", async () => {
    const owner = uid("dueno");
    const shop = await makeShop(owner);
    const ana = uid("ana");
    await assertFails(hide(owner, shop.id));
    await assertFails(setDoc(hideRef(dbOf(ana), uid("beto"), shop.id), { createdAt: serverTimestamp() }));
    await assertFails(hide(ana, autoId()));
    await assertFails(hide(ana, shop.id, { shopName: "x" }));
    await assertSucceeds(hide(ana, shop.id));
    await assertFails(hide(ana, shop.id), "ya oculta: no se reescribe");
    await assertFails(getDocs(collection(dbOf(owner), "hiddenShops", ana, "items")));
    await assertFails(getDoc(hideRef(dbOf(owner), ana, shop.id)));
    await assertFails(deleteDoc(hideRef(dbOf(owner), ana, shop.id)));
  });
});

describe("Tienda 1F-2 — reportar una tienda o un producto", () => {
  it("DEBE PASAR: reportar una tienda y un producto, con su copia y con 'otro' y detalles", async () => {
    const shop = await makeShop(uid("dueno"));
    const product = await makeProduct(shop);
    const ana = uid("ana");
    await assertSucceeds(report(ana, shopTarget(shop)));
    await assertSucceeds(report(ana, productTarget(product)));
    const other = await makeProduct(shop, { title: "Plato" });
    await assertSucceeds(report(ana, productTarget(other), { over: { reason: "other", details: "Raro" } }));
    for (const reason of ["dangerous_or_stolen", "minor_risk"]) {
      await assertSucceeds(report(uid("r"), productTarget(product), { over: { reason } }));
    }
    await assertSucceeds(report(uid("r"), shopTarget(shop), { over: { reason: "minor_risk" } }));
  });

  it("DEBE FALLAR: nadie lee los reportes (ni el dueño ni quien reportó)", async () => {
    const owner = uid("dueno");
    const shop = await makeShop(owner);
    const ana = uid("ana");
    await assertSucceeds(report(ana, shopTarget(shop)));
    await assertFails(getDoc(doc(dbOf(ana), "reports", `${ana}_shop_${shop.id}`)));
    await assertFails(getDoc(doc(dbOf(owner), "reports", `${ana}_shop_${shop.id}`)));
    await assertFails(getDocs(query(collection(dbOf(owner), "reports"), where("shopId", "==", shop.id))));
  });

  it("DEBE FALLAR: el mismo reporte dos veces, o con otro id", async () => {
    const shop = await makeShop(uid("dueno"));
    const ana = uid("ana");
    await assertSucceeds(report(ana, shopTarget(shop)));
    await assertFails(report(ana, shopTarget(shop)));
    await assertFails(report(ana, shopTarget(shop), { id: `${ana}_shop_${shop.id}_2` }));
    await assertFails(report(ana, shopTarget(shop), { id: autoId() }));
  });

  it("DEBE FALLAR: reportar mi propia tienda o mi producto", async () => {
    const owner = uid("dueno");
    const shop = await makeShop(owner);
    const product = await makeProduct(shop);
    await assertFails(report(owner, shopTarget(shop)));
    await assertFails(report(owner, productTarget(product)));
  });

  it("DEBE FALLAR: motivo que no es de ese tipo, detalles sin 'otro', copia falsa, a nombre de otro, ya resuelto o campos de más", async () => {
    const shop = await makeShop(uid("dueno"));
    const product = await makeProduct(shop);
    const draft = await makeProduct(shop, { status: "draft" });
    const ana = uid("ana");
    await assertFails(report(ana, shopTarget(shop), { over: { reason: "counterfeit" } }));
    await assertFails(report(ana, productTarget(product), { over: { reason: "fraud" } }));
    await assertFails(report(ana, shopTarget(shop), { over: { reason: "spam" } }));
    await assertFails(report(ana, shopTarget(shop), { over: { details: "hola" } }));
    await assertFails(report(ana, shopTarget(shop), { over: { reason: "other", details: "x".repeat(501) } }));
    await assertFails(report(ana, shopTarget(shop), { over: { shopName: "Otro nombre" } }));
    await assertFails(report(ana, productTarget(product), { over: { productTitle: "Otro" } }));
    await assertFails(report(ana, productTarget(product), { over: { shopId: autoId() } }));
    await assertFails(report(ana, shopTarget(shop), { over: { productTitle: "x" } }));
    await assertFails(report(ana, shopTarget(shop), { over: { reporterUid: uid("beto") } }));
    await assertFails(report(ana, shopTarget(shop), { over: { status: "resolved" } }));
    await assertFails(report(ana, shopTarget(shop), { over: { ownerUid: "x" } }));
    await assertFails(report(ana, productTarget(draft)), "un borrador no se ve: no se reporta");
    await assertFails(report(ana, { type: "shop", id: autoId(), shopId: autoId(), shopName: "Nada" }));
  });

  it("límite: 5 reportes por hora; sin contar el reporte, o reiniciando antes de la hora, falla", async () => {
    const ana = uid("ana");
    const shop = await makeShop(uid("dueno"));
    await assertFails(report(ana, shopTarget(shop), { limit: "none" }), "sin el contador");
    const products = [];
    for (let i = 0; i < 6; i += 1) products.push(await makeProduct(shop, { title: `P${i}` }));
    for (let i = 0; i < 5; i += 1) await assertSucceeds(report(ana, productTarget(products[i])));
    await assertFails(report(ana, productTarget(products[5])), "el sexto en la misma hora");
    await assertFails(report(ana, productTarget(products[5]), { limit: "new" }), "reiniciar la hora antes de tiempo");
    // Con la ventana vieja (más de 1 hora), se puede empezar otra.
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), "reportLimits", ana), { windowStart: Timestamp.fromMillis(Date.now() - 2 * 3600 * 1000), count: 5, lastAt: Timestamp.fromMillis(Date.now() - 2 * 3600 * 1000) })
    );
    await assertFails(report(ana, productTarget(products[5]), { limit: "next" }), "seguir sumando a la vieja");
    await assertSucceeds(report(ana, productTarget(products[5]), { limit: "new" }));
    // El contador solo lo leo yo.
    await assertSucceeds(getDoc(doc(dbOf(ana), "reportLimits", ana)));
    await assertFails(getDoc(doc(dbOf(uid("beto")), "reportLimits", ana)));
    await assertFails(setDoc(doc(dbOf(uid("beto")), "reportLimits", ana), { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(dbOf(ana), "reportLimits", ana)));
  });

  it("los reportes de publicaciones y usuarios siguen igual", async () => {
    const ana = uid("ana");
    const postId = autoId();
    // Desde la revisión de seguridad (2026-12-31) el post tiene que existir.
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), "posts", postId), { authorId: uid("autor"), text: "hola" })
    );
    // Y, desde la segunda parte, con su contador en el mismo batch.
    const adb = dbOf(ana);
    const batch = writeBatch(adb);
    batch.set(doc(adb, "reports", `${ana}_post_${postId}`), { reporterUid: ana, targetType: "post", targetId: postId, reason: "spam", details: "", createdAt: serverTimestamp(), status: "pending" });
    batch.set(doc(adb, "socialReportLimits", ana), { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
    await assertFails(
      setDoc(doc(dbOf(ana), "reports", `${ana}_shop_${postId}`), { reporterUid: ana, targetType: "shop", targetId: postId, reason: "spam", details: "", createdAt: serverTimestamp(), status: "pending" })
    );
  });
});
