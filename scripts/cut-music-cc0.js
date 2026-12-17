// scripts/cut-music-cc0.js
//
// Prepara en tres volúmenes lo CC0 de la tanda del 2026-12-16 (ver
// cut-music-cc.js para las canciones CC BY):
//   - 3 clásicas de Musopen (archive.org MusopenKickstarterRecordings, CC0),
//     tratadas como las canciones: hasta 3:00 enteras; si duran más, el
//     tramo de 3:00 con más energía, con fundido de 1,5 s.
//   - 20 sonidos de naturaleza de Freesound (CC0), para sonar en bucle:
//     ENTEROS y SIN FUNDIDOS (un fundido o un recorte rompería el empalme).
//     Solo se quita el silencio del final donde la ficha lo dice (trimEnd).
//
// Igual que cut-music-cc.js: loudnorm de dos pasadas, lineal, a -18 LUFS con
// pico real de -1,5 dB; "alta", "media" (-6 dB) y "baja" (-12 dB); MP3
// 96 kbps, 44,1 kHz, estéreo, sin metadatos.
//
// El catálogo (musicLibrary.js) acepta CC0 1.0 en "clasica" (punto 126) y
// "naturaleza" (punto 127). Todo sonido de naturaleza tiene que durar al
// menos 17 s (un Momento): los más cortos van con `repeat`.
//
// Entrada: C:\Users\1\Documents\Musica-Pridethink (o MUSIC_CC_ROOT), carpetas
// clasica\ y naturaleza\ con sus ficha.txt.
// Salida: _para-subir-2026-12-16\clasica\{id}\ y \naturaleza\{id}\
// (alta.mp3, media.mp3, baja.mp3), más fichas-cc0.json y fichas-cc0.txt.
// Uso: node scripts/cut-music-cc0.js [clasica|naturaleza]
//   (con un grupo, corta solo ese y conserva las otras fichas)

const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = process.env.MUSIC_CC_ROOT || "C:\\Users\\1\\Documents\\Musica-Pridethink";
const OUT = path.join(ROOT, "_para-subir-2026-12-16");
const DOWNLOADED = "2026-12-16";
const MAX_SEC = 180;
const FADE_SEC = 1.5;
const EDGE_SEC = 3;
const LOUDNORM = "I=-18:TP=-1.5:LRA=11";
const LEVELS = [
  ["alta", 0],
  ["media", -6],
  ["baja", -12],
];
const CC0_URL = "https://creativecommons.org/publicdomain/zero/1.0/";
const MUSOPEN_URL = "https://archive.org/details/MusopenKickstarterRecordings";

const CLASSICAL = [
  { id: "beethoven-coriolano", dir: "Beethoven - Coriolan Overture", title: "Coriolan Overture, Op. 62", author: "Ludwig van Beethoven", performer: "Czech National Symphony Orchestra", mood: "epica" },
  { id: "bach-goldberg-aria", dir: "Bach - Goldberg Variations - Aria", title: "Goldberg Variations, BWV 988: Aria", author: "Johann Sebastian Bach", performer: "Shelley Katz", mood: "tranquila" },
  { id: "dvorak-americano-finale", dir: "Dvorak - American Quartet - IV Finale", title: "String Quartet No. 12 \"American\": IV. Finale", author: "Antonín Dvořák", performer: "Musopen String Quartet", mood: "alegre" },
];

// Los 20 aprobados por Rorby el 2026-12-16 (LISTA-2026-12-16.md).
const NATURE = [
  { id: "lluvia-slowly-raining", dir: "Lluvia - Slowly Raining Loop", kind: "lluvia" },
  { id: "lluvia-rain-from-indoors", dir: "Lluvia - Rain from Indoors", kind: "lluvia" },
  // Dura 16 s y la app pide al menos 17 (un Momento): va repetido 2 veces.
  { id: "lluvia-rain-indoor-cabin", dir: "Lluvia - Rain Indoor Cabin", kind: "lluvia", repeat: 2 },
  { id: "rio-creek-06", dir: "Rio - Creek 06", kind: "rio" },
  { id: "rio-stream-calm", dir: "Rio - Stream Calm", kind: "rio" },
  { id: "olas-calm-ocean-waves", dir: "Olas - Calm ocean waves", kind: "olas" },
  { id: "olas-gentle-ocean-waves", dir: "Olas - Gentle Ocean Waves Loop", kind: "olas" },
  { id: "olas-waves-on-the-shore", dir: "Olas - Waves On The Shore", kind: "olas" },
  { id: "pajaros-garden-birds-spring", dir: "Pajaros - Garden Birds Spring Loop", kind: "pajaros" },
  { id: "pajaros-perfect-songbirds", dir: "Pajaros - Perfect SongBirds", kind: "pajaros" },
  { id: "pajaros-forest-birds", dir: "Pajaros - Forest birds seamless loop", kind: "pajaros" },
  { id: "bosque-afternoon-woods", dir: "Bosque - Afternoon Woods in October", kind: "bosque" },
  { id: "bosque-little-bird-warbling", dir: "Bosque - Little Bird Warbling in Forest", kind: "bosque" },
  { id: "bosque-autumn-leaves", dir: "Bosque - Autumn leaves", kind: "bosque" },
  { id: "viento-gentle-wind-desert", dir: "Viento - Gentle Wind Desert Plain", kind: "viento" },
  { id: "viento-wind-forest-08", dir: "Viento - Wind Forest 08", kind: "viento" },
  { id: "grillos-night-cricket-calm", dir: "Grillos - Night Cricket Calm", kind: "grillos" },
  { id: "grillos-amazon-jungle-night", dir: "Grillos - Amazon jungle night", kind: "grillos", trimEnd: true },
  { id: "fogata-crackling-flames", dir: "Fogata - Crackling Flames", kind: "fogata" },
  { id: "fogata-campfire-01", dir: "Fogata - Campfire 01", kind: "fogata" },
];

const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

function ffmpeg(args) {
  const res = spawnSync("ffmpeg", ["-hide_banner", "-nostdin", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`ffmpeg falló: ${res.stderr || res.error}`);
  return `${res.stdout}\n${res.stderr}`;
}

function duration(file) {
  return parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }));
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

// Dónde empieza el silencio final (por debajo de -65 dB, al menos 0,3 s), o null.
function trailingSilence(file, total) {
  const out = ffmpeg(["-i", file, "-af", "silencedetect=noise=-65dB:d=0.3", "-f", "null", "-"]);
  const starts = [...out.matchAll(/silence_start: ([\d.]+)/g)].map((m) => parseFloat(m[1]));
  const ends = [...out.matchAll(/silence_end: ([\d.]+)/g)].map((m) => parseFloat(m[1]));
  const lastStart = starts[starts.length - 1];
  const lastEnd = ends[ends.length - 1];
  if (lastStart === undefined) return null;
  // El silencio llega hasta el final (o casi) del archivo.
  if (lastEnd === undefined || lastEnd >= total - 0.6 || lastEnd < lastStart) return lastStart;
  return null;
}

// `repeat` > 1: el original se toca varias veces seguidas (solo para bucles
// cortos; como es un bucle, el empalme no se nota).
function prepare(src, dir, start, length, fades, repeat = 1) {
  const loops = repeat > 1 ? ["-stream_loop", String(repeat - 1)] : [];
  const input = [...loops, "-ss", String(start), "-t", String(length), "-i", src];
  const measured = ffmpeg([...input, "-af", `loudnorm=${LOUDNORM}:print_format=json`, "-f", "null", "-"]);
  const json = JSON.parse(measured.slice(measured.lastIndexOf("{"), measured.lastIndexOf("}") + 1));
  const loudnorm =
    `loudnorm=${LOUDNORM}:linear=true` +
    `:measured_I=${json.input_i}:measured_TP=${json.input_tp}` +
    `:measured_LRA=${json.input_lra}:measured_thresh=${json.input_thresh}:offset=${json.target_offset}`;
  const fadeFilter = fades ? `,afade=t=in:st=0:d=${FADE_SEC},afade=t=out:st=${length - FADE_SEC}:d=${FADE_SEC}` : "";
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
  return json;
}

const audioIn = (dir) => {
  const f = fs.readdirSync(dir).find((n) => /\.(mp3|wav|flac)$/i.test(n));
  if (!f) throw new Error(`No hay audio en ${dir}`);
  return path.join(dir, f);
};
const fichaField = (dir, label) => {
  // ficha.txt empieza con BOM: sin quitarlo, "^Sonido" no coincide en la
  // primera línea (así salieron los títulos "Rio - Stream Calm" la primera vez).
  const txt = fs.readFileSync(path.join(dir, "ficha.txt"), "utf8").replace(/^﻿/, "");
  const m = new RegExp(`^${label}: (.*)$`, "m").exec(txt);
  return m ? m[1].trim() : null;
};
const sizeMb = (dir) => LEVELS.map(([l]) => fs.statSync(path.join(dir, `${l}.mp3`)).size).reduce((a, b) => a + b, 0) / 1048576;

function main() {
  // Sin argumento: todo. "clasica" o "naturaleza": solo ese grupo, y las
  // fichas del otro grupo se conservan de fichas-cc0.json.
  const only = process.argv[2] || null;
  if (only && only !== "clasica" && only !== "naturaleza") throw new Error(`Grupo desconocido: ${only}`);
  const fichasFile = path.join(OUT, "fichas-cc0.json");
  const previous = only && fs.existsSync(fichasFile) ? JSON.parse(fs.readFileSync(fichasFile, "utf8")) : {};
  const fichas = {};
  Object.entries(previous).forEach(([id, f]) => {
    if (f.style !== only) fichas[id] = f;
  });

  for (const c of only === "naturaleza" ? [] : CLASSICAL) {
    const src = audioIn(path.join(ROOT, "clasica", c.dir));
    const total = duration(src);
    const cut = total > MAX_SEC + 5;
    const start = cut ? bestStart(src, total) : 0;
    const length = cut ? MAX_SEC : total;
    const outDir = path.join(OUT, "clasica", c.id);
    prepare(src, outDir, start, length, cut);
    const finalSec = Math.floor(duration(path.join(outDir, "alta.mp3")));
    fichas[c.id] = {
      title: c.title,
      author: c.author,
      performer: c.performer,
      style: "clasica",
      mood: c.mood,
      duration: finalSec,
      license: "CC0 1.0",
      licenseUrl: CC0_URL,
      sourceUrl: MUSOPEN_URL,
      sourceName: "Musopen (archive.org)",
      downloaded: DOWNLOADED,
      changes: cut
        ? `Tramo de ${fmt(MAX_SEC)} (de ${fmt(total)}, desde ${fmt(start)}), volumen igualado y fundido al inicio y al final.`
        : "Canción completa, volumen igualado.",
      active: true,
    };
    console.log(`${c.id}: ${cut ? `corte desde ${fmt(start)}` : "entera"} -> ${fmt(finalSec)} · ${sizeMb(outDir).toFixed(1)} MB (3 archivos)`);
  }

  for (const n of only === "clasica" ? [] : NATURE) {
    const srcDir = path.join(ROOT, "naturaleza", n.dir);
    const src = audioIn(srcDir);
    const total = duration(src);
    const silence = n.trimEnd ? trailingSilence(src, total) : null;
    if (n.trimEnd && silence === null) throw new Error(`No encontré el silencio final de ${n.dir}`);
    const repeat = n.repeat || 1;
    const length = (silence !== null ? silence : total) * repeat;
    const outDir = path.join(OUT, "naturaleza", n.id);
    prepare(src, outDir, 0, length, false, repeat);
    const finalSec = Math.floor(duration(path.join(outDir, "alta.mp3")));
    if (finalSec < 17) throw new Error(`${n.id} dura menos de 17 s: la app y las reglas no lo aceptan (usar repeat)`);
    const user = fichaField(srcDir, "Autor \\(usuario de Freesound\\)");
    const page = fichaField(srcDir, "Página");
    const sound = fichaField(srcDir, "Sonido");
    if (!sound || !user || !page) throw new Error(`Faltan datos en la ficha de ${n.dir}`);
    // El título de Freesound sin la extensión y con espacios en vez de "_".
    const title = sound.replace(/\.(wav|flac|mp3|aiff?|ogg)$/i, "").replace(/_+/g, " ").trim();
    fichas[n.id] = {
      title,
      author: user,
      style: "naturaleza",
      kind: n.kind,
      loop: true,
      duration: finalSec,
      license: "CC0 1.0",
      licenseUrl: CC0_URL,
      sourceUrl: page,
      sourceName: "Freesound",
      downloaded: DOWNLOADED,
      // Estas frases las reconoce y traduce musicChanges() (src/musicLibrary.js):
      // si se cambian acá, cambiarlas también allá.
      changes:
        repeat > 1
          ? `Sonido completo repetido ${repeat} veces (de ${fmt(total)} a ${fmt(length)}), volumen igualado.`
          : silence !== null
            ? `Sonido completo sin el silencio del final (de ${fmt(total)} a ${fmt(length)}), volumen igualado.`
            : "Sonido completo, volumen igualado.",
      active: true,
    };
    const how = repeat > 1 ? `repetido ${repeat} veces` : silence !== null ? `sin el silencio final (desde ${silence.toFixed(2)} s)` : "entero";
    console.log(`${n.id}: ${how} -> ${fmt(finalSec)} · "${title}" · ${sizeMb(outDir).toFixed(1)} MB (3 archivos)`);
  }

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "fichas-cc0.json"), `${JSON.stringify(fichas, null, 2)}\n`);
  const lines = [];
  for (const [id, f] of Object.entries(fichas)) {
    lines.push(`=== Documento: ${id}`);
    for (const [key, value] of Object.entries(f)) {
      const type = typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string";
      lines.push(`  ${key} (${type}): ${value}`);
    }
    lines.push("");
  }
  fs.writeFileSync(path.join(OUT, "fichas-cc0.txt"), lines.join("\r\n"));
  console.log(`Listas: ${Object.keys(fichas).length} pistas CC0 en ${OUT}`);
}

main();
