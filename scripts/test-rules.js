#!/usr/bin/env node
/*
  scripts/test-rules.js — pruebas de firestore.rules y storage.rules con el
  emulador de Firebase (punto 151).

  Uso:  npm run test:rules

  - Siempre con el proyecto de mentira "demo-pridethink": los proyectos
    "demo-..." no existen en Google, así que el emulador nunca toca
    pridethink-prototipo ni nada real (no hace falta iniciar sesión).
  - El emulador necesita Java 21 o más nuevo. Si no está instalado, se
    puede usar una copia portátil: definir JAVA_HOME con su carpeta (la
    que tiene bin/java), por ejemplo en PowerShell:
      $env:JAVA_HOME = "C:\Users\HP\herramientas\java21\jdk-21.0.13.1+2-jre"
  - Las pruebas están en tests/rules/*.test.mjs (node --test).
*/
const { spawnSync } = require("child_process");
const path = require("path");

const env = { ...process.env };
if (env.JAVA_HOME) {
  env.PATH = `${path.join(env.JAVA_HOME, "bin")}${path.delimiter}${env.PATH || env.Path || ""}`;
  env.Path = env.PATH; // Windows
}

const PROJECT = "demo-pridethink";
const TEST_COMMAND = "node --test --test-concurrency=1 tests/rules/*.test.mjs";
const isWindows = process.platform === "win32";
const root = path.join(__dirname, "..");
const firebaseBin = path.join(root, "node_modules", ".bin", isWindows ? "firebase.cmd" : "firebase");

const result = spawnSync(
  firebaseBin,
  [
    "emulators:exec",
    "--project",
    PROJECT,
    "--only",
    "firestore,storage",
    // En Windows (con shell) los argumentos se juntan con espacios: entre
    // comillas para que llegue como uno solo.
    isWindows ? `"${TEST_COMMAND}"` : TEST_COMMAND,
  ],
  { cwd: root, env, stdio: "inherit", shell: isWindows }
);
process.exit(result.status === null ? 1 : result.status);
