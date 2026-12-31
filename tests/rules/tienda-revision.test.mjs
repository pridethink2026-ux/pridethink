/*
  Pruebas de la revisión en el servidor de la Tienda (2026-12-31).
  - El servidor (functions/shopReview.js) contra el emulador de Firestore,
    con Vision, Storage y el lector de QR DE MENTIRA (sin gastar): cada
    foto es un texto, y la respuesta de "Vision" se elige por foto. Se
    cuentan las llamadas a Vision para ver que no se paga dos veces.
  - Las reglas (firestore.rules): los intentos del tramposo de marcarse
    como aprobado, cambiar la foto después de aprobar o escribir el
    resultado de la revisión.
  - Que la app y el servidor decidan igual sobre los textos.
*/
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { deleteField, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { FAKE_JPEG, PROJECT_ID, autoId, getTestEnv, uid } from "./helpers.mjs";
import { importSrc } from "../../scripts/import-src.mjs";

const { findContactInfo } = await importSrc("shopContact");
const { buildSearchWords } = await importSrc("productPages");

const require = createRequire(new URL("../../functions/index.js", import.meta.url));
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const review = require("./shopReview.js");
const { classifyText } = require("./shopText.js");
const { _test: real } = require("./shopReviewFunctions.js");

let env;
let admin;
before(async () => {
  env = await getTestEnv();
  await env.clearFirestore(); // la migración recorre todo: solo datos de esta prueba
  admin = getFirestore(initializeApp({ projectId: PROJECT_ID }, "pruebas-shopReview"));
});
after(async () => {
  await env.cleanup();
});

const dbOf = (who) => env.authenticatedContext(who).firestore();

// ---------------------------------------------------------------------------
// Vision, Storage y QR de mentira
// ---------------------------------------------------------------------------

// photos: ruta -> contenido (un texto único por foto). answers: contenido ->
// respuesta de Vision. qrs: contenido -> texto del QR.
function fakeDeps({ now = new Date("2026-12-31T15:00:00Z") } = {}) {
  const photos = new Map();
  const answers = new Map();
  const qrs = new Map();
  const calls = { vision: 0, download: 0 };
  const deps = {
    calls,
    photos,
    answers,
    qrs,
    clock: { now },
    onVision: null, // para cambiar el producto en medio de la revisión
    failVision: false,
    storage: {
      async meta(path) {
        if (!photos.has(path)) throw new Error("no existe");
        return { md5: crypto.createHash("md5").update(photos.get(path)).digest("base64") };
      },
      async download(path) {
        calls.download += 1;
        return Buffer.from(photos.get(path));
      },
    },
    vision: {
      async annotatePhoto(buf) {
        calls.vision += 1;
        if (deps.onVision) await deps.onVision();
        if (deps.failVision) throw new Error("vision caída");
        return answers.get(buf.toString()) || {};
      },
    },
    qr: { decode: async (buf) => (qrs.has(buf.toString()) ? qrs.get(buf.toString()) : null) },
    now: () => deps.clock.now,
  };
  return deps;
}

const urlOf = (path) =>
  "https://firebasestorage.googleapis.com/v0/b/pridethink-prototipo.firebasestorage.app/o/" +
  `${encodeURIComponent(path)}?alt=media&token=0a1b2c3d-4e5f-6789-abcd-ef0123456789`;

// Una foto del producto con su contenido (y la respuesta de Vision).
function addPhoto(deps, shopId, productId, answer = {}, { qr } = {}) {
  const content = `foto-${uid("c")}`;
  const path = `shopImages/${shopId}/${productId}/${autoId()}.jpg`;
  deps.photos.set(path, content);
  deps.answers.set(content, answer);
  if (qr !== undefined) deps.qrs.set(content, qr);
  return { path, url: urlOf(path), content };
}
// Otra ruta con el MISMO archivo (mismo md5).
function samePhotoAt(deps, photo, shopId, productId) {
  const path = `shopImages/${shopId}/${productId}/${autoId()}.jpg`;
  deps.photos.set(path, photo.content);
  return { path, url: urlOf(path), content: photo.content };
}

// ---------------------------------------------------------------------------
// Tiendas y productos (con las reglas, como la app)
// ---------------------------------------------------------------------------

async function makeShop(owner = uid("dueno"), name = `Tienda ${uid("n")}`) {
  const db = dbOf(owner);
  const id = autoId();
  const batch = writeBatch(db);
  batch.set(doc(db, "shops", id), { name, nameKey: name.toLowerCase(), description: "", logoUrl: "", status: "active", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(db, "shopOwners", id), { ownerUid: owner, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopByOwner", owner), { shopId: id, createdAt: serverTimestamp() });
  batch.set(doc(db, "shopNames", name.toLowerCase()), { shopId: id });
  await assertSucceeds(batch.commit());
  return { id, name, owner };
}

function productData(shop, over = {}) {
  const d = {
    shopId: shop.id, shopName: shop.name, title: "Taza pintada", description: "", category: "Artesanías",
    condition: "new", manufacturer: "", isPersonalDesign: true, quantity: 3, priceCents: 1250, currency: "USD",
    freeShipping: false, weightOz: 14, lengthIn: 6, widthIn: 6, heightIn: 5, tier: "standard", catalogId: null,
    status: "review", imageUrls: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    ...over,
  };
  if (!("searchWords" in over)) d.searchWords = buildSearchWords(d.title);
  return d;
}

// Un producto mandado a revisión por su dueño, con sus fotos.
async function sendProduct(deps, shop, over = {}, answers = [{}]) {
  const id = autoId();
  const photos = answers.map((a) => addPhoto(deps, shop.id, id, a));
  await assertSucceeds(setDoc(doc(dbOf(shop.owner), "products", id), productData(shop, { imageUrls: photos.map((p) => p.url), ...over })));
  return { id, photos };
}

const read = async (path) => (await admin.doc(path).get()).data();

// ---------------------------------------------------------------------------

describe("Revisión en el servidor — productos", () => {
  it("lo normal se aprueba: queda publicado con la huella de lo revisado", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const { id } = await sendProduct(deps, shop, { title: "Zapatillas Nike talla 42", description: "Verano 2025-2026. Tallas 36 37 38 39 40. Mide 30 x 40 cm." }, [
      { logoAnnotations: [{ description: "Nike", score: 0.97 }], textAnnotations: [{ description: "NIKE AIR 7501234567890" }] },
    ]);
    const r = await review.reviewProduct(admin, deps, id);
    assert.equal(r.status, "published");
    const p = await read(`products/${id}`);
    assert.equal(p.status, "published");
    assert.equal(typeof p.approvedHash, "string");
    assert.ok(!("review" in p));
    assert.equal(deps.calls.vision, 1);
  });

  it("textos con contacto se bloquean y el mensaje dice DÓNDE, nunca QUÉ se encontró", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const { id } = await sendProduct(deps, shop, { title: "Taza", description: "Escríbeme al 312 456 7890 o a ana@correo.com" });
    await review.reviewProduct(admin, deps, id);
    const p = await read(`products/${id}`);
    assert.equal(p.status, "review");
    assert.equal(p.review.status, "blocked");
    assert.equal(p.review.kind, "contact");
    assert.deepEqual(p.review.where, ["description"]);
    const saved = JSON.stringify(p.review);
    for (const leak of ["312", "456", "7890", "correo", "@", "phone", "email"]) assert.ok(!saved.includes(leak), leak);
  });

  it("lo dudoso no se publica ni se bloquea: va a revisión a mano", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const { id } = await sendProduct(deps, shop, { title: "Código 30012345" });
    await review.reviewProduct(admin, deps, id);
    const p = await read(`products/${id}`);
    assert.equal(p.status, "review");
    assert.equal(p.review.status, "doubt");
  });

  it("SafeSearch: bloquea lo explícito y la violencia fuerte; lo probable a mano; ropa interior y trajes de baño pasan", async () => {
    const shop = await makeShop();
    const cases = [
      [{ adult: "VERY_LIKELY" }, "blocked", "safety"],
      [{ violence: "VERY_LIKELY" }, "blocked", "safety"],
      [{ adult: "LIKELY" }, "doubt"],
      [{ racy: "VERY_LIKELY", adult: "POSSIBLE" }, "published"],
      [{ racy: "LIKELY" }, "published"],
    ];
    for (const [safe, expected, kind] of cases) {
      const deps = fakeDeps();
      const { id } = await sendProduct(deps, shop, {}, [{}, { safeSearchAnnotation: safe }]);
      const r = await review.reviewProduct(admin, deps, id);
      assert.equal(r.status, expected, JSON.stringify(safe));
      if (kind) {
        assert.equal(r.kind, kind);
        assert.deepEqual(r.where, ["photo2"]);
      }
    }
  });

  it("logos: las marcas de productos pasan; los de redes y mensajería se bloquean (o a mano si Vision duda)", async () => {
    const shop = await makeShop();
    const cases = [
      [[{ description: "Nike", score: 0.98 }, { description: "Apple", score: 0.9 }, { description: "Coca-Cola", score: 0.95 }], "published"],
      [[{ description: "Instagram", score: 0.91 }], "blocked"],
      [[{ description: "WhatsApp", score: 0.85 }], "blocked"],
      [[{ description: "TikTok", score: 0.6 }], "doubt"],
      [[{ description: "X", score: 0.8 }], "blocked"],
      [[{ description: "Xbox", score: 0.9 }], "published"],
    ];
    for (const [logos, expected] of cases) {
      const deps = fakeDeps();
      const { id } = await sendProduct(deps, shop, {}, [{ logoAnnotations: logos }]);
      assert.equal((await review.reviewProduct(admin, deps, id)).status, expected, JSON.stringify(logos));
    }
  });

  it("texto dentro de la foto y códigos QR", async () => {
    const shop = await makeShop();
    const deps = fakeDeps();
    const a = await sendProduct(deps, shop, {}, [{ textAnnotations: [{ description: "Pedidos WhatsApp 312 456 7890" }] }]);
    assert.equal((await review.reviewProduct(admin, deps, a.id)).status, "blocked");
    const b = await sendProduct(deps, shop, {}, [{ textAnnotations: [{ description: "Hecho en México · 350 ml · Lote 2026-12" }] }]);
    assert.equal((await review.reviewProduct(admin, deps, b.id)).status, "published");

    for (const [qr, expected] of [["https://wa.me/573124567890", "blocked"], ["tel:+573124567890", "blocked"], ["https://instagram.com/anita", "blocked"], ["https://fabricante.com/garantia", "doubt"]]) {
      const id = autoId();
      const photo = addPhoto(deps, shop.id, id, {}, { qr });
      await assertSucceeds(setDoc(doc(dbOf(shop.owner), "products", id), productData(shop, { imageUrls: [photo.url] })));
      assert.equal((await review.reviewProduct(admin, deps, id)).status, expected, qr);
    }
  });

  it("una foto que no es de la carpeta de ESE producto no se aprueba", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const other = autoId();
    const id = autoId();
    const foreign = addPhoto(deps, shop.id, other, {});
    // Las reglas ya no lo dejan; si llegara (por ejemplo, de antes), el
    // servidor tampoco lo aprueba ni gasta en esa foto.
    await assertFails(setDoc(doc(dbOf(shop.owner), "products", id), productData(shop, { imageUrls: [foreign.url] })));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "products", id), productData(shop, { imageUrls: [foreign.url] }));
    });
    const r = await review.reviewProduct(admin, deps, id);
    assert.equal(r.status, "doubt");
    assert.equal(deps.calls.vision, 0);
  });

  it("NO se paga dos veces: repetir la revisión, la misma foto en otro producto o dos revisiones a la vez", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const a = await sendProduct(deps, shop);
    await review.reviewProduct(admin, deps, a.id);
    // Repetir (por ejemplo, el evento de su propia escritura): no hace nada.
    for (let i = 0; i < 3; i += 1) assert.equal((await review.reviewProduct(admin, deps, a.id)).status, "ignored");
    assert.equal(deps.calls.vision, 1);

    // El mismo archivo en otro producto: se usa el resultado guardado.
    const id = autoId();
    const copy = samePhotoAt(deps, a.photos[0], shop.id, id);
    await assertSucceeds(setDoc(doc(dbOf(shop.owner), "products", id), productData(shop, { imageUrls: [copy.url] })));
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "published");
    assert.equal(deps.calls.vision, 1);

    // Dos revisiones a la vez de una foto nueva: Vision una sola vez.
    const twin = await sendProduct(deps, shop);
    await Promise.all([review.reviewProduct(admin, deps, twin.id), review.reviewProduct(admin, deps, twin.id)]);
    assert.equal(deps.calls.vision, 2);
    assert.equal((await read(`products/${twin.id}`)).status, "published");
  });

  it("si cambia mientras se revisa, el resultado viejo NO aprueba lo nuevo", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const { id } = await sendProduct(deps, shop);
    const evil = addPhoto(deps, shop.id, id, { textAnnotations: [{ description: "WhatsApp 312 456 7890" }] });
    // En medio de la revisión, el dueño cambia la foto por otra.
    deps.onVision = async () => {
      deps.onVision = null;
      await assertSucceeds(updateDoc(doc(dbOf(shop.owner), "products", id), { imageUrls: [evil.url], updatedAt: serverTimestamp() }));
    };
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "stale");
    let p = await read(`products/${id}`);
    assert.equal(p.status, "review");
    assert.ok(!p.approvedHash);
    assert.equal(p.review.status, "pending", "queda la marca de la versión vieja, sin resultado");
    // La versión nueva se revisa por su cuenta (el evento de su escritura).
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "blocked");
    p = await read(`products/${id}`);
    assert.equal(p.status, "review");
  });

  it("límite diario por tienda: pasado el límite queda para mañana, sin llamar a Vision", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    await admin.doc(`shopReviewQuota/${shop.id}_2026-12-31`).set({ shopId: shop.id, photos: review.SHOP_PHOTOS_PER_DAY });
    const { id } = await sendProduct(deps, shop);
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "limit");
    assert.equal(deps.calls.vision, 0);
    const p = await read(`products/${id}`);
    assert.equal(p.review.status, "limit");
    assert.equal(p.review.day, "2026-12-31");
    // Ese mismo día, el reintento no lo toca; al día siguiente sí.
    assert.equal((await review.reviewProduct(admin, deps, id, { retry: true })).status, "ignored");
    deps.clock.now = new Date("2027-01-01T09:00:00Z");
    await review.retryReviews(admin, deps);
    assert.equal((await read(`products/${id}`)).status, "published");
    assert.equal(deps.calls.vision, 1);
    assert.equal((await read(`shopReviewQuota/${shop.id}_2027-01-01`)).photos, 1);
  });

  it("límite de todo el proyecto (muchas tiendas): también queda para mañana", async () => {
    const deps = fakeDeps({ now: new Date("2026-12-30T12:00:00Z") });
    await admin.doc("shopReviewQuota/todas_2026-12-30").set({ photos: review.ALL_PHOTOS_PER_DAY });
    const shop = await makeShop();
    const { id } = await sendProduct(deps, shop);
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "limit");
    assert.equal(deps.calls.vision, 0);
  });

  it("cada foto nueva cuenta para el límite; las ya revisadas no", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const a = await sendProduct(deps, shop, {}, [{}, {}, {}]);
    await review.reviewProduct(admin, deps, a.id);
    assert.equal((await read(`shopReviewQuota/${shop.id}_2026-12-31`)).photos, 3);
    const id = autoId();
    const copy = samePhotoAt(deps, a.photos[0], shop.id, id);
    await assertSucceeds(setDoc(doc(dbOf(shop.owner), "products", id), productData(shop, { imageUrls: [copy.url] })));
    await review.reviewProduct(admin, deps, id);
    assert.equal((await read(`shopReviewQuota/${shop.id}_2026-12-31`)).photos, 3);
  });

  it("si Vision falla, se reintenta; después de 5 errores, a revisión a mano", async () => {
    const deps = fakeDeps();
    deps.failVision = true;
    const shop = await makeShop();
    const { id, photos } = await sendProduct(deps, shop);
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "error");
    // La reserva de la foto se suelta (otro intento puede revisarla).
    const key = Buffer.from(crypto.createHash("md5").update(photos[0].content).digest("base64"), "base64").toString("hex");
    assert.equal((await admin.doc(`shopImageReviews/${key}`).get()).exists, false);
    for (let i = 2; i < review.MAX_ATTEMPTS; i += 1) assert.equal((await review.reviewProduct(admin, deps, id, { retry: true })).status, "error");
    assert.equal((await review.reviewProduct(admin, deps, id, { retry: true })).status, "doubt");
    assert.equal((await read(`products/${id}`)).review.attempts, review.MAX_ATTEMPTS);
  });

  it("un borrador no se revisa ni gasta", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const { id } = await sendProduct(deps, shop, { status: "draft" });
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "ignored");
    assert.equal(deps.calls.vision, 0);
  });
});

describe("Revisión en el servidor — tienda y catálogos", () => {
  const logoPath = (shopId) => `shopLogos/${shopId}/logo-${Date.now()}.jpg`;

  it("la tienda aprobada se copia en 'public'; un cambio con contacto no cambia lo que ven los demás", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    assert.equal((await review.reviewShop(admin, deps, shop.id)).status, "approved");
    let s = await read(`shops/${shop.id}`);
    assert.deepEqual(s.public, { name: shop.name, description: "", logoUrl: "" });

    await assertSucceeds(updateDoc(doc(dbOf(shop.owner), "shops", shop.id), { description: "Escríbeme al 312 456 7890", updatedAt: serverTimestamp() }));
    const r = await review.reviewShop(admin, deps, shop.id);
    assert.equal(r.status, "blocked");
    assert.deepEqual(r.where, ["description"]);
    s = await read(`shops/${shop.id}`);
    assert.equal(s.public.description, "", "los demás siguen viendo lo aprobado");
    // Repetir no hace nada.
    assert.equal((await review.reviewShop(admin, deps, shop.id)).status, "ignored");
  });

  it("el logo también se revisa: logo de red bloqueado, el de otra tienda no se aprueba", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const path = logoPath(shop.id);
    deps.photos.set(path, `logo-${uid("c")}`);
    deps.answers.set(deps.photos.get(path), { logoAnnotations: [{ description: "Instagram", score: 0.95 }] });
    await admin.doc(`shops/${shop.id}`).update({ logoUrl: urlOf(path), updatedAt: Timestamp.now() });
    const r = await review.reviewShop(admin, deps, shop.id);
    assert.equal(r.status, "blocked");
    assert.deepEqual(r.where, ["logo"]);

    const other = await makeShop();
    const foreign = logoPath(other.id);
    deps.photos.set(foreign, `logo-${uid("c")}`);
    await admin.doc(`shops/${shop.id}`).update({ logoUrl: urlOf(foreign), updatedAt: Timestamp.now() });
    assert.equal((await review.reviewShop(admin, deps, shop.id)).status, "doubt");
  });

  it("catálogos: nombre y descripción se revisan", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const db = dbOf(shop.owner);
    const good = autoId();
    const bad = autoId();
    const base = { shopId: shop.id, description: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await assertSucceeds(setDoc(doc(db, "catalogs", good), { ...base, name: "Verano 2025-2026" }));
    await assertSucceeds(setDoc(doc(db, "catalogs", bad), { ...base, name: "Pedidos", description: "Escríbeme: ana@correo.com" }));
    assert.equal((await review.reviewCatalog(admin, deps, good)).status, "approved");
    const r = await review.reviewCatalog(admin, deps, bad);
    assert.equal(r.status, "blocked");
    assert.deepEqual(r.where, ["description"]);
    assert.equal((await review.reviewCatalog(admin, deps, bad)).status, "ignored");
  });
});

describe("Revisión en el servidor — si una revisión se cae a medias", () => {
  const later = (min) => new Date(Date.now() + min * 60 * 1000);
  // Una revisión que se cortó: quedó la marca "en curso" y nada más.
  async function crashed(path, attempts, minutesAgo = 30) {
    const d = await read(path);
    await admin.doc(path).update({ review: { status: "pending", attempts, updatedAt: d.updatedAt, startedAt: Date.now() - minutesAgo * 60 * 1000 } });
  }
  before(async () => {
    await admin.doc("shopReviewState/retry").delete(); // que mire desde hace 48 h
  });

  it("producto: el reintento lo recoge solo, pero no toca una revisión que sigue en curso", async () => {
    const deps = fakeDeps();
    deps.clock.now = later(0);
    const shop = await makeShop();
    const a = await sendProduct(deps, shop);
    const b = await sendProduct(deps, shop);
    await crashed(`products/${a.id}`, 1, 30);
    await crashed(`products/${b.id}`, 1, 2); // empezó hace 2 minutos
    await review.retryReviews(admin, deps);
    assert.equal((await read(`products/${a.id}`)).status, "published");
    const pb = await read(`products/${b.id}`);
    assert.equal(pb.status, "review");
    assert.equal(pb.review.status, "pending");
    assert.equal(deps.calls.vision, 1);
  });

  it("producto: si el evento nunca llegó, también lo recoge (pasados 10 minutos)", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const { id } = await sendProduct(deps, shop);
    deps.clock.now = later(1);
    await review.retryReviews(admin, deps);
    assert.ok(!(await read(`products/${id}`)).review, "recién mandado: lo espera el evento");
    deps.clock.now = later(15);
    await review.retryReviews(admin, deps);
    assert.equal((await read(`products/${id}`)).status, "published");
  });

  it("producto: después de 5 intentos caídos, a revisión a mano sin gastar más", async () => {
    const deps = fakeDeps();
    deps.clock.now = later(0);
    const shop = await makeShop();
    const { id } = await sendProduct(deps, shop);
    // El 5.º intento también se cortó: quedó en curso con attempts = 5.
    await crashed(`products/${id}`, review.MAX_ATTEMPTS);
    await review.retryReviews(admin, deps);
    const p = await read(`products/${id}`);
    assert.equal(p.status, "review");
    assert.equal(p.review.status, "doubt");
    assert.equal(p.review.attempts, review.MAX_ATTEMPTS);
    assert.equal(deps.calls.vision, 0);
    // Y no se vuelve a intentar.
    await review.retryReviews(admin, deps);
    assert.equal((await read(`products/${id}`)).review.status, "doubt");
  });

  it("tienda: caída a medias o sin revisar, el reintento la recoge; tras 5 intentos, a mano", async () => {
    const deps = fakeDeps();
    deps.clock.now = later(15);
    const a = await makeShop();
    const b = await makeShop();
    const c = await makeShop();
    await crashed(`shops/${a.id}`, 2);
    await crashed(`shops/${c.id}`, review.MAX_ATTEMPTS);
    await review.retryReviews(admin, deps);
    assert.ok((await read(`shops/${a.id}`)).public, "la caída se terminó de revisar");
    assert.ok((await read(`shops/${b.id}`)).public, "la que nunca se revisó, también");
    const sc = await read(`shops/${c.id}`);
    assert.ok(!sc.public);
    assert.equal(sc.review.status, "doubt");
  });

  it("catálogo: igual", async () => {
    const deps = fakeDeps();
    deps.clock.now = later(15);
    const shop = await makeShop();
    const db = dbOf(shop.owner);
    const base = { shopId: shop.id, description: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    const a = autoId();
    const b = autoId();
    const c = autoId();
    await assertSucceeds(setDoc(doc(db, "catalogs", a), { ...base, name: "Verano" }));
    await assertSucceeds(setDoc(doc(db, "catalogs", b), { ...base, name: "Invierno" }));
    await assertSucceeds(setDoc(doc(db, "catalogs", c), { ...base, name: "Otoño" }));
    await crashed(`catalogs/${a}`, 1);
    await crashed(`catalogs/${c}`, review.MAX_ATTEMPTS);
    await review.retryReviews(admin, deps);
    assert.equal((await read(`catalogs/${a}`)).review.status, "approved");
    assert.equal((await read(`catalogs/${b}`)).review.status, "approved");
    assert.equal((await read(`catalogs/${c}`)).review.status, "doubt");
  });

  it("un reintento lento no pisa al que ya lo terminó", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const { id } = await sendProduct(deps, shop);
    // Mientras el primero espera a Vision, otro intento toma la revisión.
    deps.onVision = async () => {
      deps.onVision = null;
      const d = await read(`products/${id}`);
      await admin.doc(`products/${id}`).update({ review: { ...d.review, startedAt: 1 } });
    };
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "stale");
    assert.equal((await read(`products/${id}`)).status, "review");
  });
});

describe("Revisión en el servidor — lo que ya existía", () => {
  it("una sola vez: lo publicado de antes vuelve a revisión sin avisar otra vez, y las tiendas reciben 'public'", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const id = autoId();
    const photo = addPhoto(deps, shop.id, id, {});
    // Como ALLTOKE/Manilla: publicado antes de la revisión, sin approvedHash.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "products", id), productData(shop, { status: "published", imageUrls: [photo.url] }));
    });
    await admin.doc("shopReviewState/migration").delete(); // otra prueba ya la hizo
    const counts = await review.retryReviews(admin, deps);
    assert.ok(counts.migration.migrated >= 1);
    assert.equal((await read(`products/${id}`)).status, "review");
    assert.equal((await read(`shopProductNotices/${id}`)).status, "skipped", "no se avisa otra vez a los seguidores");
    assert.ok((await read(`shops/${shop.id}`)).public);
    // El evento de esa escritura lo revisa y lo publica.
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "published");
    // La segunda vez ya no migra nada.
    assert.equal((await review.retryReviews(admin, deps)).migration, null);
  });
});

describe("Revisión en el servidor — intentos del tramposo (reglas)", () => {
  async function approved(deps, shop) {
    const { id, photos } = await sendProduct(deps, shop);
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "published");
    return { id, photos };
  }

  it("crear ya publicado, o con el resultado de la revisión inventado", async () => {
    const shop = await makeShop();
    const db = dbOf(shop.owner);
    await assertFails(setDoc(doc(db, "products", autoId()), productData(shop, { status: "published" })));
    await assertFails(setDoc(doc(db, "products", autoId()), productData(shop, { approvedHash: "x" })));
    await assertFails(setDoc(doc(db, "products", autoId()), productData(shop, { review: { status: "approved" } })));
    await assertSucceeds(setDoc(doc(db, "products", autoId()), productData(shop)));
    await assertSucceeds(setDoc(doc(db, "products", autoId()), productData(shop, { status: "draft" })));
  });

  it("marcarse como aprobado: pasar a publicado, escribir o borrar el resultado del servidor", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const db = dbOf(shop.owner);
    const blocked = await sendProduct(deps, shop, { title: "Llama al 312 456 7890" });
    await review.reviewProduct(admin, deps, blocked.id);
    const ref = doc(db, "products", blocked.id);
    await assertFails(updateDoc(ref, { status: "published", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { review: deleteField(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { "review.status": "approved", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { approvedHash: "inventado", updatedAt: serverTimestamp() }));

    const ok = await approved(deps, shop);
    const okRef = doc(db, "products", ok.id);
    await assertFails(updateDoc(okRef, { approvedHash: deleteField(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(okRef, { approvedHash: "otra", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(okRef, { review: { status: "approved" }, updatedAt: serverTimestamp() }));
    // Lo que sí puede: cambiar el precio o la cantidad sin volver a revisión.
    await assertSucceeds(updateDoc(okRef, { priceCents: 1500, quantity: 1, updatedAt: serverTimestamp() }));
    assert.equal((await read(`products/${ok.id}`)).status, "published");
  });

  it("cambiar la foto o un texto después de aprobado obliga a volver a revisión", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const db = dbOf(shop.owner);
    const { id } = await approved(deps, shop);
    const ref = doc(db, "products", id);
    const evil = addPhoto(deps, shop.id, id, { textAnnotations: [{ description: "WhatsApp 312 456 7890" }] });
    await assertFails(updateDoc(ref, { imageUrls: [evil.url], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { title: "Taza nueva", searchWords: buildSearchWords("Taza nueva"), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { description: "Llama al 312 456 7890", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { manufacturer: "otro", updatedAt: serverTimestamp() }));
    // Con "review" sí, y lo nuevo se revisa (la huella vieja no lo aprueba).
    await assertSucceeds(updateDoc(ref, { imageUrls: [evil.url], status: "review", updatedAt: serverTimestamp() }));
    assert.equal((await review.reviewProduct(admin, deps, id)).status, "blocked");
    assert.equal((await read(`products/${id}`)).status, "review");
  });

  it("cambiar el nombre de la tienda en un producto publicado también vuelve a revisión", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const { id } = await approved(deps, shop);
    const ref = doc(dbOf(shop.owner), "products", id);
    await assertFails(updateDoc(ref, { shopName: "Otra", updatedAt: serverTimestamp() }));
  });

  it("la tienda: escribir 'public' o 'review' (lo que ven los demás) lo hace solo el servidor", async () => {
    const deps = fakeDeps();
    const owner = uid("dueno");
    const name = `Tienda ${uid("n")}`;
    const db = dbOf(owner);
    const id = autoId();
    const batch = writeBatch(db);
    batch.set(doc(db, "shops", id), {
      name, nameKey: name.toLowerCase(), description: "", logoUrl: "", status: "active", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      public: { name, description: "", logoUrl: "" },
    });
    batch.set(doc(db, "shopOwners", id), { ownerUid: owner, createdAt: serverTimestamp() });
    batch.set(doc(db, "shopByOwner", owner), { shopId: id, createdAt: serverTimestamp() });
    batch.set(doc(db, "shopNames", name.toLowerCase()), { shopId: id });
    await assertFails(batch.commit());

    const shop = await makeShop();
    await review.reviewShop(admin, deps, shop.id);
    const ref = doc(dbOf(shop.owner), "shops", shop.id);
    await assertFails(updateDoc(ref, { description: "WhatsApp 312 456 7890", public: { name: shop.name, description: "WhatsApp 312 456 7890", logoUrl: "" }, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { "public.description": "x", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { public: deleteField(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { review: { status: "approved" }, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { description: "Tazas hechas a mano", updatedAt: serverTimestamp() }));
  });

  it("el catálogo: el resultado de la revisión lo escribe solo el servidor", async () => {
    const deps = fakeDeps();
    const shop = await makeShop();
    const db = dbOf(shop.owner);
    const base = { shopId: shop.id, name: "Pedidos", description: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await assertFails(setDoc(doc(db, "catalogs", autoId()), { ...base, review: { status: "approved" } }));
    const id = autoId();
    await assertSucceeds(setDoc(doc(db, "catalogs", id), { ...base, description: "ana@correo.com" }));
    await review.reviewCatalog(admin, deps, id);
    await assertFails(updateDoc(doc(db, "catalogs", id), { review: deleteField(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "catalogs", id), { "review.status": "approved", updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, "catalogs", id), { description: "Tazas", updatedAt: serverTimestamp() }));
  });

  it("nadie lee ni escribe las fotos revisadas, el límite ni la migración", async () => {
    const shop = await makeShop();
    const db = dbOf(shop.owner);
    for (const path of ["shopImageReviews/abc", `shopReviewQuota/${shop.id}_2026-12-31`, "shopReviewState/migration"]) {
      await assertFails(getDoc(doc(db, path)));
      await assertFails(setDoc(doc(db, path), { verdict: "ok", photos: 0, done: true }));
    }
  });

  it("borrar y volver a subir la foto aprobada da otra dirección: la aprobación vieja no la muestra", async () => {
    const shop = await makeShop();
    const productId = autoId();
    const storage = env.authenticatedContext(shop.owner).storage();
    const fileRef = ref(storage, `shopImages/${shop.id}/${productId}/${autoId()}.jpg`);
    await assertSucceeds(uploadBytes(fileRef, FAKE_JPEG, { contentType: "image/jpeg" }));
    const first = await getDownloadURL(fileRef);
    // Encima no se puede (solo crear).
    await assertFails(uploadBytes(fileRef, new Uint8Array([...FAKE_JPEG, 9]), { contentType: "image/jpeg" }));
    await assertSucceeds(deleteObject(fileRef));
    await assertSucceeds(uploadBytes(fileRef, new Uint8Array([...FAKE_JPEG, 9]), { contentType: "image/jpeg" }));
    const second = await getDownloadURL(fileRef);
    assert.notEqual(first, second);
  });
});

describe("Revisión en el servidor — la app y el servidor deciden igual", () => {
  const samples = [
    "Verano 2025-2026", "Tallas 36 37 38 39 40", "Mide 30 x 40 cm", "iPhone 15 Pro Max 256GB", "RTX 4090", "SM-G991B",
    "Fecha 31/12/2026", "Zapatillas Nike talla 42", "Taza 350 ml", "Talla EU 38 39 40 41 42",
    "llama al 312 456 7890", "+56 9 1234 5678", "(55) 1234 5678", "Escríbeme 3001234567", "WhatsApp 312456789",
    "ana@correo.com", "www.mitienda.com", "sígueme @anita", "número 55 12 34 56 78",
    "Código 30012345", "Estilo Instagram", "55 12 34 56 78", "",
  ];

  it("lo que el servidor bloquea, la app lo avisa; lo demás la app lo deja guardar", () => {
    for (const text of samples) {
      assert.equal(findContactInfo(text) !== null, classifyText(text) === "block", text);
    }
  });

  it("la app tiene una copia exacta de la lógica del servidor", async () => {
    const { readFileSync } = await import("node:fs");
    const server = readFileSync(new URL("../../functions/shopText.js", import.meta.url), "utf8").replace(/\r/g, "");
    const app = readFileSync(new URL("../../src/shopContact.js", import.meta.url), "utf8").replace(/\r/g, "");
    const logic = server.slice(server.indexOf("const EMAIL"), server.indexOf("module.exports")).trim();
    assert.ok(app.includes(logic), "src/shopContact.js no tiene la misma lógica que functions/shopText.js");
  });

  it("los mensajes de la revisión existen en español y en inglés", async () => {
    const { readFileSync } = await import("node:fs");
    const texts = readFileSync(new URL("../../src/translations.js", import.meta.url), "utf8");
    const keys = new Set(
      ["src/MyStoreScreen.jsx", "src/ProductDetailScreen.jsx", "src/ShopProductForm.jsx", "src/ShopScreen.jsx", "src/shopProducts.js"].flatMap((f) =>
        [...readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").matchAll(/"(store\.(?:review|product)\.[\w.]+)"/g)].map((m) => m[1])
      )
    );
    for (const w of ["title", "description", "manufacturer", "shopName", "name", "logo", "photo"]) keys.add(`store.review.where.${w}`);
    for (const key of keys) assert.equal(texts.split(`"${key}":`).length - 1, 2, key);
  });
});

describe("Revisión en el servidor — piezas reales sin gastar", () => {
  it("el lector de QR: ffmpeg pasa la foto a gris y jsQR no encuentra nada en una foto lisa", async () => {
    const { execFileSync } = await import("node:child_process");
    const ffmpeg = require("ffmpeg-static");
    const jpg = execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=c=white:s=320x240", "-frames:v", "1", "-f", "image2", "-c:v", "mjpeg", "pipe:1"]);
    assert.equal(await real.decodeQr(jpg), null);
  });

  it("lee el formato de gris (PGM)", () => {
    const pgm = Buffer.concat([Buffer.from("P5\n3 2\n255\n"), Buffer.from([0, 1, 2, 3, 4, 5])]);
    const { width, height, pixels } = real.parsePgm(pgm);
    assert.deepEqual([width, height, [...pixels]], [3, 2, [0, 1, 2, 3, 4, 5]]);
  });
});
