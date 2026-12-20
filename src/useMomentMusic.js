import { useEffect, useRef, useState } from "react";
import { DEBUG } from "./debug";
import { MOMENT_DURATION_MS } from "./moments";
import { loadMusicLibrary, subscribeMusicLibrary, trackFileFor } from "./musicLibrary";

/*
  useMomentMusic
  --------------
  Música de fondo en el visor de Momentos (punto 79, commit C). El momento
  guarda solo music: { trackId, startSec }; la foto no tiene sonido, así
  que acá se reproduce la pista (public/music/ las de Musopen, Storage las
  del catálogo CC BY del punto 119: track.file es siempre la dirección)
  sincronizada con los 17 s del momento (MOMENT_DURATION_MS).

  - La biblioteca (musicLibrary.js) se pide recién cuando el momento actual
    o el siguiente tienen música.
  - Un solo <audio> para toda la app (sharedAudio, punto 125), con preload
    "auto". El iPhone solo deja sonar un <audio> sin toque si antes se le
    llamó a play() DENTRO de un toque: unlockMomentMusic() lo hace en el
    mismo toque que abre el visor (MomentsStrip.jsx, App.js,
    UserProfile.jsx) y primeNext() en el toque que pasa al siguiente
    momento (además le pone ya la pista siguiente, para que el iPhone la
    empiece a bajar). Desde ahí, los play() de después suenan solos.
  - `running` es "la foto está lista" (cargada, sin pausa, sin diálogos ni
    campo de responder): con true suena; con false se pausa. Al cambiar de
    momento o cerrar, se detiene.
  - Siempre arranca desde el inicio de su tramo (startSec), nunca se
    adelanta ni se corrige al tiempo de la barra (punto 125: en iPhone
    cada salto llegaba tarde y la música sonaba corrida). Tras una pausa
    sigue desde donde quedó.
  - `ready`: la barra del visor empieza a contar cuando el audio avisa
    "playing", o a los READY_WAIT_MS si no llega (la música no se
    adelanta). Sin música, o si el navegador no deja sonar, al instante.
  - Fundido de FADE_SEC al empezar y al terminar el tramo, con `volume`
    (iOS lo ignora: en iPhone arranca y corta en seco).
  - `muted` silencia sin cortar (sigue sincronizado). Silenciado, el
    navegador siempre deja reproducir; con sonido puede bloquearlo hasta
    que la persona toque: needsTap queda en true y tapToPlay() (llamada
    dentro del toque) lo arranca.
  - Precarga el audio del siguiente momento si tiene música.

  - Momentos con video (punto 133): `segmentSec` es la duración del tramo
    (la del video; 17 s si no se pasa) y `elapsedRef` lo mueve el visor con
    el tiempo del video; music.level elige el archivo del volumen
    (trackFileFor). restart() vuelve la música al inicio del tramo (cuando
    el video vuelve a empezar).

  Devuelve { track, ready, needsTap, tapToPlay, primeNext, restart, debug }: track
  es la ficha de la pista del momento actual (null si no tiene música o la
  pista ya no existe). `debug` lo lee solo MomentDebugPanel.jsx
  (?debug=1): el <audio>, startSec, el umbral, si está cargando y
  contadores (correcciones, que ya no hay, play() pedidos y, solo en modo
  diagnóstico, eventos waiting/stalled).
*/

const MOMENT_SEC = MOMENT_DURATION_MS / 1000;
const FADE_SEC = 0.4;
const DRIFT_SEC = 1; // solo para el panel de diagnóstico
const READY_WAIT_MS = 2000;

let sharedAudio = null;
function getAudio() {
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.preload = "auto";
  }
  return sharedAudio;
}

const absoluteUrl = (file) => new URL(file, window.location.origin).href;

// Llamar SINCRÓNICAMENTE dentro de un toque (onClick): play() y pause()
// en el <audio> compartido, para que el iPhone lo deje sonar después sin
// toque. Con `file`, además le pone esa pista (y el iPhone la empieza a
// bajar). Nunca falla.
export function unlockMomentMusic(file) {
  try {
    const audio = getAudio();
    if (file) {
      const url = absoluteUrl(file);
      if (audio.src !== url) audio.src = url;
    }
    const attempt = audio.play();
    if (attempt && attempt.catch) attempt.catch(() => {});
    audio.pause();
  } catch {
    /* sin efecto */
  }
}

// Detiene la música de los Momentos ya mismo y suelta el audio por
// completo (punto 129: al salir de la app, MomentViewer.jsx la llama antes
// de cerrar el visor, sin esperar a que React lo desmonte, que en segundo
// plano puede tardar; punto 130: también al cerrar el visor). Sin src y con
// load(), y con navigator.mediaSession limpio, el iPhone quita el
// reproductor de la pantalla bloqueada y del centro de control, y Android
// la notificación de reproducción. Nunca falla.
export function stopMomentMusic() {
  try {
    if (sharedAudio) {
      sharedAudio.pause();
      sharedAudio.loop = false;
      sharedAudio.removeAttribute("src");
      sharedAudio.load();
    }
  } catch {
    /* sin efecto */
  }
  try {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = "none";
    }
  } catch {
    /* sin efecto */
  }
}

export function useMomentMusic({ momentId, music, nextMusic, running, elapsedRef, muted, segmentSec = MOMENT_SEC }) {
  const [library, setLibrary] = useState(null);
  const [needsTap, setNeedsTap] = useState(false);
  const [readyFor, setReadyFor] = useState(null); // momento cuya barra ya puede correr
  const readyForRef = useRef(null);
  readyForRef.current = readyFor;
  const audioRef = useRef(null);
  const preloadRef = useRef(null);
  const statsRef = useRef({ corrections: 0, plays: 0, waiting: 0, stalled: 0 });
  const bufferingRef = useRef(false); // entre "waiting" y "playing"
  const startedRef = useRef(null); // momento que ya arrancó desde startSec
  const playForRef = useRef(null); // momento del último play() (para "playing")
  const wantsLibrary = !!(music || nextMusic);

  // Punto 140: la biblioteca puede salir de la copia del teléfono; si la
  // actualización en segundo plano trae una canción nueva, se toma.
  useEffect(() => subscribeMusicLibrary(setLibrary), []);

  useEffect(() => {
    if (!wantsLibrary || library) return;
    let cancelled = false;
    loadMusicLibrary().then(
      (lib) => {
        if (!cancelled) setLibrary(lib);
      },
      (err) => console.error("Momentos: no se pudo cargar la música", err)
    );
    return () => {
      cancelled = true;
    };
  }, [wantsLibrary, library]);

  const findTrack = (m) => (m && library ? library.tracks.find((tr) => tr.id === m.trackId) || null : null);
  const track = findTrack(music);
  const nextTrack = findTrack(nextMusic);
  const file = track ? trackFileFor(track, music.level) : null;
  const nextFile = nextTrack ? trackFileFor(nextTrack, nextMusic.level) : null;
  // Sonidos de naturaleza (punto 127): `loop`. En un Momento de foto no
  // llegan a repetirse (duran al menos 17 s); en uno de video más largo que
  // el sonido se repiten hasta que termina el video (punto 142). Las
  // canciones siguen sin loop, como siempre.
  const loop = !!(track && track.loop);
  const startSec = music ? music.startSec : 0;
  // Sin música, o con la biblioteca ya leída y la pista que no existe: la
  // barra no espera nada.
  const ready = !music || (!!library && !track) || readyFor === momentId;

  // Al abrir el visor: los avisos del <audio> compartido. Al cerrar: se
  // detiene y suelta la pista.
  useEffect(() => {
    const audio = getAudio();
    audioRef.current = audio;
    const onWaiting = () => {
      bufferingRef.current = true;
      if (DEBUG) statsRef.current.waiting++;
    };
    const onPlaying = () => {
      bufferingRef.current = false;
      if (playForRef.current) setReadyFor(playForRef.current);
    };
    const onStalled = () => {
      if (DEBUG) statsRef.current.stalled++;
    };
    audio.addEventListener("waiting", onWaiting);
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("stalled", onStalled);
    return () => {
      audio.removeEventListener("waiting", onWaiting);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("stalled", onStalled);
      stopMomentMusic();
    };
  }, []);

  // Cada momento: se detiene lo anterior y se prepara su pista. Si el
  // toque que pasó de momento ya la puso (primeNext), no se toca.
  useEffect(() => {
    setNeedsTap(false);
    const audio = getAudio();
    audio.pause();
    startedRef.current = null;
    playForRef.current = null;
    audio.loop = loop;
    if (!file) return;
    const url = absoluteUrl(file);
    if (audio.src !== url) {
      bufferingRef.current = false;
      audio.src = url;
    }
  }, [momentId, file, loop]);

  useEffect(() => {
    getAudio().muted = muted;
  }, [muted, file]);

  // Reproduce desde donde está (nunca salta al tiempo de la barra). También
  // la usa el botón "Toca para escuchar" (tiene que correr dentro del toque).
  const play = () => {
    const audio = getAudio();
    if (!file) return;
    const id = momentId;
    audio.muted = muted;
    playForRef.current = id;
    statsRef.current.plays++;
    audio.play().then(
      () => setNeedsTap(false),
      (err) => {
        if (err && err.name === "AbortError") return; // se cambió de momento
        if (err && err.name === "NotAllowedError") setNeedsTap(true);
        else console.error("Momentos: no se pudo reproducir la música", err);
        // No va a sonar sola: la barra no espera.
        setReadyFor(id);
      }
    );
  };

  useEffect(() => {
    const audio = getAudio();
    if (!running) {
      if (file) audio.pause();
      return undefined;
    }
    // La barra espera "playing" como mucho READY_WAIT_MS.
    let waitTimer = null;
    if (music && readyForRef.current !== momentId) {
      const id = momentId;
      waitTimer = setTimeout(() => setReadyFor(id), READY_WAIT_MS);
    }
    if (!file) return () => clearTimeout(waitTimer);
    // La primera vez en este momento, desde el inicio de su tramo.
    if (startedRef.current !== momentId) {
      startedRef.current = momentId;
      const toStart = () => {
        try {
          audio.currentTime = startSec;
        } catch {
          /* sin efecto */
        }
      };
      if (audio.readyState >= 1) toStart();
      else audio.addEventListener("loadedmetadata", toStart, { once: true });
    }
    play();
    let frame;
    const tick = () => {
      const elapsed = elapsedRef.current / 1000;
      const edge = Math.min(elapsed, segmentSec - elapsed);
      audio.volume = Math.max(0, Math.min(1, edge / FADE_SEC));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      clearTimeout(waitTimer);
      cancelAnimationFrame(frame);
      audio.pause();
    };
    // play lee siempre el estado actual; solo importa cuándo cambia esto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, momentId, file]);

  // Dentro del toque que pasa al siguiente momento (MomentViewer.jsx): habilita
  // el <audio> en ese mismo toque y le pone ya la pista siguiente.
  const primeNext = () => unlockMomentMusic(nextFile);

  // Precarga la pista del siguiente momento (si es otra).
  useEffect(() => {
    if (!nextFile || nextFile === file) return;
    const pre = new Audio();
    pre.preload = "auto";
    pre.src = nextFile;
    preloadRef.current = pre;
  }, [nextFile, file]);

  // Vuelve al inicio del tramo (punto 133: el video volvió a empezar).
  const restart = () => {
    if (!file) return;
    try {
      getAudio().currentTime = startSec;
    } catch {
      /* sin efecto */
    }
  };

  return {
    track,
    ready,
    needsTap,
    tapToPlay: play,
    primeNext,
    restart,
    debug: { audioRef, statsRef, bufferingRef, startSec, file, driftSec: DRIFT_SEC },
  };
}
