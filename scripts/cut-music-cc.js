// scripts/cut-music-cc.js
//
// Prepara las canciones CC BY del catálogo de música (punto 119) para
// subirlas: Storage music/{id}/alta.mp3, media.mp3, baja.mp3 y la ficha de
// musicTracks/{id} en Firestore (ver src/musicLibrary.js).
//
// Entrada: la carpeta de descargas (por defecto
// C:\Users\1\Documents\Musica-Pridethink, o la variable MUSIC_CC_ROOT), con
//   _resultado.json             lo que se descargó y verificó (estilo,
//                               título, licencia vista en la página)
//   _incompetech-pieces.json    la lista oficial de Incompetech de ese día
//   {estilo}\{canción}\*.mp3    el original
// Solo procesa las que tienen ok: true (licencia CC BY 4.0 verificada).
//
// Salida, en {carpeta}\_para-subir\:
//   music\{id}\alta.mp3, media.mp3, baja.mp3
//   fichas-firestore.json       las fichas, por id
//   fichas-firestore.txt        lo mismo, campo por campo, para cargarlo a
//                               mano en la consola
//
// Cada canción:
//   - Hasta 3:00 se usa entera. Si dura más, se corta el tramo de 3:00 con
//     más energía (RMS por segundo, sin los primeros y últimos 3 s), con
//     fundido de 1,5 s al inicio y al final.
//   - Volumen parejo entre canciones: loudnorm de dos pasadas, lineal, a
//     -18 LUFS con pico real de -1,5 dB (igual que las de Musopen).
//   - "alta" es ese volumen; "media", 6 dB menos; "baja", 12 dB menos (un
//     archivo por nivel porque en iPhone el volumen no se cambia por código).
//   - MP3 96 kbps, 44,1 kHz, estéreo, sin metadatos del original.
//
// Requisitos: ffmpeg y ffprobe en el PATH (no son dependencias de la app).
// Uso: node scripts/cut-music-cc.js
//
// Para otra tanda de descargas (por ejemplo la del 2026-12-16), con
// variables de entorno, sin pisar la salida de la primera:
//   MUSIC_CC_BATCH=2026-12-16 -> lee _resultado-2026-12-16.json y
//   _incompetech-pieces-2026-12-16.json, escribe en _para-subir-2026-12-16\
//   y pone downloaded: "2026-12-16" en las fichas.
// Sin la variable hace lo de la primera tanda (2026-12-14).

const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = process.env.MUSIC_CC_ROOT || "C:\\Users\\1\\Documents\\Musica-Pridethink";
const BATCH = process.env.MUSIC_CC_BATCH || "";
const SUFFIX = BATCH ? `-${BATCH}` : "";
const DOWNLOADED = BATCH || "2026-12-14";
const OUT = path.join(ROOT, `_para-subir${SUFFIX}`);
const MAX_SEC = 180;
const FADE_SEC = 1.5;
const EDGE_SEC = 3;
const LOUDNORM = "I=-18:TP=-1.5:LRA=11";
const LEVELS = [
  ["alta", 0],
  ["media", -6],
  ["baja", -12],
];

// Carpeta de descargas -> estilo de MUSIC_STYLES (src/musicLibrary.js).
const STYLES = {
  pop: "pop",
  "dance-electronica": "dance",
  "chill-lofi": "chill",
  acustica: "acustica",
  romantica: "romantica",
  "hiphop-beats": "hiphop",
  epica: "epica",
  divertida: "divertida",
  rock: "rock", // estilo nuevo (2026-12-16): falta sumarlo a MUSIC_STYLES
};

const safe = (s) => s.replace(/[<>:"/\\|?*!]/g, "").trim();
const toId = (title) =>
  title
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

function ffmpeg(args) {
  const res = spawnSync("ffmpeg", ["-hide_banner", "-nostdin", ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) throw new Error(`ffmpeg falló: ${res.stderr || res.error}`);
  return `${res.stdout}\n${res.stderr}`;
}

function duration(file) {
  const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], {
    encoding: "utf8",
  });
  return parseFloat(out);
}

function rmsPerSecond(file) {
  const out = ffmpeg([
    "-i", file,
    "-af", "aresample=8000,asetnsamples=n=8000:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-",
    "-f", "null", "-",
  ]);
  return [...out.matchAll(/RMS_level=(-?[\d.]+|-inf)/g)].map((m) => (m[1] === "-inf" ? -120 : parseFloat(m[1])));
}

function bestStart(file, total) {
  const energy = rmsPerSecond(file).map((db) => Math.pow(10, db / 10));
  const last = Math.floor(total - MAX_SEC - EDGE_SEC);
  if (last <= EDGE_SEC) return Math.max(0, Math.floor((total - MAX_SEC) / 2));
  let best = EDGE_SEC;
  let bestSum = -1;
  for (let s = EDGE_SEC; s <= last; s++) {
    let sum = 0;
    for (let i = s; i < s + MAX_SEC && i < energy.length; i++) sum += energy[i];
    if (sum > bestSum) {
      bestSum = sum;
      best = s;
    }
  }
  return best;
}

function prepare(src, dir, start, length, fades) {
  const input = ["-ss", String(start), "-t", String(length), "-i", src];
  const measured = ffmpeg([...input, "-af", `loudnorm=${LOUDNORM}:print_format=json`, "-f", "null", "-"]);
  const json = JSON.parse(measured.slice(measured.lastIndexOf("{"), measured.lastIndexOf("}") + 1));
  const loudnorm =
    `loudnorm=${LOUDNORM}:linear=true` +
    `:measured_I=${json.input_i}:measured_TP=${json.input_tp}` +
    `:measured_LRA=${json.input_lra}:measured_thresh=${json.input_thresh}:offset=${json.target_offset}`;
  const fadeFilter = fades
    ? `,afade=t=in:st=0:d=${FADE_SEC},afade=t=out:st=${length - FADE_SEC}:d=${FADE_SEC}`
    : "";
  fs.mkdirSync(dir, { recursive: true });
  for (const [level, db] of LEVELS) {
    ffmpeg([
      "-y", ...input,
      "-vn",
      "-af", `${loudnorm}${fadeFilter},volume=${db}dB`,
      "-ar", "44100", "-ac", "2",
      "-c:a", "libmp3lame", "-b:a", "96k",
      "-map_metadata", "-1", "-id3v2_version", "0", "-write_xing", "1",
      path.join(dir, `${level}.mp3`),
    ]);
  }
}

function main() {
  const results = JSON.parse(fs.readFileSync(path.join(ROOT, `_resultado${SUFFIX}.json`), "utf8"));
  const pieces = JSON.parse(fs.readFileSync(path.join(ROOT, `_incompetech-pieces${SUFFIX}.json`), "utf8"));
  const fichas = {};
  const seen = new Set();

  for (const r of results) {
    if (!r.ok) {
      console.log(`SALTEADA (sin licencia verificada): ${r.title}`);
      continue;
    }
    const style = STYLES[r.style];
    if (!style) throw new Error(`Estilo desconocido: ${r.style}`);
    const piece = pieces.find((p) => p.title === r.title);
    if (!piece) throw new Error(`No está en la lista de Incompetech: ${r.title}`);
    const id = toId(r.title);
    if (seen.has(id)) throw new Error(`Id repetido: ${id}`);
    seen.add(id);

    const srcDir = path.join(ROOT, r.style, safe(r.title));
    const mp3 = fs.readdirSync(srcDir).find((f) => f.toLowerCase().endsWith(".mp3"));
    if (!mp3) throw new Error(`No está el MP3 de ${r.title}`);
    const src = path.join(srcDir, mp3);
    const total = duration(src);
    const cut = total > MAX_SEC + 5;
    const start = cut ? bestStart(src, total) : 0;
    const length = cut ? MAX_SEC : total;
    const outDir = path.join(OUT, "music", id);
    prepare(src, outDir, start, length, cut);
    const finalSec = Math.floor(duration(path.join(outDir, "alta.mp3")));

    fichas[id] = {
      title: piece.title,
      author: "Kevin MacLeod",
      style,
      duration: finalSec,
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      sourceUrl: "https://incompetech.com/music/royalty-free/music.html",
      sourceName: "Incompetech",
      downloaded: DOWNLOADED,
      changes: cut
        ? `Tramo de ${fmt(MAX_SEC)} (de ${fmt(total)}, desde ${fmt(start)}), volumen igualado y fundido al inicio y al final.`
        : "Canción completa, volumen igualado.",
      creditExtra: "incompetech.com",
      active: true,
    };
    const kb = LEVELS.map(([level]) => fs.statSync(path.join(outDir, `${level}.mp3`)).size)
      .reduce((a, b) => a + b, 0) / 1024;
    console.log(`${id}: ${cut ? `corte desde ${fmt(start)}` : "entera"} -> ${fmt(finalSec)} · ${(kb / 1024).toFixed(1)} MB (3 archivos)`);
  }

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "fichas-firestore.json"), `${JSON.stringify(fichas, null, 2)}\n`);
  const lines = [];
  for (const [id, f] of Object.entries(fichas)) {
    lines.push(`=== Documento: ${id}`);
    for (const [key, value] of Object.entries(f)) {
      const type = typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string";
      lines.push(`  ${key} (${type}): ${value}`);
    }
    lines.push("");
  }
  fs.writeFileSync(path.join(OUT, "fichas-firestore.txt"), lines.join("\r\n"));
  console.log(`Listas: ${Object.keys(fichas).length} canciones en ${OUT}`);
}

main();
