import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { collection, doc } from "firebase/firestore";
import { db } from "./firebase";
import { IdentityAvatar } from "./IdentityParts";
import ImageEditor from "./ImageEditor";
import MediaPickerMenu from "./MediaPickerMenu";
import MomentTextEditor from "./MomentTextEditor";
import MomentViewer from "./MomentViewer";
import MomentVideoStatus from "./MomentVideoStatus";
import VideoTrimmer from "./VideoTrimmer";
import { useAllUsersContext } from "./AllUsersContext";
import { useLanguage } from "./LanguageContext";
import { useTheme } from "./ThemeContext";
import useAmbientMotion from "./useAmbientMotion";
import { useAmbientPaused } from "./ambientPause";
import { lazyWithReload } from "./lazyLoad";
import { useMoments } from "./MomentsContext";
import { MAX_ACTIVE_MOMENTS, MomentLimitError, MomentTimeoutError, publishMoment } from "./moments";
import { maxStartSec, preloadMusicChunks, preloadMusicLibrary } from "./musicLibrary";
import { unlockMomentMusic } from "./useMomentMusic";
import { MAX_MOMENT_VIDEO_SECONDS } from "./videoCompress";
import { SendLimitError, prepareHourlyLimit, sendLimitMessage } from "./limits";
import { useVideoJob, startVideoJob, clearVideoJob, publishVideoWhenReady, VIDEO_DEST_MOMENT } from "./videoJob";

const loadMusicStep = () => import(/* webpackChunkName: "moment-music" */ "./MomentMusicStep");
const MomentMusicStep = lazyWithReload(loadMusicStep);

// Punto 140: la pantalla de música y la lista de canciones se piden ANTES
// de que hagan falta, para que "Elige una canción" salga al instante
// también en el iPhone, donde la compresión del video frenaba la carga.
// - Al abrir la app (cuando el teléfono está libre): solo las partes de la
//   app (pantalla de música y las 27 de Musopen), sin pedir nada al servidor.
// - Al tocar "+": la lista entera (de la copia del teléfono si la hay; el
//   catálogo se actualiza detrás), antes de elegir el video.
function warmMusicStep() {
  loadMusicStep().catch(() => {});
  preloadMusicChunks();
}

/*
  MomentsStrip
  ------------
  Tira horizontal de Momentos arriba del muro (punto 66, Feed.jsx).

  - Primero "Tu momento": si no tienes momentos activos, tocarlo publica
    uno; si tienes, tocarlo los muestra, y el "+" chico publica otro.
  - Después, las personas que sigues con momentos activos (MomentsContext
    ya excluye privados y bloqueados): primero las que tienen algo sin ver
    (con destello, Avatar momentRing="unseen"), después las ya vistas (aro
    fino), y en cada grupo la más reciente primero. Tocar una abre
    MomentViewer en esa persona y, al terminar, sigue con la siguiente de
    la tira que tenga algo sin ver.

  Publicar: elegir foto (misma validación de tipo y 10 MB que
  MultiImageUploader.jsx) → ImageEditor (girar/recortar, 1080 px de lado
  como máximo) → MomentTextEditor (texto encima, opcional; con perfil
  privado avisa ahí mismo que solo lo verás tú) → MomentMusicStep (música
  de fondo opcional, punto 79; en su propio archivo) → publishMoment
  (moments.js). Con 30 momentos activos se
  avisa en vez de intentar.

  "Usar esta canción" (tarjeta de música de MomentViewer, solo el visor
  abierto desde esta tira): cierra el visor y abre el selector de fotos o
  videos (punto 144); el paso de música trae esa canción y ese tramo ya
  elegidos (initialMusic). Se puede cambiar el tramo o la canción, o
  quitarla. Con un video, el recorte no deja pasar del largo de la
  canción (salvo los sonidos de naturaleza, que se repiten) y el paso de
  música del video trae la canción, con sonido original, volumen y la
  casilla de permiso como siempre.

  Video (punto 102, parte 4): el mismo "+" acepta foto o video. Un video
  abre el editor de recorte (VideoTrimmer.jsx, máximo 77 s) y con "Listo"
  se prepara y se publica SOLO (videoJob.js, destino VIDEO_DEST_MOMENT,
  publishWhenReady), aunque la persona se vaya a otra sección. El avance
  se ve debajo de la tira (MomentVideoStatus.jsx). Mientras hay un video
  en curso no se puede elegir otro (sí publicar fotos).
  Texto encima del video (parte 6): después del recorte, el video se
  empieza a preparar y a la vez se abre MomentTextEditor sobre un cuadro
  del video (burnIn false), con el texto como dato (`texts`), que dibuja
  MomentViewer encima del video. "Cancelar" descarta el video.
  Música del video (punto 133): después del texto, MomentMusicStep en modo
  video (tramo = duración del video, sonido original sí/no, volumen y la
  casilla "lo grabé yo o tengo permiso"). Su "Publicar" lo deja marcado
  para publicarse solo (publishVideoWhenReady). "Cancelar" descarta el
  video.

  Cámara en Android (punto 134): pedir foto y video juntos hace que Android
  abra el selector de Google Fotos, que no trae cámara. Por eso en Android
  el "+" abre primero un menú flotante junto a tu foto (MediaPickerMenu.jsx,
  punto 135): Fototeca (lo ya guardado), Tomar foto y Grabar video (la
  cámara). Se cierra tocando fuera. Desde el punto 144 sale Grabar video
  también con "Usar esta canción". En iPhone y computadora no hay menú: el "+" abre el selector
  de siempre (el iPhone ya trae su propio menú con la cámara). Después de
  elegir, todo sigue por el mismo handleFile.
*/

// Solo Android muestra el menú Foto / Video / Galería (punto 134).
const IS_ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");

const TYPES = ["image/jpeg", "image/png", "image/webp"];

// De qué cuenta es el video de momento en curso: si entra otra cuenta en
// la misma pestaña, se descarta (igual que el borrador del Muro).
let momentVideoUid = null;
// El último momento con video del que ya se avisó "se publicó" (para no
// repetir el aviso cada vez que se vuelve al Muro).
let announcedVideoId = null;
const MAX_INPUT_MB = 10;
const MOMENT_MAX_SIZE = 1080;

const styles = {
  // Punto 147: sin tarjeta, los círculos van libres sobre el fondo.
  strip: { marginBottom: "14px" },
  // De lado a lado de la pantalla: (50vw - 50%) es lo que falta desde la
  // columna del Muro hasta el borde; el mismo espacio va por dentro, así el
  // primer círculo queda alineado con las tarjetas. Arriba y abajo hay
  // lugar para el resplandor (hasta 22px), el detalle de la identidad (hasta
  // 30px, el sombrero y el cuerno) y la flotación, que el scroll recortaría.
  row: {
    display: "flex",
    gap: "14px",
    overflowX: "auto",
    margin: "-12px calc(50% - 50vw) 0",
    padding: "34px calc(50vw - 50%) 10px",
  },
  item: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "6px",
    width: "76px",
    flexShrink: 0,
    background: "none",
    border: "none",
    padding: 0,
    cursor: "pointer",
    fontFamily: "var(--font-body)",
  },
  avatarWrap: {
    position: "relative",
    borderRadius: "50%",
  },
  addBadge: (hover) => ({
    position: "absolute",
    right: "-2px",
    bottom: "-2px",
    width: "24px",
    height: "24px",
    borderRadius: "50%",
    border: "2px solid var(--surface)",
    background: hover ? "var(--accent2)" : "var(--accent)",
    color: "var(--bg)",
    fontSize: "16px",
    fontWeight: 700,
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    padding: 0,
  }),
  // Nombre directo sobre el fondo: color del texto del tema y sombra suave
  // del color del fondo (oscura con letra clara, clara con letra oscura),
  // por encima del resplandor. El espacio de más, compensado con margen
  // negativo, es para que el recorte del texto largo no corte la sombra.
  label: {
    position: "relative",
    boxSizing: "border-box",
    width: "calc(100% + 12px)",
    margin: "-4px -6px",
    padding: "4px 6px",
    fontSize: "11px",
    fontWeight: 600,
    color: "var(--text)",
    textShadow: "0 0 2px var(--bg), 0 0 4px var(--bg), 0 1px 4px var(--bg)",
    textAlign: "center",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  message: (isError) => ({
    margin: "8px 0 0",
    padding: "8px 12px",
    borderRadius: "10px",
    // Fondo sólido debajo del color suave: ya no hay una tarjeta detrás.
    background: isError
      ? "linear-gradient(var(--accent2-soft), var(--accent2-soft)), var(--surface)"
      : "linear-gradient(var(--accent-soft), var(--accent-soft)), var(--surface)",
    border: isError ? "1px solid var(--accent2-soft-border)" : "1px solid var(--accent-soft-border)",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
    fontSize: "12px",
  }),
  // Mientras baja el archivo del paso de música: mismo fondo que los pasos.
  stepLoading: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.92)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 60,
    color: "#fff",
    fontFamily: "var(--font-body)",
    fontSize: "14px",
  },
};

/*
  Flotación de los círculos (punto 147): .pt-moment-float (index.css) los
  sube y baja 2,5px, cada uno con su duración y su punto de partida. Los
  nombres no se mueven. Se apaga con "Efectos de fondo" o "reducir
  movimiento", y se pausa con la app oculta, con un Momento abierto y
  mientras se toca o se desliza la tira: eso último se marca directo en el
  elemento (data-still), sin volver a dibujar.
*/
const FLOAT_RESUME_MS = 250;

const floatStyle = (i, paused) => ({
  ...styles.avatarWrap,
  animationDuration: `${2.6 + ((i * 7) % 5) * 0.3}s`,
  animationDelay: `-${((i * 1.7) % 5).toFixed(1)}s`,
  ...(paused ? { animationPlayState: "paused" } : null),
});

function useStripStill() {
  const rowRef = useRef(null);
  const touching = useRef(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const hold = () => {
    clearTimeout(timer.current);
    rowRef.current?.setAttribute("data-still", "");
  };
  const release = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!touching.current) rowRef.current?.removeAttribute("data-still");
    }, FLOAT_RESUME_MS);
  };
  const onTouchEnd = (e) => {
    touching.current = e.touches.length > 0;
    release();
  };
  return {
    ref: rowRef,
    onTouchStart: () => {
      touching.current = true;
      hold();
    },
    onTouchEnd,
    onTouchCancel: onTouchEnd,
    // También la inercia, después de soltar, y la rueda en la PC.
    onScroll: () => {
      hold();
      release();
    },
  };
}

export default function MomentsStrip({ currentUid, myProfile }) {
  const { t } = useLanguage();
  const { myIndex, myMoments, authors } = useMoments();
  const { bgFxEnabled } = useTheme();
  const { reduced, paused: appHidden } = useAmbientMotion();
  const covered = useAmbientPaused();
  const stripStill = useStripStill();
  const floatClass = bgFxEnabled && !reduced ? "pt-moment-float" : undefined;
  const floatPaused = appHidden || covered;
  const allUsers = useAllUsersContext();
  const fileInputRef = useRef(null);
  const [editingFile, setEditingFile] = useState(null);
  const [textBlob, setTextBlob] = useState(null); // foto ya recortada, esperando el paso de texto
  const [musicStep, setMusicStep] = useState(null); // { blob, caption, initialMusic, notice? }: esperando el paso de música
  // "Usar esta canción" (tarjeta de música del visor): { track, startSec }
  // que el paso de música trae ya elegida, con foto o con video (punto 144).
  const [songToUse, setSongToUse] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const [message, setMessage] = useState(null); // { text, isError }
  const [viewer, setViewer] = useState(null); // { authorUids, startIndex }
  const [addHover, setAddHover] = useState(false);
  const [trimVideo, setTrimVideo] = useState(null); // video elegido, en el editor de recorte
  // Parte 6: { frame, momentId, segmentSec } mientras se escribe el texto
  // encima del video.
  const [videoText, setVideoText] = useState(null);
  // Punto 133: { frame, momentId, segmentSec, caption, texts } en el paso de
  // música del video (que es el que publica).
  const [videoMusic, setVideoMusic] = useState(null);
  // Punto 134: menú Foto / Video / Galería abierto (solo Android).
  const [pickerOpen, setPickerOpen] = useState(false);
  // Tu foto con el "+": el menú aparece junto a ella (punto 135).
  const addAnchorRef = useRef(null);
  const videoJob = useVideoJob(VIDEO_DEST_MOMENT);
  const videoBusy = videoJob.status !== "idle";

  // Si la tira se desmonta con el paso de texto o de música del video
  // abierto, nadie va a tocar "Publicar": el video que se estaba preparando
  // se descarta.
  const videoTextOpenRef = useRef(false);
  videoTextOpenRef.current = !!videoText || !!videoMusic;
  useEffect(
    () => () => {
      if (videoTextOpenRef.current) clearVideoJob(VIDEO_DEST_MOMENT);
    },
    []
  );

  // Otra cuenta en esta pestaña: el video de la anterior se descarta.
  useEffect(() => {
    if (!currentUid) return;
    if (momentVideoUid && momentVideoUid !== currentUid) clearVideoJob(VIDEO_DEST_MOMENT);
    momentVideoUid = currentUid;
  }, [currentUid]);

  // Cuando el momento con video se publicó, el mismo aviso que con una foto.
  const publishedVideoId = videoJob.status === "idle" ? videoJob.publishedId : null;
  useEffect(() => {
    if (!publishedVideoId || publishedVideoId === announcedVideoId) return;
    announcedVideoId = publishedVideoId;
    setMessage({
      text: myProfile?.isPrivate ? t("moments.privateNotice") : t("moments.videoPublished"),
      isError: !!myProfile?.isPrivate,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publishedVideoId]);

  const handleTrimCancel = useCallback(() => {
    setTrimVideo(null);
    setSongToUse(null);
  }, []);

  // Punto 140: calentar la pantalla de música cuando el teléfono esté libre.
  useEffect(() => {
    if (!currentUid) return undefined;
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warmMusicStep, { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(warmMusicStep, 3000);
    return () => clearTimeout(id);
  }, [currentUid]);

  if (!currentUid) return null;

  const hasMine = myMoments.length > 0;
  const queue = [...(hasMine ? [currentUid] : []), ...authors.map((a) => a.uid)];

  // Punto 144: con "Usar esta canción", el video no puede durar más que la
  // canción (si no, firestore.rules, musicaDeVideoValida, lo rechazaría).
  // Los sonidos de naturaleza (track.loop, punto 142) se repiten: sin límite.
  const songTrack = songToUse ? songToUse.track : null;
  const trimMaxSeconds =
    songTrack && !songTrack.loop
      ? Math.max(1, Math.min(MAX_MOMENT_VIDEO_SECONDS, Math.floor(songTrack.duration)))
      : MAX_MOMENT_VIDEO_SECONDS;

  // `song`: { track, startSec } desde "Usar esta canción", o nada con el "+".
  // Tiene que correr dentro del toque: iOS solo abre el selector así.
  const startAdd = (song = null) => {
    if (publishing) return;
    if (myMoments.length >= MAX_ACTIVE_MOMENTS) {
      setMessage({ text: t("moments.limitReached", { max: MAX_ACTIVE_MOMENTS }), isError: true });
      return;
    }
    setMessage(null);
    setSongToUse(song);
    // Punto 140: la lista de canciones, antes de elegir el video (no se
    // espera: el selector se tiene que abrir en este mismo toque).
    preloadMusicLibrary();
    loadMusicStep().catch(() => {});
    // Android: primero el menú, para poder abrir la cámara (punto 134).
    if (IS_ANDROID) {
      setPickerOpen(true);
      return;
    }
    openPicker("gallery");
  };

  // Abre el selector: "photo" y "video" van directo a la cámara (capture);
  // "gallery" es lo de siempre (foto o video, también con "Usar esta
  // canción", punto 144). Tiene que correr dentro del toque.
  const openPicker = (kind) => {
    setPickerOpen(false);
    const input = fileInputRef.current;
    if (!input) return;
    if (kind === "video" && videoBusy) {
      setMessage({ text: t("moments.videoBusy"), isError: true });
      return;
    }
    if (kind === "photo") {
      input.accept = "image/*";
      input.setAttribute("capture", "environment");
    } else if (kind === "video") {
      input.accept = "video/*";
      input.setAttribute("capture", "environment");
    } else {
      input.accept = "image/*,video/*";
      input.removeAttribute("capture");
    }
    input.click();
  };

  const closePicker = () => {
    setPickerOpen(false);
    setSongToUse(null);
  };

  const handleUseSong = (track, startSec) => {
    setViewer(null);
    startAdd({ track, startSec: Math.min(Math.max(0, startSec), maxStartSec(track)) });
  };

  // Punto 107, parte 5A: antes de editar una foto o recortar un video se
  // revisa el límite de envío (30 s entre momentos y 20 por hora), para no
  // hacer todo el trabajo y que después no se pueda publicar. Devuelve
  // true si se puede seguir; si no, deja el aviso. Si no se pudo leer el
  // límite (sin conexión), se sigue: al publicar se revisa otra vez.
  const sendLimitAllows = async () => {
    try {
      await prepareHourlyLimit(currentUid, "moment");
      return true;
    } catch (err) {
      if (!(err instanceof SendLimitError)) return true;
      setMessage({ text: sendLimitMessage(t, err), isError: true });
      return false;
    }
  };

  const handleFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (!(await sendLimitAllows())) {
      setSongToUse(null);
      return;
    }
    if (file.type.startsWith("video/")) {
      // Punto 102: un video a la vez (elegir otro cancelaría el anterior).
      if (videoBusy) {
        setMessage({ text: t("moments.videoBusy"), isError: true });
        return;
      }
      setTrimVideo(file);
      return;
    }
    if (!TYPES.includes(file.type)) {
      setMessage({ text: t("image.errorType"), isError: true });
    } else if (file.size > MAX_INPUT_MB * 1024 * 1024) {
      setMessage({ text: t("image.errorTooLarge", { max: MAX_INPUT_MB }), isError: true });
    } else {
      setEditingFile(file);
    }
  };

  // Cancelar la foto también olvida la canción de "Usar esta canción".
  const cancelPhoto = () => {
    setEditingFile(null);
    setTextBlob(null);
    setSongToUse(null);
  };

  const handleEdited = (blob) => {
    setEditingFile(null);
    setTextBlob(blob);
  };

  const handleTextDone = (blob, caption) => {
    setTextBlob(null);
    setMusicStep({ blob, caption, initialMusic: songToUse });
    setSongToUse(null);
  };

  const handlePublish = async (music) => {
    const step = musicStep;
    const { blob, caption } = step;
    // Punto 107, parte 5A: si se llegó al límite de envío, el paso de
    // música queda abierto con el aviso (no se pierden la foto, el texto
    // ni la canción elegida) y se puede volver a tocar "Publicar".
    setPublishing(true);
    try {
      await prepareHourlyLimit(currentUid, "moment");
    } catch (err) {
      if (err instanceof SendLimitError) {
        setMusicStep({ ...step, notice: sendLimitMessage(t, err) });
        setPublishing(false);
        return;
      }
      // Sin conexión u otro error al leer el límite: sigue y publishMoment
      // lo vuelve a intentar (y avisa si falla).
    }
    setMusicStep(null);
    try {
      await publishMoment(currentUid, blob, myIndex, caption, music);
      setMessage({
        text: myProfile?.isPrivate ? t("moments.privateNotice") : t("moments.published"),
        isError: !!myProfile?.isPrivate,
      });
    } catch (err) {
      if (err instanceof SendLimitError) {
        // Casi nunca llega aquí (se revisó arriba): se vuelve a abrir el
        // paso de música con la misma foto y el mismo texto.
        setMusicStep({ ...step, notice: sendLimitMessage(t, err) });
        return;
      }
      let text;
      if (err instanceof MomentLimitError) {
        text = t("moments.limitReached", { max: MAX_ACTIVE_MOMENTS });
      } else if (err instanceof MomentTimeoutError) {
        text = err.stage === "save" ? t("moments.errorSlowSave") : t("moments.errorSlowUpload");
      } else {
        text = t("moments.errorPublish");
      }
      // Queda en la consola para diagnosticar reportes desde el celular.
      console.error("No se pudo publicar el momento:", err?.code || err?.message || err);
      setMessage({ text, isError: true });
    } finally {
      setPublishing(false);
    }
  };

  // Recorte listo: se prepara y se publica solo (videoJob.js). El id del
  // momento se elige aquí, como el del post del Muro.
  // Parte 6: el video se empieza a preparar YA, mientras se escribe el
  // texto encima (sobre un cuadro del video); al tocar "Publicar" queda
  // marcado para publicarse solo apenas esté listo.
  // `look` (punto 105): el filtro elegido, o null; `frame` ya viene con él.
  const handleTrimConfirm = ({ start, end, frame, look }) => {
    const file = trimVideo;
    // Punto 144: la canción de "Usar esta canción" pasa al paso de música
    // del video (MomentMusicStep la ajusta al largo del video).
    const initialMusic = songToUse;
    const maxSeconds = trimMaxSeconds;
    setTrimVideo(null);
    setSongToUse(null);
    if (!file) return;
    if (myMoments.length >= MAX_ACTIVE_MOMENTS) {
      setMessage({ text: t("moments.limitReached", { max: MAX_ACTIVE_MOMENTS }), isError: true });
      return;
    }
    setMessage(null);
    momentVideoUid = currentUid;
    const momentId = doc(collection(db, "moments")).id;
    startVideoJob(VIDEO_DEST_MOMENT, file, { start, end, maxSeconds, look });
    // Punto 133: el tramo de la música dura lo que el video, en segundos
    // enteros hacia arriba (así nunca pasa del largo de la canción).
    const segmentSec = Math.max(1, Math.ceil(end - start));
    // Sin cuadro de fondo (no se pudo sacar): sin texto, directo a la música.
    if (frame) setVideoText({ frame, momentId, segmentSec, initialMusic });
    else setVideoMusic({ frame: null, momentId, segmentSec, initialMusic, caption: "", texts: [] });
  };

  // Después del texto, el paso de música del video (punto 133).
  const handleVideoTextDone = (_blob, caption, texts) => {
    const step = videoText;
    setVideoText(null);
    if (!step) return;
    setVideoMusic({ ...step, caption, texts });
  };

  // Cancelar el texto descarta también el video que se estaba preparando.
  const handleVideoTextCancel = () => {
    setVideoText(null);
    clearVideoJob(VIDEO_DEST_MOMENT);
  };

  // "Publicar" del paso de música: se publica solo apenas el video esté
  // listo, con la música, el sonido original y la casilla de permiso.
  const handleVideoMusicPublish = (music, { originalMuted, rightsConfirmed }) => {
    const step = videoMusic;
    setVideoMusic(null);
    if (!step) return;
    publishVideoWhenReady(VIDEO_DEST_MOMENT, {
      uid: currentUid,
      momentId: step.momentId,
      caption: step.caption,
      texts: step.texts,
      music,
      originalMuted,
      rightsConfirmed,
    });
  };

  const handleVideoMusicCancel = () => {
    setVideoMusic(null);
    clearVideoJob(VIDEO_DEST_MOMENT);
  };

  // unlockMomentMusic: play() de la música en este mismo toque, que es lo
  // que el iPhone exige para que después suene sola (punto 125).
  const openViewer = (uid) => {
    unlockMomentMusic();
    setViewer({ authorUids: queue, startIndex: queue.indexOf(uid) });
  };

  return (
    <div style={styles.strip}>
      <div style={styles.row} {...stripStill}>
        <div style={styles.item}>
          <div
            ref={addAnchorRef}
            className={floatClass}
            style={floatStyle(0, floatPaused)}
            onClick={hasMine ? () => openViewer(currentUid) : () => startAdd()}
            role="button"
            aria-label={hasMine ? t("moments.viewMine") : t("moments.add")}
          >
            <IdentityAvatar
              behind
              uid={currentUid}
              name={myProfile?.displayName}
              identity={myProfile?.identity}
              symbol={myProfile?.symbol}
              photoURL={myProfile?.photoURL}
              size="lg"
              momentRing={hasMine ? "seen" : null}
            />
            <button
              type="button"
              style={styles.addBadge(addHover)}
              onClick={(e) => {
                e.stopPropagation();
                startAdd();
              }}
              onMouseEnter={() => setAddHover(true)}
              onMouseLeave={() => setAddHover(false)}
              aria-label={t("moments.add")}
              title={t("moments.add")}
            >
              +
            </button>
          </div>
          <span style={styles.label}>
            {publishing || videoJob.status === "uploading" ? t("moments.publishing") : t("moments.yours")}
          </span>
        </div>

        {authors.map((a, i) => {
          const user = allUsers.find((u) => u.uid === a.uid);
          return (
            <button key={a.uid} type="button" style={styles.item} onClick={() => openViewer(a.uid)}>
              <div className={floatClass} style={floatStyle(i + 1, floatPaused)}>
                <IdentityAvatar
                  behind
                  uid={a.uid}
                  name={user?.displayName}
                  identity={user?.identity}
                  symbol={user?.symbol}
                  photoURL={user?.photoURL}
                  size="lg"
                  momentRing={a.state}
                />
              </div>
              <span style={styles.label}>{user?.displayName || ""}</span>
            </button>
          );
        })}
      </div>

      <MomentVideoStatus />

      {message && <p style={styles.message(message.isError)}>{message.text}</p>}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        style={{ display: "none" }}
        onChange={handleFile}
      />

      <MediaPickerMenu
        open={pickerOpen}
        anchorEl={addAnchorRef.current}
        onClose={closePicker}
        ariaLabel={t("moments.add")}
        items={[
          { key: "library", icon: "library", label: t("media.pickLibrary"), onSelect: () => openPicker("gallery") },
          { key: "photo", icon: "photo", label: t("media.takePhoto"), onSelect: () => openPicker("photo") },
          // También con "Usar esta canción" (punto 144).
          { key: "video", icon: "video", label: t("media.recordVideo"), onSelect: () => openPicker("video") },
        ]}
      />

      {trimVideo && (
        <VideoTrimmer
          file={trimVideo}
          maxSeconds={trimMaxSeconds}
          withFrame
          withFilters
          onConfirm={handleTrimConfirm}
          onCancel={handleTrimCancel}
        />
      )}

      {videoText && (
        // Parte 6: el texto encima del video, sobre un cuadro del video. No
        // se quema (burnIn false): se guarda como dato y lo dibuja el visor.
        <MomentTextEditor
          blob={videoText.frame}
          isPrivate={!!myProfile?.isPrivate}
          burnIn={false}
          confirmLabel={t("momentText.next")}
          onConfirm={handleVideoTextDone}
          onCancel={handleVideoTextCancel}
          onError={() => handleVideoTextDone(null, "", [])}
        />
      )}

      {editingFile && (
        <ImageEditor
          file={editingFile}
          maxSize={MOMENT_MAX_SIZE}
          withFilters
          onConfirm={handleEdited}
          onCancel={cancelPhoto}
          onError={() => {
            setEditingFile(null);
            setMessage({ text: t("image.errorRead"), isError: true });
          }}
        />
      )}

      {textBlob && (
        <MomentTextEditor
          blob={textBlob}
          isPrivate={!!myProfile?.isPrivate}
          onConfirm={handleTextDone}
          onCancel={cancelPhoto}
          onError={() => {
            setTextBlob(null);
            setMessage({ text: t("image.errorRead"), isError: true });
          }}
        />
      )}

      {musicStep && (
        <Suspense fallback={<div style={styles.stepLoading}>{t("moments.loading")}</div>}>
          <MomentMusicStep
            blob={musicStep.blob}
            initialMusic={musicStep.initialMusic}
            publishing={publishing}
            notice={musicStep.notice || null}
            onPublish={handlePublish}
            onCancel={() => setMusicStep(null)}
          />
        </Suspense>
      )}

      {videoMusic && (
        // Punto 133: música del video, sonido original y casilla de permiso.
        <Suspense fallback={<div style={styles.stepLoading}>{t("moments.loading")}</div>}>
          <MomentMusicStep
            blob={videoMusic.frame}
            video={{ segmentSec: videoMusic.segmentSec }}
            initialMusic={videoMusic.initialMusic}
            onPublish={handleVideoMusicPublish}
            onCancel={handleVideoMusicCancel}
          />
        </Suspense>
      )}

      {viewer && (
        <MomentViewer
          authorUids={viewer.authorUids}
          startIndex={viewer.startIndex}
          continueToNext
          onClose={() => setViewer(null)}
          onUseSong={handleUseSong}
        />
      )}
    </div>
  );
}
