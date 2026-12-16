import { useEffect, useRef, useState } from "react";
import { DEBUG } from "./debug";
import { MOMENT_DURATION_MS } from "./moments";
import { trackAudio } from "./momentMusic";
import { loadMusicLibrary } from "./musicLibrary";

/*
  useMomentMusic
  --------------
  Música de fondo en el visor de Momentos (punto 79; reescrito en el punto
  124). El momento guarda solo music: { trackId, startSec }; la foto no
  tiene sonido, así que acá se reproduce la pista durante los 17 s del
  momento (MOMENT_DURATION_MS).

  - La canción sale DEL TELÉFONO (momentMusic.js, IndexedDB): la del
    momento siguiente se precarga (MomentViewer) y la del actual se baja y
    se guarda si todavía no está. Así no depende de que Safari prepare el
    audio (en iPhone ignora preload y la canción llegaba tarde).
  - LA BARRA TIENE SU PROPIO RELOJ (el temporizador de MomentViewer, como
    siempre). La música solo puede retenerla al empezar: `holdBar` es true
    mientras la música de este momento todavía no suena, como mucho
    HOLD_MS (1 s) de tiempo corriendo. Si suena antes, la barra arranca
    junto con ella; si no, arranca igual. El tope lo pone un setTimeout que
    no depende del audio: la barra nunca puede quedarse pegada (lo que
    falló en el punto 121).
  - La música arranca SIEMPRE desde el inicio de su tramo (startSec),
    nunca corrida: si llega tarde, entra desde el inicio del tramo cuando
    llega; si no llega, el momento sigue sin música. Si el audio todavía no
    sabe su duración (iPhone), arranca en silencio, se ubica en startSec y
    recién ahí suena.
  - Un solo <audio> para toda la app (sharedAudio). unlockMomentAudio(),
    llamada dentro del toque que abre el visor (MomentsStrip y el
    useLayoutEffect de MomentViewer), le da permiso de sonar en iPhone
    (Safari lo guarda por elemento): después suena solo al pasar de
    momento. Si aun así no deja, "Toca para escuchar" (tapToPlay, dentro
    del toque) la arranca desde el inicio de su tramo.
  - `running`: foto cargada, sin pausa, sin diálogos ni campo de responder.
    Con false se pausa; al volver sigue desde donde estaba, igual que la
    barra.
  - Fundido de FADE_SEC al empezar y al terminar, con `volume` (iOS lo
    ignora: en iPhone arranca y corta en seco).
  - `muted` silencia sin cortar.

  Devuelve { track, holdBar, needsTap, tapToPlay, restart, debug }: track es la
  ficha de la pista del momento actual (null si no tiene música o la pista
  ya no existe). `debug` lo lee solo MomentDebugPanel.jsx (?debug=1).
*/

const MOMENT_SEC = MOMENT_DURATION_MS / 1000;
const FADE_SEC = 0.4;
const DRIFT_SEC = 1; // solo para el panel de diagnóstico
const HOLD_MS = 1000;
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

// Dentro del toque que abre el visor. Una vez que dio permiso, no hace nada.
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

// Salta a `sec` apenas el audio sabe su duración.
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
        // sin efecto
      }
      resolve();
    };
    audio.addEventListener("loadedmetadata", done);
    audio.addEventListener("error", done);
  });
}

export function useMomentMusic({ acc, momentId, music, running, elapsedRef, muted }) {
  const [library, setLibrary] = useState(null);
  // La canción ya lista de un momento: { key, src } (src null = no llegó).
  const [source, setSource] = useState({ key: null, src: null });
  const [playingKey, setPlayingKey] = useState(null);
  const [holdDoneKey, setHoldDoneKey] = useState(null);
  const [needsTap, setNeedsTap] = useState(false);
  const audioRef = useRef(null);
  const statsRef = useRef({ corrections: 0, plays: 0, waiting: 0, stalled: 0 });
  const bufferingRef = useRef(false);
  const startedRef = useRef(null); // momento ya puesto en su startSec
  const wantsLibrary = !!music;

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

  const track = music && library ? library.tracks.find((tr) => tr.id === music.trackId) || null : null;
  const trackId = track ? track.id : null;
  const startSec = music ? music.startSec : 0;
  const key = music && momentId ? momentId : null;
  const src = source.key === key ? source.src : null;

  const liveRef = useRef({});
  liveRef.current = { muted };

  // La canción de este momento, desde el teléfono (la baja si hace falta).
  useEffect(() => {
    if (!key || !track) return undefined;
    let cancelled = false;
    trackAudio(acc, track).then((url) => {
      if (!cancelled) setSource({ key, src: url });
    });
    return () => {
      cancelled = true;
    };
    // track cambia de objeto con la biblioteca; importa su id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acc, key, trackId]);

  // Tope de la espera de la barra: HOLD_MS de tiempo corriendo, pase lo que
  // pase con el audio.
  useEffect(() => {
    if (!key || !running || holdDoneKey === key) return undefined;
    const timer = setTimeout(() => setHoldDoneKey(key), HOLD_MS);
    return () => clearTimeout(timer);
  }, [key, running, holdDoneKey]);

  // Cada momento empieza de cero (también al volver a uno ya visto: la
  // música vuelve al inicio de su tramo, como la barra). Va antes del
  // efecto de reproducir, así corre primero.
  useEffect(() => {
    startedRef.current = null;
    setNeedsTap(false);
    setPlayingKey(null);
    setHoldDoneKey(null);
  }, [key]);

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
    if (!key || !src) {
      if (sharedAudio) sharedAudio.pause();
      return undefined;
    }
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

    (async () => {
      if (audio.src !== src) {
        audio.src = src;
        startedRef.current = null;
      }
      // startedRef se marca solo cuando de verdad quedó en startSec.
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
        if (err && err.name === "NotAllowedError") setNeedsTap(true);
        else console.error("Momentos: no se pudo reproducir la música", err);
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
      cancelAnimationFrame(frame);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("waiting", onWaiting);
      audio.removeEventListener("stalled", onStalled);
      audio.pause();
    };
    // muted y startSec se leen al arrancar; solo importa cuándo cambia esto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, key, src]);

  // "Toca para escuchar" (dentro del toque): desde el inicio del tramo.
  const tapToPlay = () => {
    if (!key || !src) return;
    const audio = getAudio();
    if (audio.src !== src) audio.src = src;
    try {
      if (audio.readyState >= 1) audio.currentTime = startSec;
    } catch {
      // se ajusta abajo
    }
    audio.muted = muted;
    statsRef.current.plays++;
    audio.play().then(
      () => {
        unlocked = true;
        if (audio.readyState >= 1 && Math.abs(audio.currentTime - startSec) > DRIFT_SEC) audio.currentTime = startSec;
        startedRef.current = key;
        setNeedsTap(false);
        setPlayingKey(key);
      },
      (err) => console.error("Momentos: no se pudo reproducir la música", err)
    );
  };

  // El visor volvió el mismo momento a 0 (atrás en el primero): la música
  // vuelve al inicio de su tramo.
  const restart = () => {
    const audio = sharedAudio;
    if (!key || !audio || startedRef.current !== key || audio.readyState < 1) return;
    try {
      audio.currentTime = startSec;
    } catch {
      // sin efecto
    }
  };

  // La barra espera (como mucho HOLD_MS) a que la música suene.
  const holdBar = !!key && playingKey !== key && holdDoneKey !== key && !needsTap;

  return {
    track,
    holdBar,
    needsTap: needsTap && !!src,
    tapToPlay,
    restart,
    debug: {
      audioRef,
      statsRef,
      bufferingRef,
      startSec,
      file: src ? (src.startsWith("blob:") ? "teléfono" : src) : track ? "bajando…" : null,
      driftSec: DRIFT_SEC,
    },
  };
}
