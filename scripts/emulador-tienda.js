#!/usr/bin/env node
/*
  scripts/emulador-tienda.js — prender los emuladores con datos inventados
  para probar la Tienda en la app, SIN tocar el Firebase real (punto 151,
  1G).

  Uso (dos ventanas de cmd):
    1) set JAVA_HOME=C:\Users\HP\herramientas\java21\jdk-21.0.13.1+2-jre
       npm run emulador:tienda
       (prende sesión, Firestore y Storage locales con el proyecto de
       mentira demo-pridethink y los llena con scripts/seed-tienda.mjs;
       se apaga con Ctrl+C y se borra todo)
    2) set REACT_APP_SHOPS_1A=1
       set REACT_APP_EMULATOR=1
       npm start
       (la app en http://localhost:3000 usa los emuladores: crear una
       cuenta nueva ahí, de mentira)
  Panel de los emuladores (para ver los datos): http://127.0.0.1:4000
*/
const { spawn, spawnSync } = require("child_process");
const path = require("path");

const env = { ...process.env };
if (env.JAVA_HOME) {
  env.PATH = `${path.join(env.JAVA_HOME, "bin")}${path.delimiter}${env.PATH || env.Path || ""}`;
  env.Path = env.PATH; // Windows
}

const PROJECT = "demo-pridethink";
const isWindows = process.platform === "win32";
const root = path.join(__dirname, "..");
const firebaseBin = path.join(root, "node_modules", ".bin", isWindows ? "firebase.cmd" : "firebase");

const emulators = spawn(firebaseBin, ["emulators:start", "--project", PROJECT, "--only", "auth,firestore,storage"], {
  cwd: root,
  env,
  stdio: "inherit",
  shell: isWindows,
});
emulators.on("exit", (code) => process.exit(code === null ? 0 : code));

async function waitForFirestore() {
  for (let i = 0; i < 120; i += 1) {
    try {
      await fetch("http://127.0.0.1:8080/");
      return true;
    } catch (ignored) {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  return false;
}

waitForFirestore().then((up) => {
  if (!up) {
    console.error("El emulador de Firestore no arrancó.");
    return;
  }
  const seed = spawnSync(process.execPath, [path.join(root, "scripts", "seed-tienda.mjs")], { cwd: root, env, stdio: "inherit" });
  if (seed.status === 0) {
    console.log("\nEmuladores listos con datos inventados. En otra ventana de cmd:");
    console.log("  set REACT_APP_SHOPS_1A=1");
    console.log("  set REACT_APP_EMULATOR=1");
    console.log("  npm start");
    console.log("Ctrl+C aquí para apagarlos (se borra todo).\n");
  }
});
