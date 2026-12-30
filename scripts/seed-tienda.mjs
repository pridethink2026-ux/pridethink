/*
  scripts/seed-tienda.mjs — datos INVENTADOS para probar la Tienda en el
  emulador (punto 151, 1G). Lo llama scripts/emulador-tienda.js; solo
  escribe en el emulador local con el proyecto de mentira demo-pridethink
  (nunca en el Firebase real: se niega si el proyecto no empieza con
  "demo-").

  Crea:
    - 3 tiendas de dueños inventados (Luna Cerámica, Arcoíris Textil,
      Brillo Joyas);
    - 70 productos de tienda PUBLICADOS, numerados del #01 (el más nuevo)
      al #70 (el más viejo), así se ve fácil si alguno se repite o falta;
      los #20/#21 y #45/#46 tienen la MISMA hora (para probar empates);
      Luna Cerámica tiene 30 (su página: 24 y después 6);
    - 6 borradores (no deben salir en la lista) y 5 productos de los de
      antes (isPublished, tampoco deben salir con el interruptor encendido).
  Sin fotos. Con sus palabras de búsqueda (buildSearchWords, como la app).
*/
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp, doc, setDoc, setLogLevel } from "firebase/firestore";
import { importSrc } from "./import-src.mjs";

const { buildSearchWords } = await importSrc("productPages");

setLogLevel("silent");

export const SEED_PROJECT = "demo-pridethink";
if (!SEED_PROJECT.startsWith("demo-")) throw new Error("Solo con un proyecto demo-");

const CATEGORIES = ["Artesanías", "Ropa y Moda", "Joyería", "Hogar y Decoración", "Arte y Diseño"];
const THINGS = ["Taza", "Camiseta", "Pulsera", "Cojín", "Lámina", "Plato", "Bufanda", "Aretes", "Vela", "Póster"];

function withWords(data) {
  return { ...data, searchWords: buildSearchWords(data.title) };
}

function shopIdFor(n) {
  return `seedShop${String(n).padStart(2, "0")}abcdefghij`.slice(0, 20);
}

export async function seedTienda({ host = "127.0.0.1", port = 8080 } = {}) {
  const env = await initializeTestEnvironment({ projectId: SEED_PROJECT, firestore: { host, port } });
  const shops = [
    { id: shopIdFor(1), name: "Luna Cerámica", owner: "seedOwnerLuna" },
    { id: shopIdFor(2), name: "Arcoíris Textil", owner: "seedOwnerArcoiris" },
    { id: shopIdFor(3), name: "Brillo Joyas", owner: "seedOwnerBrillo" },
  ];
  const base = Date.UTC(2026, 11, 30, 12, 0, 0);
  let count = 0;
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.fromMillis(base);
    for (const s of shops) {
      await setDoc(doc(db, "shops", s.id), {
        name: s.name,
        nameKey: s.name.toLowerCase(),
        description: `Tienda inventada para probar (${s.name}).`,
        logoUrl: "",
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, "shopOwners", s.id), { ownerUid: s.owner, createdAt: now });
      await setDoc(doc(db, "shopByOwner", s.owner), { shopId: s.id, createdAt: now });
      await setDoc(doc(db, "shopNames", s.name.toLowerCase()), { shopId: s.id });
    }
    const product = (n, shop, minutesAgo, over = {}) => withWords({
      shopId: shop.id,
      shopName: shop.name,
      title: `#${String(n).padStart(2, "0")} ${THINGS[n % THINGS.length]} de prueba`,
      description: "Producto inventado para probar la lista por páginas.",
      category: CATEGORIES[n % CATEGORIES.length],
      condition: "new",
      manufacturer: "",
      isPersonalDesign: true,
      quantity: 1 + (n % 5),
      priceCents: 500 + n * 25,
      currency: "USD",
      freeShipping: n % 3 === 0,
      weightOz: 8 + (n % 10),
      lengthIn: 6,
      widthIn: 5,
      heightIn: 4,
      tier: "standard",
      catalogId: null,
      status: "published",
      imageUrls: [],
      createdAt: Timestamp.fromMillis(base - minutesAgo * 60000),
      updatedAt: Timestamp.fromMillis(base),
      ...over,
    });
    for (let n = 1; n <= 70; n += 1) {
      // (withWords: las palabras salen del título final)
      // #01 a #30: Luna; el resto, alternando las otras dos.
      const shop = n <= 30 ? shops[0] : shops[1 + (n % 2)];
      // Empates: #21 con la hora de #20 y #46 con la de #45.
      const minutes = n === 21 ? 20 : n === 46 ? 45 : n;
      await setDoc(doc(db, "products", `seedProd${String(n).padStart(2, "0")}abcdefghijk`.slice(0, 20)), product(n, shop, minutes));
      count += 1;
    }
    for (let n = 1; n <= 6; n += 1) {
      await setDoc(
        doc(db, "products", `seedDraft${n}abcdefghijkl`.slice(0, 20)),
        product(100 + n, shops[n % 3], n, { status: "draft", title: `BORRADOR ${n} (no debe salir)` })
      );
    }
    for (let n = 1; n <= 5; n += 1) {
      await setDoc(doc(db, "products", `seedOld${n}abcdefghijklmn`.slice(0, 20)), {
        title: `VIEJO ${n} (no debe salir con el interruptor encendido)`,
        description: "",
        category: "Otros",
        quantity: 1,
        condition: "new",
        manufacturer: "",
        isPersonalDesign: false,
        price: 10,
        currency: "USD",
        sellerId: `seedOldSeller${n}`,
        sellerName: "Vendedor viejo",
        sellerIdentity: "",
        catalogId: null,
        isPublished: true,
        tier: "standard",
        imageUrl: "",
        imageUrls: [],
        isOfficialBrand: false,
        giftCount: 3,
        viewCount: 10,
        createdAt: Timestamp.fromMillis(base + n * 60000),
        updatedAt: Timestamp.fromMillis(base),
      });
    }
  });
  await env.cleanup();
  return { shops: shops.length, published: count, drafts: 6, old: 5 };
}

// Ejecutado directo: node scripts/seed-tienda.mjs (con el emulador prendido).
if (process.argv[1] && process.argv[1].endsWith("seed-tienda.mjs")) {
  seedTienda()
    .then((r) => console.log(`Listo: ${r.shops} tiendas, ${r.published} productos publicados, ${r.drafts} borradores y ${r.old} viejos.`))
    .catch((err) => {
      console.error("No se pudo llenar el emulador:", err.message);
      process.exit(1);
    });
}
