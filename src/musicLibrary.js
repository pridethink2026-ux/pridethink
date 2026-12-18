import { useEffect, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { app, db } from "./firebase";

/*
  musicLibrary
  ------------
  Biblioteca de música de los Momentos. Junta dos fuentes en una sola
  lista, con la misma forma para todas las pistas (ver normalize* abajo):

  1. Las 27 grabaciones de Musopen (punto 79), de dominio público (CC0),
     en musicLibrary.json (dentro de la app) y public/music/. La lee
     también scripts/cut-music.js, que genera esos MP3.
  2. El catálogo CC BY (punto 119): colección musicTracks/{id} de
     Firestore, con los MP3 en Storage (music/{id}/alta.mp3, media.mp3 y
     baja.mp3). Se agregan canciones sin publicar una versión nueva de la
     app. Solo los administradores (Rorby y Ernesto) las cargan, desde la
     consola: firestore.rules y storage.rules no dejan escribir a nadie
     desde la app. Mientras las reglas nuevas no estén publicadas, leer
     musicTracks da "permiso denegado" y la biblioteca queda solo con
     Musopen, como antes.

  Ficha de una canción del catálogo (musicTracks/{id}; el id, en
  minúsculas con guiones, no cambia nunca porque los momentos lo guardan):
    title, author          texto
    style                  una de MUSIC_STYLES. "clasica" y "naturaleza"
                           solo con CC0.
    duration               segundos (número), al menos 17
    license                "CC BY 4.0" o "CC BY 3.0" (nada de NC, ND ni SA:
                           una ficha con otra licencia se ignora), o
                           "CC0 1.0" solo en las clásicas (punto 126:
                           grabaciones de Musopen, dominio público) y en
                           naturaleza (punto 127: sonidos de Freesound)
    performer, mood        opcionales, solo en las clásicas CC0, como en
                           las de Musopen (mood: una de MUSIC_MOODS)
    kind                   solo en naturaleza: una de NATURE_KINDS (textos
                           music.kind.*). Los sonidos de naturaleza suenan
                           con loop (track.loop = true)
    licenseUrl, sourceUrl  enlaces https (texto de la licencia y página de
                           la canción)
    sourceName             "Incompetech", "Free Music Archive", "ccMixter"
    downloaded             fecha de descarga ("2026-12-15")
    changes                qué se le cambió ("Recortada, volumen igualado…")
    creditExtra            opcional ("incompetech.com", lo pide Kevin MacLeod)
    active                 true para ofrecerla; false la deja de ofrecer sin
                           borrarla (los momentos de las últimas 24 h la
                           siguen acreditando)
    fileVersion            opcional: 2, 3… si se volvió a cortar (los
                           archivos pasan a alta-v2.mp3, etc.)

  Todo se baja recién cuando hace falta (créditos, selector, un momento
  con música). La promesa se guarda para pedirla una sola vez; si falla
  algo que no sea "permiso denegado", el próximo pedido lo reintenta.
*/

// Estilos, en el orden en que se muestran. "clasica" son las de Musopen
// (y las clásicas CC0 del catálogo, punto 126).
export const MUSIC_STYLES = [
  "pop",
  "dance",
  "chill",
  "acustica",
  "romantica",
  "hiphop",
  "epica",
  "divertida",
  "rock",
  "clasica",
  "naturaleza",
];

// Ánimos de las clásicas (los mismos de musicLibrary.json, textos
// music.mood.*).
const MUSIC_MOODS = ["alegre", "tranquila", "romantica", "epica", "misteriosa", "ritmo"];

// Tipos de sonido de naturaleza (punto 127, textos music.kind.*).
const NATURE_KINDS = ["lluvia", "rio", "olas", "pajaros", "bosque", "viento", "grillos", "fogata"];

// Estilos que solo aceptan CC0 1.0 (los demás, solo CC BY).
const CC0_STYLES = ["clasica", "naturaleza"];

// Volúmenes del catálogo (un archivo por nivel: en iPhone el volumen no se
// puede cambiar por código). Hoy suena siempre "alta"; elegir el nivel
// llega con la música en los videos (fase 2), donde se mezcla con el
// sonido original.
export const MUSIC_LEVELS = ["alta", "media", "baja"];

// Mismo tramo que el visor (MOMENT_DURATION_MS de moments.js); se repite
// acá para no traer moments.js a los archivos que solo leen la ficha.
const SEGMENT_SEC = 17;
const TRACK_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const CC_BY = /^CC BY [34]\.0$/;
const CC0 = "CC0 1.0";

let libraryPromise = null;

const both = (text) => ({ es: text, en: text });

function cleanText(value, max) {
  return typeof value === "string" && value.trim() && value.length <= max ? value.trim() : null;
}

function cleanUrl(value) {
  const text = cleanText(value, 500);
  return text && /^https:\/\//.test(text) ? text : null;
}

function storageUrl(path) {
  const bucket = app.options.storageBucket;
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media`;
}

function normalizeMusopen(track) {
  return {
    id: track.id,
    origin: "musopen",
    style: "clasica",
    mood: track.mood,
    title: track.title,
    author: track.composer,
    performer: track.performer,
    kind: null,
    loop: false,
    duration: track.duration,
    file: track.file,
    files: null,
    license: track.license,
    licenseUrl: track.licenseUrl,
    sourceUrl: track.musopenUrl,
    sourceName: "Musopen",
    downloadUrl: track.downloadUrl,
    downloaded: track.downloaded,
    changes: null, // el texto traducido lo pone la pantalla (musicCredits.changesMusopen)
    creditExtra: null,
    active: true,
  };
}

// null si a la ficha le falta algo o la licencia no es la que corresponde:
// CC BY en los estilos de siempre; CC0 1.0 solo en "clasica" y "naturaleza".
function normalizeCatalog(snap) {
  const d = snap.data();
  const id = snap.id;
  const title = cleanText(d.title, 120);
  const author = cleanText(d.author, 120);
  const license = cleanText(d.license, 20);
  const licenseUrl = cleanUrl(d.licenseUrl);
  const sourceUrl = cleanUrl(d.sourceUrl);
  const duration = typeof d.duration === "number" ? Math.floor(d.duration) : 0;
  const classical = d.style === "clasica";
  const nature = d.style === "naturaleza";
  const licenseOk = CC0_STYLES.includes(d.style) ? license === CC0 : CC_BY.test(license || "");
  const ok =
    id.length <= 48 &&
    TRACK_ID.test(id) &&
    title &&
    author &&
    license &&
    licenseOk &&
    licenseUrl &&
    sourceUrl &&
    duration >= SEGMENT_SEC &&
    MUSIC_STYLES.includes(d.style) &&
    (!nature || NATURE_KINDS.includes(d.kind));
  if (!ok) {
    console.warn(
      `Música: la ficha "${id}" está incompleta o su licencia no corresponde (CC BY, o CC0 1.0 en clásica y naturaleza); no se usa.`
    );
    return null;
  }
  const suffix = Number.isInteger(d.fileVersion) && d.fileVersion > 1 ? `-v${d.fileVersion}` : "";
  const files = {};
  MUSIC_LEVELS.forEach((level) => {
    files[level] = storageUrl(`music/${id}/${level}${suffix}.mp3`);
  });
  return {
    id,
    origin: "catalog",
    style: d.style,
    mood: classical && MUSIC_MOODS.includes(d.mood) ? d.mood : null,
    title: both(title),
    author: both(author),
    performer: classical ? cleanText(d.performer, 120) : null,
    kind: nature ? d.kind : null,
    loop: nature,
    duration,
    file: files.alta,
    files,
    license,
    licenseUrl,
    sourceUrl,
    sourceName: cleanText(d.sourceName, 60) || "",
    downloadUrl: null,
    downloaded: cleanText(d.downloaded, 20) || "",
    changes: cleanText(d.changes, 300),
    creditExtra: cleanText(d.creditExtra, 80),
    active: d.active === true,
  };
}

// { tracks, failed }: failed = no se pudo leer por algo que se puede
// reintentar (sin red). "Permiso denegado" (reglas sin publicar) no es
// falla: simplemente todavía no hay catálogo.
async function loadCatalog() {
  try {
    const snap = await getDocs(collection(db, "musicTracks"));
    return { tracks: snap.docs.map(normalizeCatalog).filter(Boolean), failed: false };
  } catch (err) {
    if (err && err.code === "permission-denied") return { tracks: [], failed: false };
    console.error("Música: no se pudo leer el catálogo", err);
    return { tracks: [], failed: true };
  }
}

export function loadMusicLibrary() {
  if (!libraryPromise) {
    const promise = Promise.all([
      import(/* webpackChunkName: "music-library" */ "./musicLibrary.json"),
      loadCatalog(),
    ]).then(
      ([mod, catalog]) => {
        const json = mod.default;
        const musopen = json.tracks.map(normalizeMusopen);
        const taken = new Set(musopen.map((tr) => tr.id));
        // Un id del catálogo nunca puede pisar uno de Musopen.
        const extra = catalog.tracks.filter((tr) => !taken.has(tr.id));
        // Las clásicas del catálogo van después de las 27 de Musopen (el
        // orden de la lista solo importa dentro de cada estilo).
        const extraClassical = extra.filter((tr) => tr.style === "clasica");
        const extraOther = extra.filter((tr) => tr.style !== "clasica");
        if (catalog.failed && libraryPromise === promise) libraryPromise = null;
        return {
          contact: json.contact,
          moods: json.moods,
          tracks: [...extraOther, ...musopen, ...extraClassical],
        };
      },
      (err) => {
        libraryPromise = null;
        throw err;
      }
    );
    libraryPromise = promise;
  }
  return libraryPromise;
}

// { library, error, retry }: library es null mientras carga. Con
// `enabled` en false no pide nada todavía.
export function useMusicLibrary(enabled = true) {
  const [library, setLibrary] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setError(false);
    loadMusicLibrary().then(
      (lib) => {
        if (!cancelled) setLibrary(lib);
      },
      (err) => {
        console.error("No se pudo cargar la biblioteca de música:", err);
        if (!cancelled) setError(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [attempt, enabled]);

  return { library, error, retry: () => setAttempt((n) => n + 1) };
}

// Texto en el idioma activo de un campo { es, en } de la ficha.
export const localized = (field, language) => field?.[language] || field?.es || "";

// Las pistas de un estilo, en orden (las que se ofrecen hoy).
export const tracksOfStyle = (library, style) =>
  library.tracks.filter((tr) => tr.active && tr.style === style);

// Último segundo en que puede empezar el tramo de 17 s (43 en las de
// Musopen, que duran 60). Mismo cálculo que firestore.rules
// (musicaDeMomentoValida). En un momento con video (punto 133) el tramo
// dura lo que el video: segmentSec, en segundos enteros (musicaDeVideoValida).
export const maxStartSec = (track, segmentSec = SEGMENT_SEC) =>
  Math.max(0, Math.floor(track.duration) - segmentSec);

// El archivo de la pista con el volumen elegido (punto 133: "alta", "media"
// o "baja"). Las de Musopen tienen uno solo.
export const trackFileFor = (track, level) => (level && track.files && track.files[level]) || track.file;

// La línea "Cambios:" en el idioma activo. Las fichas del catálogo traen
// `changes` en español, escrito por scripts/cut-music-cc.js con una de dos
// frases; esas se reconocen y se traducen. Otro texto (una ficha cargada a
// mano) se muestra tal cual. Musopen: musicCredits.changesMusopen.
const CHANGES_EXCERPT =
  /^Tramo de (\d+:\d\d) \(de (\d+:\d\d), desde (\d+:\d\d)\), volumen igualado y fundido al inicio y al final\.?$/;
const CHANGES_FULL = /^Canción completa, volumen igualado\.?$/;
// Sonidos de naturaleza (scripts/cut-music-cc0.js, punto 127).
const CHANGES_SOUND_FULL = /^Sonido completo, volumen igualado\.?$/;
const CHANGES_SOUND_TRIMMED =
  /^Sonido completo sin el silencio del final \(de (\d+:\d\d) a (\d+:\d\d)\), volumen igualado\.?$/;
const CHANGES_SOUND_REPEATED =
  /^Sonido completo repetido (\d+) veces \(de (\d+:\d\d) a (\d+:\d\d)\), volumen igualado\.?$/;

export function musicChanges(track, t) {
  if (!track.changes) return t("musicCredits.changesMusopen");
  const excerpt = track.changes.match(CHANGES_EXCERPT);
  if (excerpt) return t("music.changesExcerpt", { length: excerpt[1], total: excerpt[2], from: excerpt[3] });
  if (CHANGES_FULL.test(track.changes)) return t("music.changesFull");
  if (CHANGES_SOUND_FULL.test(track.changes)) return t("music.changesSoundFull");
  const trimmed = track.changes.match(CHANGES_SOUND_TRIMMED);
  if (trimmed) return t("music.changesSoundTrimmed", { total: trimmed[1], length: trimmed[2] });
  const repeated = track.changes.match(CHANGES_SOUND_REPEATED);
  if (repeated) return t("music.changesSoundRepeated", { times: repeated[1], total: repeated[2], length: repeated[3] });
  return track.changes;
}

// "Música: "Canción" – Autor (CC BY 4.0) · fragmento editado" ("Sonido:"
// en los de naturaleza). Lo arma siempre la app desde la ficha: el momento
// guarda solo el id, así que nadie lo puede quitar ni cambiar. Todas las
// pistas son un tramo recortado y con el volumen igualado, por eso siempre
// dice "editado" (CC BY pide indicar si hubo cambios).
export const musicCredit = (track, language, t) =>
  t(track.style === "naturaleza" ? "music.creditSound" : "music.credit", {
    title: localized(track.title, language),
    author: localized(track.author, language),
    license: track.license,
  });
