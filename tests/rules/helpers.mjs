/*
  Ayuda común para las pruebas de reglas (npm run test:rules).
  Corren contra el emulador, con el proyecto de mentira demo-pridethink.
*/
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { setLogLevel } from "firebase/firestore";

// Sin el aviso de cada rechazo esperado (PERMISSION_DENIED): ensucia la salida.
setLogLevel("silent");

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export const PROJECT_ID = "demo-pridethink";
export const BUCKET = `${PROJECT_ID}.appspot.com`;

let envPromise = null;

// Un solo entorno por archivo de pruebas, con las reglas del repo.
export function getTestEnv() {
  if (!envPromise) {
    envPromise = initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules: readFileSync(path.join(root, "firestore.rules"), "utf8") },
      storage: { rules: readFileSync(path.join(root, "storage.rules"), "utf8") },
    });
  }
  return envPromise;
}

// Ids únicos por prueba, para que no se pisen entre sí.
let counter = 0;
export function uid(name) {
  counter += 1;
  return `${name}${Date.now().toString(36)}${counter}`;
}

const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
// Como un id automático de Firestore: 20 letras y números.
export function autoId() {
  let s = "";
  for (let i = 0; i < 20; i += 1) s += ALNUM[Math.floor(Math.random() * ALNUM.length)];
  return s;
}

// Dirección de descarga como la que da getDownloadURL en el bucket real
// (las reglas comparan con pridethink-prototipo, no con el del emulador).
export function logoUrl(shopId, fileName = `logo-${Date.now()}.jpg`) {
  return (
    "https://firebasestorage.googleapis.com/v0/b/pridethink-prototipo.firebasestorage.app/o/" +
    `shopLogos%2F${shopId}%2F${fileName}?alt=media&token=0a1b2c3d-4e5f-6789-abcd-ef0123456789`
  );
}

// Un JPEG de mentira (las reglas solo miran el tipo y el peso).
export const FAKE_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);

// Revisión en el servidor (functions/shopReview.js): la app crea en
// "review" y solo el servidor publica. En las pruebas de reglas, el
// "servidor" es el emulador sin reglas, como hace la función.
export async function approveAsServer(env, productId) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`products/${productId}`).update({ status: "published", approvedHash: "aprobado-en-la-prueba" });
  });
}
