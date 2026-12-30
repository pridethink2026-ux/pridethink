import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "./LanguageContext";
import LineIcon from "./LineIcon";
import { ReactionArt, ReactionStack } from "./IdentityParts";
import { useReactionPicker, ReactionPicker } from "./Reactions";
import { useSavedPhoto } from "./photoStore";
import { postGroup, wallPhotoStore } from "./wallImages";
import { cropShare, getPhotoRatio, rememberPhotoRatio } from "./photoRatios";
import { formatTime, videoRatio } from "./PostVideo";
import { openVideoStage, togglePlay, toggleSound, useFeedVideo } from "./feedVideo";
import { videoPlaybackUrls } from "./videoStorage";
import { usePauseAmbient } from "./ambientPause";
import { useBackLayer } from "./backLayers";

/*
  PostFullscreen (punto 150, fase 2): una publicación a pantalla completa.
  Solo publicaciones: los Momentos (MomentViewer.jsx) y las fotos del chat,
  la Tienda y los perfiles (ImageViewer.jsx) siguen con su visor.

  - La foto o el video crece desde su lugar y vuelve a él al cerrar. Todo se
    mueve con transform y opacity (Element.animate); la posición de cada foto
    es { x, y, s } desde la esquina de arriba a la izquierda. Si en el Muro
    tiene una parte escondida (las muy altas), se destapa mientras crece
    (setCrop) y se vuelve a tapar al cerrar.
  - Botones en arco alrededor del pulgar; la manito los pasa al otro lado y
    se recuerda en este teléfono (HAND_KEY).
  - Gestos sobre la imagen: tocar (esconder o mostrar los botones, o cerrar
    los comentarios), deslizar a los lados, bajar para cerrar y dos dedos
    para acercar. Acercada, un dedo solo la mueve: no se cierra.
  - El video es el MISMO reproductor del Muro (feedVideo.js,
    openVideoStage): no se vuelve a cargar ni suena doble.
  - "Atrás" y Escape cierran lo de más arriba (backLayers.js).
  - Cerrar los comentarios devuelve a donde se abrieron: al Muro (fromWall)
    o a la pantalla completa.

  Va en document.body, con el resto de la página en `inert`. `sheets`: las
  hojas de compartir y reacciones, que tienen que quedar encima.
*/

const HAND_KEY = "pt-left-hand";
const DEFAULT_RATIO = 4 / 5;
const SLIDE_GAP = 24;
const MAX_ZOOM = 4;
const FRAME_RADIUS = 22; // el de la foto en el Muro
const EASE = "cubic-bezier(0.22, 0.8, 0.3, 1)";
const PANEL_PART = 0.58; // alto del panel de comentarios
const NO_CROP = { top: 0, bottom: 0 };

function readLeftHand() {
  try {
    return window.localStorage.getItem(HAND_KEY) === "1";
  } catch (e) {
    return false;
  }
}

function saveLeftHand(left) {
  try {
    if (left) window.localStorage.setItem(HAND_KEY, "1");
    else window.localStorage.removeItem(HAND_KEY);
  } catch (e) {
    /* sin almacenamiento: vale hasta recargar */
  }
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const css = ({ x, y, s }) => `translate3d(${x}px, ${y}px, 0) scale(${s})`;
const samePlace = (a, b) => Object.keys(b).every((key) => a[key] === b[key]);

const CHIP_SHADOW = "0 0 0 1px var(--border), 0 5px 14px rgba(var(--shadow-rgb), 0.3)";

const styles = {
  root: {
    position: "fixed",
    inset: 0,
    zIndex: 60,
    overflow: "hidden",
    color: "var(--text)",
  },
  // El fondo del tema, opaco y quieto.
  back: { position: "absolute", inset: 0, background: "var(--bg)" },
  glare: { position: "absolute", inset: 0, background: "var(--page-glare, none)" },
  stage: {
    position: "absolute",
    inset: 0,
    overflow: "hidden",
    touchAction: "none",
    userSelect: "none",
    WebkitUserSelect: "none",
    outline: "none",
  },
  slide: {
    position: "absolute",
    top: 0,
    left: 0,
    transformOrigin: "0 0",
    overflow: "hidden",
    willChange: "transform",
  },
  crop: { position: "absolute", inset: 0, overflow: "hidden" },
  fill: { position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", objectFit: "cover" },
  // Dentro del espacio seguro (cámara y barra del iPhone). Deja pasar los
  // toques a la imagen, menos en sus botones.
  ui: {
    position: "absolute",
    top: "env(safe-area-inset-top, 0px)",
    right: "env(safe-area-inset-right, 0px)",
    bottom: "env(safe-area-inset-bottom, 0px)",
    left: "env(safe-area-inset-left, 0px)",
    pointerEvents: "none",
  },
  round: (size) => ({
    position: "absolute",
    width: `${size}px`,
    height: `${size}px`,
    padding: 0,
    border: "none",
    borderRadius: "50%",
    background: "var(--surface)",
    color: "var(--text)",
    boxShadow: CHIP_SHADOW,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "1px",
    fontFamily: "inherit",
    fontSize: "12px",
    fontWeight: 700,
    lineHeight: 1.1,
    cursor: "pointer",
    pointerEvents: "auto",
    touchAction: "manipulation",
    userSelect: "none",
    WebkitUserSelect: "none",
    WebkitTouchCallout: "none",
  }),
  info: {
    position: "absolute",
    bottom: "20px",
    maxWidth: "min(420px, calc(100% - 212px))",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: "8px",
  },
  card: {
    maxWidth: "100%",
    boxSizing: "border-box",
    padding: "10px 12px",
    borderRadius: "16px",
    background: "var(--surface)",
    boxShadow: CHIP_SHADOW,
    pointerEvents: "auto",
  },
  name: {
    display: "block",
    maxWidth: "100%",
    padding: 0,
    border: "none",
    background: "none",
    color: "var(--text)",
    fontFamily: "inherit",
    fontSize: "14px",
    fontWeight: 700,
    textAlign: "left",
    overflowWrap: "anywhere",
    cursor: "pointer",
  },
  text: { margin: "2px 0 0", fontSize: "13px", lineHeight: 1.4, overflowWrap: "anywhere", whiteSpace: "pre-wrap" },
  clamped: { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" },
  expanded: { maxHeight: "38vh", overflowY: "auto", overscrollBehavior: "contain", touchAction: "pan-y" },
  more: {
    display: "block",
    minHeight: "32px",
    margin: "0 0 -6px",
    padding: 0,
    border: "none",
    background: "none",
    color: "var(--accent)",
    fontFamily: "inherit",
    fontSize: "13px",
    fontWeight: 700,
    cursor: "pointer",
  },
  tag: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    minHeight: "32px",
    padding: "0 12px",
    boxSizing: "border-box",
    border: "none",
    borderRadius: "999px",
    background: "var(--surface)",
    color: "var(--text)",
    boxShadow: CHIP_SHADOW,
    fontFamily: "inherit",
    fontSize: "13px",
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
  },
  tagButton: { minHeight: "44px", minWidth: "44px", cursor: "pointer", pointerEvents: "auto", touchAction: "manipulation" },
  panel: {
    position: "absolute",
    left: 0,
    right: 0,
    maxWidth: "560px",
    margin: "0 auto",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    borderRadius: "26px 26px 0 0",
    background: "var(--surface)",
    boxShadow: "0 0 0 1px var(--border), 0 -8px 28px rgba(var(--shadow-rgb), 0.35)",
  },
  panelHead: {
    position: "relative",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "10px 8px 0 18px",
    touchAction: "none",
    cursor: "grab",
  },
  grip: {
    position: "absolute",
    top: "7px",
    left: "50%",
    width: "40px",
    height: "4px",
    marginLeft: "-20px",
    borderRadius: "2px",
    background: "var(--border)",
  },
  panelTitle: { margin: 0, fontFamily: "var(--font-display)", fontSize: "16px", fontWeight: 700 },
  panelClose: {
    width: "44px",
    height: "44px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    border: "none",
    background: "none",
    color: "var(--text)",
    cursor: "pointer",
  },
  retry: {
    position: "absolute",
    top: "50%",
    left: "50%",
    transform: "translate(-50%, -50%)",
    minHeight: "44px",
    padding: "0 18px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "var(--surface)",
    color: "var(--text)",
    fontFamily: "inherit",
    fontSize: "14px",
    fontWeight: 600,
    cursor: "pointer",
  },
};

// firstSrc: la que ya se está viendo en el Muro, para que no parpadee
// mientras se lee la copia guardada en el teléfono.
function FullPhoto({ acc, postId, src, firstSrc, alt, onRatio }) {
  const { t } = useLanguage();
  const photo = useSavedPhoto(wallPhotoStore, acc, postGroup(postId), src, src);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("loading"); // "loading" | "loaded" | "error"
  if (status === "error") {
    return (
      <button
        type="button"
        style={styles.retry}
        onClick={() => {
          setStatus("loading");
          setAttempt((n) => n + 1);
        }}
      >
        {t("common.retry")}
      </button>
    );
  }
  const shown = photo.reading ? firstSrc : photo.src;
  if (!shown) return null;
  return (
    <img
      key={attempt}
      src={shown}
      alt={alt}
      draggable={false}
      style={styles.fill}
      onLoad={(e) => {
        const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
        if (w && h) onRatio(src, w / h);
        setStatus("loaded");
        if (!photo.reading && photo.onLoaded) photo.onLoaded();
      }}
      onError={() => setStatus("error")}
    />
  );
}

// El video compartido se muda a este hueco mientras esté montado.
function FullVideo({ video, slotId }) {
  const mountRef = useRef(null);
  const urls = videoPlaybackUrls(video);
  useLayoutEffect(() => openVideoStage(slotId, mountRef.current), [slotId]);
  return (
    <>
      {urls && urls.posterUrl && <img src={urls.posterUrl} alt="" draggable={false} style={styles.fill} />}
      <div ref={mountRef} style={styles.fill} />
    </>
  );
}

export default function PostFullscreen({
  post,
  images,
  // El id del hueco del video en el Muro (PostVideo.jsx), o null si es de fotos.
  slotId,
  startIndex = 0,
  currentUid,
  myProfile,
  // El .pt-post del Muro: de ahí sale y ahí vuelve la imagen.
  postRef,
  text,
  // El mismo like del Muro: { mine, count, art(tamaño), quick(), pick(tipo) }
  like,
  commentCount,
  saved,
  onSave,
  onShare,
  onSeeReactions,
  commentsOpen,
  onCommentsOpen,
  comments,
  sheets,
  sheetOpen,
  onCloseSheets,
  onOpenProfile,
  onClose,
}) {
  const { t } = useLanguage();
  const isVideo = !!slotId;
  const count = isVideo ? 1 : images.length;
  // Se abrió con el botón de comentar del Muro: cerrar los comentarios
  // vuelve directo al Muro, sin pasar por la pantalla completa.
  const [fromWall] = useState(commentsOpen);

  const rootRef = useRef(null);
  const backRef = useRef(null);
  const uiRef = useRef(null);
  const closeBtnRef = useRef(null);
  const panelRef = useRef(null);
  const slideEls = useRef(new Map()); // índice -> elemento
  const poses = useRef(new Map()); // índice -> { x, y, s }
  const anims = useRef(new Map()); // índice -> Animation
  const openedRef = useRef(false);
  const closingRef = useRef(false);
  const zoomedRef = useRef(false);
  const cleanBeforeZoom = useRef(false);
  const lastPlace = useRef({ size: "", index: startIndex });
  const gesture = useRef({ pointers: new Map(), mode: null });

  const [index, setIndexState] = useState(Math.min(startIndex, count - 1));
  const indexRef = useRef(index);
  const setIndex = (i) => {
    indexRef.current = i;
    setIndexState(i);
  };
  const [vp, setVp] = useState(null); // medidas de la pantalla (measure)
  const [measured, setMeasured] = useState({}); // foto -> proporción
  const [ready, setReady] = useState(false); // ya empezó a crecer: entran los botones
  const [closing, setClosing] = useState(false);
  const [clean, setClean] = useState(false); // botones escondidos con un toque
  const [dragging, setDragging] = useState(false);
  const [zoomed, setZoomedState] = useState(false);
  const [leftHand, setLeftHand] = useState(readLeftHand);
  const [expanded, setExpanded] = useState(false);
  const [typing, setTyping] = useState(false);

  const player = useFeedVideo(slotId);
  const {
    open: pickerOpen,
    setOpen: setPickerOpen,
    containerRef: likeRef,
    triggerProps: likeTriggerProps,
    consumeLongPress,
  } = useReactionPicker();
  usePauseAmbient(true);

  // -------------------------------------------------------------------
  // Dónde va cada cosa
  // -------------------------------------------------------------------

  const originEl = (i) =>
    postRef.current?.querySelectorAll(".pt-post-media, .pt-post-row-item")[i]?.firstElementChild || null;

  const ratioOf = (i) =>
    isVideo ? videoRatio(post.video) : measured[images[i]] || getPhotoRatio(images[i]) || DEFAULT_RATIO;

  // Tamaño entero, sin recortar, dentro del espacio seguro.
  const baseOf = (i) => {
    const r = ratioOf(i);
    const w = Math.min(vp.w, vp.h * r);
    return { w, h: w / r };
  };

  // Panel de comentarios: pegado a lo que se ve (arriba del teclado).
  const visibleBottom = vp ? vp.visibleTop + vp.visibleH : 0;
  const keyboardOpen = !!vp && (typing || vp.H - vp.visibleH > 150);
  const panelH = vp ? Math.max(120, Math.min(vp.H * PANEL_PART, vp.visibleH * (keyboardOpen ? 0.62 : PANEL_PART))) : 0;

  const restPose = (i) => {
    const { w, h } = baseOf(i);
    const side = (i - index) * (vp.W + SLIDE_GAP);
    if (!commentsOpen) return { x: vp.left + (vp.w - w) / 2 + side, y: vp.top + (vp.h - h) / 2, s: 1 };
    const top = vp.visibleTop + vp.top + 8;
    const room = Math.max(48, visibleBottom - panelH - 12 - top);
    const s = Math.min(1, room / h);
    return { x: vp.left + (vp.w - w * s) / 2 + side, y: top + (room - h * s) / 2, s };
  };

  const originPose = (i) => {
    const rect = originEl(i)?.getBoundingClientRect();
    if (!rect || !rect.width) return null;
    const { w, h } = baseOf(i);
    const s = rect.width / w;
    const hidden = Math.max(0, h - rect.height / s);
    const top = hidden * cropShare(ratioOf(i));
    return { x: rect.left, y: rect.top - top * s, s, crop: { top, bottom: hidden - top } };
  };

  // -------------------------------------------------------------------
  // Mover
  // -------------------------------------------------------------------

  const place = (i, pose) => {
    const el = slideEls.current.get(i);
    if (!el) return;
    anims.current.get(i)?.cancel();
    anims.current.delete(i);
    el.style.transform = css(pose);
    poses.current.set(i, pose);
  };

  // Dónde se ve ahora, aunque esté a mitad de una animación.
  const visiblePose = (i) => {
    if (anims.current.get(i)?.playState !== "running") return poses.current.get(i);
    const m = new DOMMatrix(getComputedStyle(slideEls.current.get(i)).transform);
    return { x: m.e, y: m.f, s: m.a };
  };

  const moveTo = (i, pose, duration, onDone) => {
    const el = slideEls.current.get(i);
    const from = el && visiblePose(i);
    place(i, pose);
    if (!from || !duration || reducedMotion()) {
      if (onDone) onDone();
      return;
    }
    const anim = el.animate([{ transform: css(from) }, { transform: css(pose) }], { duration, easing: EASE });
    anims.current.set(i, anim);
    if (onDone) anim.onfinish = onDone;
  };

  const shown = [index - 1, index, index + 1].filter((i) => i >= 0 && i < count);

  const setZoomed = (value) => {
    if (zoomedRef.current === value) return;
    zoomedRef.current = value;
    setZoomedState(value);
    if (value) cleanBeforeZoom.current = clean;
    setClean(value ? true : cleanBeforeZoom.current);
  };

  // Vuelven todas a su lugar.
  const settle = (duration) => {
    setZoomed(false);
    shown.forEach((i) => moveTo(i, restPose(i), duration));
  };

  // Las dos ventanas que tapan la imagen por abajo y por arriba, y la imagen.
  const layersOf = (i) => {
    const low = slideEls.current.get(i)?.firstElementChild;
    return low ? [low, low.firstElementChild, low.firstElementChild.firstElementChild] : [];
  };

  const setRound = (i, scale) => {
    const radius = scale ? `${FRAME_RADIUS / scale}px` : "0";
    [slideEls.current.get(i), ...layersOf(i).slice(0, 2)].forEach((el) => {
      if (el) el.style.borderRadius = radius;
    });
  };

  // Pasa de lo que se ve ahora a tapar `crop` ({ top, bottom }, en px de la
  // foto sin escalar). Solo con transform: cada ventana se corre y lo de
  // adentro se corre al revés, así la imagen no se mueve.
  const setCrop = (i, { top, bottom }, duration) => {
    [-bottom, bottom + top, -top].forEach((y, n) => {
      const el = layersOf(i)[n];
      if (!el) return;
      const from = getComputedStyle(el).transform;
      el.getAnimations().forEach((a) => a.cancel());
      el.style.transform = y ? `translate3d(0, ${y}px, 0)` : "";
      if (!duration || reducedMotion()) return;
      const to = `translate3d(0, ${y}px, 0)`;
      el.animate([{ transform: from === "none" ? "translate3d(0, 0, 0)" : from }, { transform: to }], {
        duration,
        easing: EASE,
      });
    });
  };

  // El Muro, exactamente donde estaba (el teclado del iPhone puede moverlo).
  const wallTop = useRef(0);
  const restoreWall = () => {
    const el = postRef.current;
    if (!el || !el.isConnected) return;
    const moved = el.getBoundingClientRect().top - wallTop.current;
    if (Math.abs(moved) > 1) window.scrollBy(0, moved);
  };

  // -------------------------------------------------------------------
  // Abrir y cerrar
  // -------------------------------------------------------------------

  // La foto del Muro no se ve mientras está aquí.
  useLayoutEffect(() => {
    const el = originEl(index);
    if (!el) return undefined;
    el.style.visibility = "hidden";
    return () => {
      el.style.visibility = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useLayoutEffect(() => {
    const active = document.activeElement;
    const opener = fromWall && postRef.current?.contains(active) ? active : null;
    wallTop.current = postRef.current ? postRef.current.getBoundingClientRect().top : 0;
    const page = document.getElementById("root");
    if (page) page.setAttribute("inert", "");
    rootRef.current.focus({ preventScroll: true });

    const measure = () => {
      const root = rootRef.current;
      const ui = uiRef.current;
      if (!root || !ui) return;
      const vv = window.visualViewport;
      const H = root.clientHeight;
      // Con la página acercada con los dedos, lo visible no dice nada del teclado.
      const useVisible = vv && vv.scale <= 1.01;
      const next = {
        W: root.clientWidth,
        H,
        left: ui.offsetLeft,
        top: ui.offsetTop,
        w: ui.offsetWidth,
        h: ui.offsetHeight,
        visibleTop: useVisible ? Math.max(0, Math.round(vv.offsetTop)) : 0,
        visibleH: useVisible ? Math.min(H, Math.round(vv.height)) : H,
      };
      setVp((prev) => (prev && samePlace(prev, next) ? prev : next));
    };
    measure();
    const vv = window.visualViewport;
    window.addEventListener("resize", measure);
    if (vv) {
      vv.addEventListener("resize", measure);
      vv.addEventListener("scroll", measure);
    }
    // Safari: que dos dedos no acerquen la página entera.
    const root = rootRef.current;
    const stop = (e) => e.preventDefault();
    root.addEventListener("gesturestart", stop);

    return () => {
      window.removeEventListener("resize", measure);
      if (vv) {
        vv.removeEventListener("resize", measure);
        vv.removeEventListener("scroll", measure);
      }
      root.removeEventListener("gesturestart", stop);
      if (page) page.removeAttribute("inert");
      restoreWall();
      // El foco vuelve al botón de comentar o a la foto que se estaba viendo.
      const el = originEl(indexRef.current);
      if (opener) opener.focus({ preventScroll: true });
      else if (el) (el.querySelector("button") || el).focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coloca las fotos al abrir y en cada cambio (otra foto, comentarios,
  // teclado, girar el teléfono, una medida nueva).
  useLayoutEffect(() => {
    if (!vp || closingRef.current) return;
    const size = `${vp.w}x${vp.h}`;
    const last = lastPlace.current;
    const resized = last.size !== size;
    const sameIndex = last.index === index;
    lastPlace.current = { size, index };

    if (!openedRef.current) {
      openedRef.current = true;
      shown.forEach((i) => place(i, restPose(i)));
      const from = originPose(index);
      if (from && !reducedMotion()) {
        place(index, from);
        setRound(index, from.s);
        setCrop(index, from.crop, 0);
        moveTo(index, restPose(index), 340, () => setRound(index, 0));
        setCrop(index, NO_CROP, 340);
        backRef.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
      }
      return;
    }
    // Acercada: que cargue la foto de al lado no la mueve.
    if (zoomedRef.current && !resized && sameIndex && !commentsOpen) return;
    setZoomed(false);
    shown.forEach((i) => {
      if (resized || !poses.current.has(i)) place(i, restPose(i));
      else moveTo(i, restPose(i), 260, () => setRound(i, 0));
    });
    [...poses.current.keys()].forEach((i) => {
      if (!shown.includes(i)) poses.current.delete(i);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vp, index, commentsOpen, measured, typing]);

  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 60);
    return () => clearTimeout(timer);
  }, []);

  // Con los botones ya a la vista (.pt-full-ui), el teclado empieza en la X.
  useEffect(() => {
    if (!ready || commentsOpen) return undefined;
    const timer = setTimeout(() => {
      if (document.activeElement === rootRef.current) closeBtnRef.current?.focus({ preventScroll: true });
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const close = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    if (document.activeElement) document.activeElement.blur();
    restoreWall();
    // En una fila, la foto que se estaba viendo tiene que estar a la vista.
    const el = originEl(index);
    const row = el && el.closest(".pt-post-row");
    if (row) {
      const item = el.parentElement.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      if (item.left < box.left || item.right > box.right) row.scrollLeft += item.left - box.left;
    }
    if (reducedMotion() || !vp) {
      onClose();
      return;
    }
    const back = backRef.current;
    const opacity = getComputedStyle(back).opacity;
    back.style.opacity = 0;
    back.animate([{ opacity }, { opacity: 0 }], { duration: 260 });
    const now = visiblePose(index);
    const target = originPose(index) || { x: now.x, y: vp.H + 20, s: now.s };
    setRound(index, target.s);
    setCrop(index, target.crop || NO_CROP, 280);
    moveTo(index, target, 280, onClose);
  };

  const resetZoom = () => settle(240);
  const closeComments = () => {
    if (fromWall) {
      close();
      return;
    }
    if (document.activeElement) document.activeElement.blur();
    onCommentsOpen(false);
  };

  // Lo de más arriba primero. Desde el Muro, los comentarios y la pantalla
  // completa son un solo paso.
  useBackLayer(!closing, close);
  useBackLayer(commentsOpen && !fromWall && !closing, closeComments);
  useBackLayer(zoomed && !closing, resetZoom);
  useBackLayer(sheetOpen && !closing, onCloseSheets);

  const step = (d) => {
    const next = index + d;
    if (next < 0 || next >= count) settle(200);
    else setIndex(next);
  };

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === "Escape") {
        if (sheetOpen) onCloseSheets();
        else if (pickerOpen) setPickerOpen(false);
        else if (commentsOpen) closeComments();
        else if (zoomed) resetZoom();
        else close();
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && count > 1) {
        if (sheetOpen || commentsOpen) return;
        step(e.key === "ArrowRight" ? 1 : -1);
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  });

  // -------------------------------------------------------------------
  // Gestos sobre la imagen
  // -------------------------------------------------------------------

  // Acercada: nunca deja un hueco del lado que sobra.
  const bounded = ({ x, y, s }) => {
    const { w, h } = baseOf(index);
    return {
      s,
      x: w * s <= vp.W ? (vp.W - w * s) / 2 : clamp(x, vp.W - w * s, 0),
      y: h * s <= vp.H ? (vp.H - h * s) / 2 : clamp(y, vp.H - h * s, 0),
    };
  };

  const startPinch = (g) => {
    const [a, b] = [...g.pointers.values()];
    // Si ya se estaba deslizando, las de al lado vuelven a su lugar.
    if (g.mode === "x" || g.mode === "y") {
      backRef.current.style.opacity = 1;
      setDragging(false);
      shown.forEach((i) => i !== index && place(i, restPose(i)));
    }
    const from = visiblePose(index);
    place(index, from);
    g.mode = "pinch";
    g.from = from;
    g.gap = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    g.mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    setZoomed(true);
  };

  const handlePointerDown = (e) => {
    if (closingRef.current || !vp || e.target.closest("button")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const g = gesture.current;
    if (g.pointers.size >= 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.pointers.size === 2) {
      if (!isVideo && !commentsOpen && g.mode !== "dead") startPinch(g);
      else if (g.mode === null) g.mode = "dead";
      return;
    }
    g.mode = null;
    g.x = e.clientX;
    g.y = e.clientY;
    g.time = e.timeStamp;
  };

  const handlePointerMove = (e) => {
    const g = gesture.current;
    const point = g.pointers.get(e.pointerId);
    if (!point || closingRef.current) return;
    point.x = e.clientX;
    point.y = e.clientY;

    if (g.mode === "pinch") {
      const [a, b] = [...g.pointers.values()];
      if (!b) return;
      const s = clamp((g.from.s * Math.hypot(a.x - b.x, a.y - b.y)) / g.gap, 0.8, MAX_ZOOM);
      const k = s / g.from.s;
      place(index, {
        s,
        x: (a.x + b.x) / 2 - (g.mid.x - g.from.x) * k,
        y: (a.y + b.y) / 2 - (g.mid.y - g.from.y) * k,
      });
      return;
    }

    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.mode === null) {
      if (Math.hypot(dx, dy) < 8) return;
      if (zoomedRef.current) {
        g.mode = "pan";
        g.from = visiblePose(index);
      } else {
        g.mode = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        if (g.mode === "y") {
          setDragging(true);
          setRound(index, 1);
        }
      }
    }
    if (g.mode === "pan") {
      place(index, bounded({ s: g.from.s, x: g.from.x + dx, y: g.from.y + dy }));
    } else if (g.mode === "x" && count > 1) {
      // En la primera y la última, se resiste.
      const stuck = (dx > 0 && index === 0) || (dx < 0 && index === count - 1);
      shown.forEach((i) => {
        const rest = restPose(i);
        place(i, { ...rest, x: rest.x + (stuck ? dx * 0.3 : dx) });
      });
    } else if (g.mode === "y") {
      const rest = restPose(index);
      const down = Math.max(0, dy);
      const s = Math.max(0.6, 1 - down / 900) * rest.s;
      place(index, {
        x: rest.x + dx * 0.7 + (baseOf(index).w * (rest.s - s)) / 2,
        y: rest.y + down,
        s,
      });
      backRef.current.style.opacity = Math.max(0.15, 1 - down / 420);
    }
  };

  const handlePointerEnd = (e) => {
    const g = gesture.current;
    if (!g.pointers.delete(e.pointerId) || closingRef.current) return;
    const cancelled = e.type !== "pointerup";
    const { mode } = g;

    if (mode === "pinch") {
      const pose = poses.current.get(index);
      if (pose.s > 1.05) {
        moveTo(index, bounded(pose), 180);
        // El dedo que queda la sigue moviendo.
        const left = [...g.pointers.values()][0];
        if (left) {
          g.mode = "pan";
          g.from = bounded(pose);
          g.x = left.x;
          g.y = left.y;
        }
      } else {
        settle(200);
        // Ese dedo ya no hace nada: que no la cierre sin querer.
        g.mode = "dead";
      }
      return;
    }
    if (g.pointers.size > 0) return;
    g.mode = null;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    const time = Math.max(1, e.timeStamp - g.time);

    if (mode === null) {
      if (cancelled) return;
      if (commentsOpen) closeComments();
      else setClean((v) => !v);
    } else if (mode === "x") {
      const enough = Math.abs(dx) > 50 || (Math.abs(dx) > 20 && Math.abs(dx) / time > 0.5);
      if (enough && !cancelled) step(dx < 0 ? 1 : -1);
      else settle(200);
    } else if (mode === "y") {
      const enough = !cancelled && (dy > 90 || (dy > 30 && dy / time > 0.6));
      if (enough && (fromWall || !commentsOpen)) {
        close();
        return;
      }
      setDragging(false);
      setRound(index, 0);
      backRef.current.style.opacity = 1;
      if (enough) closeComments();
      else settle(200);
    }
  };

  // La orilla de arriba del panel: bajarla lo cierra.
  const panelDrag = useRef(null);
  const handlePanelDown = (e) => {
    if (e.target.closest("button")) return;
    panelDrag.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
    panelRef.current.style.transition = "none";
  };
  const handlePanelMove = (e) => {
    if (panelDrag.current === null) return;
    panelRef.current.style.transform = `translate3d(0, ${Math.max(0, e.clientY - panelDrag.current)}px, 0)`;
  };
  const handlePanelEnd = (e) => {
    if (panelDrag.current === null) return;
    const down = e.clientY - panelDrag.current;
    panelDrag.current = null;
    panelRef.current.style.transition = "";
    panelRef.current.style.transform = "";
    if (down > 80 && e.type === "pointerup") closeComments();
  };

  // -------------------------------------------------------------------
  // Pintar
  // -------------------------------------------------------------------

  const near = leftHand ? "left" : "right"; // el lado del pulgar
  const far = leftHand ? "right" : "left";
  const toggleHand = () => {
    saveLeftHand(!leftHand);
    setLeftHand(!leftHand);
  };

  const soundOn = isVideo && player.activeId ? !player.muted : player.soundOn;
  const paused = !player.activeId || player.paused;
  const remaining = player.activeId ? player.remaining : (post.video && post.video.duration) || 0;

  const items = [
    {
      key: "comment",
      label: commentCount > 0 ? `${t("feed.comment")}, ${commentCount}` : t("feed.comment"),
      number: commentCount,
      onClick: () => onCommentsOpen(true),
    },
    { key: "share", label: t("feed.sharePost"), onClick: onShare },
    { key: "save", label: t(saved ? "feed.unsavePost" : "feed.savePost"), filled: saved, onClick: onSave },
  ];
  if (isVideo) {
    items.push({
      key: soundOn ? "soundOn" : "soundOff",
      label: t(soundOn ? "video.soundOff" : "video.soundOn"),
      onClick: () => toggleSound(slotId),
    });
  }
  const radius = items.length > 3 ? 110 : 96;
  const spread = items.length > 3 ? 32 : 40;
  const arcStyle = (i) => {
    const angle = ((88 - i * spread) * Math.PI) / 180;
    return { [near]: `${22 + Math.cos(angle) * radius}px`, bottom: `${26 + Math.sin(angle) * radius}px` };
  };

  const uiHidden = !ready || closing || clean || dragging || commentsOpen;
  const panelShown = commentsOpen && ready && !closing;
  const longText = (post.text || "").length > 44 || (post.text || "").includes("\n");
  const photoAlt = (i) => t("feed.openPhoto", { n: i + 1, total: count });

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("full.title", { name: post.authorName || "" })}
      tabIndex={-1}
      style={{ ...styles.root, outline: "none" }}
    >
      <div ref={backRef} style={styles.back}>
        <div style={styles.glare} />
      </div>

      <div
        style={styles.stage}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        {vp &&
          shown.map((i) => {
            const { w, h } = baseOf(i);
            return (
              <div
                key={i}
                ref={(el) => {
                  if (el) slideEls.current.set(i, el);
                  else slideEls.current.delete(i);
                }}
                style={{
                  ...styles.slide,
                  width: `${w}px`,
                  height: `${h}px`,
                  // Acercada y quieta se vuelve a dibujar nítida.
                  willChange: zoomed && i === index ? "auto" : "transform",
                }}
              >
                {/* Tapa por abajo, tapa por arriba, imagen (layersOf). */}
                <div style={styles.crop}>
                  <div style={styles.crop}>
                    <div style={styles.crop}>
                      {isVideo ? (
                        <FullVideo video={post.video} slotId={slotId} />
                      ) : (
                        <FullPhoto
                          key={images[i]}
                          acc={currentUid}
                          postId={post.id}
                          src={images[i]}
                          firstSrc={originEl(i)?.querySelector("img")?.currentSrc}
                          alt={photoAlt(i)}
                          onRatio={(src, ratio) => {
                            // La que ya se conocía no cambia nada.
                            if (Math.abs(ratioOf(i) - ratio) < 0.01) return;
                            rememberPhotoRatio(src, ratio);
                            setMeasured((m) => (m[src] === ratio ? m : { ...m, [src]: ratio }));
                          }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
      </div>

      <div ref={uiRef} className="pt-full-ui" data-hidden={uiHidden || undefined} style={styles.ui}>
        <button
          ref={closeBtnRef}
          type="button"
          style={{ ...styles.round(44), [far]: "12px", top: "14px" }}
          onClick={close}
          aria-label={t("imageViewer.close")}
          title={t("imageViewer.close")}
        >
          <LineIcon name="close" size={22} />
        </button>
        <button
          type="button"
          style={{ ...styles.round(44), [near]: "12px", top: "14px" }}
          onClick={toggleHand}
          aria-label={t("full.hand")}
          title={t("full.hand")}
        >
          <LineIcon name="hand" size={22} />
        </button>

        {index > 0 && (
          <button
            type="button"
            style={{ ...styles.round(44), left: "8px", top: "42%" }}
            onClick={() => step(-1)}
            aria-label={t("feed.prevPhoto")}
          >
            <LineIcon name="prev" />
          </button>
        )}
        {index < count - 1 && (
          <button
            type="button"
            style={{ ...styles.round(44), right: "8px", top: "42%" }}
            onClick={() => step(1)}
            aria-label={t("feed.nextPhoto")}
          >
            <LineIcon name="next" />
          </button>
        )}

        <div style={{ ...styles.info, [far]: "12px" }}>
          {count > 1 && <span style={styles.tag}>{t("full.photo", { n: index + 1, total: count })}</span>}
          {isVideo && (
            <button
              type="button"
              style={{ ...styles.tag, ...styles.tagButton }}
              onClick={() => togglePlay(slotId)}
              aria-label={t(paused ? "video.play" : "video.pause")}
            >
              <LineIcon name={paused ? "play" : "pause"} size={20} filled={paused} />
              {formatTime(remaining)}
            </button>
          )}
          {like.count > 0 && (
            <button
              type="button"
              style={{ ...styles.tag, ...styles.tagButton }}
              onClick={onSeeReactions}
              aria-label={t("feed.seeReactions")}
              title={t("feed.seeReactions")}
            >
              <ReactionStack reactions={post.reactions} />
            </button>
          )}
          <div style={styles.card}>
            <button type="button" style={styles.name} onClick={() => onOpenProfile(post.authorId)}>
              {post.authorName}
            </button>
            {text && (
              <p style={{ ...styles.text, ...(longText ? (expanded ? styles.expanded : styles.clamped) : null) }}>
                {text}
              </p>
            )}
            {text && longText && (
              <button
                type="button"
                style={styles.more}
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
              >
                {t(expanded ? "feed.readLess" : "feed.readMore")}
              </button>
            )}
          </div>
        </div>

        {items.map((item, i) => (
          <button
            key={i}
            type="button"
            style={{ ...styles.round(54), ...arcStyle(i), ...(item.filled ? { color: "var(--accent2)" } : null) }}
            onClick={item.onClick}
            aria-label={item.label}
            title={item.label}
          >
            <LineIcon name={item.key} size={22} filled={!!item.filled} />
            {item.number > 0 && item.number}
          </button>
        ))}

        <div
          ref={likeRef}
          style={{ position: "absolute", [near]: "14px", bottom: "18px", width: "70px", height: "70px" }}
          {...likeTriggerProps}
        >
          <button
            type="button"
            style={{ ...styles.round(70), top: 0, left: 0, fontSize: "13px" }}
            onClick={() => {
              if (!consumeLongPress()) like.quick();
            }}
            aria-label={like.count ? `${t("feed.like")}, ${like.count}` : t("feed.like")}
            aria-pressed={!!like.mine}
          >
            {like.art(like.count > 0 ? 34 : 42)}
            {like.count > 0 && like.count}
          </button>
          {pickerOpen && (
            <ReactionPicker
              renderIcon={(type) => (
                <ReactionArt type={type} identity={myProfile?.identity} symbol={myProfile?.symbol} size={32} />
              )}
              myReaction={like.mine}
              onSelect={(type) => {
                like.pick(type);
                setPickerOpen(false);
              }}
              style={{ bottom: "100%", left: "auto", [near]: 0, [far]: "auto", pointerEvents: "auto" }}
            />
          )}
        </div>
      </div>

      {vp && (
        <section
          ref={panelRef}
          className="pt-full-panel"
          data-closed={!panelShown || undefined}
          aria-label={t("full.comments")}
          style={{ ...styles.panel, height: `${panelH}px`, bottom: `${vp.H - visibleBottom}px` }}
          onFocus={(e) => setTyping(e.target.tagName === "INPUT" && window.matchMedia("(pointer: coarse)").matches)}
          onBlur={() => setTyping(false)}
        >
          {panelH > 170 && (
            <div
              style={styles.panelHead}
              onPointerDown={handlePanelDown}
              onPointerMove={handlePanelMove}
              onPointerUp={handlePanelEnd}
              onPointerCancel={handlePanelEnd}
            >
              <span style={styles.grip} aria-hidden="true" />
              <h2 style={styles.panelTitle}>{t("full.comments")}</h2>
              <button
                type="button"
                style={styles.panelClose}
                onClick={closeComments}
                aria-label={t("imageViewer.close")}
              >
                <LineIcon name="close" size={22} />
              </button>
            </div>
          )}
          {comments}
          {/* Con el teclado abierto, la barra del iPhone queda tapada. */}
          <div style={{ flexShrink: 0, height: keyboardOpen ? "8px" : "calc(10px + env(safe-area-inset-bottom, 0px))" }} />
        </section>
      )}

      {sheets}
    </div>,
    document.body
  );
}
