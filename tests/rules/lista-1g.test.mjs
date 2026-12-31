/*
  Pruebas de la lista por páginas (punto 151, 1G), en el emulador con
  datos inventados (scripts/seed-tienda.mjs: 70 publicados, 6 borradores y
  5 de los de antes). Usan la MISMA función de la app (src/productPages.js,
  copiada a .generated/ para que Node la pueda importar) y las reglas del
  repo: una persona cualquiera con sesión pide las páginas.
*/
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertSucceeds } from "@firebase/rules-unit-testing";
import { approveAsServer, getTestEnv, uid } from "./helpers.mjs";
import { seedTienda } from "../../scripts/seed-tienda.mjs";
import { importSrc } from "../../scripts/import-src.mjs";

const { buildSearchWords, fetchProductPage, parseSearchQuery, PRODUCT_PAGE_SIZE } = await importSrc("productPages");

let env;
before(async () => {
  env = await getTestEnv();
  await env.clearFirestore(); // solo los datos inventados de esta prueba
  await seedTienda();
});
after(async () => {
  await env.cleanup();
});

const dbOf = (who) => env.authenticatedContext(who).firestore();

// Pide todas las páginas y devuelve [[títulos de la página 1], [página 2], …].
async function allPages(db, options = {}) {
  const pages = [];
  let cursor = null;
  for (let i = 0; i < 20; i += 1) {
    const page = await assertSucceeds(fetchProductPage(db, { ...options, cursor }));
    pages.push(page.items);
    cursor = page.cursor;
    if (!page.hasMore) return pages;
  }
  throw new Error("demasiadas páginas");
}

const num = (p) => parseInt(p.title.slice(1, 3), 10);

describe("Lista por páginas (1G), con 70 productos inventados", () => {
  it("de 24 en 24 (24, 24, 22), sin repetir ni saltarse ninguno, del más nuevo al más viejo", async () => {
    const pages = await allPages(dbOf(uid("beto")));
    assert.equal(PRODUCT_PAGE_SIZE, 24);
    assert.deepEqual(
      pages.map((p) => p.length),
      [24, 24, 22]
    );
    const nums = pages.flat().map(num);
    assert.equal(new Set(nums).size, 70, "se repitió alguno");
    // #20/#21 y #45/#46 tienen la misma hora: pueden salir en cualquier
    // orden entre ellos, pero los dos tienen que estar.
    const sorted = [...nums].sort((a, b) => a - b);
    assert.deepEqual(sorted, Array.from({ length: 70 }, (_, i) => i + 1), "falta alguno");
    nums.forEach((n, i) => assert.ok(Math.abs(n - (i + 1)) <= 1, `fuera de orden: #${n} en el lugar ${i + 1}`));
  });

  it("no trae borradores ni productos de los de antes", async () => {
    const items = (await allPages(dbOf(uid("beto")))).flat();
    assert.ok(items.every((p) => p.status === "published" && typeof p.shopId === "string"));
    assert.ok(!items.some((p) => /BORRADOR|VIEJO/.test(p.title)));
  });

  it("el filtro de categoría revisa TODOS los productos, no solo los ya cargados", async () => {
    const db = dbOf(uid("beto"));
    const items = (await allPages(db, { category: "Joyería" })).flat();
    // seed: categoría = CATEGORIES[n % 5]; Joyería es n % 5 == 2 → 14 productos.
    assert.equal(items.length, 14);
    assert.ok(items.every((p) => p.category === "Joyería"));
    assert.deepEqual(
      items.map(num).sort((a, b) => a - b),
      [2, 7, 12, 17, 22, 27, 32, 37, 42, 47, 52, 57, 62, 67]
    );
  });

  it("la página de una tienda: 24 y después 6, solo de esa tienda", async () => {
    const pages = await allPages(dbOf(uid("beto")), { shopId: "seedShop01abcdefghij" });
    assert.deepEqual(
      pages.map((p) => p.length),
      [24, 6]
    );
    const items = pages.flat();
    assert.ok(items.every((p) => p.shopName === "Luna Cerámica"));
    assert.equal(new Set(items.map((p) => p.id)).size, 30);
  });

  it("si se agrega un producto nuevo mientras se baja, la página siguiente no repite ni salta", async () => {
    const db = dbOf(uid("beto"));
    const first = await fetchProductPage(db, {});
    // Llega uno nuevo (más nuevo que todos) entre la página 1 y la 2.
    await env.withSecurityRulesDisabled(async (ctx) => {
      const { Timestamp, doc, setDoc } = await import("firebase/firestore");
      await setDoc(doc(ctx.firestore(), "products", "seedNewOneabcdefghij"), {
        ...first.items[0],
        title: "#00 nuevo",
        searchWords: ["00", "nuevo", "nu", "nue", "nuev"],
        createdAt: Timestamp.fromMillis(Date.UTC(2027, 0, 1)),
      });
    });
    const second = await fetchProductPage(db, { cursor: first.cursor });
    const seen = new Set(first.items.map((p) => p.id));
    assert.ok(second.items.every((p) => !seen.has(p.id)), "repitió");
    assert.equal(num(second.items[0]), 25);
  });
});

// ---------------------------------------------------------------------------
// Búsqueda (opción A de Ernesto). Datos inventados: el título es
// "#NN {cosa} de prueba", con cosa = THINGS[n % 10] (Taza n%10==0, Cojín 3,
// Lámina 4) y categoría = CATEGORIES[n % 5] (Artesanías n%5==0).
// ---------------------------------------------------------------------------
const search = async (text, options = {}) => (await allPages(dbOf(uid("beto")), { ...options, words: parseSearchQuery(text) })).flat();
const nums = (items) => items.map(num).sort((a, b) => a - b);

describe("Tiendas ocultas (1F-1): la lista las salta y carga más sola", () => {
  const luna = "seedShop01abcdefghij"; // #01 a #30
  it("sin Luna Cerámica: los 40 de las otras tiendas, sin repetir ni saltarse", async () => {
    const pages = await allPages(dbOf(uid("beto")), { hiddenShopIds: [luna] });
    // Para juntar 24 tuvo que pedir las 3 páginas de Firestore, y lo que
    // trajo la última se muestra entero (no se corta): 40 de una vez.
    assert.deepEqual(pages.map((p) => p.length), [40]);
    const all = pages.flat();
    assert.ok(all.every((p) => p.shopId !== luna));
    assert.deepEqual(all.map(num).sort((a, b) => a - b), Array.from({ length: 40 }, (_, i) => i + 31));
  });

  it("si la primera página de Firestore es toda de la tienda oculta, sigue pidiendo sola", async () => {
    // Las primeras 24 de Firestore son todas de Luna: la app no muestra
    // una página vacía, junta 24 de las siguientes.
    const first = await assertSucceeds(fetchProductPage(dbOf(uid("beto")), { hiddenShopIds: [luna] }));
    assert.ok(first.items.length >= 24);
    assert.equal(num(first.items[0]), 31);
    // Con menos ocultos, páginas normales: sin Arcoíris (la mitad de #31-#70).
    const pages = await allPages(dbOf(uid("beto")), { hiddenShopIds: ["seedShop02abcdefghij"] });
    assert.ok(pages.slice(0, -1).every((p) => p.length >= 24 && p.length < 48), JSON.stringify(pages.map((p) => p.length)));
    assert.equal(new Set(pages.flat().map((p) => p.id)).size, pages.flat().length);
    assert.ok(pages.flat().every((p) => p.shopId !== "seedShop02abcdefghij"));
  });

  it("con búsqueda y categoría, también", async () => {
    const all = (await allPages(dbOf(uid("beto")), { hiddenShopIds: [luna], words: parseSearchQuery("prueba"), category: "Joyería" })).flat();
    assert.deepEqual(all.map(num).sort((a, b) => a - b), [32, 37, 42, 47, 52, 57, 62, 67]);
  });

  it("ocultar todas: la lista termina vacía, sin quedarse cargando", async () => {
    const pages = await allPages(dbOf(uid("beto")), { hiddenShopIds: [luna, "seedShop02abcdefghij", "seedShop03abcdefghij"] });
    assert.equal(pages.flat().length, 0);
  });
});

describe("Búsqueda (palabras guardadas en el producto)", () => {
  it("encuentra con mayúsculas, sin acentos y con acentos", async () => {
    assert.deepEqual(nums(await search("TAZA")), [10, 20, 30, 40, 50, 60, 70]);
    assert.deepEqual(nums(await search("cojin")), [3, 13, 23, 33, 43, 53, 63]);
    assert.deepEqual(nums(await search("Cojín")), [3, 13, 23, 33, 43, 53, 63]);
    assert.deepEqual(nums(await search("LÁMINA")), [4, 14, 24, 34, 44, 54, 64]);
  });

  it("solo palabras enteras: 'taz' no encuentra 'taza'", async () => {
    assert.deepEqual(await search("taz"), []);
    assert.deepEqual(await search("taza prue"), []);
    assert.equal((await search("prueba")).length, 70);
  });

  it("con varias palabras, solo los que tienen TODAS", async () => {
    assert.deepEqual(nums(await search("taza prueba")), [10, 20, 30, 40, 50, 60, 70]);
    assert.deepEqual(nums(await search("  PRUEBA,  Taza!")), [10, 20, 30, 40, 50, 60, 70]);
    assert.deepEqual(await search("taza camiseta"), []);
    // "de" no cuenta (palabra vacía): igual que "taza prueba".
    assert.deepEqual(nums(await search("taza de prueba")), [10, 20, 30, 40, 50, 60, 70]);
  });

  it("junto con la categoría", async () => {
    assert.deepEqual(nums(await search("taza", { category: "Artesanías" })), [10, 20, 30, 40, 50, 60, 70]);
    assert.deepEqual(await search("taza", { category: "Joyería" }), []);
    assert.deepEqual(nums(await search("prueba", { category: "Joyería" })), [2, 7, 12, 17, 22, 27, 32, 37, 42, 47, 52, 57, 62, 67]);
  });

  it("de 24 en 24 al buscar, sin repetir ni saltarse (70 con 'prueba')", async () => {
    const pages = await allPages(dbOf(uid("beto")), { words: parseSearchQuery("prueba") });
    assert.deepEqual(
      pages.map((p) => p.length),
      [24, 24, 22]
    );
    assert.equal(new Set(pages.flat().map((p) => p.id)).size, 70);
  });

  it("nunca trae borradores ni productos de antes", async () => {
    const items = await search("borrador");
    assert.deepEqual(items, []);
    assert.deepEqual(await search("viejo"), []);
  });
});

describe("Búsqueda — la ñ y lo que las reglas aceptan o rechazan", () => {
  // Una tienda de verdad (con las reglas) para crear productos.
  async function shopOf(owner) {
    const { doc, serverTimestamp, writeBatch } = await import("firebase/firestore");
    const db = dbOf(owner);
    const { autoId } = await import("./helpers.mjs");
    const shopId = autoId();
    const name = `Tienda ${uid("n")}`;
    const batch = writeBatch(db);
    batch.set(doc(db, "shops", shopId), { name, nameKey: name.toLowerCase(), description: "", logoUrl: "", status: "active", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    batch.set(doc(db, "shopOwners", shopId), { ownerUid: owner, createdAt: serverTimestamp() });
    batch.set(doc(db, "shopByOwner", owner), { shopId, createdAt: serverTimestamp() });
    batch.set(doc(db, "shopNames", name.toLowerCase()), { shopId });
    await assertSucceeds(batch.commit());
    return { id: shopId, name };
  }

  async function productFor(owner, shop, title, searchWords, over = {}) {
    const { doc, serverTimestamp, setDoc } = await import("firebase/firestore");
    const { autoId } = await import("./helpers.mjs");
    const id = over.id || autoId();
    // La app crea en "review"; el servidor lo publica (approveAsServer).
    await setDoc(doc(dbOf(owner), "products", id), {
      shopId: shop.id,
      shopName: shop.name,
      title,
      description: "",
      category: "Artesanías",
      condition: "new",
      manufacturer: "",
      isPersonalDesign: false,
      quantity: 1,
      priceCents: 900,
      currency: "USD",
      freeShipping: false,
      weightOz: 10,
      lengthIn: 5,
      widthIn: 5,
      heightIn: 5,
      tier: "standard",
      catalogId: null,
      status: "review",
      imageUrls: [],
      searchWords,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...(over.imageUrls ? { imageUrls: over.imageUrls } : {}),
    });
    await approveAsServer(env, id);
  }

  it("la ñ se guarda tal cual (y las reglas no aceptan cambiarla por n); al buscar, 'muneca' también encuentra 'Muñeca'", async () => {
    const ana = uid("ana");
    const shop = await shopOf(ana);
    await assertSucceeds(productFor(ana, shop, "Muñeca tejida ÑANDÚ", buildSearchWords("Muñeca tejida ÑANDÚ")));
    await assertSucceeds(productFor(ana, shop, "ÁRBOL PEÑA Cojín", ["arbol", "peña", "cojin"]));
    const { assertFails } = await import("@firebase/rules-unit-testing");
    await assertFails(productFor(ana, shop, "Año nuevo", ["ano", "nuevo"]), "la ñ no se cambia por n");
    assert.ok(buildSearchWords("Muñeca tejida ÑANDÚ").includes("ñandu"));
    assert.equal((await search("muñeca")).length, 1);
    assert.equal((await search("MUÑECA ñandú")).length, 1);
    assert.equal((await search("muneca")).length, 1, "variante sin ñ del lado de quien busca");
  });

  it("DEBE PASAR: las palabras de la app, también con 30 (el máximo) y 5 fotos", async () => {
    const ana = uid("ana");
    const shop = await shopOf(ana);
    // Números de 2 cifras: 30 palabras caben en un título de 100 letras.
    const many = Array.from({ length: 30 }, (_, i) => `${10 + i}`);
    assert.equal(buildSearchWords(many.join(" ")).length, 30);
    await assertSucceeds(productFor(ana, shop, many.join(" "), buildSearchWords(many.join(" "))));
    // 33 palabras en el título: la app guarda solo 30.
    const more = Array.from({ length: 33 }, (_, i) => `${50 + i}`).join(" ");
    assert.equal(buildSearchWords(more).length, 30);
    await assertSucceeds(productFor(ana, shop, more, buildSearchWords(more)));
    await assertSucceeds(productFor(ana, shop, "Vela aromática", buildSearchWords("Vela aromática")));
    await assertSucceeds(productFor(ana, shop, "Solo números 2026", buildSearchWords("Solo números 2026")));
    await assertSucceeds(productFor(ana, shop, "Sin palabras", []));
    // Con 5 fotos y 30 palabras no se pasa del tope de operaciones.
    const { autoId } = await import("./helpers.mjs");
    const pid = autoId();
    const photo = () => `https://firebasestorage.googleapis.com/v0/b/pridethink-prototipo.firebasestorage.app/o/shopImages%2F${shop.id}%2F${pid}%2F${autoId()}.jpg?alt=media&token=0a1b2c3d`;
    await assertSucceeds(productFor(ana, shop, many.join(" "), buildSearchWords(many.join(" ")), { id: pid, imageUrls: [photo(), photo(), photo(), photo(), photo()] }));
  });

  it("DEBE FALLAR: palabras que no están en el título, en mayúsculas, con acento, repetidas, vacías, a medias o más de 30", async () => {
    const ana = uid("ana");
    const shop = await shopOf(ana);
    const title = "Taza de cerámica";
    const ok = buildSearchWords(title);
    assert.deepEqual(ok, ["taza", "ceramica"]);
    const { assertFails } = await import("@firebase/rules-unit-testing");
    for (const bad of [
      [...ok, "iphone"],
      [...ok, "gratis"],
      ["Taza"],
      ["cerámica"],
      ["taza", "taza"],
      ["taz"],
      ["ramica"],
      ["taza cer"],
      [""],
      "taza",
      [123],
      null,
    ]) {
      await assertFails(productFor(ana, shop, title, bad), JSON.stringify(bad));
    }
    // 31 palabras, todas del título (de 92 letras): más de 30.
    const many = Array.from({ length: 31 }, (_, i) => `${10 + i}`);
    await assertFails(productFor(ana, shop, many.join(" "), many));
    await assertSucceeds(productFor(ana, shop, many.join(" "), many.slice(0, 30)));
  });

  it("DEBE FALLAR: cambiar el título sin cambiar las palabras (quedarían palabras viejas)", async () => {
    const ana = uid("ana");
    const shop = await shopOf(ana);
    const { autoId } = await import("./helpers.mjs");
    const { doc, serverTimestamp, setDoc, updateDoc } = await import("firebase/firestore");
    const { assertFails } = await import("@firebase/rules-unit-testing");
    const id = autoId();
    // Igual que productFor, pero con id conocido.
    await assertSucceeds(
      setDoc(doc(dbOf(ana), "products", id), {
        shopId: shop.id, shopName: shop.name, title: "Taza azul", description: "", category: "Artesanías",
        condition: "new", manufacturer: "", isPersonalDesign: false, quantity: 1, priceCents: 900, currency: "USD",
        freeShipping: false, weightOz: 10, lengthIn: 5, widthIn: 5, heightIn: 5, tier: "standard", catalogId: null,
        status: "review", imageUrls: [], searchWords: buildSearchWords("Taza azul"),
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      })
    );
    await assertFails(updateDoc(doc(dbOf(ana), "products", id), { title: "Plato rojo", updatedAt: serverTimestamp() }));
    await assertSucceeds(
      updateDoc(doc(dbOf(ana), "products", id), { title: "Plato rojo", searchWords: buildSearchWords("Plato rojo"), updatedAt: serverTimestamp() })
    );
  });

  // ---- Variantes del lado de quien busca (rama tienda-busqueda-variantes) ----
  it("singular y plural en español e inglés, y con o sin ñ", async () => {
    const ana = uid("ana");
    const shop = await shopOf(ana);
    for (const title of ["Cuenco de barro", "Guirnalda de luces", "Lámpara luz cálida", "Gift boxes", "Wooden box", "Candy jar", "Cookies tin", "Muñeca de trapo", "Muneca vieja"]) {
      await assertSucceeds(productFor(ana, shop, title, buildSearchWords(title)));
    }
    const titles = async (text) => (await search(text)).map((p) => p.title).sort();
    assert.deepEqual(await titles("cuencos"), ["Cuenco de barro"]);
    assert.deepEqual(await titles("CUENCO"), ["Cuenco de barro"]);
    assert.deepEqual(await titles("luz"), ["Guirnalda de luces", "Lámpara luz cálida"]);
    assert.deepEqual(await titles("luces"), ["Guirnalda de luces", "Lámpara luz cálida"]);
    assert.deepEqual(await titles("box"), ["Gift boxes", "Wooden box"]);
    assert.deepEqual(await titles("Boxes"), ["Gift boxes", "Wooden box"]);
    assert.deepEqual(await titles("candies"), ["Candy jar"]);
    assert.deepEqual(await titles("cookie"), ["Cookies tin"]);
    assert.deepEqual(await titles("muneca trapo"), ["Muñeca de trapo"]);
    assert.deepEqual(await titles("MUÑECAS trapos"), ["Muñeca de trapo"]);
    assert.deepEqual(await titles("muñeca vieja"), ["Muneca vieja"]);
    assert.ok((await titles("munecas")).includes("Muñeca de trapo"));
    // Varias palabras, con variantes en cualquiera de ellas.
    assert.deepEqual(await titles("guirnaldas luz"), ["Guirnalda de luces"]);
    assert.deepEqual(await titles("luces guirnalda"), ["Guirnalda de luces"]);
    assert.deepEqual(await titles("lamparas luces calidas"), ["Lámpara luz cálida"]);
    // Siguen sin encontrarse comienzos ni palabras que no están.
    assert.deepEqual(await titles("cuen"), []);
    assert.deepEqual(await titles("lu"), []);
    assert.deepEqual(await titles("cuencos luz"), []);
  });

  it("con variantes: junto con la categoría y de 24 en 24 sin repetir", async () => {
    assert.deepEqual(nums(await search("tazas", { category: "Artesanías" })), [10, 20, 30, 40, 50, 60, 70]);
    assert.deepEqual(await search("tazas", { category: "Joyería" }), []);
    assert.deepEqual(nums(await search("TAZAS pruebas")), [10, 20, 30, 40, 50, 60, 70]);
    const pages = await allPages(dbOf(uid("beto")), { words: parseSearchQuery("pruebas") });
    assert.deepEqual(pages.map((p) => p.length), [24, 24, 22]);
    assert.equal(new Set(pages.flat().map((p) => p.id)).size, 70);
  });
});
