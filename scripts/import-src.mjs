/*
  scripts/import-src.mjs — usar desde Node (pruebas del emulador y datos
  inventados) un archivo de src/ que no use React, sin duplicar su código:
  lo copia a tests/rules/.generated/{nombre}.mjs (Node trata los .js del
  proyecto como CommonJS) y lo importa. Solo para archivos que importan
  paquetes, no otros archivos de src/.
*/
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const generated = path.join(root, "tests", "rules", ".generated");

export async function importSrc(name) {
  mkdirSync(generated, { recursive: true });
  const target = path.join(generated, `${name}.mjs`);
  copyFileSync(path.join(root, "src", `${name}.js`), target);
  return import(pathToFileURL(target).href);
}
