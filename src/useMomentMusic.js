import { useCallback, useEffect, useRef, useState } from "react";
import { DEBUG } from "./debug";
import { MOMENT_DURATION_MS } from "./moments";
import { ensureTrackAudio, peekTrackAudio } from "./momentMedia";
import { loadMusicLibrary } from "./musicLibrary";

/*
  useMomentMusic
  --------------
  Música de fondo en el visor de Momentos (punto 79; reescrito en el punto
  121, "Momentos al instante"). El momento guarda solo music: { trackId,
  startSec }; la foto no tiene sonido, así que acá se reproduce la pista
  durante los 17 s del momento (MOMENT_DURATION_MS).

  - La canción entera sale DEL TELÉFONO (momentMedia.js: se precarga antes
    de abrir el momento y queda guardada en IndexedDB). Así no depende de
    que Safari prepare el audio: en iPhone Safari no precarga audio
    (ignora preload) y al llegar tarde la música arrancaba corrida.
  - LA MÚSICA MANDA EL RELOJ (`clock`, lo usa el temporizador de
    MomentViewer):
      "wait"  la música todavía no suena: la foto ya se ve, pero la barra
              espera quieta (sin brillo ni aviso).
      "audio" suena: arrancó en startSec y el tiempo del momento es
              currentTime − startSec (clockMs()). Nunca corrida.
      "free"  sin música (el momento no tiene, la pista ya no existe, no
              se pudo bajar en SOURCE_TIMEOUT_MS, o el navegador pide un
              toque): la barra corre sola, como antes.
  - Un solo <audio> para toda la app (sharedAudio). unlockMomentAudio(),
    llamada dentro del toque que abre el visor, le da permiso de sonar en
    iPhone (Safari lo guarda por elemento); después suena solo al pasar de
    momento, sin tocar nada. Si aun así no deja (needsTap), "Toca para
    escuchar" (tapToPlay, dentro del toque) vuelve a empezar el momento
    desde 0 con la música desde el inicio de su tramo.
  - `running`: foto cargada, sin pausa, sin diálogos ni campo de responder.
    Con false se pausa; al volver sigue desde donde estaba (la barra la
    sigue, no hace falta saltar).
  - Fundido de FADE_SEC al empezar y al terminar el tramo, con `volume`
    (iOS lo ignora: en iPhone arranca y corta en seco).
  - `muted` silencia sin cortar (sigue marcando el tiempo).

  Devuelve { track, clock, clockMs, needsTap, tapToPlay, debug }: track es
  la ficha de la pista del momento actual (null si no tiene música o la
  pista ya no existe). `debug` lo lee solo MomentDebugPanel.jsx (?debug=1).
*/

const MOMENT_SEC = MOMENT_DURATION_MS / 1000;
const FADE_SEC = 0.4;
const DRIFT_SEC = 1; // solo para el panel de diagnóstico
const SOURCE_TIMEOUT_MS = 15000;
// WAV sin sonido, para dar el permiso de sonar dentro del toque.
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

let sharedAudio = null;
let unlocked = false;

function getAudio() {
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.preload = "auto";
  }
  return sharedAudio;
}

// Dentro del toque que abre el visor (MomentViewer, useLayoutEffect al
// montarse). Una vez que dio permiso, no hace nada.
export function unlockMomentAudio() {
  if (unlocked) return;
  const audio = getAudio();
  try {
    if (!audio.getAttribute("src")) audio.src = SILENT_WAV;
    const attempt = audio.play();
    if (attempt && attempt.then) {
      attempt.then(
        () => {
          unlocked = true;
          if (audio.src === SILENT_WAV) audio.pause();
        },
        () => {}
      );
    }
  } catch {
    // sin efecto: quedará "Toca para escuchar"
  }
}

// Salta a `sec` apenas el audio sabe su duración. En iPhone eso puede no
// pasar hasta que se pide reproducir: por eso se llama después de play().
function seekWhenReady(audio, sec) {
  if (audio.readyState >= 1) {
    audio.currentTime = sec;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = () => {
      audio.removeEventListener("loadedmetadata", done);
      audio.removeEventListener("error", done);
      try {
        audio.currentTime = sec;
      } catch {
        // sin efecto: lo cubre el tope de SOURCE_TIMEOUT_MS
      }
      resolve();
    };
    audio.addEventListener("loadedmetadata", done);
    audio.addEventListener("error", done);
  });
}

export function useMomentMusic({ acc, momentId, music, running, elapsedRef, muted }) {
  const [library, setLibrary] = useState(null);
  const [libraryFailed, setLibraryFailed] = useState(false);
  // De qué momento es la canción ya lista (src) o si no llegó (failed).
  const [source, setSource] = useState({ key: null, src: null, failed: false });
  const [playingKey, setPlayingKey] = useState(null);
  const [blockedKey, setBlockedKey] = useState(null);
  const audioRef = useRef(null);
  const statsRef = useRef({ corrections: 0, plays: 0, waiting: 0, stalled: 0 });
  const bufferingRef = useRef(false);
  const startedRef = useRef(null); // momento ya puesto en su startSec

  useEffect(() => {
    if (!music || library || libraryFailed) return;
    let cancelled = false;
    loadMusicLibrary().then(
      (lib) => {
        if (!cancelled) setLibrary(lib);
      },
      (err) => {
        console.error("Momentos: no se pudo cargar la música", err);
        if (!cancelled) setLibraryFailed(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [music, library, libraryFailed]);

  const track = music && library ? library.tracks.find((tr) => tr.id === music.trackId) || null : null;
  const trackId = track ? track.id : null;
  const startSec = music ? music.startSec : 0;
  const key = music && momentId ? momentId : null;

  const peeked = track ? peekTrackAudio(acc, track) : null;
  const sourceFailed = source.key === key && source.failed;
  const src = sourceFailed ? null : peeked || (source.key === key ? source.src : null);

  let clock;
  if (!key || libraryFailed || (library && !track) || sourceFailed || blockedKey === key) clock = "free";
  else if (playingKey === key) clock = "audio";
  else clock = "wait";

  // Lo que el temporizador lee en cada cuadro, siempre con lo actual.
  const liveRef = useRef({});
  liveRef.current = { key, startSec, playingKey, muted };
  const clockMs = useCallback(() => {
    const { key: k, startSec: s, playingKey: p } = liveRef.current;
    const audio = sharedAudio;
    if (!k || p !== k || !audio) return null;
    return (audio.currentTime - s) * 1000;
  }, []);

  // La canción de este momento, desde el teléfono (la baja si hace falta).
  // Si no llega en SOURCE_TIMEOUT_MS, el momento sigue sin música; si llega
  // después, ya no se usa (entraría corrida).
  useEffect(() => {
    if (!key || !track || peekTrackAudio(acc, track)) return undefined;
    let cancelled = false;
    ensureTrackAudio(acc, track).then((url) => {
      if (cancelled) return;
      setSource((prev) => (prev.key === key && prev.failed ? prev : { key, src: url, failed: !url }));
    });
    const timer = setTimeout(() => {
      setSource((prev) => (prev.key === key && prev.src ? prev : { key, src: null, failed: true }));
    }, SOURCE_TIMEOUT_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // track cambia de objeto con la biblioteca; importa su id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acc, key, trackId]);

  // Al cerrar el visor: callar y soltar el archivo (el elemento queda, con
  // su permiso de sonar, para la próxima vez).
  useEffect(
    () => () => {
      const audio = sharedAudio;
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
      }
      startedRef.current = null;
    },
    []
  );

  useEffect(() => {
    if (sharedAudio) sharedAudio.muted = muted;
  }, [muted, src]);

  // Reproducir: la primera vez de cada momento, desde startSec.
  useEffect(() => {
    if (!key || !src || blockedKey === key) return undefined;
    const audio = getAudio();
    audioRef.current = audio;
    if (!running) {
      audio.pause();
      return undefined;
    }
    let cancelled = false;
    let frame;
    const onPlaying = () => {
      bufferingRef.current = false;
    };
    const onWaiting = () => {
      bufferingRef.current = true;
      if (DEBUG) statsRef.current.waiting++;
    };
    const onStalled = () => {
      if (DEBUG) statsRef.current.stalled++;
    };
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("waiting", onWaiting);
    audio.addEventListener("stalled", onStalled);

    // Tope: si en SOURCE_TIMEOUT_MS no quedó sonando en su tramo, el
    // momento sigue sin música.
    const timer = setTimeout(() => {
      if (!cancelled && liveRef.current.playingKey !== key) setSource({ key, src: null, failed: true });
    }, SOURCE_TIMEOUT_MS);

    (async () => {
      if (audio.src !== src) {
        audio.src = src;
        startedRef.current = null;
      }
      // La primera vez de este momento: a startSec. Si el audio todavía no
      // sabe su duración, arranca en silencio, se ubica y recién ahí suena
      // (y la barra empieza a correr: setPlayingKey).
      // startedRef se marca solo cuando de verdad quedó en startSec (si se
      // corta antes, la próxima vez se vuelve a ubicar).
      let positioned = startedRef.current === key;
      if (!positioned && audio.readyState >= 1) {
        audio.currentTime = startSec;
        positioned = true;
        startedRef.current = key;
      }
      audio.muted = positioned ? muted : true;
      statsRef.current.plays++;
      try {
        await audio.play();
        if (cancelled) return;
        if (!positioned) {
          await seekWhenReady(audio, startSec);
          if (cancelled) return;
          startedRef.current = key;
          audio.muted = liveRef.current.muted;
        }
        setPlayingKey(key);
      } catch (err) {
        if (cancelled || (err && err.name === "AbortError")) return;
        if (err && err.name === "NotAllowedError") setBlockedKey(key);
        else {
          console.error("Momentos: no se pudo reproducir la música", err);
          setSource({ key, src: null, failed: true });
        }
      }
    })();

    const tick = () => {
      const elapsed = elapsedRef.current / 1000;
      const edge = Math.min(elapsed, MOMENT_SEC - elapsed);
      audio.volume = Math.max(0, Math.min(1, edge / FADE_SEC));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("waiting", onWaiting);
      audio.removeEventListener("stalled", onStalled);
      audio.pause();
    };
    // muted y startSec se leen al arrancar; solo importa cuándo cambia esto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, key, src, blockedKey]);

  // "Toca para escuchar" (dentro del toque): el momento vuelve a 0 y la
  // música arranca desde el inicio de su tramo.
  const tapToPlay = () => {
    if (!key || !src) return;
    const audio = getAudio();
    if (audio.src !== src) audio.src = src;
    try {
      if (audio.readyState >= 1) audio.currentTime = startSec;
    } catch {
      // se ajusta abajo
    }
    startedRef.current = null;
    elapsedRef.current = 0;
    audio.muted = muted;
    statsRef.current.plays++;
    audio.play().then(
      () => {
        unlocked = true;
        if (audio.readyState >= 1 && Math.abs(audio.currentTime - startSec) > DRIFT_SEC) audio.currentTime = startSec;
        startedRef.current = key;
        elapsedRef.current = 0;
        setBlockedKey(null);
        setPlayingKey(key);
      },
      (err) => console.error("Momentos: no se pudo reproducir la música", err)
    );
  };

  return {
    track,
    clock,
    clockMs,
    needsTap: blockedKey === key && !!key,
    tapToPlay,
    debug: {
      audioRef,
      statsRef,
      bufferingRef,
      startSec,
      file: src ? (src.startsWith("blob:") ? `teléfono (${clock})` : src) : `sin archivo (${clock})`,
      driftSec: DRIFT_SEC,
    },
  };
}
