import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { collection, doc, getDoc, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";
import Avatar from "./Avatar";
import { DEBUG } from "./debug";
import MomentDebugPanel from "./MomentDebugPanel";
import MomentViewersSheet from "./MomentViewersSheet";
import MomentDownloadSheet from "./MomentDownloadSheet";
import ReportButton from "./ReportButton";
import { useBlocksContext } from "./BlocksContext";
import { isBlockedEitherWay } from "./Blocks";
import { useAllUsersContext } from "./AllUsersContext";
import { useLanguage } from "./LanguageContext";
import { useMoments } from "./MomentsContext";
import { musicChanges, musicCredit, trackFileFor } from "./musicLibrary";
import { videoDownloadState } from "./momentVideoDownload";
import { isSoundMuted } from "./sound";
import { stopMomentMusic, useMomentMusic } from "./useMomentMusic";
import { useSavedPhoto } from "./photoStore";
import { usePauseAmbient } from "./ambientPause";
import { MOMENT_PHOTO_GROUP, momentPhotoStore, prepareMomentPhoto } from "./momentImages";
import {
  MAX_REPLY_LENGTH,
  MOMENT_DURATION_MS,
  deleteMoment,
  registerView,
  sendMomentReply,
  setMomentLike,
} from "./moments";
import { notify, timeAgo } from "./utils";
import { triggerStarRain } from "./StarRain";
import { videoPlaybackUrls } from "./videoStorage";
import { setFeedVideoSuspended } from "./feedVideo";
import { momentTextStyle } from "./MomentTextEditor";

/*
  MomentViewer
  ------------
  Visor de Momentos a pantalla completa (punto 66). Cada foto se muestra
  MOMENT_DURATION_MS (17 s) con una barra de progreso por momento arriba;
  los momentos de una persona pasan uno tras otro.

  - Tocar el tercio izquierdo retrocede, el resto avanza.
  - Mantener presionado (más de HOLD_MS) pausa; soltar sigue.
  - ✕ o Escape cierran; ← / → del teclado retroceden/avanzan.
  - El tiempo corre recién cuando la foto terminó de cargar: imgLoaded no
    es un estado aparte sino "loadedId === currentId", así que no hay que
    reiniciarlo al cambiar de momento (en iPhone, con la foto en caché, el
    onLoad llegaba antes que ese reinicio y el visor quedaba congelado).
    Además se mira img.complete al montar la foto y hay una red de
    seguridad (LOAD_RESCUE_MS / LOAD_GIVE_UP_MS).
  - Sin hueco al pasar de foto (punto 122): la última foto mostrada
    (shownPhoto) queda debajo, quieta, y la nueva va encima, invisible
    hasta que terminó de cargar y está decodificada (img.decode()); recién
    ahí aparece de golpe y corre el tiempo. También al pasar a la persona
    siguiente (en vez de "Cargando…"). La foto siguiente se precarga
    decodificada. Sin resaltado al tocar (WebkitTapHighlightColor): en
    Android se veía un destello azul sobre la foto al tocar para avanzar.
  - Fotos en el teléfono (punto 123, momentImages.js, igual que el Muro):
    la foto de un momento ya visto o precargado sale de IndexedDB y no se
    vuelve a descargar; la de internet se guarda al terminar de cargar. La
    siguiente se precarga: si ya está guardada se abre y se decodifica; si
    no, se baja y se guarda por detrás.
  - Si la pestaña pierde el foco o se oculta con la foto presionada, se
    suelta igual (iOS no siempre manda pointercancel).
  - En tus momentos, 🗑 los borra (pide confirmar, moments.js →
    deleteMoment); en los ajenos, "⋮" los reporta (ReportButton.jsx,
    targetType "moment"). Mientras está abierta la confirmación o el
    reporte, el tiempo se detiene y tocar la foto no avanza.
  - Descargar (punto 131): en tus momentos de foto con música, ⬇ abre
    MomentDownloadSheet, que arma el video (foto + música + marca de
    Pridethink + crédito) en el teléfono. Mientras está abierta, el tiempo
    y la música se detienen; al cerrarla o al cerrarse el visor (salir de
    la app) se cancela.
    Punto 137 (fase 2): también en tus momentos con video (con o sin
    música), trancado hasta la revisión de la fase 3 (momentVideoDownload.js).
    Un video que no llena la pantalla lleva detrás su mismo cuadro
    difuminado (canvas, sin franjas negras).
  - Quién vio (commit 5): al mostrarse un momento ajeno (no visto antes)
    te registra en moments/{id}/momentViewers (moments.js →
    registerView). En tus momentos, "👁 N" abre MomentViewersSheet con la
    lista en vivo; N cuenta solo a quienes aparecen en ella (sin bloqueos
    en ninguna dirección). La primera vez que miras un momento ajeno en
    este dispositivo se avisa que el autor puede ver quién lo vio.
  - Estrella (commit 6): en los momentos ajenos, ⭐ la pone o la quita
    (moments.js → setMomentLike, sobre tu propio documento de
    momentViewers, que se escucha en vivo); solo la primera estrella
    notifica al autor (notify tipo "momentLike"). En tus momentos el botón
    pasa a "👁 N · ⭐ M", con el mismo filtro de la lista. Al ponerla cae
    una lluvia de estrellas (punto 86, StarRain.jsx).
  - Responder (commit 7): en los momentos ajenos, el campo de abajo manda
    la respuesta como mensaje al chat con el autor (moments.js →
    sendMomentReply). Mientras el campo tiene el
    foco o se está enviando, el tiempo se pausa. Aunque tu perfil sea
    privado, el autor puede contestarte: al responder quedás en `writers`
    del chat (punto 84, commit 4), así que la conversación le aparece en
    la lista.
  - Música (punto 79, commit C): si el momento tiene `music`, suena ese
    tramo sincronizado con el tiempo del momento (useMomentMusic.js): se
    pausa con todo lo que pausa el tiempo y se detiene al avanzar o
    cerrar. Arriba se ve "♪ Título · Compositor" y un botón 🔊/🔇 que
    silencia solo la música de este visor (empieza silenciado si
    "Silenciar sonidos" está activo en el perfil). Si el navegador no deja
    reproducir solo, aparece "Toca para escuchar".
  - Diagnóstico: con ?debug=1 en la URL (debug.js) se ve encima de la
    foto MomentDebugPanel.jsx, con la carga de la foto, cada motivo de
    pausa, el tiempo y el estado del audio. Sin ese parámetro no cambia
    nada.

  Props:
  - `authorUids` (array): los autores en el orden de la tira.
  - `startIndex` (número): con qué autor empezar.
  - `continueToNext` (booleano): al terminar los momentos de un autor,
    pasar al siguiente de `authorUids` que tenga momentos sin ver
    (abierto desde la tira) o cerrar (abierto desde un perfil). Empieza
    siempre por el primer momento sin ver de cada autor.
  - `startMomentId` (opcional): abrir en ese momento del primer autor (lo
    usa App.js al tocar una notificación "momentLike"). Si ya no está
    activo, se muestra "Este momento ya no está disponible" (o, con
    `onUnavailable`, se llama a esa función: App.js cierra el visor y
    muestra el aviso sobre la pantalla de Avisos).
  - `starRainOnOpen` (opcional, punto 86): con `startMomentId`, cae una
    lluvia de estrellas (StarRain.jsx) una vez, cuando ese momento ya se
    muestra. App.js lo pone la primera vez que tocás una notificación
    "momentLike" (sin leer).
  - `onClose()` (obligatoria).

  Los ids salen de MomentsContext (momentIndex) y cada momento se lee de a
  uno por id (getDoc) — nunca con una consulta, ver firestore.rules. Si un
  momento ya no se puede leer (venció, se borró, o cambió la privacidad
  o el bloqueo en el medio), simplemente se salta.

  Colores fijos a propósito (mismo criterio que ImageViewer.jsx): el fondo
  negro, las barras y el texto blanco tienen que verse sobre CUALQUIER
  foto, sin importar el tema activo.
*/

const HOLD_MS = 200;
// Red de seguridad de la carga de la foto (Safari a veces no avisa): si a
// los LOAD_RESCUE_MS la foto ya está completa y el tiempo no arrancó, se
// da por cargada; si a los LOAD_GIVE_UP_MS sigue sin cargar, se pasa al
// siguiente momento.
const LOAD_CHECK_MS = 500;
const LOAD_RESCUE_MS = 1500;
const LOAD_GIVE_UP_MS = 10000;
const PREV_ZONE = 1 / 3;
// Punto 137: fondo difuminado detrás del video (un canvas de 1/20 del
// escenario, redibujado cada 100 ms).
const BACKDROP_SCALE = 20;
const BACKDROP_EVERY_MS = 100;
const VIEWERS_NOTICE_KEY = "pt-moment-viewers-notice";

// El aviso de "el autor ve quién vio" se muestra una vez por dispositivo.
// localStorage puede fallar (modo privado): en ese caso se muestra igual.
function viewersNoticeSeen() {
  try {
    return localStorage.getItem(VIEWERS_NOTICE_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberViewersNotice() {
  try {
    localStorage.setItem(VIEWERS_NOTICE_KEY, "1");
  } catch {
    // sin almacenamiento: el aviso vuelve a salir la próxima vez
  }
}

const styles = {
  overlay: {
    position: "fixed",
    inset: 0,
    background: "#000",
    zIndex: 60,
    display: "flex",
    justifyContent: "center",
    // Sin el resaltado al tocar: Chrome en Android pintaba un destello azul
    // sobre toda la foto al tocar para avanzar. Se hereda a todo el visor.
    WebkitTapHighlightColor: "transparent",
  },
  column: {
    position: "relative",
    width: "100%",
    maxWidth: "520px",
    height: "100%",
    display: "flex",
    flexDirection: "column",
  },
  bars: {
    display: "flex",
    gap: "4px",
    padding: "10px 12px 0",
  },
  barTrack: {
    flex: 1,
    height: "3px",
    borderRadius: "2px",
    background: "rgba(255,255,255,0.35)",
    overflow: "hidden",
  },
  barFill: (fraction) => ({
    width: `${Math.min(1, Math.max(0, fraction)) * 100}%`,
    height: "100%",
    background: "#fff",
  }),
  header: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "10px 12px",
    color: "#fff",
  },
  headerText: { flex: 1, minWidth: 0 },
  name: {
    margin: 0,
    fontSize: "14px",
    fontWeight: 700,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  time: { margin: 0, fontSize: "12px", color: "rgba(255,255,255,0.7)" },
  // El crédito de la música (punto 119) es un botón: abre la tarjeta con
  // los enlaces de la canción y su licencia.
  musicLabel: (hover) => ({
    display: "block",
    maxWidth: "100%",
    margin: "1px 0 0",
    padding: 0,
    border: "none",
    background: "none",
    fontFamily: "inherit",
    fontSize: "12px",
    textAlign: "left",
    color: hover ? "#fff" : "rgba(255,255,255,0.85)",
    textDecoration: hover ? "underline" : "none",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    cursor: "pointer",
  }),
  creditLine: { margin: "0 0 8px", fontSize: "13px", lineHeight: 1.45, textAlign: "left" },
  creditSmall: { margin: "0 0 8px", fontSize: "12px", lineHeight: 1.45, textAlign: "left", color: "rgba(255,255,255,0.75)" },
  creditLink: { color: "#fff", fontWeight: 600, textDecoration: "underline", wordBreak: "break-word" },
  tapToListen: (hover) => ({
    position: "absolute",
    top: "84px",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 2,
    padding: "8px 16px",
    borderRadius: "999px",
    border: "1px solid rgba(255,255,255,0.4)",
    background: hover ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.6)",
    color: "#fff",
    fontSize: "14px",
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
  }),
  iconBtn: (hover) => ({
    width: "40px",
    height: "40px",
    borderRadius: "50%",
    border: "1px solid rgba(255,255,255,0.3)",
    background: hover ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.4)",
    color: "#fff",
    fontSize: "20px",
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    flexShrink: 0,
  }),
  stage: {
    position: "relative", // para el texto encima del video (parte 6)
    flex: 1,
    minHeight: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    touchAction: "none",
    userSelect: "none",
    WebkitUserSelect: "none",
    WebkitTouchCallout: "none",
    WebkitTapHighlightColor: "transparent",
    cursor: "pointer",
  },
  image: {
    maxWidth: "100%",
    maxHeight: "100%",
    objectFit: "contain",
    display: "block",
    pointerEvents: "none",
  },
  // La foto que llega: encima de la anterior, invisible hasta estar lista
  // para dibujarse (ver "Sin hueco al pasar de foto").
  incomingImage: (ready) => ({
    maxWidth: "100%",
    maxHeight: "100%",
    objectFit: "contain",
    display: "block",
    pointerEvents: "none",
    position: "relative",
    zIndex: 1,
    opacity: ready ? 1 : 0,
  }),
  // La foto anterior, quieta debajo, mientras la nueva se prepara.
  previousLayer: {
    position: "absolute",
    inset: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    pointerEvents: "none",
  },
  status: { color: "rgba(255,255,255,0.7)", fontSize: "14px" },
  hiddenVideo: { display: "none" },
  // Punto 137: el video encima de su fondo difuminado (posicionado, para
  // quedar sobre el canvas de atrás; el texto va después y queda encima).
  videoOnBackdrop: {
    maxWidth: "100%",
    maxHeight: "100%",
    objectFit: "contain",
    display: "block",
    pointerEvents: "none",
    position: "relative",
  },
  // Fondo difuminado detrás del video (sin franjas negras): un canvas chico
  // con el cuadro actual, agrandado a todo el escenario. Se dibuja en el
  // canvas, nada de CSS filter ni backdrop-filter.
  videoBackdrop: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    display: "block",
    pointerEvents: "none",
  },
  // Texto encima del video (punto 102, parte 6): un recuadro del tamaño
  // del video, centrado como él; los toques pasan al escenario.
  textLayer: (box) => ({
    position: "absolute",
    left: "50%",
    top: "50%",
    width: `${box.w}px`,
    height: `${box.h}px`,
    transform: "translate(-50%, -50%)",
    overflow: "hidden",
    pointerEvents: "none",
  }),
  reportBtn: {
    width: "40px",
    height: "40px",
    border: "1px solid rgba(255,255,255,0.3)",
    background: "rgba(0,0,0,0.4)",
    color: "#fff",
    fontSize: "20px",
  },
  // Tarjetas del visor (crédito de la música, borrar, avisos). zIndex por
  // encima de la foto (incomingImage usa 1, punto 122) y del botón "Toca
  // para escuchar" (2): sin él, la foto tapaba la tarjeta. Si no entra
  // entera, se desplaza adentro en vez de salirse por arriba.
  confirm: {
    position: "absolute",
    zIndex: 5,
    left: "12px",
    right: "12px",
    bottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
    maxHeight: "calc(100% - 32px - env(safe-area-inset-bottom, 0px))",
    overflowY: "auto",
    WebkitOverflowScrolling: "touch",
    boxSizing: "border-box",
    padding: "14px",
    borderRadius: "16px",
    background: "rgba(20,20,20,0.92)",
    border: "1px solid rgba(255,255,255,0.2)",
    color: "#fff",
    fontSize: "14px",
    textAlign: "center",
  },
  confirmText: { margin: "0 0 12px" },
  footer: {
    display: "flex",
    justifyContent: "center",
    padding: "8px 12px 14px",
    minHeight: "40px",
  },
  likeBtn: (liked, hover) => ({
    flexShrink: 0,
    width: "44px",
    height: "44px",
    borderRadius: "50%",
    border: "1px solid rgba(255,255,255,0.3)",
    background: hover ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.4)",
    color: "#fff",
    fontSize: liked ? "22px" : "24px",
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  }),
  replyRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    width: "100%",
  },
  replyInput: {
    flex: 1,
    minWidth: 0,
    height: "44px",
    boxSizing: "border-box",
    padding: "0 16px",
    borderRadius: "999px",
    border: "1px solid rgba(255,255,255,0.4)",
    background: "rgba(0,0,0,0.4)",
    color: "#fff",
    fontSize: "14px",
    fontFamily: "inherit",
    outline: "none",
  },
  sendBtn: (hover, disabled) => ({
    height: "44px",
    padding: "0 16px",
    borderRadius: "999px",
    border: "none",
    background: "var(--accent)",
    opacity: disabled ? "var(--disabled-opacity)" : hover ? 0.85 : 1, // punto 83
    color: "var(--bg)",
    fontSize: "14px",
    fontWeight: 600,
    cursor: disabled ? "default" : "pointer",
    flexShrink: 0,
  }),
  replyNote: (isError) => ({
    margin: "0 12px 6px",
    fontSize: "12px",
    textAlign: "center",
    // --veil-error-text (punto 83): --accent2 salvo en Pinky, cuyo rosa
    // oscuro no se lee sobre el negro del visor.
    color: isError ? "var(--veil-error-text)" : "rgba(255,255,255,0.8)",
  }),
  viewersBtn: (hover) => ({
    padding: "8px 16px",
    borderRadius: "999px",
    border: "1px solid rgba(255,255,255,0.3)",
    background: hover ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.4)",
    color: "#fff",
    fontSize: "14px",
    fontWeight: 600,
    cursor: "pointer",
  }),
  // El botón de borrar y el error usan --accent2, como el resto de los
  // errores de la app (sobre el panel oscuro fijo de arriba).
  confirmError: { margin: "0 0 12px", color: "var(--veil-error-text)", fontSize: "13px" },
  confirmRow: { display: "flex", gap: "10px" },
  confirmBtn: (danger, hover) => ({
    flex: 1,
    padding: "10px",
    borderRadius: "12px",
    border: danger ? "none" : "1px solid rgba(255,255,255,0.3)",
    background: danger ? "var(--accent2)" : hover ? "rgba(255,255,255,0.15)" : "transparent",
    opacity: danger && hover ? 0.85 : 1,
    color: danger ? "var(--bg)" : "#fff",
    fontSize: "14px",
    fontWeight: 600,
    cursor: "pointer",
  }),
  // "♪ Usar esta canción" en la tarjeta de música: el botón principal, con
  // el acento del tema.
  useSongBtn: (hover) => ({
    flex: 1,
    padding: "10px",
    borderRadius: "12px",
    border: "none",
    background: hover ? "var(--accent2)" : "var(--accent)",
    color: "var(--bg)",
    fontSize: "14px",
    fontWeight: 700,
    cursor: "pointer",
  }),
};

export default function MomentViewer({
  authorUids,
  startIndex = 0,
  continueToNext = false,
  startMomentId,
  starRainOnOpen = false,
  onClose,
  onUnavailable,
  onUseSong,
}) {
  const { t, language } = useLanguage();
  // Punto 146: el fondo animado de Classic, en pausa con el visor abierto.
  usePauseAmbient(true);
  const {
    currentUid,
    myIndex,
    getVisibleMoments,
    getMomentState,
    getFirstUnseenIndex,
    hasSeen,
    markSeen,
    flushSeen,
  } = useMoments();
  const allUsers = useAllUsersContext();
  const { blockedByMe, blockedMe } = useBlocksContext();

  const [authorPos, setAuthorPos] = useState(startIndex);
  const [moments, setMoments] = useState(null); // null = cargando
  const [momentPos, setMomentPos] = useState(0);
  const [loadedId, setLoadedId] = useState(null); // id del momento cuya foto terminó de cargar
  // La última foto que se terminó de mostrar ({ id, src }): queda debajo
  // mientras la siguiente se prepara (sin hueco al pasar de foto).
  const [shownPhoto, setShownPhoto] = useState(null);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [closeHover, setCloseHover] = useState(false);
  const [deleteHover, setDeleteHover] = useState(false);
  // Descargar como video (punto 131).
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [downloadHover, setDownloadHover] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const [cancelHover, setCancelHover] = useState(false);
  const [yesHover, setYesHover] = useState(false);
  const [viewerDocs, setViewerDocs] = useState([]); // momentViewers del momento actual (solo los míos)
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewersHover, setViewersHover] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noticeHover, setNoticeHover] = useState(false);
  // Tarjeta del crédito de la música (punto 119).
  const [creditOpen, setCreditOpen] = useState(false);
  const [creditHover, setCreditHover] = useState(null); // "label" | "use" | "close"
  const [myView, setMyView] = useState(undefined); // mi documento de momentViewers: undefined = cargando, null = no existe
  const [likeBusy, setLikeBusy] = useState(false);
  const [likeHover, setLikeHover] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replyFocused, setReplyFocused] = useState(false);
  const [replySending, setReplySending] = useState(false);
  const [replyStatus, setReplyStatus] = useState(null); // null | "sent" | "error"
  const [sendHover, setSendHover] = useState(false);
  // Música (punto 79): solo de este visor; arranca como "Silenciar sonidos".
  const [musicMuted, setMusicMuted] = useState(() => isSoundMuted());
  const [muteHover, setMuteHover] = useState(false);
  const [tapHover, setTapHover] = useState(false);
  // Video (punto 102, parte 5): sonido del video, igual que la música
  // (arranca como "Silenciar sonidos"). videoNeedsTap: el navegador no dejó
  // sonar (o ni siquiera arrancar) sin un toque.
  const [videoMuted, setVideoMuted] = useState(() => isSoundMuted());
  const [videoNeedsTap, setVideoNeedsTap] = useState(null); // null | "sound" | "play"
  // Punto 133: el video está sonando de verdad ("playing", no esperando ni
  // en pausa). La música de un momento con video sigue esto.
  const [videoPlaying, setVideoPlaying] = useState(false);

  const elapsedRef = useRef(0);
  const holdTimerRef = useRef(null);
  const heldRef = useRef(false);
  const blockedRef = useRef(false);
  const replyInputRef = useRef(null);
  const startMomentRef = useRef(startMomentId); // se usa una sola vez, en el primer autor
  // Punto 86: lluvia pendiente para el momento de la notificación (una vez).
  const starRainPendingRef = useRef(starRainOnOpen && !!startMomentId);
  const imgRef = useRef(null); // la foto actual (para img.complete)
  // UN solo <video> para todo el visor (punto 102, parte 5): se le cambia
  // el src al pasar de momento. En Safari el permiso de sonar es de cada
  // elemento (punto 101, parte 1): reusándolo, una vez que suena, los
  // siguientes momentos con video también suenan solos.
  const videoRef = useRef(null);
  // Punto 137: el canvas del fondo difuminado detrás del video.
  const backdropRef = useRef(null);
  // Tamaño del escenario (parte 6): para saber dónde queda el video en
  // pantalla y dibujar su texto encima en el mismo lugar.
  const [stageSize, setStageSize] = useState(null);
  const stageObserverRef = useRef(null);
  const stageRef = useCallback((node) => {
    if (stageObserverRef.current) {
      stageObserverRef.current();
      stageObserverRef.current = null;
    }
    if (!node) return;
    const measure = () => setStageSize({ w: node.clientWidth, h: node.clientHeight });
    measure();
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(measure);
      ro.observe(node);
      stageObserverRef.current = () => ro.disconnect();
    } else {
      window.addEventListener("resize", measure);
      stageObserverRef.current = () => window.removeEventListener("resize", measure);
    }
  }, []);
  // Solo diagnóstico (?debug=1).
  const debugRef = useRef({ rescuedAtMount: 0, rescuedLater: 0, gaveUp: 0, events: [] });
  const timerRunningRef = useRef(false);
  const debugLog = useCallback((what) => {
    if (!DEBUG) return;
    const events = debugRef.current.events;
    events.push(`${(performance.now() / 1000).toFixed(2)} ${what}`);
    if (events.length > 8) events.shift();
  }, []);

  const authorUid = authorUids[authorPos];
  const author = allUsers.find((u) => u.uid === authorUid);
  const current = moments ? moments[momentPos] : null;
  const currentId = current ? current.id : null;
  const isMine = authorUid === currentUid;
  const imgLoaded = !!currentId && loadedId === currentId;
  // Punto 123: la foto sale del teléfono si ya está guardada
  // (momentImages.js); mientras se lee (milisegundos) "reading" es true y
  // sigue a la vista la foto anterior. Si no está, de internet, y al
  // terminar de cargar se guarda (onLoaded).
  const momentPhotoURL = current && !current.video ? current.imageURL : null;
  const photo = useSavedPhoto(momentPhotoStore, currentUid, MOMENT_PHOTO_GROUP, currentId, momentPhotoURL);
  // Punto 102: momento con video todavía sin aprobar (o rechazado): un
  // aviso (solo lo ve su autor). Aprobado: se reproduce (parte 5) y el
  // tiempo lo marca el video, no el temporizador de 17 s.
  const videoNotReady = !!current?.video && current.video.status !== "approved";
  const videoUrls = current?.video && !videoNotReady ? videoPlaybackUrls(current.video) : null;
  const isVideoMoment = !!videoUrls;
  // Punto 133: video al que se le quitó el sonido original (el archivo ya
  // no tiene audio; se reproduce siempre en silencio).
  const originalMuted = isVideoMoment && current.originalMuted === true;
  // Sin hueco al pasar de foto: mientras la foto nueva no está lista (o
  // mientras se leen los momentos de la persona siguiente), la anterior
  // sigue a la vista debajo. No con video ni con el aviso de "ya no está".
  const showPrevious =
    !!shownPhoto &&
    shownPhoto.id !== currentId &&
    !unavailable &&
    !(current && (isVideoMoment || videoNotReady || imgLoaded));
  // Texto encima del video (parte 6): el recuadro donde se ve el video. El
  // <video> se achica para entrar (maxWidth/maxHeight 100 %) pero no se
  // agranda, igual que la foto; las medidas son las del video publicado.
  let videoBox = null;
  if (isVideoMoment && stageSize && Array.isArray(current.texts) && current.texts.length > 0) {
    const vw = current.video.width;
    const vh = current.video.height;
    if (vw > 0 && vh > 0) {
      const scale = Math.min(1, stageSize.w / vw, stageSize.h / vh);
      videoBox = { w: vw * scale, h: vh * scale };
    }
  }
  const me = allUsers.find((u) => u.uid === currentUid);
  // Con la confirmación de borrar, el reporte, la lista de quién vio, el
  // aviso, el crédito de la música o la descarga abiertos, o mientras
  // escribes una respuesta, todo se detiene.
  const dialogOpen =
    reportOpen ||
    confirmDelete ||
    viewersOpen ||
    noticeOpen ||
    creditOpen ||
    downloadOpen ||
    replyFocused ||
    replySending;

  // La lista de quién vio, con el mismo filtro que el número del botón:
  // solo personas que existen y sin bloqueo en ninguna dirección.
  const viewers = useMemo(() => {
    const usersMap = {};
    allUsers.forEach((u) => {
      usersMap[u.uid] = u;
    });
    return viewerDocs
      .filter((v) => usersMap[v.uid] && !isBlockedEitherWay(blockedByMe, blockedMe, v.uid))
      .map((v) => ({ ...v, user: usersMap[v.uid] }));
  }, [viewerDocs, allUsers, blockedByMe, blockedMe]);
  const likeCount = viewers.filter((v) => v.liked).length;

  // Desde la tira: el siguiente autor que todavía tenga algo sin ver.
  // Desde un perfil (continueToNext false): cerrar.
  const goNextAuthor = () => {
    const nextPos = continueToNext
      ? authorUids.findIndex((uid, i) => i > authorPos && getMomentState(uid) === "unseen")
      : -1;
    if (nextPos !== -1) setAuthorPos(nextPos);
    else onClose();
  };

  const next = () => {
    if (moments && momentPos < moments.length - 1) setMomentPos(momentPos + 1);
    else goNextAuthor();
  };

  const prev = () => {
    if (momentPos > 0) setMomentPos(momentPos - 1);
    else if (continueToNext && authorPos > 0) setAuthorPos(authorPos - 1);
    else {
      elapsedRef.current = 0;
      setProgress(0);
      // Momento con video (punto 102): vuelve al principio, y su música
      // también (punto 133).
      if (videoRef.current && videoRef.current.getAttribute("src")) {
        videoRef.current.currentTime = 0;
        music.restart();
      }
    }
  };

  // Los handlers del teclado y del temporizador viven fuera del render:
  // se leen desde un ref para usar siempre la versión con el estado actual.
  const actionsRef = useRef({ next, prev, onClose, dialogOpen });
  actionsRef.current = { next, prev, onClose, dialogOpen };

  const nextMoment = moments ? moments[momentPos + 1] : null;
  // En un momento con video (punto 133) la música suena solo mientras el
  // video suena de verdad, y su tramo dura lo que el video.
  const musicRunning = isVideoMoment
    ? videoPlaying && !paused && !dialogOpen
    : !!current && imgLoaded && !paused && !dialogOpen;
  const music = useMomentMusic({
    momentId: currentId,
    music: current?.music,
    nextMusic: nextMoment?.music,
    running: musicRunning,
    elapsedRef,
    muted: musicMuted,
    segmentSec: isVideoMoment && current.video.duration > 0 ? current.video.duration : undefined,
  });
  // El crédito lo arma la app desde la ficha (el momento guarda solo el id):
  // nadie lo puede quitar ni cambiar.
  const musicTitle = music.track ? musicCredit(music.track, language, t) : "";
  // Descargar como video (punto 131): solo el autor, en un momento de foto
  // con música cuya pista existe. El crédito va dentro del video (fuera de
  // la app no está la tarjeta), con creditExtra si la ficha lo pide.
  const canDownloadPhoto = !!current && isMine && !!music.track && !current.video;
  // Punto 137 (fase 2): un momento con video propio, con o sin música. La
  // descarga queda trancada hasta la revisión de la fase 3
  // (momentVideoDownload.js): "hidden" = sin botón.
  const videoDownload = isVideoMoment && isMine ? videoDownloadState(current, currentUid) : "hidden";
  const canDownloadVideo = videoDownload !== "hidden";
  const canDownload = canDownloadPhoto || canDownloadVideo;
  const downloadCredit = music.track
    ? musicTitle + (music.track.creditExtra ? ` · ${music.track.creditExtra}` : "")
    : "";

  // Al cambiar de autor: leer sus momentos de a uno por id. Se toma la
  // lista de ids de ESE momento (no se sigue en vivo) para que la
  // secuencia no cambie mientras se mira. Cada momento guarda el createdAt
  // de su entrada del índice (indexCreatedAt), que es con lo que se
  // marcan los vistos (MomentsContext). Empieza en el primero sin ver.
  // Al irse de este autor (o cerrar) se guardan los vistos.
  useEffect(() => {
    let cancelled = false;
    setMoments(null);
    setMomentPos(0);
    const entries = getVisibleMoments(authorUid);
    Promise.all(
      entries.map((e) =>
        getDoc(doc(db, "moments", e.id))
          .then((snap) => (snap.exists() ? { id: snap.id, ...snap.data(), indexCreatedAt: e.createdAt } : null))
          .catch(() => null)
      )
    ).then((docs) => {
      if (cancelled) return;
      const readable = docs.filter(Boolean);
      const wanted = startMomentRef.current;
      startMomentRef.current = null;
      if (wanted) {
        // Desde una notificación: ese momento puntual, o el aviso si venció.
        const pos = readable.findIndex((m) => m.id === wanted);
        if (pos === -1) {
          // Con onUnavailable (App.js) el visor se cierra y el aviso queda
          // abajo, sobre Avisos; sin él, el aviso se ve acá adentro.
          if (onUnavailable) onUnavailable();
          else setUnavailable(true);
        } else {
          setMomentPos(pos);
          setMoments(readable);
        }
      } else if (readable.length === 0) actionsRef.current.next();
      else {
        setMomentPos(getFirstUnseenIndex(authorUid, readable.map((m) => ({ createdAt: m.indexCreatedAt }))));
        setMoments(readable);
      }
    });
    return () => {
      cancelled = true;
      flushSeen();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorUid]);

  // Cada momento nuevo arranca de cero y espera a que su foto cargue.
  // (imgLoaded no se toca: depende del id, ver arriba.)
  useEffect(() => {
    elapsedRef.current = 0;
    setProgress(0);
    setConfirmDelete(false);
    setDeleteError(false);
    setViewersOpen(false);
    setDownloadOpen(false);
    setReplyText("");
    setReplyStatus(null);
  }, [currentId]);

  // La foto puede estar completa (caché) antes de que llegue o se escuche
  // su onLoad: se mira apenas se monta.
  useEffect(() => {
    const img = imgRef.current;
    if (!currentId || !img || !img.complete || img.naturalWidth === 0) return;
    setLoadedId((prevId) => {
      if (prevId !== currentId) {
        debugRef.current.rescuedAtMount++;
        debugLog("foto completa al montar");
      }
      return currentId;
    });
  }, [currentId, debugLog]);

  // Red de seguridad: nunca dejar el visor congelado esperando la foto.
  useEffect(() => {
    if (!currentId || imgLoaded) return;
    const shownAt = performance.now();
    const id = setInterval(() => {
      const waited = performance.now() - shownAt;
      const img = imgRef.current;
      const video = videoRef.current;
      // Video (punto 102): con datos para mostrar el primer cuadro.
      const videoReady = isVideoMoment && video && video.readyState >= 2;
      if (waited >= LOAD_RESCUE_MS && (videoReady || (img && img.complete && img.naturalWidth > 0))) {
        debugRef.current.rescuedLater++;
        debugLog("red de seguridad: foto completa → arranca");
        setLoadedId(currentId);
      } else if (waited >= LOAD_GIVE_UP_MS && !actionsRef.current.dialogOpen) {
        clearInterval(id);
        debugRef.current.gaveUp++;
        debugLog("red de seguridad: no cargó en 10 s → siguiente");
        actionsRef.current.next();
      }
    }, LOAD_CHECK_MS);
    return () => clearInterval(id);
  }, [currentId, imgLoaded, isVideoMoment, debugLog]);

  // En mis momentos: quién lo vio, en vivo, el más reciente primero.
  useEffect(() => {
    setViewerDocs([]);
    if (!currentId || !isMine) return;
    const unsub = onSnapshot(
      collection(db, "moments", currentId, "momentViewers"),
      (snap) => {
        const list = snap.docs.map((d) => ({ uid: d.id, viewedAt: d.data().viewedAt, liked: d.data().liked === true }));
        list.sort((a, b) => (b.viewedAt?.toMillis?.() || 0) - (a.viewedAt?.toMillis?.() || 0));
        setViewerDocs(list);
      },
      () => setViewerDocs([])
    );
    return unsub;
  }, [currentId, isMine]);

  // En momentos ajenos: mi propio documento de momentViewers, para saber
  // si ya le di la estrella (y si ya existe el documento).
  useEffect(() => {
    setMyView(undefined);
    if (!currentId || isMine || !currentUid) return;
    const unsub = onSnapshot(
      doc(db, "moments", currentId, "momentViewers", currentUid),
      (snap) => setMyView(snap.exists() ? snap.data() : null),
      () => setMyView(null)
    );
    return unsub;
  }, [currentId, isMine, currentUid]);

  // Un momento cuenta como visto apenas su foto se muestra. Si es ajeno y
  // no lo habías visto, además te registra en su lista de quién vio (y la
  // primera vez en este dispositivo, se avisa que el autor la ve).
  useEffect(() => {
    if (!imgLoaded || !current) return;
    if (!isMine) {
      if (!hasSeen(authorUid, current.indexCreatedAt)) registerView(currentUid, current.id, current.expireAt);
      if (!viewersNoticeSeen()) setNoticeOpen(true);
    }
    markSeen(authorUid, current.indexCreatedAt);
    // Punto 86: abierto desde una estrella sin leer → lluvia de estrellas
    // apenas se muestra ese momento (ya cargado, con el tiempo corriendo),
    // una sola vez aunque vuelvas a él.
    if (starRainPendingRef.current && current.id === startMomentId) {
      starRainPendingRef.current = false;
      triggerStarRain();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imgLoaded, currentId]);

  // Precarga la foto siguiente para que no haya espera al avanzar (punto
  // 123, momentImages.js): si ya está en el teléfono, se abre y se deja
  // decodificada (se guarda la referencia, para que el navegador no la
  // suelte); si no, se baja y se guarda en el teléfono, por detrás.
  const preparedRef = useRef(null);
  useEffect(() => {
    const following = moments && moments[momentPos + 1];
    if (!following || !currentUid) return undefined;
    let cancelled = false;
    prepareMomentPhoto(currentUid, following).then((img) => {
      if (!cancelled && img) preparedRef.current = img;
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moments, momentPos]);

  // Sin hueco al pasar de foto: la foto que ya se mostró queda guardada
  // para seguir debajo mientras la siguiente se prepara (la misma
  // dirección con la que se mostró: del teléfono o de internet).
  useEffect(() => {
    if (imgLoaded && current && momentPhotoURL && photo.src) {
      setShownPhoto({ id: current.id, src: photo.src });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imgLoaded, currentId]);

  // Punto 102: un momento con video sin aprobar no tiene foto que esperar;
  // el aviso cuenta como "cargado" para que el tiempo corra igual.
  useEffect(() => {
    if (current && videoNotReady) setLoadedId(current.id);
  }, [current, videoNotReady]);

  // Temporizador: corre solo con la foto cargada y sin pausa. En un momento
  // con video no se usa: el tiempo lo marca el video (ver abajo).
  // Con música (punto 125), espera a que suene ("playing") o 2 s como mucho
  // (music.ready, useMomentMusic.js).
  const musicReady = music.ready;
  useEffect(() => {
    if (!current || !imgLoaded || paused || dialogOpen || isVideoMoment || !musicReady) return;
    if (DEBUG) {
      timerRunningRef.current = true;
      debugLog("temporizador arranca");
    }
    let frame;
    const start = performance.now() - elapsedRef.current;
    const tick = (time) => {
      elapsedRef.current = time - start;
      if (elapsedRef.current >= MOMENT_DURATION_MS) {
        actionsRef.current.next();
        return;
      }
      setProgress(elapsedRef.current / MOMENT_DURATION_MS);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      if (DEBUG) {
        timerRunningRef.current = false;
        debugLog("temporizador se detiene");
      }
    };
  }, [current, imgLoaded, paused, dialogOpen, isVideoMoment, musicReady, debugLog]);

  // ---------------------------------------------------------------------
  // Video (punto 102, parte 5)
  // ---------------------------------------------------------------------

  // Mientras el visor está abierto, el Muro de abajo no reproduce nada.
  useEffect(() => {
    setFeedVideoSuspended(true);
    return () => setFeedVideoSuspended(false);
  }, []);

  // Intento de "habilitar" el reproductor dentro del mismo toque que abrió
  // el visor (Safari guarda el permiso de sonar en cada elemento y lo da
  // con un play() dentro de un toque). Si no llega a tiempo, queda el
  // botón "Toca para escuchar".
  useLayoutEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    try {
      const attempt = video.play();
      if (attempt && attempt.catch) attempt.catch(() => {});
      video.pause();
    } catch {
      /* sin efecto */
    }
  }, []);

  // Al cambiar de momento: cargar su video (o vaciar el reproductor).
  const videoSrc = videoUrls ? videoUrls.url : null;
  const videoPoster = videoUrls ? videoUrls.posterUrl : null;
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setVideoNeedsTap(null);
    if (!videoSrc) {
      if (video.getAttribute("src")) {
        video.pause();
        video.removeAttribute("src");
        video.load(); // corta la descarga
      }
      return;
    }
    video.poster = videoPoster || "";
    video.src = videoSrc;
    video.load();
  }, [currentId, videoSrc, videoPoster]);

  // Al cerrar el visor: cortar la descarga.
  useEffect(
    () => () => {
      const video = videoRef.current;
      if (!video) return;
      video.pause();
      video.removeAttribute("src");
      video.load();
    },
    []
  );

  // Reproducir con sonido (salvo silenciado); si el navegador no deja,
  // en silencio y "Toca para escuchar"; si ni así, "Toca para reproducir"
  // (por ejemplo, el Ahorro de batería del iPhone).
  const videoNeedsTapRef = useRef(null);
  videoNeedsTapRef.current = videoNeedsTap;
  const tryPlayVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.getAttribute("src")) return;
    // Si ya se sabe que no deja sonar sin un toque, sigue en silencio (en
    // iPhone, quitarle el silencio a un video que corre sin permiso lo pausa).
    // Sin sonido original (punto 133), siempre en silencio.
    video.muted = videoMuted || videoNeedsTapRef.current === "sound" || originalMuted;
    const attempt = video.play();
    if (!attempt || !attempt.catch) return;
    attempt.catch((err) => {
      if (err && err.name === "AbortError") return; // se cambió de momento
      if (!video.muted) {
        video.muted = true;
        setVideoNeedsTap("sound");
        video.play().catch((err2) => {
          if (!err2 || err2.name !== "AbortError") setVideoNeedsTap("play");
        });
      } else {
        setVideoNeedsTap("play");
      }
    });
  }, [videoMuted, originalMuted]);

  // Corre con todo lo que corre el tiempo de una foto: sin pausa, sin
  // diálogos abiertos y con la app a la vista.
  const videoShouldPlay = isVideoMoment && !paused && !dialogOpen;
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideoMoment) return undefined;
    if (!videoShouldPlay) {
      video.pause();
      return undefined;
    }
    if (videoNeedsTap !== "play") tryPlayVideo();
    // Al volver a la app, sigue (el navegador lo pausa al salir).
    const onVisible = () => {
      if (document.visibilityState === "visible" && videoNeedsTap !== "play") tryPlayVideo();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [currentId, isVideoMoment, videoShouldPlay, videoNeedsTap, tryPlayVideo]);

  // Barra de arriba: avanza con el video (si se queda cargando, se detiene
  // sola). Al terminar, el siguiente momento.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideoMoment) return undefined;
    const fallbackDuration = (current && current.video && current.video.duration) || 0;
    let frame;
    const tick = () => {
      const duration = isFinite(video.duration) && video.duration > 0 ? video.duration : fallbackDuration;
      if (duration > 0) setProgress(Math.min(1, (video.currentTime || 0) / duration));
      // El tiempo del video mueve los fundidos de la música (punto 133).
      elapsedRef.current = (video.currentTime || 0) * 1000;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    setVideoPlaying(false);
    const onLoaded = () => setLoadedId(currentId);
    // Punto 133: la música sigue al video (suena con "playing"; se pausa
    // si el video espera, se pausa o termina).
    const onPlaying = () => setVideoPlaying(true);
    const onStopped = () => setVideoPlaying(false);
    const onEnded = () => {
      setVideoPlaying(false);
      actionsRef.current.next();
    };
    // No se pudo cargar (igual que una foto que falla): el siguiente.
    const onError = () => {
      if (!video.getAttribute("src")) return; // fue el vaciado al cambiar de momento
      debugLog("video: error → siguiente");
      actionsRef.current.next();
    };
    video.addEventListener("loadeddata", onLoaded);
    video.addEventListener("playing", onLoaded);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("waiting", onStopped);
    video.addEventListener("pause", onStopped);
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", onError);
    return () => {
      cancelAnimationFrame(frame);
      setVideoPlaying(false);
      video.removeEventListener("loadeddata", onLoaded);
      video.removeEventListener("playing", onLoaded);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("waiting", onStopped);
      video.removeEventListener("pause", onStopped);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, isVideoMoment]);

  // Punto 137: fondo difuminado detrás del video (sin franjas negras), como
  // en la descarga. Cada BACKDROP_EVERY_MS se copia el cuadro actual,
  // "cubriendo", a un canvas de 1/BACKDROP_SCALE del escenario y se
  // oscurece un poco; al agrandarse a todo el escenario queda difuminado.
  // Todo en el canvas: nada de CSS filter ni backdrop-filter.
  useEffect(() => {
    const canvas = backdropRef.current;
    if (!isVideoMoment || !stageSize || !canvas) return undefined;
    canvas.width = Math.max(2, Math.round(stageSize.w / BACKDROP_SCALE));
    canvas.height = Math.max(2, Math.round(stageSize.h / BACKDROP_SCALE));
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let frame = 0;
    let last = -Infinity;
    const draw = (now) => {
      frame = requestAnimationFrame(draw);
      if (now - last < BACKDROP_EVERY_MS) return;
      last = now;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      const cover = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const w = video.videoWidth * cover;
      const h = video.videoHeight * cover;
      ctx.imageSmoothingEnabled = true;
      try {
        ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      } catch {
        return;
      }
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [currentId, isVideoMoment, stageSize]);

  // 🔇/🔊 del video (o "Toca para escuchar"): es un toque, así que aquí
  // el navegador sí deja sonar, y desde entonces este reproductor suena
  // solo en los momentos siguientes.
  const toggleVideoSound = () => {
    const video = videoRef.current;
    const nextMuted = videoNeedsTap === "sound" ? false : !videoMuted;
    setVideoMuted(nextMuted);
    setVideoNeedsTap(null);
    if (!video) return;
    video.muted = nextMuted;
    if (videoShouldPlay) video.play().catch(() => {});
  };

  // 🔇/🔊 de la música. En un momento con video y música (punto 133)
  // también silencia o activa el sonido original del video (si lo tiene):
  // un solo botón para los dos.
  const toggleMusicSound = () => {
    const nextMuted = !musicMuted;
    setMusicMuted(nextMuted);
    if (!isVideoMoment || originalMuted) return;
    const video = videoRef.current;
    setVideoMuted(nextMuted);
    setVideoNeedsTap(null);
    if (!video) return;
    video.muted = nextMuted;
    if (videoShouldPlay) video.play().catch(() => {});
  };

  const tapToPlayVideo = () => {
    const video = videoRef.current;
    setVideoNeedsTap(null);
    if (!video) return;
    video.muted = videoMuted;
    video.play().catch(() => {
      video.muted = true;
      video.play().catch(() => setVideoNeedsTap("play"));
    });
  };

  useEffect(() => {
    const handleKey = (e) => {
      if (actionsRef.current.dialogOpen) return;
      if (e.key === "Escape") actionsRef.current.onClose();
      else if (e.key === "ArrowLeft") actionsRef.current.prev();
      else if (e.key === "ArrowRight") actionsRef.current.next();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, []);

  useEffect(() => () => clearTimeout(holdTimerRef.current), []);

  // Punto 129: salir de la app (segundo plano, bloquear el teléfono,
  // cambiar de app) detiene la música ya mismo y cierra el visor; desde el
  // punto 130 stopMomentMusic() además suelta el audio y limpia la
  // mediaSession (sin reproductor en la pantalla bloqueada). Al volver
  // no suena nada hasta abrir otro momento. "pagehide" cubre cuando el
  // navegador descarta la página sin avisar "hidden".
  useEffect(() => {
    const leave = (e) => {
      if (e.type === "visibilitychange" && document.visibilityState !== "hidden") return;
      stopMomentMusic();
      if (videoRef.current) videoRef.current.pause();
      actionsRef.current.onClose();
    };
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("pagehide", leave);
    };
  }, []);

  // Perder el foco u ocultarse cuenta como soltar la foto.
  useEffect(() => {
    const release = (e) => {
      if (e.type === "visibilitychange" && document.visibilityState !== "hidden") return;
      clearTimeout(holdTimerRef.current);
      if (!heldRef.current) return;
      debugLog(`${e.type} → suelta`);
      heldRef.current = false;
      setPaused(false);
    };
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    return () => {
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", release);
    };
  }, [debugLog]);

  const handlePointerDown = (e) => {
    debugLog(`${e.type} (${e.pointerType})`);
    // Un toque que cierra el menú de reportar no cuenta como avanzar.
    blockedRef.current = dialogOpen;
    if (blockedRef.current) return;
    heldRef.current = false;
    clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      heldRef.current = true;
      debugLog("mantener presionado → pausa");
      setPaused(true);
    }, HOLD_MS);
  };

  const handlePointerUp = (e) => {
    debugLog(e.type);
    if (blockedRef.current) {
      blockedRef.current = false;
      return;
    }
    clearTimeout(holdTimerRef.current);
    if (heldRef.current) {
      heldRef.current = false;
      setPaused(false);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (e.clientX - rect.left < rect.width * PREV_ZONE) prev();
    else {
      // Punto 125: play() en este mismo toque (el iPhone lo exige).
      music.primeNext();
      next();
    }
  };

  const handlePointerCancel = (e) => {
    debugLog(e.type);
    clearTimeout(holdTimerRef.current);
    heldRef.current = false;
    setPaused(false);
  };

  const toggleLike = async () => {
    if (likeBusy || myView === undefined || !current) return;
    const moment = current;
    // Punto 86: al poner la estrella (no al quitarla), lluvia de estrellas
    // al instante, sin esperar a Firestore.
    if (!myView?.liked) triggerStarRain();
    setLikeBusy(true);
    try {
      const first = await setMomentLike(currentUid, moment, !myView?.liked, myView);
      if (first) {
        notify(moment.authorId, {
          type: "momentLike",
          fromUid: currentUid,
          fromName: me?.displayName || "Alguien",
          fromIdentity: me?.identity || "",
          momentId: moment.id,
        }).catch(() => {});
      }
    } catch {
      // Sin permiso (venció o cambió la privacidad o un bloqueo): la
      // estrella simplemente no cambia.
    } finally {
      setLikeBusy(false);
    }
  };

  const handleSendReply = async () => {
    const text = replyText.trim();
    if (!text || replySending || !current) return;
    const moment = current;
    setReplySending(true);
    setReplyStatus(null);
    try {
      await sendMomentReply(currentUid, moment, text);
      setReplyText("");
      setReplyStatus("sent");
      replyInputRef.current?.blur();
    } catch {
      // Venció, se borró o cambió el permiso mientras escribías: el texto
      // queda en el campo.
      setReplyStatus("error");
    } finally {
      setReplySending(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(false);
    try {
      await deleteMoment(currentUid, current, myIndex);
      const rest = moments.filter((m) => m.id !== current.id);
      setConfirmDelete(false);
      if (rest.length === 0) goNextAuthor();
      else {
        setMoments(rest);
        setMomentPos(Math.min(momentPos, rest.length - 1));
      }
    } catch {
      setDeleteError(true);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={styles.overlay} role="dialog" aria-modal="true" aria-label={t("moments.viewerLabel")}>
      <div style={styles.column}>
        <div style={styles.bars}>
          {(moments || [null]).map((m, i) => (
            <div key={m ? m.id : i} style={styles.barTrack}>
              <div style={styles.barFill(i < momentPos ? 1 : i === momentPos ? progress : 0)} />
            </div>
          ))}
        </div>

        <div style={styles.header}>
          <Avatar
            uid={authorUid}
            name={author?.displayName}
            identity={author?.identity}
            photoURL={author?.photoURL}
            size="md"
          />
          <div style={styles.headerText}>
            <p style={styles.name}>{author?.displayName || ""}</p>
            {current && <p style={styles.time}>{timeAgo(current.createdAt, t)}</p>}
            {current && music.track && (
              <button
                type="button"
                style={styles.musicLabel(creditHover === "label")}
                onClick={() => setCreditOpen(true)}
                onMouseEnter={() => setCreditHover("label")}
                onMouseLeave={() => setCreditHover(null)}
                aria-haspopup="dialog"
                title={t("music.cardOpen")}
              >
                ♪ {musicTitle}
              </button>
            )}
          </div>
          {current && music.track && (
            <button
              type="button"
              style={styles.iconBtn(muteHover)}
              onClick={toggleMusicSound}
              onMouseEnter={() => setMuteHover(true)}
              onMouseLeave={() => setMuteHover(false)}
              aria-pressed={musicMuted}
              aria-label={musicMuted ? t("moments.musicUnmute") : t("moments.musicMute")}
              title={musicMuted ? t("moments.musicUnmute") : t("moments.musicMute")}
            >
              {musicMuted ? "🔇" : "🔊"}
            </button>
          )}
          {current && isVideoMoment && !music.track && (
            // Sonido del video (punto 102). Si el navegador obligó a
            // silenciarlo, se ve 🔇 y tocarlo lo activa. Con música (punto
            // 133) el botón de la música maneja los dos sonidos.
            <button
              type="button"
              style={styles.iconBtn(muteHover)}
              onClick={toggleVideoSound}
              onMouseEnter={() => setMuteHover(true)}
              onMouseLeave={() => setMuteHover(false)}
              aria-pressed={videoMuted || videoNeedsTap === "sound"}
              aria-label={videoMuted || videoNeedsTap === "sound" ? t("video.soundOn") : t("video.soundOff")}
              title={videoMuted || videoNeedsTap === "sound" ? t("video.soundOn") : t("video.soundOff")}
            >
              {videoMuted || videoNeedsTap === "sound" ? "🔇" : "🔊"}
            </button>
          )}
          {canDownload && (
            <button
              type="button"
              style={styles.iconBtn(downloadHover)}
              onClick={() => setDownloadOpen(true)}
              onMouseEnter={() => setDownloadHover(true)}
              onMouseLeave={() => setDownloadHover(false)}
              aria-haspopup="dialog"
              aria-label={t("moments.download")}
              title={t("moments.download")}
            >
              ⬇
            </button>
          )}
          {current && isMine && (
            <button
              type="button"
              style={styles.iconBtn(deleteHover)}
              onClick={() => setConfirmDelete(true)}
              onMouseEnter={() => setDeleteHover(true)}
              onMouseLeave={() => setDeleteHover(false)}
              aria-label={t("moments.delete")}
              title={t("moments.delete")}
            >
              🗑
            </button>
          )}
          {current && !isMine && (
            <ReportButton
              key={current.id}
              targetType="moment"
              targetId={current.id}
              currentUid={currentUid}
              extraFields={{
                momentAuthorId: current.authorId,
                momentImageURL: current.imageURL,
                momentCaption: current.caption,
              }}
              menuButtonStyle={styles.reportBtn}
              onOpenChange={setReportOpen}
            />
          )}
          <button
            type="button"
            style={styles.iconBtn(closeHover)}
            onClick={onClose}
            onMouseEnter={() => setCloseHover(true)}
            onMouseLeave={() => setCloseHover(false)}
            aria-label={t("moments.close")}
            title={t("moments.close")}
          >
            ✕
          </button>
        </div>

        {current && music.track && music.needsTap && !musicMuted && (
          <button
            type="button"
            style={styles.tapToListen(tapHover)}
            onClick={music.tapToPlay}
            onMouseEnter={() => setTapHover(true)}
            onMouseLeave={() => setTapHover(false)}
          >
            {t("moments.tapToListen")}
          </button>
        )}

        {current && isVideoMoment && (videoNeedsTap === "play" || (videoNeedsTap === "sound" && !videoMuted)) && (
          <button
            type="button"
            style={styles.tapToListen(tapHover)}
            onClick={videoNeedsTap === "play" ? tapToPlayVideo : toggleVideoSound}
            onMouseEnter={() => setTapHover(true)}
            onMouseLeave={() => setTapHover(false)}
          >
            {videoNeedsTap === "play" ? t("moments.tapToPlay") : t("moments.tapToListen")}
          </button>
        )}

        <div
          ref={stageRef}
          style={styles.stage}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onPointerLeave={handlePointerCancel}
          onContextMenu={(e) => {
            debugLog("contextmenu");
            e.preventDefault();
          }}
        >
          {/* El reproductor del visor (punto 102): siempre montado, oculto
              si el momento no es de video, para que sea SIEMPRE el mismo
              elemento (permiso de sonar en Safari). */}
          {isVideoMoment && (
            // Punto 137: fondo difuminado del mismo video (va antes en el
            // DOM, así el video y su texto quedan encima).
            <canvas ref={backdropRef} style={styles.videoBackdrop} aria-hidden="true" />
          )}
          <video
            ref={videoRef}
            playsInline
            preload="auto"
            disablePictureInPicture
            aria-label={
              current ? current.caption || t("moments.videoAlt", { name: author?.displayName || "" }) : undefined
            }
            style={isVideoMoment ? styles.videoOnBackdrop : styles.hiddenVideo}
          />
          {videoBox && (
            // Parte 6: el texto del momento con video, encima, igual que en
            // el editor (momentTextStyle). Lo lee el aria-label del video.
            <div style={styles.textLayer(videoBox)} aria-hidden="true">
              {current.texts.map((item, i) => (
                <div key={i} style={momentTextStyle(item, videoBox.w)}>
                  {item.text}
                </div>
              ))}
            </div>
          )}
          {showPrevious && (
            // Sin hueco al pasar de foto: la anterior sigue a la vista hasta
            // que la nueva está lista para dibujarse.
            <div style={styles.previousLayer} aria-hidden="true">
              <img src={shownPhoto.src} alt="" style={styles.image} draggable={false} />
            </div>
          )}
          {current && isVideoMoment ? null : current && videoNotReady ? (
            // Punto 102: un momento con video pendiente o rechazado (solo lo
            // lee su autor): aviso en lugar de la foto.
            <span style={styles.status} role="status">
              🎥 {current.video.status === "rejected" ? t("video.rejected") : t("video.processing")}
            </span>
          ) : current ? (
            // Punto 123: mientras se lee del teléfono (milisegundos) no se
            // dibuja la nueva (así no se pide a internet); sigue la anterior.
            photo.reading ? null : (
              <img
                key={current.id}
                ref={imgRef}
                src={photo.src}
                alt={current.caption || t("moments.imageAlt", { name: author?.displayName || "" })}
                style={styles.incomingImage(imgLoaded || !showPrevious)}
                draggable={false}
                onLoad={(e) => {
                  debugLog(photo.onLoaded ? "onLoad (internet)" : "onLoad (teléfono)");
                  // Bajada de internet: se guarda en el teléfono para la
                  // próxima vez (punto 123).
                  if (photo.onLoaded) photo.onLoaded();
                  // Se muestra recién decodificada (lista para dibujarse), así
                  // no aparece a medias ni deja un cuadro vacío.
                  const id = current.id;
                  const img = e.currentTarget;
                  const done = () => setLoadedId(id);
                  if (img.decode) img.decode().then(done, done);
                  else done();
                }}
                onError={() => {
                  debugLog("onError");
                  next();
                }}
              />
            )
          ) : showPrevious ? null : (
            <span style={styles.status}>{unavailable ? t("moments.unavailable") : t("moments.loading")}</span>
          )}
        </div>

        {current && !isMine && replyStatus && (
          <p style={styles.replyNote(replyStatus === "error")} role="status">
            {replyStatus === "sent" ? t("moments.replySent") : t("moments.replyError")}
          </p>
        )}

        <div style={styles.footer}>
          {current && isMine && (
            <button
              type="button"
              style={styles.viewersBtn(viewersHover)}
              onClick={() => setViewersOpen(true)}
              onMouseEnter={() => setViewersHover(true)}
              onMouseLeave={() => setViewersHover(false)}
              aria-label={`${t("moments.viewersTitle", { n: viewers.length })} · ${t("moments.likesCount", { n: likeCount })}`}
            >
              👁 {viewers.length} · ⭐ {likeCount}
            </button>
          )}
          {current && !isMine && (
            <div style={styles.replyRow}>
              <input
                ref={replyInputRef}
                className="pt-native-placeholder"
                style={styles.replyInput}
                value={replyText}
                maxLength={MAX_REPLY_LENGTH}
                placeholder={t("moments.replyPlaceholder", { name: author?.displayName || "" })}
                aria-label={t("moments.replyPlaceholder", { name: author?.displayName || "" })}
                onChange={(e) => {
                  setReplyText(e.target.value);
                  if (replyStatus) setReplyStatus(null);
                }}
                onFocus={() => setReplyFocused(true)}
                onBlur={() => setReplyFocused(false)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSendReply();
                  } else if (e.key === "Escape") {
                    e.currentTarget.blur();
                  }
                }}
                disabled={replySending}
              />
              {replyText.trim() && (
                <button
                  type="button"
                  style={styles.sendBtn(sendHover, replySending)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleSendReply}
                  onMouseEnter={() => setSendHover(true)}
                  onMouseLeave={() => setSendHover(false)}
                  disabled={replySending}
                >
                  {replySending ? t("moments.replySending") : t("moments.replySend")}
                </button>
              )}
              <button
                type="button"
                style={styles.likeBtn(!!myView?.liked, likeHover)}
                onClick={toggleLike}
                onMouseEnter={() => setLikeHover(true)}
                onMouseLeave={() => setLikeHover(false)}
                disabled={likeBusy || myView === undefined}
                aria-pressed={!!myView?.liked}
                aria-label={myView?.liked ? t("moments.unlike") : t("moments.like")}
                title={myView?.liked ? t("moments.unlike") : t("moments.like")}
              >
                {myView?.liked ? "⭐" : "☆"}
              </button>
            </div>
          )}
        </div>

        {DEBUG && (
          <MomentDebugPanel
            log={debugLog}
            viewer={{
              imgRef,
              elapsedRef,
              imgLoaded,
              rescuedAtMount: debugRef.current.rescuedAtMount,
              rescuedLater: debugRef.current.rescuedLater,
              gaveUp: debugRef.current.gaveUp,
              timerRunning: timerRunningRef.current,
              durationSec: MOMENT_DURATION_MS / 1000,
              paused,
              held: heldRef.current,
              reportOpen,
              confirmDelete,
              viewersOpen,
              noticeOpen,
              creditOpen,
              replyFocused,
              replySending,
              noticeSeen: viewersNoticeSeen() ? "sí" : "no",
              events: debugRef.current.events,
            }}
            music={{
              ...music.debug,
              hasMusic: !!music.track,
              running: musicRunning,
              needsTap: music.needsTap,
            }}
          />
        )}

        {viewersOpen && <MomentViewersSheet viewers={viewers} onClose={() => setViewersOpen(false)} />}

        {downloadOpen && canDownloadPhoto && (
          <MomentDownloadSheet
            imageURL={current.imageURL}
            audioUrl={new URL(music.track.file, window.location.origin).href}
            startSec={current.music?.startSec || 0}
            credit={downloadCredit}
            authorName={author?.displayName || ""}
            onClose={() => setDownloadOpen(false)}
          />
        )}

        {downloadOpen && canDownloadVideo && (
          // Punto 137: el video con su texto y la marca; con música, la
          // del volumen elegido (trackFileFor) y su crédito.
          <MomentDownloadSheet
            key={current.id}
            videoURL={videoUrls.url}
            texts={Array.isArray(current.texts) ? current.texts : []}
            audioUrl={
              music.track
                ? new URL(trackFileFor(music.track, current.music?.level), window.location.origin).href
                : undefined
            }
            startSec={current.music?.startSec || 0}
            loop={!!music.track?.loop}
            credit={music.track ? downloadCredit : ""}
            authorName={author?.displayName || ""}
            gate={videoDownload}
            onClose={() => setDownloadOpen(false)}
          />
        )}

        {creditOpen && music.track && (
          <div style={styles.confirm} role="dialog" aria-label={t("music.cardTitle")}>
            <p style={styles.creditLine}>♪ {musicTitle}</p>
            <p style={styles.creditLine}>
              {t("music.cardSource")}{" "}
              <a href={music.track.sourceUrl} target="_blank" rel="noopener noreferrer" style={styles.creditLink}>
                {music.track.sourceName || t("music.cardSourceLink")}
              </a>
              {music.track.creditExtra ? ` (${music.track.creditExtra})` : ""}
            </p>
            <p style={styles.creditLine}>
              {t("musicCredits.license")}{" "}
              <a href={music.track.licenseUrl} target="_blank" rel="noopener noreferrer" style={styles.creditLink}>
                {music.track.license}
              </a>
            </p>
            <p style={styles.creditSmall}>
              {t("music.cardChanges")} {musicChanges(music.track, t)}
            </p>
            <p style={styles.creditSmall}>{t("music.cardAllCredits")}</p>
            <div style={styles.confirmRow}>
              {onUseSong && music.track.active && (
                // Abre la creación de un momento con esta canción y este
                // tramo ya elegidos. Se llama dentro del toque: MomentsStrip
                // abre ahí mismo el selector de fotos o videos (iOS lo exige;
                // video desde el punto 144).
                <button
                  type="button"
                  style={styles.useSongBtn(creditHover === "use")}
                  onClick={() => onUseSong(music.track, current?.music?.startSec || 0)}
                  onMouseEnter={() => setCreditHover("use")}
                  onMouseLeave={() => setCreditHover(null)}
                >
                  {t("music.cardUseSong")}
                </button>
              )}
              <button
                type="button"
                style={styles.confirmBtn(false, creditHover === "close")}
                onClick={() => setCreditOpen(false)}
                onMouseEnter={() => setCreditHover("close")}
                onMouseLeave={() => setCreditHover(null)}
              >
                {t("music.cardClose")}
              </button>
            </div>
          </div>
        )}

        {noticeOpen && (
          <div style={styles.confirm} role="alertdialog" aria-label={t("moments.viewersNoticeTitle")}>
            <p style={styles.confirmText}>{t("moments.viewersNotice")}</p>
            <div style={styles.confirmRow}>
              <button
                type="button"
                style={styles.confirmBtn(false, noticeHover)}
                onClick={() => {
                  rememberViewersNotice();
                  setNoticeOpen(false);
                }}
                onMouseEnter={() => setNoticeHover(true)}
                onMouseLeave={() => setNoticeHover(false)}
              >
                {t("moments.viewersNoticeOk")}
              </button>
            </div>
          </div>
        )}

        {confirmDelete && (
          <div style={styles.confirm} role="alertdialog" aria-label={t("moments.delete")}>
            <p style={styles.confirmText}>{t("moments.deleteConfirm")}</p>
            {deleteError && <p style={styles.confirmError}>{t("moments.errorDelete")}</p>}
            <div style={styles.confirmRow}>
              <button
                type="button"
                style={styles.confirmBtn(false, cancelHover)}
                onClick={() => setConfirmDelete(false)}
                onMouseEnter={() => setCancelHover(true)}
                onMouseLeave={() => setCancelHover(false)}
                disabled={deleting}
              >
                {t("moments.deleteCancel")}
              </button>
              <button
                type="button"
                style={styles.confirmBtn(true, yesHover)}
                onClick={handleDelete}
                onMouseEnter={() => setYesHover(true)}
                onMouseLeave={() => setYesHover(false)}
                disabled={deleting}
              >
                {deleting ? t("moments.deleting") : t("moments.deleteYes")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
