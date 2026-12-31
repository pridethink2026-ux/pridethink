/*
  shopReview.js — revisión en el servidor de la Tienda (2026-12-31)
  -----------------------------------------------------------------
  ESCRITA, SIN PUBLICAR. Se publica con el deploy de funciones
  coordinado con Rorby, SOLO estas funciones por nombre (las 8 de Rorby
  en index.js no se tocan).

  Qué revisa (sin contactos para vender fuera de Pridethink ni contenido
  prohibido):
    - Producto: título, descripción, fabricante, nombre de la tienda y
      cada foto.
    - Tienda: nombre, descripción y logo.
    - Catálogo: nombre y descripción.
  Textos: shopText.js (gratis). Fotos y logo: Google Cloud Vision (texto
  de la foto, logos de redes y mensajería, SafeSearch) y un lector de QR.
  Las marcas normales (Nike, Apple…) no se bloquean: solo los logos de
  redes sociales y de apps de mensajes. SafeSearch bloquea solo lo sexual
  explícito y la violencia fuerte (VERY_LIKELY); "probable" va a revisión
  a mano; "racy" (ropa interior, trajes de baño, torsos) no cuenta.

  Cómo queda cada cosa:
    - Producto: la app nunca lo publica. Lo deja en status "review"; si
      todo está bien, el SERVIDOR lo pasa a "published" y guarda
      approvedHash (la huella de esos textos y fotos exactos). Si los
      textos o las fotos cambian, las reglas lo obligan a volver a
      "review". El resultado se escribe en una transacción que vuelve a
      leer el producto: si cambió mientras se revisaba, no se escribe
      nada (lo revisa el siguiente evento). Así un resultado viejo nunca
      aprueba lo nuevo.
    - Tienda: lo aprobado se copia en "public" ({ name, description,
      logoUrl }); la app muestra a los demás solo "public".
    - Catálogo: solo lo ve su dueño; se guarda el resultado en "review".
    - Lo que ya existía: retryShopReviews lo pasa por la revisión UNA vez
      (shopReviewState/migration).
  El resultado (si no se aprueba): review = { status: "blocked" | "doubt"
  | "error" | "limit", kind: "contact" | "safety", where: ["title",
  "photo2", …], updatedAt (la versión revisada), attempts, day }. Nunca
  lleva lo que se encontró (para no enseñar a saltarse el filtro).

  No se paga dos veces por la misma foto: el resultado de cada foto se
  guarda en shopImageReviews/{md5 del archivo} (el md5 sale de los datos
  del archivo en Storage, sin bajarlo). Límite diario por tienda de fotos
  NUEVAS revisadas con Vision (SHOP_PHOTOS_PER_DAY): pasado el límite,
  queda "limit" y se revisa al día siguiente (retryShopReviews).
  shopImageReviews, shopReviewQuota y shopReviewState no los lee ni
  escribe nadie desde la app (firestore.rules: cerrado).
*/

const crypto = require("crypto");
const { FieldPath, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { classifyText } = require("./shopText");

const ID = /^[A-Za-z0-9]{20}$/;
const SHOP_PHOTOS_PER_DAY = 40;
const MAX_ATTEMPTS = 5;
// Si otra revisión está pagando la misma foto, esperar su resultado.
const PHOTO_WAIT_MS = 25000;
const PHOTO_CLAIM_STALE_MS = 2 * 60 * 1000;

// Logos de redes y mensajería (no las marcas de productos).
const SOCIAL_LOGOS = [
  "instagram", "facebook", "tiktok", "whatsapp", "telegram", "snapchat", "twitter", "youtube",
  "onlyfans", "wechat", "messenger", "discord", "kwai", "likee", "capcut", "douyin", "threads",
  "pinterest", "linkedin",
];
// Cortos: solo si Vision dice exactamente eso.
const SOCIAL_LOGOS_EXACT = ["x", "line", "signal"];
const LOGO_BLOCK_SCORE = 0.7;
const LOGO_DOUBT_SCORE = 0.5;
const LIKELIHOOD = { UNKNOWN: 0, VERY_UNLIKELY: 1, UNLIKELY: 2, POSSIBLE: 3, LIKELY: 4, VERY_LIKELY: 5 };

class LimitError extends Error {
  constructor() {
    super("límite diario de fotos de la tienda");
    this.code = "limit";
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hashOf = (value) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const level = (v) => (typeof v === "number" ? v : LIKELIHOOD[v] || 0);
const dayOf = (date) => date.toISOString().slice(0, 10);

// "https://firebasestorage.googleapis.com/v0/b/<b>/o/<ruta>?alt=..." -> ruta
function pathOfUrl(url) {
  const m = /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?]+)\?/.exec(url || "");
  return m ? decodeURIComponent(m[1]) : null;
}

// ---------------------------------------------------------------------------
// Una foto
// ---------------------------------------------------------------------------

// Qué dice lo que Vision y el lector de QR encontraron en UNA foto.
function photoVerdict(res, qrText) {
  const safe = res.safeSearchAnnotation || {};
  if (level(safe.adult) >= 5 || level(safe.violence) >= 5) return { verdict: "block", kind: "safety" };
  let doubt = level(safe.adult) >= 4 || level(safe.violence) >= 4;

  for (const logo of res.logoAnnotations || []) {
    const d = String(logo.description || "").toLowerCase().trim();
    const compact = d.replace(/\s+/g, "");
    const social = SOCIAL_LOGOS.some((s) => compact.includes(s)) || SOCIAL_LOGOS_EXACT.includes(d);
    if (!social) continue;
    if ((logo.score || 0) >= LOGO_BLOCK_SCORE) return { verdict: "block", kind: "contact" };
    if ((logo.score || 0) >= LOGO_DOUBT_SCORE) doubt = true;
  }

  const text = (res.textAnnotations && res.textAnnotations[0] && res.textAnnotations[0].description) || "";
  const textVerdict = classifyText(text, { fromImage: true });
  if (textVerdict === "block") return { verdict: "block", kind: "contact" };
  if (textVerdict === "doubt") doubt = true;

  if (qrText !== null && qrText !== undefined) {
    // Un QR que lleva a una red o a un contacto, se bloquea; cualquier
    // otro QR (por ejemplo el de un empaque) va a revisión a mano.
    if (/(wa\.me|t\.me|whatsapp|instagram|tiktok|facebook|telegram|^tel:|^mailto:|^sms:)/i.test(qrText)) {
      return { verdict: "block", kind: "contact" };
    }
    doubt = true;
  }
  return doubt ? { verdict: "doubt", kind: "contact" } : { verdict: "ok" };
}

// El resultado de una foto: del guardado si ya se revisó (sin pagar), o
// con Vision (cuenta para el límite diario de la tienda).
async function reviewPhoto(db, deps, shopId, path) {
  const meta = await deps.storage.meta(path);
  if (!meta || !meta.md5) throw new Error("foto sin datos");
  const key = Buffer.from(meta.md5, "base64").toString("hex");
  const ref = db.doc(`shopImageReviews/${key}`);

  // ¿Ya está, o la está revisando otra revisión? Si no, la reservo.
  const deadline = Date.now() + PHOTO_WAIT_MS;
  for (;;) {
    const claim = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = deps.now();
      if (snap.exists) {
        const data = snap.data();
        if (data.verdict) return { done: data };
        if (now.getTime() - (data.claimedAt || 0) < PHOTO_CLAIM_STALE_MS) return { wait: true };
      }
      tx.set(ref, { claimedAt: now.getTime() });
      return { mine: true };
    });
    if (claim.done) return { verdict: claim.done.verdict, kind: claim.done.kind || null, cached: true };
    if (claim.mine) break;
    if (Date.now() > deadline) throw new Error("foto ocupada");
    await sleep(1000);
  }

  try {
    // Límite diario de fotos nuevas de la tienda.
    const quotaRef = db.doc(`shopReviewQuota/${shopId}_${dayOf(deps.now())}`);
    await db.runTransaction(async (tx) => {
      const q = await tx.get(quotaRef);
      const used = q.exists ? q.data().photos || 0 : 0;
      if (used >= SHOP_PHOTOS_PER_DAY) throw new LimitError();
      tx.set(quotaRef, { shopId, photos: used + 1 }, { merge: true });
    });
    const image = await deps.storage.download(path);
    const res = await deps.vision.annotatePhoto(image);
    const qrText = await deps.qr.decode(image);
    const result = photoVerdict(res || {}, qrText);
    await ref.set({ verdict: result.verdict, kind: result.kind || null, reviewedAt: FieldValue.serverTimestamp() });
    return { ...result, cached: false };
  } catch (err) {
    // Sin resultado: se libera la reserva para el próximo intento.
    await ref.delete().catch(() => {});
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Juntar el resultado
// ---------------------------------------------------------------------------

// parts: [{ where, verdict, kind }] -> { status, kind?, where? }
function combine(parts) {
  const blocked = parts.filter((p) => p.verdict === "block");
  if (blocked.length) {
    const kind = blocked.some((p) => p.kind === "safety") ? "safety" : "contact";
    return { status: "blocked", kind, where: blocked.map((p) => p.where) };
  }
  const doubts = parts.filter((p) => p.verdict === "doubt");
  if (doubts.length) return { status: "doubt", where: doubts.map((p) => p.where) };
  return { status: "approved" };
}

async function reviewParts(db, deps, shopId, texts, photos) {
  const parts = texts.map(([where, text]) => ({ where, verdict: classifyText(text) }));
  for (const [where, path] of photos) {
    if (!path) {
      parts.push({ where, verdict: "doubt" });
      continue;
    }
    const r = await reviewPhoto(db, deps, shopId, path);
    parts.push({ where, verdict: r.verdict, kind: r.kind });
  }
  return combine(parts);
}

// Error o límite: se guarda para reintentar (retryShopReviews). Después de
// MAX_ATTEMPTS errores, a revisión a mano.
function failureOf(err, previous, deps) {
  const attempts = ((previous && previous.attempts) || 0) + 1;
  if (err instanceof LimitError) return { status: "limit", day: dayOf(deps.now()), attempts: (previous && previous.attempts) || 0 };
  if (attempts >= MAX_ATTEMPTS) return { status: "doubt", where: [], attempts };
  return { status: "error", attempts };
}

// ---------------------------------------------------------------------------
// Producto
// ---------------------------------------------------------------------------

function productContent(p) {
  return {
    title: p.title || "",
    description: p.description || "",
    manufacturer: p.manufacturer || "",
    shopName: p.shopName || "",
    imageUrls: Array.isArray(p.imageUrls) ? p.imageUrls : [],
  };
}

const sameTime = (a, b) => {
  if (!a || !b) return a === b;
  return typeof a.isEqual === "function" ? a.isEqual(b) : String(a) === String(b);
};

// ¿Hay que revisar esta versión? (evita repetir por la propia escritura
// del servidor; los errores y el límite los reintenta retryShopReviews).
function productNeedsReview(p, { retry = false } = {}) {
  if (!p || p.status !== "review" || !ID.test(p.shopId || "")) return false;
  if (!p.review) return true;
  if (!sameTime(p.review.updatedAt, p.updatedAt)) return true;
  return retry && (p.review.status === "error" || p.review.status === "limit");
}

async function reviewProduct(db, deps, productId, { retry = false } = {}) {
  if (!ID.test(productId)) return { status: "ignored" };
  const ref = db.doc(`products/${productId}`);
  const snap = await ref.get();
  const p = snap.exists ? snap.data() : null;
  if (!productNeedsReview(p, { retry })) return { status: "ignored" };
  if (retry && p.review && p.review.status === "limit" && p.review.day === dayOf(deps.now())) return { status: "ignored" };

  const content = productContent(p);
  const hash = hashOf(content);
  const prefix = `shopImages/${p.shopId}/${productId}/`;
  let outcome;
  try {
    outcome = await reviewParts(
      db,
      deps,
      p.shopId,
      [["title", content.title], ["description", content.description], ["manufacturer", content.manufacturer], ["shopName", content.shopName]],
      content.imageUrls.map((url, i) => {
        const path = pathOfUrl(url);
        return [`photo${i + 1}`, path && path.startsWith(prefix) ? path : null];
      })
    );
  } catch (err) {
    outcome = failureOf(err, p.review, deps);
  }

  return db.runTransaction(async (tx) => {
    const now = await tx.get(ref);
    const cur = now.exists ? now.data() : null;
    // Cambió mientras se revisaba: este resultado ya no vale.
    if (!cur || cur.status !== "review" || hashOf(productContent(cur)) !== hash || !sameTime(cur.updatedAt, p.updatedAt)) {
      return { status: "stale" };
    }
    if (outcome.status === "approved") {
      tx.update(ref, { status: "published", approvedHash: hash, review: FieldValue.delete() });
      return { status: "published" };
    }
    tx.update(ref, { review: { ...outcome, updatedAt: p.updatedAt, reviewedAt: FieldValue.serverTimestamp() } });
    return { status: outcome.status, where: outcome.where, kind: outcome.kind };
  });
}

// ---------------------------------------------------------------------------
// Tienda
// ---------------------------------------------------------------------------

const shopContent = (s) => ({ name: s.name || "", description: s.description || "", logoUrl: s.logoUrl || "" });

function shopNeedsReview(s, { retry = false } = {}) {
  if (!s) return false;
  const content = shopContent(s);
  if (s.public && hashOf(shopContent(s.public)) === hashOf(content)) return false;
  if (!s.review) return true;
  if (!sameTime(s.review.updatedAt, s.updatedAt)) return true;
  return retry && (s.review.status === "error" || s.review.status === "limit");
}

async function reviewShop(db, deps, shopId, { retry = false } = {}) {
  if (!ID.test(shopId)) return { status: "ignored" };
  const ref = db.doc(`shops/${shopId}`);
  const snap = await ref.get();
  const s = snap.exists ? snap.data() : null;
  if (!shopNeedsReview(s, { retry })) return { status: "ignored" };
  if (retry && s.review && s.review.status === "limit" && s.review.day === dayOf(deps.now())) return { status: "ignored" };

  const content = shopContent(s);
  const hash = hashOf(content);
  let outcome;
  try {
    const path = content.logoUrl ? pathOfUrl(content.logoUrl) : "";
    const photos = content.logoUrl ? [["logo", path && path.startsWith(`shopLogos/${shopId}/`) ? path : null]] : [];
    outcome = await reviewParts(db, deps, shopId, [["name", content.name], ["description", content.description]], photos);
  } catch (err) {
    outcome = failureOf(err, s.review, deps);
  }

  return db.runTransaction(async (tx) => {
    const now = await tx.get(ref);
    const cur = now.exists ? now.data() : null;
    if (!cur || hashOf(shopContent(cur)) !== hash || !sameTime(cur.updatedAt, s.updatedAt)) return { status: "stale" };
    if (outcome.status === "approved") {
      tx.update(ref, { public: content, review: FieldValue.delete() });
      return { status: "approved" };
    }
    tx.update(ref, { review: { ...outcome, updatedAt: s.updatedAt, reviewedAt: FieldValue.serverTimestamp() } });
    return { status: outcome.status, where: outcome.where, kind: outcome.kind };
  });
}

// ---------------------------------------------------------------------------
// Catálogo (solo textos)
// ---------------------------------------------------------------------------

async function reviewCatalog(db, deps, catalogId) {
  if (!ID.test(catalogId)) return { status: "ignored" };
  const ref = db.doc(`catalogs/${catalogId}`);
  const snap = await ref.get();
  const c = snap.exists ? snap.data() : null;
  if (!c || (c.review && sameTime(c.review.updatedAt, c.updatedAt))) return { status: "ignored" };
  const content = { name: c.name || "", description: c.description || "" };
  const outcome = combine([
    { where: "name", verdict: classifyText(content.name) },
    { where: "description", verdict: classifyText(content.description) },
  ]);
  return db.runTransaction(async (tx) => {
    const now = await tx.get(ref);
    const cur = now.exists ? now.data() : null;
    if (!cur || hashOf({ name: cur.name || "", description: cur.description || "" }) !== hashOf(content) || !sameTime(cur.updatedAt, c.updatedAt)) {
      return { status: "stale" };
    }
    tx.update(ref, { review: { ...outcome, updatedAt: c.updatedAt, reviewedAt: FieldValue.serverTimestamp() } });
    return { status: outcome.status, where: outcome.where };
  });
}

// ---------------------------------------------------------------------------
// Reintentos y lo que ya estaba publicado antes de esta revisión
// ---------------------------------------------------------------------------

const PAGE = 200;

// Recorre una consulta completa, de a PAGE (por id, sin índices nuevos).
async function forEachDoc(query, fn) {
  let last = null;
  for (;;) {
    let q = query.orderBy(FieldPath.documentId()).limit(PAGE);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    for (const d of snap.docs) await fn(d);
    if (snap.size < PAGE) return;
    last = snap.docs[snap.docs.length - 1];
  }
}

// UNA sola vez (shopReviewState/migration): lo que existía antes de esta
// revisión. Los productos publicados sin approvedHash vuelven a "review"
// (sin avisar otra vez a los seguidores: se deja su aviso como "skipped"),
// y todas las tiendas y catálogos se revisan.
async function migrateOnce(db, deps) {
  const stateRef = db.doc("shopReviewState/migration");
  const state = await stateRef.get();
  if (state.exists && state.data().done) return null;
  const counts = { migrated: 0, shops: 0, catalogs: 0 };
  await forEachDoc(db.collection("products").where("status", "==", "published"), async (d) => {
    const p = d.data();
    if (p.approvedHash) return;
    if (typeof p.shopId === "string" && ID.test(p.shopId)) {
      await db
        .doc(`shopProductNotices/${d.id}`)
        .create({ shopId: p.shopId, createdAt: Timestamp.fromDate(deps.now()), status: "skipped", reason: "before-review" })
        .catch(() => {}); // ya tenía aviso
    }
    await d.ref.update({ status: "review" });
    counts.migrated += 1;
  });
  await forEachDoc(db.collection("shops"), async (d) => {
    const r = await reviewShop(db, deps, d.id);
    if (r.status !== "ignored") counts.shops += 1;
  });
  await forEachDoc(db.collection("catalogs"), async (d) => {
    const r = await reviewCatalog(db, deps, d.id);
    if (r.status !== "ignored") counts.catalogs += 1;
  });
  await stateRef.set({ done: true, doneAt: FieldValue.serverTimestamp(), ...counts });
  return counts;
}

// Cada hora: la migración (la primera vez) y lo que quedó con error o con
// el límite del día anterior. Lo dudoso no se reintenta: espera al equipo.
async function retryReviews(db, deps, { limit = 50 } = {}) {
  const migration = await migrateOnce(db, deps);
  const counts = { products: 0, shops: 0, migration };
  const products = await db.collection("products").where("review.status", "in", ["error", "limit"]).limit(limit).get();
  for (const d of products.docs) {
    const r = await reviewProduct(db, deps, d.id, { retry: true });
    if (r.status !== "ignored") counts.products += 1;
  }
  const shops = await db.collection("shops").where("review.status", "in", ["error", "limit"]).limit(limit).get();
  for (const d of shops.docs) {
    const r = await reviewShop(db, deps, d.id, { retry: true });
    if (r.status !== "ignored") counts.shops += 1;
  }
  return counts;
}

module.exports = {
  SHOP_PHOTOS_PER_DAY,
  MAX_ATTEMPTS,
  pathOfUrl,
  photoVerdict,
  reviewPhoto,
  reviewProduct,
  reviewShop,
  reviewCatalog,
  retryReviews,
  migrateOnce,
  productNeedsReview,
  hashOf,
};
