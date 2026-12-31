/*
  Revisión de seguridad (2026-12-31): un usuario tramposo que NO usa la
  app, sino que llama directo a Firebase con su propia cuenta. Solo en el
  emulador (demo-pridethink), nunca contra el Firebase real.

  Cada intento es una prueba:
  - Las normales comprueban que el intento se RECHAZA (o, con "DEBE
    PASAR", que algo legítimo sigue funcionando).
  - Las marcadas { todo: "HUECO …" } describen lo que DEBERÍA pasar y hoy
    no pasa: el intento se puede hacer. Node las muestra como "# TODO" y
    no rompen la suite. Cuando se arregle cada hueco, se quita el "todo" y
    la prueba tiene que pasar.
*/
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import {
  Timestamp,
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
import { deleteObject, ref, uploadBytes } from "firebase/storage";
import { FAKE_JPEG, autoId, getTestEnv, uid } from "./helpers.mjs";
import { importSrc } from "../../scripts/import-src.mjs";

const { buildSearchWords } = await importSrc("productPages");

let env;
before(async () => {
  env = await getTestEnv();
});
after(async () => {
  await env.cleanup();
});

const dbOf = (who) => env.authenticatedContext(who).firestore();
const storageOf = (who) => env.authenticatedContext(who).storage();
const admin = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore(), ctx.storage()));

async function failsAt(label, promise) {
  try {
    await assertFails(promise);
  } catch (err) {
    throw new Error(`${label}: ${err.message}`);
  }
}

async function seedUser(u, over = {}) {
  await admin((db) => setDoc(doc(db, "users", u), { displayName: u, identity: "test", isPrivate: false, ...over }));
}

// Una tienda de verdad (con las reglas), igual que createShop() en shops.js.
async function makeShop(owner, name = `Tienda ${uid("n")}`) {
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

const photo = (shopId, productId) =>
  "https://firebasestorage.googleapis.com/v0/b/pridethink-prototipo.firebasestorage.app/o/" +
  `shopImages%2F${shopId}%2F${productId}%2F${autoId()}.jpg?alt=media&token=0a1b2c3d-4e5f-6789-abcd-ef0123456789`;

// Producto de tienda completo, igual que saveShopProduct() en shopProducts.js.
function productData(shop, productId, over = {}) {
  const d = {
    shopId: shop.id, shopName: shop.name, title: "Taza pintada", description: "", category: "Artesanías",
    condition: "new", manufacturer: "", isPersonalDesign: true, quantity: 3, priceCents: 1250, currency: "USD",
    freeShipping: false, weightOz: 14, lengthIn: 6, widthIn: 6, heightIn: 5, tier: "standard", catalogId: null,
    status: "published", imageUrls: [photo(shop.id, productId)], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    ...over,
  };
  if (!("searchWords" in over)) d.searchWords = buildSearchWords(d.title);
  return d;
}
async function makeProduct(owner, shop, over = {}) {
  const id = autoId();
  await assertSucceeds(setDoc(doc(dbOf(owner), "products", id), productData(shop, id, over)));
  return id;
}

// Un aviso como notify() en utils.js, firmado de verdad por "me".
// (un valor undefined en `over` quita ese campo)
const notice = (me, over = {}) => {
  const d = { type: "like", fromUid: me, fromName: me, fromIdentity: "test", createdAt: serverTimestamp(), read: false, postId: "cualquiera", ...over };
  for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
  return d;
};

// Un reporte con su contador en el mismo batch, como sendCountedReport()
// en reportLimits.js (sigue la ventana abierta si ya hay una). Personas,
// posts y Momentos: socialReportLimits; tiendas: reportLimits.
async function conContador(db, t, reportId, data, coleccion = "socialReportLimits") {
  let lim = null;
  await admin(async (x) => {
    const snap = await getDoc(doc(x, coleccion, t));
    lim = snap.exists() ? snap.data() : null;
  });
  const b = writeBatch(db);
  b.set(doc(db, "reports", reportId), data);
  b.set(doc(db, coleccion, t), lim
    ? { windowStart: lim.windowStart, count: lim.count + 1, lastAt: serverTimestamp() }
    : { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() });
  return b.commit();
}

// El perfil que crea el registro (AuthScreen.jsx) y su parte privada.
const perfilDeRegistro = () => ({
  isPrivate: false, isWallPrivate: false, joinedAt: serverTimestamp(), displayName: "Nueva",
  identity: "trans", bio: "", datingPreference: "", identityUpdatedAt: serverTimestamp(),
});
const privadoDeRegistro = () => ({
  fullName: "Nueva Persona", birthDate: Timestamp.fromDate(new Date("1995-03-01")), country: "MX", language: "es", gender: "", genderOther: "",
});
// Una URL de foto de perfil como la de getDownloadURL() en ProfilePhotoUploader.jsx.
const fotoDePerfil = (u, extra = "") =>
  "https://firebasestorage.googleapis.com/v0/b/pridethink-prototipo.firebasestorage.app/o/" +
  `profilePhotos%2F${u}%2Favatar-1767139200000${extra}.jpg?alt=media&token=0a1b2c3d-4e5f-6789-abcd-ef0123456789`;

// ---------------------------------------------------------------------
describe("1. Tocar productos, fotos, logos o tiendas de otra persona", () => {
  it("editar, publicar, despublicar o borrar el producto de otra tienda", async () => {
    const ana = uid("ana");
    const tramposo = uid("tramposo");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop, { status: "draft" });
    const db = dbOf(tramposo);
    await failsAt("publicar", updateDoc(doc(db, "products", id), { status: "published", updatedAt: serverTimestamp() }));
    await failsAt("reescribir entero", setDoc(doc(db, "products", id), productData(shop, id, { priceCents: 50 })));
    await failsAt("borrar", deleteDoc(doc(db, "products", id)));
    await failsAt("leer el borrador", getDoc(doc(db, "products", id)));
  });

  it("crear un producto en la tienda de otra persona o mover el mío a otra tienda", async () => {
    const ana = uid("ana");
    const tramposo = uid("tramposo");
    const shopAna = await makeShop(ana);
    const mine = await makeShop(tramposo);
    const nuevo = autoId();
    await failsAt("crear en la ajena", setDoc(doc(dbOf(tramposo), "products", nuevo), productData(shopAna, nuevo)));
    const id = await makeProduct(tramposo, mine);
    await failsAt("mover", setDoc(doc(dbOf(tramposo), "products", id), productData(shopAna, id)));
    await failsAt("foto de la otra tienda", setDoc(doc(dbOf(tramposo), "products", id), productData(mine, id, { imageUrls: [photo(shopAna.id, id)] })));
  });

  it("cambiar el nombre, la descripción o el estado de otra tienda, o el estado de la mía", async () => {
    const ana = uid("ana");
    const tramposo = uid("tramposo");
    const shopAna = await makeShop(ana);
    const mine = await makeShop(tramposo);
    await failsAt("descripción ajena", updateDoc(doc(dbOf(tramposo), "shops", shopAna.id), { description: "Estafa", updatedAt: serverTimestamp() }));
    await admin((db) => updateDoc(doc(db, "shops", mine.id), { status: "paused" }));
    await failsAt("despausar la mía", updateDoc(doc(dbOf(tramposo), "shops", mine.id), { status: "active", updatedAt: serverTimestamp() }));
    await failsAt("borrar la ajena", deleteDoc(doc(dbOf(tramposo), "shops", shopAna.id)));
  });

  it("quedarme con la tienda de otro, abrir una segunda o robar su nombre", async () => {
    const ana = uid("ana");
    const tramposo = uid("tramposo");
    const shopAna = await makeShop(ana);
    const db = dbOf(tramposo);
    await failsAt("ser dueño de la ajena", setDoc(doc(db, "shopOwners", shopAna.id), { ownerUid: tramposo, createdAt: serverTimestamp() }));
    await failsAt("apuntar mi shopByOwner a la ajena", setDoc(doc(db, "shopByOwner", tramposo), { shopId: shopAna.id, createdAt: serverTimestamp() }));
    const mine = await makeShop(tramposo);
    await assert.rejects(makeShop(tramposo), "segunda tienda");
    await failsAt("liberar el nombre ajeno", deleteDoc(doc(db, "shopNames", shopAna.name.toLowerCase())));
    const b = writeBatch(db);
    b.update(doc(db, "shops", mine.id), { name: shopAna.name, nameKey: shopAna.name.toLowerCase(), updatedAt: serverTimestamp() });
    b.set(doc(db, "shopNames", shopAna.name.toLowerCase()), { shopId: mine.id });
    await failsAt("usar el nombre ajeno", b.commit());
  });

  it("subir o borrar fotos y logos de otra tienda, o reescribir una foto", async () => {
    const ana = uid("ana");
    const tramposo = uid("tramposo");
    const shopAna = await makeShop(ana);
    const mine = await makeShop(tramposo);
    const pid = autoId();
    const fotoAna = `shopImages/${shopAna.id}/${pid}/${autoId()}.jpg`;
    const logoAna = `shopLogos/${shopAna.id}/logo-1.jpg`;
    await assertSucceeds(uploadBytes(ref(storageOf(ana), fotoAna), FAKE_JPEG, { contentType: "image/jpeg" }));
    await assertSucceeds(uploadBytes(ref(storageOf(ana), logoAna), FAKE_JPEG, { contentType: "image/jpeg" }));
    const st = storageOf(tramposo);
    await failsAt("subir foto a la ajena", uploadBytes(ref(st, `shopImages/${shopAna.id}/${pid}/${autoId()}.jpg`), FAKE_JPEG, { contentType: "image/jpeg" }));
    await failsAt("subir logo a la ajena", uploadBytes(ref(st, `shopLogos/${shopAna.id}/logo-2.jpg`), FAKE_JPEG, { contentType: "image/jpeg" }));
    await failsAt("borrar foto ajena", deleteObject(ref(st, fotoAna)));
    await failsAt("borrar logo ajeno", deleteObject(ref(st, logoAna)));
    const miFoto = ref(st, `shopImages/${mine.id}/${pid}/${autoId()}.jpg`);
    await assertSucceeds(uploadBytes(miFoto, FAKE_JPEG, { contentType: "image/jpeg" }));
    await failsAt("reescribir mi foto", uploadBytes(miFoto, FAKE_JPEG, { contentType: "image/jpeg" }));
    await failsAt("otro tipo de archivo", uploadBytes(ref(st, `shopImages/${mine.id}/${pid}/${autoId()}.jpg`), FAKE_JPEG, { contentType: "text/html" }));
    await failsAt("demasiado pesada", uploadBytes(ref(st, `shopImages/${mine.id}/${pid}/${autoId()}.jpg`), new Uint8Array(3 * 1024 * 1024 + 10), { contentType: "image/jpeg" }));
  });

  it("los productos de antes: tocar los de otra persona", async () => {
    const ana = uid("ana");
    const tramposo = uid("tramposo");
    const id = autoId();
    await admin((db) => setDoc(doc(db, "products", id), oldProduct(ana)));
    const db = dbOf(tramposo);
    await failsAt("editar el precio", updateDoc(doc(db, "products", id), { price: 1 }));
    await failsAt("borrar", deleteDoc(doc(db, "products", id)));
    await failsAt("marca oficial", updateDoc(doc(db, "products", id), { isOfficialBrand: true }));
  });
});

function oldProduct(seller, over = {}) {
  return {
    title: "Pulsera", description: "", category: "Joyería", quantity: 1, condition: "new", manufacturer: "",
    isPersonalDesign: false, price: 12.5, currency: "USD", sellerId: seller, sellerName: seller, sellerIdentity: "",
    catalogId: null, isPublished: true, tier: "standard", imageUrl: "", imageUrls: [], updatedAt: serverTimestamp(),
    isOfficialBrand: false, giftCount: 0, viewCount: 0, createdAt: serverTimestamp(), ...over,
  };
}

// ---------------------------------------------------------------------
describe("2. Averiguar quién es el dueño de una tienda", () => {
  it("leer shopOwners o shopByOwner de otra persona, de a uno o con una consulta", async () => {
    const ana = uid("ana");
    const tramposo = uid("tramposo");
    const shop = await makeShop(ana);
    const db = dbOf(tramposo);
    await failsAt("get shopOwners", getDoc(doc(db, "shopOwners", shop.id)));
    await failsAt("consulta shopOwners por uid", getDocs(query(collection(db, "shopOwners"), where("ownerUid", "==", ana))));
    await failsAt("listar shopOwners", getDocs(collection(db, "shopOwners")));
    await failsAt("get shopByOwner", getDoc(doc(db, "shopByOwner", ana)));
    await failsAt("listar shopByOwner", getDocs(collection(db, "shopByOwner")));
    await failsAt("listar shopNames", getDocs(collection(db, "shopNames")));
  });

  it("el error es el mismo si la tienda existe o no (no sirve para adivinar)", async () => {
    const tramposo = uid("tramposo");
    const shop = await makeShop(uid("ana"));
    const db = dbOf(tramposo);
    const codeOf = async (p) => p.then(() => "ok", (e) => e.code);
    assert.equal(await codeOf(getDoc(doc(db, "shopOwners", shop.id))), "permission-denied");
    assert.equal(await codeOf(getDoc(doc(db, "shopOwners", autoId()))), "permission-denied");
  });

  it("la tienda y sus productos no guardan el uid ni datos personales", async () => {
    const ana = uid("ana");
    const tramposo = uid("tramposo");
    const shop = await makeShop(ana);
    const id = await makeProduct(ana, shop);
    const s = await assertSucceeds(getDoc(doc(dbOf(tramposo), "shops", shop.id)));
    const p = await assertSucceeds(getDoc(doc(dbOf(tramposo), "products", id)));
    const texto = JSON.stringify([s.data(), p.data()]);
    assert.ok(!texto.includes(ana), "el uid aparece en la tienda o el producto");
    assert.deepEqual(Object.keys(s.data()).sort(), ["createdAt", "description", "logoUrl", "name", "nameKey", "status", "updatedAt"]);
    await failsAt("tienda con ownerUid", setDoc(doc(dbOf(ana), "shops", shop.id), { ...s.data(), ownerUid: ana, updatedAt: serverTimestamp() }));
    for (const extra of ["sellerId", "sellerName", "sellerIdentity", "ownerUid"]) {
      await failsAt(`producto con ${extra}`, setDoc(doc(dbOf(ana), "products", id), productData(shop, id, { [extra]: ana })));
    }
  });

  it("ver quién sigue a una tienda (ni siquiera el dueño) o sus números", async () => {
    const ana = uid("ana");
    const tramposo = uid("tramposo");
    const shop = await makeShop(ana);
    const fan = uid("fan");
    await assertSucceeds(setDoc(doc(dbOf(fan), "shopFollows", `${fan}_${shop.id}`), { followerUid: fan, shopId: shop.id, notify: true, createdAt: serverTimestamp() }));
    await failsAt("listar seguidores (otro)", getDocs(query(collection(dbOf(tramposo), "shopFollows"), where("shopId", "==", shop.id))));
    await failsAt("listar seguidores (dueño)", getDocs(query(collection(dbOf(ana), "shopFollows"), where("shopId", "==", shop.id))));
    await failsAt("leer un seguimiento ajeno", getDoc(doc(dbOf(tramposo), "shopFollows", `${fan}_${shop.id}`)));
    await failsAt("leer shopStats ajeno", getDoc(doc(dbOf(tramposo), "shopStats", shop.id)));
  });
});

// ---------------------------------------------------------------------
describe("3. Precios, cantidades y campos de más", () => {
  it("precios negativos, cero, muy altos, con decimales o como texto", async () => {
    const t = uid("tramposo");
    const shop = await makeShop(t);
    for (const priceCents of [-100, 0, 49, 1000001, 12.5, "1250", null]) {
      const id = autoId();
      await failsAt(`precio ${priceCents}`, setDoc(doc(dbOf(t), "products", id), productData(shop, id, { priceCents })));
    }
  });

  it("cantidades negativas, con decimales o absurdas; medidas imposibles", async () => {
    const t = uid("tramposo");
    const shop = await makeShop(t);
    for (const over of [{ quantity: -1 }, { quantity: 2.5 }, { quantity: 10000 }, { quantity: 1e12 }, { weightOz: 0 }, { weightOz: 99999 }, { lengthIn: -3 }, { currency: "EUR" }]) {
      const id = autoId();
      await failsAt(JSON.stringify(over), setDoc(doc(dbOf(t), "products", id), productData(shop, id, over)));
    }
  });

  it("campos de más: vistas, regalos, marca oficial, verificación, comisión, dueño", async () => {
    const t = uid("tramposo");
    const shop = await makeShop(t);
    for (const extra of ["viewCount", "giftCount", "reactions", "isOfficialBrand", "isVerified", "commission", "featured", "orderCount"]) {
      const id = autoId();
      await failsAt(extra, setDoc(doc(dbOf(t), "products", id), productData(shop, id, { [extra]: 1 })));
    }
    const id = autoId();
    await failsAt("nivel inventado", setDoc(doc(dbOf(t), "products", id), productData(shop, id, { tier: "gold" })));
    await failsAt("palabras de búsqueda ajenas al título", setDoc(doc(dbOf(t), "products", id), productData(shop, id, { searchWords: ["iphone", "gratis"] })));
  });

  it("DEBE PASAR (decisión de hoy): PridePlus lo elige cualquier vendedor, sin pagar", async () => {
    const t = uid("tramposo");
    const shop = await makeShop(t);
    await makeProduct(t, shop, { tier: "prime" });
  });

  it("un producto de los de antes con mi uid (ese camino sigue abierto)", { todo: "HUECO bajo: cerrar la creación de productos de antes en la 1H" }, async () => {
    const t = uid("tramposo");
    await failsAt("crear de antes", setDoc(doc(dbOf(t), "products", autoId()), oldProduct(t)));
  });

  it("un producto de los de antes con cantidad o precio absurdos", { todo: "HUECO bajo: sin tope en los de antes; se va con la 1H" }, async () => {
    const t = uid("tramposo");
    await failsAt("cantidad", setDoc(doc(dbOf(t), "products", autoId()), oldProduct(t, { quantity: 999999999 })));
    await failsAt("precio", setDoc(doc(dbOf(t), "products", autoId()), oldProduct(t, { price: 99999999 })));
  });

  it("inflar las vistas de un producto de antes sin límite", { todo: "HUECO bajo: cualquiera suma +1 las veces que quiera; se va con la 1H" }, async () => {
    const ana = uid("ana");
    const t = uid("tramposo");
    const id = autoId();
    await admin((db) => setDoc(doc(db, "products", id), oldProduct(ana)));
    await assertSucceeds(updateDoc(doc(dbOf(t), "products", id), { viewCount: 1 }));
    await failsAt("segunda vista seguida", updateDoc(doc(dbOf(t), "products", id), { viewCount: 2 }));
  });
});

// ---------------------------------------------------------------------
describe("4. Inflar seguidores, fabricar avisos, saltarse límites y reportes", () => {
  it("seguir en nombre de otro, con otro id, mi propia tienda o una pausada", async () => {
    const ana = uid("ana");
    const t = uid("tramposo");
    const shop = await makeShop(ana);
    const victima = uid("victima");
    const db = dbOf(t);
    const data = (over = {}) => ({ followerUid: t, shopId: shop.id, notify: true, createdAt: serverTimestamp(), ...over });
    await failsAt("en nombre de otro", setDoc(doc(db, "shopFollows", `${victima}_${shop.id}`), data({ followerUid: victima })));
    await failsAt("id inventado", setDoc(doc(db, "shopFollows", autoId()), data()));
    await failsAt("mi tienda", setDoc(doc(dbOf(ana), "shopFollows", `${ana}_${shop.id}`), data({ followerUid: ana })));
    await assertSucceeds(setDoc(doc(db, "shopFollows", `${t}_${shop.id}`), data()));
    await failsAt("cambiar la tienda del seguimiento", updateDoc(doc(db, "shopFollows", `${t}_${shop.id}`), { shopId: autoId() }));
    await failsAt("fecha inventada", setDoc(doc(db, "shopFollows", `${t}_${shop.id}`), data({ createdAt: Timestamp.fromMillis(0) })));
    const pausada = await makeShop(uid("beto"));
    await admin((x) => updateDoc(doc(x, "shops", pausada.id), { status: "paused" }));
    await failsAt("pausada", setDoc(doc(db, "shopFollows", `${t}_${pausada.id}`), data({ shopId: pausada.id })));
  });

  it("escribir el contador de seguidores o los registros de avisos", async () => {
    const t = uid("tramposo");
    const shop = await makeShop(t);
    const db = dbOf(t);
    await failsAt("shopStats", setDoc(doc(db, "shopStats", shop.id), { followers: 9999 }));
    await failsAt("shopProductNotices", setDoc(doc(db, "shopProductNotices", autoId()), { status: "sent" }));
    await failsAt("shopNoticeState (reiniciar el tope diario)", setDoc(doc(db, "shopNoticeState", shop.id), { sentAt: [] }));
    await failsAt("leer shopNoticeState", getDoc(doc(db, "shopNoticeState", shop.id)));
  });

  it("fabricar un aviso de producto nuevo a nombre de una tienda", async () => {
    const t = uid("tramposo");
    const victima = uid("victima");
    await seedUser(t);
    const shop = await makeShop(uid("ana"));
    const pid = autoId();
    await failsAt("tipo shopProduct", setDoc(doc(dbOf(t), "notifications", victima, "items", `shopProduct_${pid}`),
      notice(t, { type: "shopProduct", shopId: shop.id, shopName: shop.name, productId: pid, productTitle: "Gratis", postId: undefined })));
    await failsAt("firmado por otro", setDoc(doc(dbOf(t), "notifications", victima, "items", autoId()), notice(t, { fromUid: victima })));
    await failsAt("con el nombre de otro", setDoc(doc(dbOf(t), "notifications", victima, "items", autoId()), notice(t, { fromName: "Pridethink" })));
  });

  // Los avisos llevan id fijo (noticeId() en utils.js): uno por acción.
  const inbox = (who, owner, id) => doc(dbOf(who), "notifications", owner, "items", id);

  it("avisar 'le gustó tu post', 'tu comentario' o 'tu producto' sin haberlo hecho, o repetirlo", async () => {
    const t = uid("tramposo");
    const autor = uid("autor");
    const otra = uid("otra");
    await seedUser(t);
    const pid = autoId();
    const cid = autoId();
    const prod = autoId();
    const sinReaccion = autoId();
    await admin(async (x) => {
      await setDoc(doc(x, "posts", pid), { authorId: autor, text: "hola", reactions: { [t]: "love" } });
      await setDoc(doc(x, "posts", sinReaccion), { authorId: autor, text: "hola", reactions: {} });
      await setDoc(doc(x, "posts", pid, "comments", cid), { authorId: autor, text: "c", reactions: { [t]: "love" } });
      await setDoc(doc(x, "products", prod), { sellerId: autor, title: "Taza", reactions: { [t]: "love" } });
    });
    const like = (over) => notice(t, { type: "like", postId: undefined, ...over });
    await failsAt("sin decir qué post", setDoc(inbox(t, autor, `like_post_undefined_${t}`), like({})));
    await failsAt("post sin mi reacción", setDoc(inbox(t, autor, `like_post_${sinReaccion}_${t}`), like({ postId: sinReaccion })));
    await failsAt("id al azar", setDoc(inbox(t, autor, autoId()), like({ postId: pid })));
    await failsAt("a quien no es el autor", setDoc(inbox(t, otra, `like_post_${pid}_${t}`), like({ postId: pid })));
    // DEBE PASAR: como PostCard (Feed.jsx), CommentRow y ProductDetailScreen.
    await assertSucceeds(setDoc(inbox(t, autor, `like_post_${pid}_${t}`), like({ postId: pid })));
    await assertSucceeds(setDoc(inbox(t, autor, `like_comment_${cid}_${t}`), like({ postId: pid, commentId: cid })));
    await assertSucceeds(setDoc(inbox(t, autor, `like_product_${prod}_${t}`), like({ productId: prod })));
    // ...y una sola vez.
    await failsAt("repetir el del post", setDoc(inbox(t, autor, `like_post_${pid}_${t}`), like({ postId: pid })));
    await failsAt("repetir el del comentario", setDoc(inbox(t, autor, `like_comment_${cid}_${t}`), like({ postId: pid, commentId: cid })));
    await failsAt("repetir el del producto", setDoc(inbox(t, autor, `like_product_${prod}_${t}`), like({ productId: prod })));
  });

  it("avisar 'comentó tu post' sin comentar, tarde o repetido", async () => {
    const t = uid("tramposo");
    const autor = uid("autor");
    await seedUser(t);
    const pid = autoId();
    const cid = autoId();
    const viejo = autoId();
    const ajeno = autoId();
    await admin(async (x) => {
      await setDoc(doc(x, "posts", pid), { authorId: autor, text: "hola" });
      await setDoc(doc(x, "posts", pid, "comments", cid), { authorId: t, text: "c", createdAt: serverTimestamp() });
      await setDoc(doc(x, "posts", pid, "comments", viejo), { authorId: t, text: "c", createdAt: Timestamp.fromMillis(Date.now() - 3600e3) });
      await setDoc(doc(x, "posts", pid, "comments", ajeno), { authorId: autor, text: "c", createdAt: serverTimestamp() });
    });
    const com = (c) => notice(t, { type: "comment", postId: pid, commentId: c });
    await failsAt("sin comentario", setDoc(inbox(t, autor, `comment_${autoId()}`), com(autoId())));
    await failsAt("comentario de hace 1 hora", setDoc(inbox(t, autor, `comment_${viejo}`), com(viejo)));
    await failsAt("comentario de otra persona", setDoc(inbox(t, autor, `comment_${ajeno}`), com(ajeno)));
    await failsAt("id al azar", setDoc(inbox(t, autor, autoId()), com(cid)));
    // DEBE PASAR: como el envío de comentarios en Feed.jsx.
    await assertSucceeds(setDoc(inbox(t, autor, `comment_${cid}`), com(cid)));
    await failsAt("repetirlo", setDoc(inbox(t, autor, `comment_${cid}`), com(cid)));
  });

  it("avisar 'te mencionó' sin mencionar, o repetirlo", async () => {
    const t = uid("tramposo");
    const bea = uid("bea");
    const otra = uid("otra");
    await seedUser(t);
    const pid = autoId();
    const cid = autoId();
    const ajeno = autoId();
    await admin(async (x) => {
      await setDoc(doc(x, "posts", pid), { authorId: t, text: "hola @bea", mentionedUids: [bea] });
      await setDoc(doc(x, "posts", ajeno), { authorId: otra, text: "hola @bea", mentionedUids: [bea] });
      await setDoc(doc(x, "posts", pid, "comments", cid), { authorId: t, text: "@bea", mentionedUids: [bea], createdAt: serverTimestamp() });
    });
    const men = (over) => notice(t, { type: "mention", ...over });
    await failsAt("a quien no mencioné", setDoc(inbox(t, otra, `mention_post_${pid}`), men({ postId: pid })));
    await failsAt("en el post de otra persona", setDoc(inbox(t, bea, `mention_post_${ajeno}`), men({ postId: ajeno })));
    await failsAt("id al azar", setDoc(inbox(t, bea, autoId()), men({ postId: pid })));
    // DEBE PASAR: menciones en un post (Feed.jsx, GroupView.jsx, videoJob.js) y en un comentario.
    await assertSucceeds(setDoc(inbox(t, bea, `mention_post_${pid}`),
      men({ postId: pid, expireAt: Timestamp.fromMillis(Date.now() + 30 * 86400e3) })));
    await assertSucceeds(setDoc(inbox(t, bea, `mention_comment_${cid}`), men({ postId: pid, commentId: cid })));
    await failsAt("repetir la del post", setDoc(inbox(t, bea, `mention_post_${pid}`), men({ postId: pid })));
    await failsAt("repetir la del comentario", setDoc(inbox(t, bea, `mention_comment_${cid}`), men({ postId: pid, commentId: cid })));
  });

  it("avisar 'te sigue' sin seguir, tarde, o repetirlo siguiendo y dejando de seguir", async () => {
    const t = uid("tramposo");
    const victima = uid("victima");
    const otra = uid("otra");
    await seedUser(t);
    const follow = notice(t, { type: "follow", postId: undefined });
    await failsAt("sin seguir", setDoc(inbox(t, victima, `follow_${t}`), follow));
    await admin(async (x) => {
      await setDoc(doc(x, "follows", `${t}_${otra}`), { follower: t, followed: otra, followerIsPrivate: false, createdAt: Timestamp.fromMillis(Date.now() - 3600e3) });
    });
    await failsAt("seguimiento de hace 1 hora", setDoc(inbox(t, otra, `follow_${t}`), follow));
    // DEBE PASAR: como UserProfile.jsx / Explore.jsx, seguir y avisar.
    const fila = doc(dbOf(t), "follows", `${t}_${victima}`);
    const seguir = () => setDoc(fila, { follower: t, followed: victima, followerIsPrivate: false, createdAt: serverTimestamp() });
    await assertSucceeds(seguir());
    await failsAt("id al azar", setDoc(inbox(t, victima, autoId()), follow));
    await assertSucceeds(setDoc(inbox(t, victima, `follow_${t}`), follow));
    // Dejar de seguir y volver a seguir no manda otro aviso.
    await assertSucceeds(deleteDoc(fila));
    await assertSucceeds(seguir());
    await failsAt("repetir", setDoc(inbox(t, victima, `follow_${t}`), follow));
  });

  it("avisar 'le dio una estrella a tu momento' sin darla, con el momento de otra persona o repetido", async () => {
    const t = uid("tramposo");
    const autor = uid("autor");
    const otra = uid("otra");
    await seedUser(t);
    await seedUser(autor);
    const mid = autoId();
    const expireAt = Timestamp.fromMillis(Date.now() + 3600e3);
    await admin(async (x) => {
      await setDoc(doc(x, "moments", mid), { authorId: autor, expireAt, imageURL: "https://x/y.jpg", caption: "" });
      await setDoc(doc(x, "follows", `${t}_${autor}`), { follower: t, followed: autor, followerIsPrivate: false, createdAt: serverTimestamp() });
    });
    const id = `momentLike_${mid}_${t}`;
    const star = notice(t, { type: "momentLike", postId: undefined, momentId: mid });
    await failsAt("sin estrella", setDoc(inbox(t, autor, id), star));
    await failsAt("sin momentId", setDoc(inbox(t, autor, `momentLike_undefined_${t}`), notice(t, { type: "momentLike", postId: undefined })));
    // DEBE PASAR: como setMomentLike() en moments.js y luego notify().
    await assertSucceeds(setDoc(doc(dbOf(t), "moments", mid, "momentViewers", t), { viewedAt: serverTimestamp(), expireAt, liked: true, likedAt: serverTimestamp(), firstLikedAt: serverTimestamp() }));
    await failsAt("a otra persona con mi estrella", setDoc(inbox(t, otra, id), star));
    await failsAt("id al azar", setDoc(inbox(t, autor, autoId()), star));
    await assertSucceeds(setDoc(inbox(t, autor, id), star));
    await failsAt("repetirlo", setDoc(inbox(t, autor, id), star));
  });

  it("un aviso de tipo 'message' (ya no lo crea la app desde el punto 92)", async () => {
    const t = uid("tramposo");
    await seedUser(t);
    await failsAt("message", setDoc(inbox(t, uid("victima"), autoId()), notice(t, { type: "message", postId: undefined })));
  });

  it("ocupar antes el lugar del aviso de una tienda para que nunca llegue", async () => {
    const t = uid("tramposo");
    const victima = uid("victima");
    await seedUser(t);
    const pid = autoId();
    await admin((x) => setDoc(doc(x, "posts", pid), { authorId: t, text: "hola", mentionedUids: [victima] }));
    await failsAt("ocupar el id", setDoc(inbox(t, victima, `shopProduct_${autoId()}`), notice(t, { type: "mention", postId: pid })));
    // DEBE PASAR: el mismo aviso con su id de siempre.
    await assertSucceeds(setDoc(inbox(t, victima, `mention_post_${pid}`), notice(t, { type: "mention", postId: pid })));
  });

  it("reportes de tienda: pasar de 5 por hora, reiniciar o borrar el contador, repetir o no contarlo", async () => {
    const t = uid("tramposo");
    const db = dbOf(t);
    const shops = [];
    for (let i = 0; i < 6; i += 1) shops.push(await makeShop(uid("dueno")));
    const reportData = (s) => ({ reporterUid: t, targetType: "shop", targetId: s.id, reason: "fraud", details: "", createdAt: serverTimestamp(), status: "pending", shopId: s.id, shopName: s.name });
    const send = (s, limit) => {
      const b = writeBatch(db);
      b.set(doc(db, "reports", `${t}_shop_${s.id}`), reportData(s));
      if (limit) b.set(doc(db, "reportLimits", t), limit);
      return b.commit();
    };
    await failsAt("sin contar", send(shops[0], null));
    await assertSucceeds(send(shops[0], { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() }));
    await failsAt("repetir el mismo", send(shops[0], null));
    let start;
    await admin(async (x) => { start = (await getDoc(doc(x, "reportLimits", t))).data().windowStart; });
    for (let i = 1; i < 5; i += 1) await assertSucceeds(send(shops[i], { windowStart: start, count: i + 1, lastAt: serverTimestamp() }));
    await failsAt("el sexto", send(shops[5], { windowStart: start, count: 6, lastAt: serverTimestamp() }));
    await failsAt("ventana nueva antes de la hora", send(shops[5], { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() }));
    await failsAt("ventana con fecha vieja", send(shops[5], { windowStart: Timestamp.fromMillis(Date.now() - 2 * 3600e3), count: 1, lastAt: serverTimestamp() }));
    await failsAt("bajar la cuenta", send(shops[5], { windowStart: start, count: 1, lastAt: serverTimestamp() }));
    await failsAt("borrar el contador", deleteDoc(doc(db, "reportLimits", t)));
  });

  it("un reporte de tienda disfrazado de reporte de post (para no contarlo)", async () => {
    const t = uid("tramposo");
    const shop = await makeShop(uid("ana"));
    await failsAt("tipo shop sin contador", setDoc(doc(dbOf(t), "reports", autoId()), { reporterUid: t, targetType: "shop", targetId: shop.id, reason: "fraud", status: "pending" }));
    await failsAt("ya resuelto", setDoc(doc(dbOf(t), "reports", autoId()), { reporterUid: t, targetType: "post", targetId: "x", status: "resolved" }));
    await failsAt("en nombre de otro", setDoc(doc(dbOf(t), "reports", autoId()), { reporterUid: uid("otro"), targetType: "post", targetId: "x", status: "pending" }));
  });

  it("reportes de posts y usuarios repetidos, con campos de más o inventados", async () => {
    const t = uid("tramposo");
    const autor = uid("autor");
    const db = dbOf(t);
    await seedUser(t);
    await seedUser(autor);
    await admin((x) => setDoc(doc(x, "posts", "mismo-post"), { authorId: autor, text: "hola", createdAt: serverTimestamp() }));
    await admin((x) => setDoc(doc(x, "posts", "post-mio"), { authorId: t, text: "mío", createdAt: serverTimestamp() }));
    // Igual que ReportButton.jsx.
    const r = { reporterUid: t, targetType: "post", targetId: "mismo-post", reason: "spam", details: "", createdAt: serverTimestamp(), status: "pending" };
    await assertSucceeds(conContador(db, t, `${t}_post_mismo-post`, r));
    await failsAt("el mismo post otra vez", conContador(db, t, `${t}_post_mismo-post`, r));
    await failsAt("el mismo post con otro id", setDoc(doc(db, "reports", autoId()), r));
    await failsAt("campos de más (1 KB de basura)", setDoc(doc(db, "reports", `${t}_user_${autor}`), { ...r, targetType: "user", targetId: autor, basura: "x".repeat(1000) }));
    await failsAt("detalle sin motivo 'other'", setDoc(doc(db, "reports", `${t}_user_${autor}`), { ...r, targetType: "user", targetId: autor, details: "hola" }));
    await failsAt("detalle de 2000", setDoc(doc(db, "reports", `${t}_user_${autor}`), { ...r, targetType: "user", targetId: autor, reason: "other", details: "x".repeat(2000) }));
    await failsAt("motivo inventado", setDoc(doc(db, "reports", `${t}_user_${autor}`), { ...r, targetType: "user", targetId: autor, reason: "porque sí" }));
    await failsAt("fecha inventada", setDoc(doc(db, "reports", `${t}_user_${autor}`), { ...r, targetType: "user", targetId: autor, createdAt: Timestamp.fromMillis(0) }));
    await failsAt("un post que no existe", setDoc(doc(db, "reports", `${t}_post_no-existe`), { ...r, targetId: "no-existe" }));
    await failsAt("mi propio post", setDoc(doc(db, "reports", `${t}_post_post-mio`), { ...r, targetId: "post-mio" }));
    await failsAt("a mí mismo", setDoc(doc(db, "reports", `${t}_user_${t}`), { ...r, targetType: "user", targetId: t }));
    // DEBE PASAR: reportar a una persona con motivo "other" y detalle, y
    // con su contador aparte como lo manda la app nueva (reportLimits.js).
    await assertSucceeds(conContador(db, t, `${t}_user_${autor}`, { ...r, targetType: "user", targetId: autor, reason: "other", details: "me escribe a cada rato" }));
  });

  it("el contador de reportes de personas, posts y Momentos: pasar de 20, reiniciarlo o borrarlo", async () => {
    const t = uid("tramposo");
    const db = dbOf(t);
    const ref = doc(db, "socialReportLimits", t);
    await failsAt("empezar en 5", setDoc(ref, { windowStart: serverTimestamp(), count: 5, lastAt: serverTimestamp() }));
    await failsAt("campos de más", setDoc(ref, { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp(), extra: 1 }));
    await assertSucceeds(setDoc(ref, { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() }));
    let start;
    await admin(async (x) => { start = (await getDoc(doc(x, "socialReportLimits", t))).data().windowStart; });
    for (let i = 2; i <= 20; i += 1) await assertSucceeds(setDoc(ref, { windowStart: start, count: i, lastAt: serverTimestamp() }));
    await failsAt("el 21", setDoc(ref, { windowStart: start, count: 21, lastAt: serverTimestamp() }));
    await failsAt("ventana nueva antes de la hora", setDoc(ref, { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() }));
    await failsAt("bajar la cuenta", setDoc(ref, { windowStart: start, count: 3, lastAt: serverTimestamp() }));
    await failsAt("borrarlo", deleteDoc(ref));
    await failsAt("el de otra persona", setDoc(doc(db, "socialReportLimits", uid("otra")), { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() }));
  });

  it("reportes de posts, personas y Momentos sin pasar por el límite de 20 por hora", async () => {
    const t = uid("tramposo");
    const db = dbOf(t);
    const r = (type, id) => ({ reporterUid: t, targetType: type, targetId: id, reason: "spam", details: "", createdAt: serverTimestamp(), status: "pending" });
    const personas = [];
    for (let i = 0; i < 21; i += 1) {
      personas.push(uid("p"));
      await seedUser(personas[i]);
    }
    await failsAt("sin contador", setDoc(doc(db, "reports", `${t}_user_${personas[0]}`), r("user", personas[0])));
    await failsAt("con el contador de la tienda", conContador(db, t, `${t}_user_${personas[0]}`, r("user", personas[0]), "reportLimits"));
    for (let i = 0; i < 20; i += 1) await assertSucceeds(conContador(db, t, `${t}_user_${personas[i]}`, r("user", personas[i])));
    await failsAt("el 21", conContador(db, t, `${t}_user_${personas[20]}`, r("user", personas[20])));
    // DEBE PASAR: las tiendas tienen su propio contador (5), aparte.
    const shop = await makeShop(uid("dueno"));
    await assertSucceeds(conContador(db, t, `${t}_shop_${shop.id}`,
      { ...r("shop", shop.id), reason: "fraud", shopId: shop.id, shopName: shop.name }, "reportLimits"));
  });

  it("reportar el mismo Momento muchas veces", async () => {
    const t = uid("tramposo");
    const autor = uid("autor");
    const mid = autoId();
    const expireAt = Timestamp.fromMillis(Date.now() + 3600e3);
    await seedUser(autor);
    await admin(async (x) => {
      await setDoc(doc(x, "moments", mid), { authorId: autor, expireAt, imageURL: "https://x/y.jpg", caption: "hola" });
      await setDoc(doc(x, "follows", `${t}_${autor}`), { followerId: t, followingId: autor });
    });
    const r = { reporterUid: t, targetType: "moment", targetId: mid, reason: "spam", details: "", createdAt: serverTimestamp(), status: "pending", momentAuthorId: autor, momentImageURL: "https://x/y.jpg", momentCaption: "hola" };
    await failsAt("con otro id", setDoc(doc(dbOf(t), "reports", autoId()), r));
    await failsAt("motivo inventado", setDoc(doc(dbOf(t), "reports", `${t}_moment_${mid}`), { ...r, reason: "x" }));
    // DEBE PASAR: como ReportButton.jsx en MomentViewer.jsx.
    await assertSucceeds(conContador(dbOf(t), t, `${t}_moment_${mid}`, r));
    await failsAt("otra vez", conContador(dbOf(t), t, `${t}_moment_${mid}`, r));
  });
});

// ---------------------------------------------------------------------
describe("5. Darme verificación, PridePlus o permisos en mi perfil", () => {
  it("ponerme la insignia de verificado al crear o al editar", async () => {
    const t = uid("tramposo");
    await seedUser(t);
    await failsAt("editar", updateDoc(doc(dbOf(t), "users", t), { isVerified: true }));
    await failsAt("reescribir", setDoc(doc(dbOf(t), "users", t), { displayName: t, isVerified: true }));
  });

  it("editar el perfil o los datos privados de otra persona", async () => {
    const ana = uid("ana");
    const t = uid("tramposo");
    await seedUser(ana);
    await failsAt("perfil ajeno", updateDoc(doc(dbOf(t), "users", ana), { displayName: "Hackeada" }));
    await failsAt("privado ajeno", setDoc(doc(dbOf(t), "users", ana, "private", "data"), { language: "en" }));
    await failsAt("nombre de 51 letras", updateDoc(doc(dbOf(t), "users", t), { displayName: "x".repeat(51) }));
  });

  it("ponerme campos de permisos o planes inventados (isAdmin, role, pridePlus…)", async () => {
    const t = uid("tramposo");
    await seedUser(t);
    for (const extra of ["isAdmin", "role", "isModerator", "pridePlus", "plan", "isOfficialBrand", "isVerified"]) {
      await failsAt(extra, updateDoc(doc(dbOf(t), "users", t), { [extra]: true }));
    }
    // Tampoco al registrarme.
    const n = uid("nuevo");
    const ndb = dbOf(n);
    const b = writeBatch(ndb);
    b.set(doc(ndb, "users", n), { ...perfilDeRegistro(), pridePlus: true }, { merge: true });
    b.set(doc(ndb, "users", n, "private", "data"), privadoDeRegistro(), { merge: true });
    await failsAt("registro con pridePlus", b.commit());
  });

  it("inflar mi perfil con un campo enorme (lo descargan TODOS los usuarios)", async () => {
    const t = uid("tramposo");
    await seedUser(t);
    await failsAt("campo de 900 KB", updateDoc(doc(dbOf(t), "users", t), { relleno: "x".repeat(900 * 1024) }));
    await failsAt("símbolo de 1000", updateDoc(doc(dbOf(t), "users", t), { symbol: "x".repeat(1000) }));
    await failsAt("privado como texto", updateDoc(doc(dbOf(t), "users", t), { isPrivate: "sí" }));
    await failsAt("fecha de edición inventada", updateDoc(doc(dbOf(t), "users", t), { identityUpdatedAt: Timestamp.fromMillis(0) }));
  });

  it("foto de perfil de otro sitio o de la carpeta de otra persona", async () => {
    const t = uid("tramposo");
    await seedUser(t);
    await failsAt("otro sitio", updateDoc(doc(dbOf(t), "users", t), { photoURL: "https://espia.example/pixel.jpg" }));
    await failsAt("carpeta ajena", updateDoc(doc(dbOf(t), "users", t), { photoURL: fotoDePerfil("otra") }));
    await failsAt("otra carpeta del bucket", updateDoc(doc(dbOf(t), "users", t), { photoURL: fotoDePerfil(t).replace("profilePhotos", "postImages") }));
  });

  it("DEBE PASAR: todo lo que hace la app con el perfil", async () => {
    // Registro (AuthScreen.jsx): público y privado en el mismo batch.
    const n = uid("nuevo");
    const db = dbOf(n);
    const b = writeBatch(db);
    b.set(doc(db, "users", n), perfilDeRegistro(), { merge: true });
    b.set(doc(db, "users", n, "private", "data"), privadoDeRegistro(), { merge: true });
    await assertSucceeds(b.commit());
    const me = doc(db, "users", n);
    // Editar (AuthProfile.jsx).
    await assertSucceeds(setDoc(me, { displayName: "Ana", identity: "lesbiana", bio: "hola", datingPreference: "", identityUpdatedAt: serverTimestamp() }, { merge: true }));
    await assertSucceeds(setDoc(me, { symbol: "angel" }, { merge: true }));
    await assertSucceeds(setDoc(me, { symbol: "" }, { merge: true }));
    await assertSucceeds(setDoc(me, { isPrivate: true }, { merge: true }));
    await assertSucceeds(setDoc(me, { isWallPrivate: true }, { merge: true }));
    // Foto (ProfilePhotoUploader.jsx): poner y quitar.
    await assertSucceeds(updateDoc(me, { photoURL: fotoDePerfil(n), photoLargeURL: fotoDePerfil(n, "-large") }));
    await assertSucceeds(updateDoc(me, { photoURL: "", photoLargeURL: "" }));
  });

  it("DEBE PASAR: un perfil viejo (como los reales) puede seguir editándose", async () => {
    const v = uid("viejo");
    // Como 4 perfiles reales: identityUpdatedAt como texto, "following"
    // viejo, joinedAt como texto (lo repara AuthProfile.jsx).
    await seedUser(v, { identityUpdatedAt: "2026-05-01 10:00", following: ["a"], joinedAt: "mayo de 2026", bio: "", isWallPrivate: false, photoURL: fotoDePerfil(v).replace(/avatar-[0-9]+/, "avatar") });
    const me = doc(dbOf(v), "users", v);
    await assertSucceeds(setDoc(me, { isPrivate: true }, { merge: true }));
    await assertSucceeds(setDoc(me, { joinedAt: Timestamp.fromMillis(Date.now() - 200 * 86400e3) }, { merge: true }));
    await failsAt("joinedAt otra vez, ya reparado", setDoc(me, { joinedAt: Timestamp.fromMillis(0) }, { merge: true }));
    await assertSucceeds(updateDoc(me, { following: deleteField() }));
  });
});

// ---------------------------------------------------------------------
describe("6. Leer chats, reportes o datos privados de otros", () => {
  it("leer el chat, los mensajes o las fotos del chat de otras dos personas", async () => {
    const a = uid("a");
    const b = uid("b");
    const t = uid("tramposo");
    const chatId = [a, b].sort().join("_");
    await admin(async (x, st) => {
      await setDoc(doc(x, "chats", chatId), { participants: [a, b] });
      await setDoc(doc(x, "chats", chatId, "messages", "m1"), { senderId: a, type: "text", text: "secreto", createdAt: serverTimestamp() });
      await uploadBytes(ref(st, `chatImages/${chatId}/m1/foto.jpg`), FAKE_JPEG, { contentType: "image/jpeg" });
    });
    const db = dbOf(t);
    await failsAt("chat", getDoc(doc(db, "chats", chatId)));
    await failsAt("mensajes", getDocs(collection(db, "chats", chatId, "messages")));
    await failsAt("lista de chats de otra persona", getDocs(query(collection(db, "chats"), where("participants", "array-contains", a))));
    await failsAt("escribir en el chat", setDoc(doc(db, "chats", chatId, "messages", "m2"), { senderId: t, type: "text", text: "hola", createdAt: serverTimestamp() }));
    await failsAt("ver si escribe", getDoc(doc(db, "chats", chatId, "typing", a)));
    const { getBytes } = await import("firebase/storage");
    await failsAt("descargar la foto", getBytes(ref(storageOf(t), `chatImages/${chatId}/m1/foto.jpg`)));
  });

  it("un chat con un id de tres personas para colarme", async () => {
    const a = uid("a");
    const b = uid("b");
    const t = uid("tramposo");
    const raro = [a, b, t].join("_");
    await failsAt("crear", setDoc(doc(dbOf(t), "chats", raro), { participants: [a, b], lastMessageAt: serverTimestamp(), lastSenderId: t, lastType: "text", lastText: "x" }));
  });

  it("leer reportes, avisos, guardados, ocultos, ajustes, límites y datos privados de otra persona", async () => {
    const ana = uid("ana");
    const t = uid("tramposo");
    await admin(async (x) => {
      await setDoc(doc(x, "users", ana, "private", "data"), { fullName: "Ana Real", birthDate: "1990-01-01" });
      await setDoc(doc(x, "users", ana, "devices", "d1"), { token: "t" });
      await setDoc(doc(x, "notifications", ana, "items", "n1"), { type: "like", read: false });
      await setDoc(doc(x, "savedProducts", ana, "items", "p1"), {});
      await setDoc(doc(x, "hiddenShops", ana, "items", "s1"), {});
      await setDoc(doc(x, "shopPrefs", ana), { shopNotices: true });
      await setDoc(doc(x, "reportLimits", ana), { count: 1 });
      await setDoc(doc(x, "socialReportLimits", ana), { count: 1 });
      await setDoc(doc(x, "limits", ana), { lastPostAt: serverTimestamp() });
      await setDoc(doc(x, "reports", `${ana}_post_x`), { reporterUid: ana, targetType: "post", targetId: "x", status: "pending" });
    });
    const db = dbOf(t);
    await failsAt("datos privados", getDoc(doc(db, "users", ana, "private", "data")));
    await failsAt("dispositivos", getDocs(collection(db, "users", ana, "devices")));
    await failsAt("avisos", getDocs(collection(db, "notifications", ana, "items")));
    await failsAt("guardados", getDocs(collection(db, "savedProducts", ana, "items")));
    await failsAt("tiendas ocultas", getDocs(collection(db, "hiddenShops", ana, "items")));
    await failsAt("ajustes de tienda", getDoc(doc(db, "shopPrefs", ana)));
    await failsAt("contador de reportes", getDoc(doc(db, "reportLimits", ana)));
    await failsAt("contador de reportes de personas", getDoc(doc(db, "socialReportLimits", ana)));
    await failsAt("límites", getDoc(doc(db, "limits", ana)));
    await failsAt("un reporte", getDoc(doc(db, "reports", `${ana}_post_x`)));
    await failsAt("listar reportes", getDocs(collection(db, "reports")));
    await failsAt("mis propios reportes tampoco", getDocs(query(collection(dbOf(ana), "reports"), where("reporterUid", "==", ana))));
  });

  it("borrar o marcar como leídos los avisos de otra persona", async () => {
    const ana = uid("ana");
    const t = uid("tramposo");
    await admin((x) => setDoc(doc(x, "notifications", ana, "items", "n1"), { type: "like", read: false }));
    await failsAt("marcar leído", updateDoc(doc(dbOf(t), "notifications", ana, "items", "n1"), { read: true }));
    await failsAt("borrar", deleteDoc(doc(dbOf(t), "notifications", ana, "items", "n1")));
  });
});
