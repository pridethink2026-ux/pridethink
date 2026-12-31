/*
  Pruebas de la Tienda 1E-2 (contador de seguidores) y 1E-3 (avisos de
  producto nuevo); punto 151. Corren las funciones de
  functions/shopNotify.js contra el emulador de Firestore (con el SDK de
  administrador, como en el servidor) y las reglas de lo que lee la app.
*/
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { addDoc, collection, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { autoId, getTestEnv, PROJECT_ID, uid } from "./helpers.mjs";

const require = createRequire(new URL("../../functions/index.js", import.meta.url));
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { _test: fn } = require("./shopNotify.js");

let env;
let admin;
before(async () => {
  env = await getTestEnv();
  admin = getFirestore(initializeApp({ projectId: PROJECT_ID }, "pruebas-shopNotify"));
});
after(async () => {
  await env.cleanup();
});

const dbOf = (who) => env.authenticatedContext(who).firestore();
const HOUR = 60 * 60 * 1000;

async function makeShop(owner = uid("dueno"), { status = "active" } = {}) {
  const id = autoId();
  const name = `Tienda ${uid("n")}`;
  const logoUrl = `https://logo/${id}.jpg`;
  // "public": lo aprobado por la revisión en el servidor (shopReview.js).
  await admin.doc(`shops/${id}`).set({ name, nameKey: name.toLowerCase(), description: "", logoUrl, status, public: { name, description: "", logoUrl } });
  await admin.doc(`shopOwners/${id}`).set({ ownerUid: owner });
  return { id, name, owner };
}
const followDoc = (follower, shopId) => admin.doc(`shopFollows/${follower}_${shopId}`);
async function follow(shopId, { notify = true } = {}) {
  const follower = uid("f");
  await followDoc(follower, shopId).set({ followerUid: follower, shopId, notify });
  return follower;
}
const product = (shop, over = {}) => ({ shopId: shop.id, shopName: shop.name, title: "Taza azul", status: "published", ...over });
const noticesOf = async (follower) => (await admin.collection(`notifications/${follower}/items`).get()).docs;
const fakeEvent = (before, after) => ({
  data: {
    before: { exists: !!before, data: () => before },
    after: { exists: !!after, data: () => after },
  },
});

describe("Tienda 1E-2 — contador de seguidores", () => {
  it("con menos de 5 no guarda nada (ni el número ni la hora); desde 5, el número; al bajar de 5 vuelve a 'menos de 5'", async () => {
    const shop = await makeShop();
    const followers = [];
    for (let i = 0; i < 4; i += 1) {
      followers.push(await follow(shop.id));
      assert.equal(await fn.recountShopFollowers(admin, shop.id), fn.UNDER_FIVE);
    }
    assert.equal((await admin.doc(`shopStats/${shop.id}`).get()).exists, false, "con menos de 5 no se escribe nada");
    followers.push(await follow(shop.id));
    assert.equal(await fn.recountShopFollowers(admin, shop.id), 5);
    followers.push(await follow(shop.id), await follow(shop.id));
    assert.equal(await fn.recountShopFollowers(admin, shop.id), 7);
    assert.equal((await admin.doc(`shopStats/${shop.id}`).get()).data().followers, 7);
    for (const f of followers.slice(0, 3)) await followDoc(f, shop.id).delete();
    assert.equal(await fn.recountShopFollowers(admin, shop.id), fn.UNDER_FIVE);
    const stats = (await admin.doc(`shopStats/${shop.id}`).get()).data();
    assert.deepEqual(Object.keys(stats).sort(), ["followers", "updatedAt"]);
    assert.equal(stats.followers, "lt5", "el 4 real no se guarda");
  });

  it("un evento repetido no daña el número, y cambiar solo los avisos no recuenta", async () => {
    const shop = await makeShop();
    const fs = [];
    for (let i = 0; i < 6; i += 1) fs.push(await follow(shop.id));
    const created = fakeEvent(null, { followerUid: fs[0], shopId: shop.id, notify: true });
    assert.equal(await fn.followersFromEvent(admin, created), 6);
    assert.equal(await fn.followersFromEvent(admin, created), 6);
    assert.equal(await fn.followersFromEvent(admin, created), 6);
    const toggled = fakeEvent({ followerUid: fs[0], shopId: shop.id, notify: true }, { followerUid: fs[0], shopId: shop.id, notify: false });
    assert.equal(await fn.followersFromEvent(admin, toggled), null);
    // Muchos eventos a la vez: el número final es el correcto.
    for (let i = 0; i < 4; i += 1) fs.push(await follow(shop.id));
    await Promise.all(Array.from({ length: 6 }, () => fn.followersFromEvent(admin, created)));
    assert.equal((await admin.doc(`shopStats/${shop.id}`).get()).data().followers, 10);
  });

  it("reglas: solo el dueño lee el contador; nadie lo escribe desde la app", async () => {
    const owner = uid("dueno");
    const shop = await makeShop(owner);
    for (let i = 0; i < 5; i += 1) await follow(shop.id);
    await fn.recountShopFollowers(admin, shop.id);
    const snap = await assertSucceeds(getDoc(doc(dbOf(owner), "shopStats", shop.id)));
    assert.equal(snap.data().followers, 5);
    await assertFails(getDoc(doc(dbOf(uid("otra")), "shopStats", shop.id)));
    await assertFails(setDoc(doc(dbOf(owner), "shopStats", shop.id), { followers: 999 }));
    await assertFails(updateDoc(doc(dbOf(owner), "shopStats", shop.id), { followers: 999 }));
  });
});

describe("Tienda 1E-3 — avisos de producto nuevo", () => {
  it("al publicar por primera vez: un aviso a cada seguidor, a nombre de la tienda y sin datos del dueño", async () => {
    const shop = await makeShop();
    const a = await follow(shop.id);
    const b = await follow(shop.id);
    const pid = autoId();
    const r = await fn.noticeFromProductWrite(admin, pid, product(shop, { status: "draft" }), product(shop));
    assert.equal(r.status, "sent");
    assert.equal(r.sentCount, 2);
    for (const f of [a, b]) {
      const items = await noticesOf(f);
      assert.equal(items.length, 1);
      assert.equal(items[0].id, `shopProduct_${pid}`);
      const n = items[0].data();
      assert.deepEqual(Object.keys(n).sort(), ["createdAt", "expireAt", "productId", "productTitle", "read", "shopId", "shopLogoUrl", "shopName", "type"]);
      assert.equal(n.type, "shopProduct");
      assert.equal(n.shopName, shop.name);
      assert.equal(n.shopLogoUrl, `https://logo/${shop.id}.jpg`);
      assert.equal(n.productId, pid);
      assert.equal(n.read, false);
      assert.ok(!JSON.stringify(n).includes(shop.owner), "nada del dueño");
    }
    // Creado directamente como publicado también avisa.
    const r2 = await fn.noticeFromProductWrite(admin, autoId(), null, product(shop, { title: "Plato" }));
    assert.equal(r2.status, "sent");
  });

  it("eventos repetidos, despublicar y volver a publicar, o editar publicado: ningún aviso de más", async () => {
    const shop = await makeShop();
    const a = await follow(shop.id);
    const pid = autoId();
    const draft = product(shop, { status: "draft" });
    const pub = product(shop);
    await fn.noticeFromProductWrite(admin, pid, draft, pub);
    await admin.doc(`notifications/${a}/items/shopProduct_${pid}`).update({ read: true });
    // El mismo evento otra vez (y dos a la vez).
    await Promise.all([fn.noticeFromProductWrite(admin, pid, draft, pub), fn.noticeFromProductWrite(admin, pid, draft, pub)]);
    // Editar ya publicado, despublicar y volver a publicar.
    assert.equal((await fn.noticeFromProductWrite(admin, pid, pub, { ...pub, title: "Otro" })).status, "ignored");
    await fn.noticeFromProductWrite(admin, pid, pub, draft);
    const again = await fn.noticeFromProductWrite(admin, pid, draft, pub);
    assert.equal(again.repeated, true);
    const items = await noticesOf(a);
    assert.equal(items.length, 1);
    assert.equal(items[0].data().read, true, "un reintento no vuelve a marcarlo sin leer");
  });

  it("máximo 2 avisos por tienda en 24 horas, también con varias publicaciones a la vez", async () => {
    const shop = await makeShop();
    const a = await follow(shop.id);
    const now = Date.now();
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => fn.noticeFromProductWrite(admin, autoId(), null, product(shop, { title: `P${i}` }), { now }))
    );
    assert.equal(results.filter((r) => r.status === "sent").length, 2);
    assert.equal(results.filter((r) => r.reason === "daily-limit").length, 3);
    assert.equal((await noticesOf(a)).length, 2);
    // A las 23 h todavía no; pasadas las 24 h, sí.
    assert.equal((await fn.noticeFromProductWrite(admin, autoId(), null, product(shop), { now: now + 23 * HOUR })).reason, "daily-limit");
    assert.equal((await fn.noticeFromProductWrite(admin, autoId(), null, product(shop), { now: now + 25 * HOUR })).status, "sent");
    assert.equal((await noticesOf(a)).length, 3);
    // Otra tienda no comparte el límite.
    const other = await makeShop();
    await follow(other.id);
    assert.equal((await fn.noticeFromProductWrite(admin, autoId(), null, product(other), { now })).status, "sent");
  });

  it("respeta 'Seguir sin avisos', 'Avisos de tiendas' apagado y las tiendas ocultas; los bloqueos NO cortan avisos", async () => {
    const shop = await makeShop();
    const yes = await follow(shop.id);
    const quiet = await follow(shop.id, { notify: false });
    const off = await follow(shop.id);
    await admin.doc(`shopPrefs/${off}`).set({ shopNotices: false });
    const on = await follow(shop.id);
    await admin.doc(`shopPrefs/${on}`).set({ shopNotices: true });
    const hid = await follow(shop.id);
    await admin.doc(`hiddenShops/${hid}/items/${shop.id}`).set({ createdAt: new Date() });
    const blockedByOwner = await follow(shop.id);
    await admin.doc(`blocks/${shop.owner}_${blockedByOwner}`).set({ blockerUid: shop.owner, blockedUid: blockedByOwner });
    const blocker = await follow(shop.id);
    await admin.doc(`blocks/${blocker}_${shop.owner}`).set({ blockerUid: blocker, blockedUid: shop.owner });
    const r = await fn.noticeFromProductWrite(admin, autoId(), null, product(shop));
    assert.equal(r.sentCount, 4);
    for (const f of [yes, on, blockedByOwner, blocker]) assert.equal((await noticesOf(f)).length, 1, f);
    for (const f of [quiet, off, hid]) assert.equal((await noticesOf(f)).length, 0, f);
  });

  it("con muchos seguidores, envía por grupos (aquí de a 3, a 10 seguidores)", async () => {
    const shop = await makeShop();
    const fs = [];
    for (let i = 0; i < 10; i += 1) fs.push(await follow(shop.id));
    const r = await fn.noticeFromProductWrite(admin, autoId(), null, product(shop), { pageSize: 3 });
    assert.equal(r.sentCount, 10);
    for (const f of fs) assert.equal((await noticesOf(f)).length, 1);
  });

  it("si se cae a mitad, el reintento sigue sin duplicar", async () => {
    const shop = await makeShop();
    const fs = [await follow(shop.id), await follow(shop.id), await follow(shop.id)];
    const pid = autoId();
    // Simula que decidió avisar pero se cayó antes de terminar: ya hay
    // un aviso mandado y la decisión quedó en "sending".
    const notice = await fn.decideProductNotice(admin, pid, product(shop), Date.now());
    await admin.doc(`notifications/${fs[0]}/items/shopProduct_${pid}`).set({ type: "shopProduct", read: true });
    const r = await fn.noticeFromProductWrite(admin, pid, null, product(shop));
    assert.equal(notice.status, "sending");
    assert.equal(r.status, "sent");
    for (const f of fs) assert.equal((await noticesOf(f)).length, 1);
    assert.equal((await admin.doc(`notifications/${fs[0]}/items/shopProduct_${pid}`).get()).data().read, true);
    assert.equal((await admin.doc(`shopProductNotices/${pid}`).get()).data().status, "sent");
  });

  it("los productos de antes (sin shopId), los borradores y las tiendas en pausa no avisan desde aquí", async () => {
    const shop = await makeShop();
    const f = await follow(shop.id);
    const seller = uid("vendedor");
    assert.equal((await fn.noticeFromProductWrite(admin, autoId(), { isPublished: false, sellerId: seller }, { isPublished: true, sellerId: seller, status: "published" })).status, "ignored");
    assert.equal((await fn.noticeFromProductWrite(admin, autoId(), null, product(shop, { status: "draft" }))).status, "ignored");
    assert.equal((await fn.noticeFromProductWrite(admin, "no-es-un-id", null, product(shop))).status, "ignored");
    const paused = await makeShop(uid("dueno"), { status: "paused" });
    await follow(paused.id);
    assert.equal((await fn.noticeFromProductWrite(admin, autoId(), null, product(paused))).reason, "shop-inactive");
    assert.equal((await noticesOf(f)).length, 0);
  });

  it("reglas: cada quien lee sus avisos; nadie fabrica uno de tienda ni lee los registros del servidor", async () => {
    const shop = await makeShop();
    const a = await follow(shop.id);
    const pid = autoId();
    await fn.noticeFromProductWrite(admin, pid, null, product(shop));
    await assertSucceeds(getDoc(doc(dbOf(a), "notifications", a, "items", `shopProduct_${pid}`)));
    await assertSucceeds(updateDoc(doc(dbOf(a), "notifications", a, "items", `shopProduct_${pid}`), { read: true }));
    await assertFails(updateDoc(doc(dbOf(a), "notifications", a, "items", `shopProduct_${pid}`), { shopName: "Otra" }));
    await assertFails(getDocs(collection(dbOf(shop.owner), "notifications", a, "items")));
    // Nadie crea un aviso "shopProduct" desde la app.
    const bad = { type: "shopProduct", shopId: shop.id, shopName: shop.name, productId: pid, productTitle: "x", read: false, createdAt: serverTimestamp() };
    await assertFails(addDoc(collection(dbOf(shop.owner), "notifications", a, "items"), bad));
    await assertFails(addDoc(collection(dbOf(shop.owner), "notifications", a, "items"), { ...bad, fromUid: shop.owner, fromName: "Alguien", fromIdentity: "" }));
    // Los registros del servidor no los lee nadie.
    for (const who of [a, shop.owner]) {
      await assertFails(getDoc(doc(dbOf(who), "shopProductNotices", pid)));
      await assertFails(getDoc(doc(dbOf(who), "shopNoticeState", shop.id)));
    }
  });
});
