/*
  Pruebas de la lista por páginas (punto 151, 1G), en el emulador con
  datos inventados (scripts/seed-tienda.mjs: 70 publicados, 6 borradores y
  5 de los de antes). Usan la MISMA función de la app (src/productPages.js,
  copiada a .generated/ para que Node la pueda importar) y las reglas del
  repo: una persona cualquiera con sesión pide las páginas.
*/
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertSucceeds } from "@firebase/rules-unit-testing";
import { getTestEnv, uid } from "./helpers.mjs";
import { seedTienda } from "../../scripts/seed-tienda.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const generated = path.join(here, ".generated");
mkdirSync(generated, { recursive: true });
copyFileSync(path.join(here, "..", "..", "src", "productPages.js"), path.join(generated, "productPages.mjs"));
const { fetchProductPage, PRODUCT_PAGE_SIZE } = await import(pathToFileURL(path.join(generated, "productPages.mjs")).href);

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
        createdAt: Timestamp.fromMillis(Date.UTC(2027, 0, 1)),
      });
    });
    const second = await fetchProductPage(db, { cursor: first.cursor });
    const seen = new Set(first.items.map((p) => p.id));
    assert.ok(second.items.every((p) => !seen.has(p.id)), "repitió");
    assert.equal(num(second.items[0]), 25);
  });
});
