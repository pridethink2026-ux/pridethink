/*
  shopNotify.js — punto 151, Tienda 1E-2 (contador de seguidores) y 1E-3
  (avisos de producto nuevo), lado servidor
  ----------------------------------------------------------------------
  ESCRITA, SIN PUBLICAR (2026-12-30): se publica con el deploy de
  funciones coordinado con Rorby (ver CONTEXTO.md).

  1E-2 — countShopFollowers: cada vez que alguien sigue o deja de seguir
  una tienda (shopFollows/{uid}_{shopId}), el servidor VUELVE A CONTAR
  (count() en una transacción; no suma ni resta) y guarda en
  shopStats/{shopId} { followers }: el texto "lt5" con menos de 5, o el
  número desde 5. Así:
    - el número real con menos de 5 nunca se guarda en ningún lado (el
      dueño no lo puede ver ni leyendo la base de datos);
    - si Firebase repite un evento, el resultado es el mismo;
    - solo se escribe si cambia (con menos de 5 no se escribe nada, así ni
      la hora de cambio delata cuándo alguien siguió).
  shopStats lo lee solo el dueño (firestore.rules); nadie lo escribe desde
  la app.

  1E-3 — notifyShopProductPublished: cuando un producto DE TIENDA (con
  shopId; los de antes no se tocan y la app los sigue avisando como hoy,
  notifyFollowersOfNewProduct) pasa a "published":
    1. En una transacción: si ya existe shopProductNotices/{productId}, ya
       se decidió (evento repetido, o se despublicó y volvió a publicar):
       no hay aviso nuevo. Si no, mira shopNoticeState/{shopId} (horas de
       los avisos de las últimas 24 h): con 2 o más, no avisa
       ("daily-limit"); si no, suma esta hora. Guarda la decisión. Dos
       publicaciones a la vez: la transacción hace que una espere a la
       otra, así nunca pasan de 2.
    2. Si toca avisar: a cada seguidor de la tienda con notify == true,
       sin "Avisos de tiendas" apagado (shopPrefs/{uid}.shopNotices) y sin
       la tienda oculta (hiddenShops). Los bloqueos NO cortan avisos
       (decisión de Ernesto: delataría al dueño). De a 400 seguidores, con
       BulkWriter. El aviso: notifications/{uid}/items/shopProduct_{id}
       (id fijo: un reintento no lo duplica) con type "shopProduct", la
       tienda (id, nombre, logo) y el producto (id, título). Ningún dato
       del dueño: sin fromUid, fromName ni fromIdentity.
    3. Marca la decisión como "sent". Si la función se cae a mitad,
       Firebase la reintenta (retry) y sigue desde "sending" sin duplicar.
  shopProductNotices y shopNoticeState no los lee nadie desde la app.
*/

const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const logger = require("firebase-functions/logger");

const ID = /^[A-Za-z0-9]{20}$/;
const UNDER_FIVE = "lt5";
const FOLLOWERS_SHOWN_FROM = 5;
const NOTICES_PER_DAY = 2;
const DAY_MS = 24 * 60 * 60 * 1000;
const NOTIFICATION_TTL_MS = 30 * DAY_MS; // igual que notify() en src/utils.js
const FANOUT_PAGE = 400;
const MAX_EVENT_AGE_MS = 6 * 60 * 60 * 1000; // reintentos: no más allá de 6 h

// --- 1E-2 --------------------------------------------------------------

async function recountShopFollowers(db, shopId) {
  if (typeof shopId !== "string" || !ID.test(shopId)) return null;
  const statsRef = db.doc(`shopStats/${shopId}`);
  const followers = db.collection("shopFollows").where("shopId", "==", shopId);
  return db.runTransaction(async (tx) => {
    const [agg, stats] = await Promise.all([tx.get(followers.count()), tx.get(statsRef)]);
    const n = agg.data().count;
    const value = n < FOLLOWERS_SHOWN_FROM ? UNDER_FIVE : n;
    const current = stats.exists ? stats.data().followers : UNDER_FIVE;
    if (current === value) return value; // no cambia: no se escribe
    tx.set(statsRef, { followers: value, updatedAt: FieldValue.serverTimestamp() });
    return value;
  });
}

// El evento de shopFollows: solo al seguir o dejar de seguir (cambiar
// "notify" no cambia el número).
async function followersFromEvent(db, event) {
  const before = event.data && event.data.before && event.data.before.exists ? event.data.before.data() : null;
  const after = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null;
  if (before && after) return null;
  const shopId = (after || before || {}).shopId;
  return recountShopFollowers(db, shopId);
}

// --- 1E-3 --------------------------------------------------------------

// Decide (en una transacción) si este producto avisa. Devuelve la decisión
// guardada: { status: "sending" | "sent" | "skipped", reason?, ... }.
async function decideProductNotice(db, productId, product, now) {
  const shopId = product.shopId;
  const noticeRef = db.doc(`shopProductNotices/${productId}`);
  const stateRef = db.doc(`shopNoticeState/${shopId}`);
  const shopRef = db.doc(`shops/${shopId}`);
  return db.runTransaction(async (tx) => {
    const [notice, state, shop] = await tx.getAll(noticeRef, stateRef, shopRef);
    if (notice.exists) return { ...notice.data(), repeated: true };
    const base = { shopId, createdAt: Timestamp.fromMillis(now) };
    if (!shop.exists || shop.data().status !== "active") {
      const skipped = { ...base, status: "skipped", reason: "shop-inactive" };
      tx.create(noticeRef, skipped);
      return skipped;
    }
    const recent = (state.exists ? state.data().sentAt || [] : []).filter((ts) => ts.toMillis() > now - DAY_MS);
    if (recent.length >= NOTICES_PER_DAY) {
      const skipped = { ...base, status: "skipped", reason: "daily-limit" };
      tx.create(noticeRef, skipped);
      return skipped;
    }
    tx.set(stateRef, { sentAt: [...recent, Timestamp.fromMillis(now)] });
    const sending = {
      ...base,
      status: "sending",
      // Revisión en el servidor (shopReview.js): el nombre que se revisó
      // con el producto y el logo APROBADO de la tienda ("public"), nunca
      // uno que todavía no se revisó.
      shopName: String(product.shopName || "").slice(0, 40),
      shopLogoUrl: (shop.data().public && shop.data().public.logoUrl) || "",
      productTitle: String(product.title || "").slice(0, 100),
    };
    tx.create(noticeRef, sending);
    return sending;
  });
}

// Manda el aviso a los seguidores, de a FANOUT_PAGE. Devuelve cuántos.
async function sendProductNotice(db, productId, notice, { pageSize = FANOUT_PAGE, now = Date.now() } = {}) {
  const writer = db.bulkWriter();
  // Ya existía (reintento): no es un error, no se reescribe.
  writer.onWriteError((err) => err.code !== 6 && err.failedAttempts < 3);
  let sent = 0;
  let last = null;
  for (;;) {
    let q = db.collection("shopFollows").where("shopId", "==", notice.shopId).limit(pageSize);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) break;
    last = snap.docs[snap.docs.length - 1];
    const followers = snap.docs.map((d) => d.data()).filter((f) => f.notify === true && typeof f.followerUid === "string");
    if (followers.length > 0) {
      const prefs = await db.getAll(...followers.map((f) => db.doc(`shopPrefs/${f.followerUid}`)));
      const hidden = await db.getAll(...followers.map((f) => db.doc(`hiddenShops/${f.followerUid}/items/${notice.shopId}`)));
      followers.forEach((f, i) => {
        if (prefs[i].exists && prefs[i].data().shopNotices === false) return;
        if (hidden[i].exists) return;
        writer
          .create(db.doc(`notifications/${f.followerUid}/items/shopProduct_${productId}`), {
            type: "shopProduct",
            shopId: notice.shopId,
            shopName: notice.shopName,
            shopLogoUrl: notice.shopLogoUrl,
            productId,
            productTitle: notice.productTitle,
            createdAt: FieldValue.serverTimestamp(),
            expireAt: Timestamp.fromMillis(now + NOTIFICATION_TTL_MS),
            read: false,
          })
          .catch(() => {}); // ya existía: ver onWriteError
        sent += 1;
      });
    }
    if (snap.size < pageSize) break;
  }
  await writer.close();
  return sent;
}

// Todo el paso 1E-3 para un cambio de products/{productId}.
async function noticeFromProductWrite(db, productId, before, after, { now = Date.now(), pageSize } = {}) {
  if (!ID.test(productId)) return { status: "ignored" };
  // Solo productos de tienda (los de antes avisan desde la app, como hoy).
  if (!after || typeof after.shopId !== "string" || !ID.test(after.shopId)) return { status: "ignored" };
  if (after.status !== "published") return { status: "ignored" };
  if (before && before.status === "published") return { status: "ignored" };
  const notice = await decideProductNotice(db, productId, after, now);
  if (notice.status !== "sending") return notice;
  const sent = await sendProductNotice(db, productId, notice, { now, pageSize });
  await db.doc(`shopProductNotices/${productId}`).update({ status: "sent", sentCount: sent });
  return { ...notice, status: "sent", sentCount: sent };
}

function eventTooOld(event) {
  const t = Date.parse(event.time || "");
  return Number.isFinite(t) && Date.now() - t > MAX_EVENT_AGE_MS;
}

exports.countShopFollowers = onDocumentWritten({ document: "shopFollows/{followId}", retry: true }, async (event) => {
  if (eventTooOld(event)) return;
  const result = await followersFromEvent(getFirestore(), event);
  if (result !== null) logger.info("tienda: seguidores", { result });
});

exports.notifyShopProductPublished = onDocumentWritten({ document: "products/{productId}", retry: true }, async (event) => {
  if (eventTooOld(event)) return;
  const before = event.data.before.exists ? event.data.before.data() : null;
  const after = event.data.after.exists ? event.data.after.data() : null;
  const result = await noticeFromProductWrite(getFirestore(), event.params.productId, before, after);
  if (result.status !== "ignored") {
    logger.info("tienda: aviso de producto nuevo", { productId: event.params.productId, status: result.status, reason: result.reason, sent: result.sentCount });
  }
});

// Para las pruebas del emulador (tests/rules/tienda-1e2-1e3.test.mjs).
exports._test = { recountShopFollowers, followersFromEvent, decideProductNotice, sendProductNotice, noticeFromProductWrite, UNDER_FIVE, NOTICES_PER_DAY };
