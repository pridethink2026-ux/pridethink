import { useEffect, useState } from "react";
import { collection, getDocsFromCache, getDocsFromServer } from "firebase/firestore";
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

  Copia en el teléfono (punto 140): getDocs le pregunta SIEMPRE al
  servidor (la caché de Firestore solo se usa sin red), y en el iPhone esa
  respuesta tardaba mucho mientras se comprimía un video (Safari comprime
  en el mismo hilo que la pantalla, y Firestore guarda la respuesta en su
  base local, lenta en Safari, antes de entregarla). Por eso las fichas
  del catálogo (solo texto: nombre, autor, estilo, duración, licencia y
  enlaces; nunca el audio) se guardan en localStorage (CATALOG_CACHE_KEY).
  Con copia, la biblioteca sale al instante desde ella, y el catálogo se
  vuelve a pedir en segundo plano UNA vez por sesión: si cambió, se guarda
  y se avisa a las pantallas abiertas (useMusicLibrary). Sin copia (la
  primera vez), se espera al servidor como antes.
  Punto 141: la copia se guarda SOLO con una respuesta del servidor
  (getDocsFromServer). Con getDocs, Firestore a veces contestaba desde su
  propia caché, que puede tener solo parte de las fichas, y la copia
  quedaba incompleta (10 por estilo). La copia vieja (v1) se borra sola.
  preloadMusicLibrary(): la pide antes de que haga falta (al tocar "+").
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
// La biblioteca ya armada (para mostrarla sin esperar) y quién quiere
// enterarse si cambia con la actualización en segundo plano.
let currentLibrary = null;
const libraryListeners = new Set();
let refreshedThisSession = false;

// v2 (punto 141): solo con respuestas del servidor. La v1 pudo guardarse
// desde la caché de Firestore, incompleta: se ignora y se borra.
const CATALOG_CACHE_KEY = "pt.musicCatalog.v2";
const OLD_CATALOG_CACHE_KEYS = ["pt.musicCatalog.v1"];
// Los campos de la ficha que se guardan (los que lee normalizeCatalog).
const CACHED_FIELDS = [
  "title",
  "author",
  "style",
  "duration",
  "license",
  "licenseUrl",
  "sourceUrl",
  "sourceName",
  "downloaded",
  "changes",
  "creditExtra",
  "active",
  "fileVersion",
  "performer",
  "mood",
  "kind",
];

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
function normalizeCatalog({ id, data: d }) {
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

// Solo los campos de CACHED_FIELDS (todos texto, números o sí/no).
function pickFields(data) {
  const out = {};
  CACHED_FIELDS.forEach((key) => {
    if (data[key] !== undefined) out[key] = data[key];
  });
  return out;
}

// { entries: [{ id, data }], saveable, failed }.
// Punto 141: se le pregunta SOLO al servidor (getDocsFromServer). getDocs,
// sin red o si la red tarda, contesta con la caché de Firestore, que va
// borrando fichas viejas para hacer lugar (mensajes, posts…) y puede tener
// solo una parte: eso se guardaba como copia y quedaban 10 por estilo.
// - saveable: la respuesta es la del servidor, se puede guardar.
// - failed: no se pudo leer del servidor (se reintenta en el próximo
//   pedido); entries trae lo que haya en la caché de Firestore, solo para
//   mostrar, NUNCA se guarda.
// "Permiso denegado" (reglas sin publicar) no es falla: todavía no hay
// catálogo (no se guarda, para no quedar con la lista vacía).
async function loadCatalog() {
  const ref = collection(db, "musicTracks");
  const toEntries = (snap) => snap.docs.map((s) => ({ id: s.id, data: pickFields(s.data()) }));
  try {
    const snap = await getDocsFromServer(ref);
    return { entries: toEntries(snap), saveable: true, failed: false };
  } catch (err) {
    if (err && err.code === "permission-denied") return { entries: [], saveable: false, failed: false };
    console.warn("Música: el servidor no respondió; se usa lo que haya en el teléfono", err && (err.code || err.message));
  }
  try {
    const snap = await getDocsFromCache(ref);
    return { entries: toEntries(snap), saveable: false, failed: true };
  } catch {
    return { entries: [], saveable: false, failed: true };
  }
}

// La copia del catálogo guardada en el teléfono (punto 140), o null. Las
// copias de antes (OLD_CATALOG_CACHE_KEYS, que pudieron quedar
// incompletas, punto 141) se borran solas.
function readCachedCatalog() {
  try {
    OLD_CATALOG_CACHE_KEYS.forEach((key) => localStorage.removeItem(key));
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.entries) ? parsed.entries : null;
  } catch {
    return null;
  }
}

function saveCachedCatalog(entries) {
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), entries }));
  } catch {
    // sin localStorage (o lleno): la próxima vez se espera al servidor
  }
}

function buildLibrary(json, entries) {
  const musopen = json.tracks.map(normalizeMusopen);
  const taken = new Set(musopen.map((tr) => tr.id));
  // Un id del catálogo nunca puede pisar uno de Musopen.
  const extra = entries.map(normalizeCatalog).filter((tr) => tr && !taken.has(tr.id));
  // Las clásicas del catálogo van después de las 27 de Musopen (el
  // orden de la lista solo importa dentro de cada estilo).
  const extraClassical = extra.filter((tr) => tr.style === "clasica");
  const extraOther = extra.filter((tr) => tr.style !== "clasica");
  return {
    contact: json.contact,
    moods: json.moods,
    tracks: [...extraOther, ...musopen, ...extraClassical],
  };
}

const loadJson = () =>
  import(/* webpackChunkName: "music-library" */ "./musicLibrary.json").then((mod) => mod.default);

function publishLibrary(lib) {
  currentLibrary = lib;
  libraryListeners.forEach((fn) => fn(lib));
}

// Con la copia ya mostrada: el catálogo del servidor, una vez por sesión.
// Si cambió, se guarda y se avisa a quien esté mirando.
function refreshInBackground(json, cachedRaw) {
  if (refreshedThisSession) return;
  refreshedThisSession = true;
  loadCatalog().then((catalog) => {
    if (!catalog.saveable) {
      // Sin respuesta del servidor: la copia queda como está y se
      // reintenta en el próximo pedido.
      if (catalog.failed) {
        refreshedThisSession = false;
        libraryPromise = null; // el próximo pedido arma de la copia y reintenta
      }
      return;
    }
    if (JSON.stringify(catalog.entries) === cachedRaw) return;
    saveCachedCatalog(catalog.entries);
    const lib = buildLibrary(json, catalog.entries);
    libraryPromise = Promise.resolve(lib);
    publishLibrary(lib);
  });
}

export function loadMusicLibrary() {
  if (!libraryPromise) {
    const promise = loadJson()
      .then(async (json) => {
        const cached = readCachedCatalog();
        if (cached) {
          // Al instante desde la copia; el servidor, detrás.
          refreshInBackground(json, JSON.stringify(cached));
          return buildLibrary(json, cached);
        }
        // La primera vez: se espera al servidor, como antes.
        const catalog = await loadCatalog();
        if (catalog.saveable) {
          saveCachedCatalog(catalog.entries);
          refreshedThisSession = true;
        } else if (catalog.failed && libraryPromise === promise) {
          // Se muestra lo que haya, sin guardarlo; el próximo pedido
          // vuelve a preguntarle al servidor.
          libraryPromise = null;
        }
        return buildLibrary(json, catalog.entries);
      })
      .then(
        (lib) => {
          currentLibrary = lib;
          return lib;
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

// La pide antes de que haga falta (punto 140: al tocar "+"), sin avisar si
// falla (la pantalla que la necesite la vuelve a pedir).
export function preloadMusicLibrary() {
  loadMusicLibrary().catch(() => {});
}

// Solo baja la parte de la app con las 27 de Musopen (sin pedir nada al
// servidor): para calentarla al abrir la app (punto 140).
export function preloadMusicChunks() {
  loadJson().catch(() => {});
}

// Avisa cada vez que la biblioteca cambia con la actualización en segundo
// plano. Devuelve la función para dejar de escuchar.
export function subscribeMusicLibrary(fn) {
  libraryListeners.add(fn);
  return () => libraryListeners.delete(fn);
}

// { library, error, retry }: library es null mientras carga (si ya se
// cargó antes en esta sesión, sale de una). Con `enabled` en false no pide
// nada todavía.
export function useMusicLibrary(enabled = true) {
  const [library, setLibrary] = useState(() => currentLibrary);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const show = (lib) => {
      if (!cancelled) setLibrary(lib);
    };
    const unsubscribe = subscribeMusicLibrary(show);
    setError(false);
    loadMusicLibrary().then(show, (err) => {
      console.error("No se pudo cargar la biblioteca de música:", err);
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      unsubscribe();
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
