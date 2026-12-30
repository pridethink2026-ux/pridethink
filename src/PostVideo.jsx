import React, { useEffect, useRef } from "react";
import { useLanguage } from "./LanguageContext";
import LineIcon from "./LineIcon";
import {
  useFeedVideo,
  useAutoplayVideos,
  registerSlot,
  togglePlay,
  toggleSound,
} from "./feedVideo";
import { videoPlaybackUrls } from "./videoStorage";
import { cropShare, isNormalRatio } from "./photoRatios";

/*
  PostVideo — punto 101 (videos en el Muro).

  El video de un post (post.video, ver videoJob.js):
  - "approved": con UN reproductor compartido (feedVideo.js) que se pone en
    este marco cuando el post está a la vista: arranca solo en silencio.
    Tocarlo lo abre a pantalla completa (onOpen(slotId), PostFullscreen.jsx;
    ahí se pausa); sin onOpen (al editar), pausa o sigue. Adentro, abajo a
    la derecha: sonido con lo que falta (activa o silencia TODOS los
    videos).
  - "pending" / "rejected": un aviso. PostCard (Feed.jsx) solo deja llegar
    aquí al autor; a los demás no les muestra el post.

  MARCO (punto 150): el tamaño lo pone .pt-post-media (index.css) con las
  medidas guardadas en el post (videoRatio), así el Muro no salta. Los más
  altos que 5:7 esconden una parte, casi toda de abajo (--crop-y, cropShare
  en photoRatios.js). La miniatura usa el MISMO marco.

  El ▶ grande sobre el video usa negro translúcido y blanco fijos (no del
  tema), igual que la "✕" de MultiImageUploader: va encima de una imagen
  cualquiera y tiene que leerse siempre.
*/

export function formatTime(seconds) {
  const s = Math.max(0, Math.ceil(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// Ancho / alto del video (9:16 si falta o es rara).
export function videoRatio(video) {
  const ratio = video.width / video.height;
  return isNormalRatio(ratio) ? ratio : 720 / 1280;
}

// Sonido y tiempo, dentro de la imagen (.pt-post-tag le da 44px al tacto).
const tagStyle = {
  position: "absolute",
  right: "10px",
  bottom: "10px",
  height: "28px",
  minWidth: "44px",
  padding: "0 10px",
  border: "none",
  borderRadius: "999px",
  background: "var(--surface)",
  boxShadow: "0 0 0 1px var(--border)",
  color: "var(--text)",
  fontFamily: "inherit",
  fontSize: "13px",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  cursor: "pointer",
  zIndex: 2,
};

let instanceCounter = 0;

// urls: { url, posterUrl } de videoStorage.js (videoPlaybackUrls).
function ApprovedVideo({ postId, video, urls, onOpen }) {
  const { t } = useLanguage();
  const frameRef = useRef(null);
  const mountRef = useRef(null);
  // Un id por instancia (no solo por post): si el mismo post apareciera
  // dos veces en pantalla, cada marco es un lugar distinto.
  const slotIdRef = useRef(null);
  if (!slotIdRef.current) {
    instanceCounter += 1;
    slotIdRef.current = `${postId}#${instanceCounter}`;
  }
  const slotId = slotIdRef.current;
  const player = useFeedVideo(slotId);
  const autoplay = useAutoplayVideos();
  const isActive = player.activeId === slotId;

  useEffect(() => {
    if (!frameRef.current || !mountRef.current) return undefined;
    return registerSlot(slotId, {
      observeEl: frameRef.current,
      mount: mountRef.current,
      url: urls.url,
      duration: video.duration || 0,
    });
  }, [slotId, urls.url, video.duration]);

  const remaining = isActive ? player.remaining : Math.ceil(video.duration || 0);
  const soundOn = isActive ? !player.muted : player.soundOn;
  // ▶ grande: en pausa por la persona, bloqueado por el navegador, o con
  // la reproducción automática apagada (Perfil) mientras no esté sonando.
  const showBigPlay = isActive
    ? player.paused && (player.userPaused || player.blocked || !autoplay)
    : !autoplay;
  const tapLabel = onOpen
    ? t("video.fullscreen")
    : isActive && !player.paused
    ? t("video.pause")
    : t("video.play");

  const frameStyle = {
    // La usan la miniatura y el <video> compartido (feedVideo.js).
    "--crop-y": `${cropShare(videoRatio(video)) * 100}%`,
    position: "absolute",
    inset: 0,
    borderRadius: "22px",
    overflow: "hidden",
    background: "var(--bg)",
    boxShadow: "var(--post-drop)",
    // Capa propia (fallo del iPhone: el post de abajo quedaba en blanco,
    // con solo una rayita de su foto). Así el marco recorta sus esquinas
    // él mismo y los botones (zIndex 1 y 2) quedan contenidos aquí y no en
    // la página entera, y Safari no tiene que dibujar aparte lo que sigue.
    isolation: "isolate",
    transform: "translateZ(0)",
  };
  const fillStyle = { position: "absolute", inset: 0, width: "100%", height: "100%" };
  const posterStyle = { ...fillStyle, objectFit: "cover", objectPosition: "50% var(--crop-y)", display: "block" };
  const tapStyle = {
    ...fillStyle,
    zIndex: 1,
    border: "none",
    padding: 0,
    margin: 0,
    background: "transparent",
    cursor: "pointer",
  };
  const bigPlayStyle = {
    position: "absolute",
    top: "50%",
    left: "50%",
    transform: "translate(-50%, -50%)",
    width: "64px",
    height: "64px",
    borderRadius: "50%",
    background: "rgba(0, 0, 0, 0.5)",
    color: "#fff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: "4px",
    boxSizing: "border-box",
    pointerEvents: "none",
    zIndex: 2,
  };

  return (
    <div ref={frameRef} style={frameStyle}>
      {/* Sin loading="lazy": Safari pide esas imágenes casi al entrar en
          pantalla y el marco se veía vacío un momento. Es un JPG chico. */}
      {urls.posterUrl && <img src={urls.posterUrl} alt="" decoding="async" style={posterStyle} />}
      {/* Aquí feedVideo.js pone el <video> compartido; React no lo toca. */}
      <div ref={mountRef} style={fillStyle} />
      <button
        type="button"
        style={tapStyle}
        onClick={() => (onOpen ? onOpen(slotId) : togglePlay(slotId))}
        aria-label={tapLabel}
        data-video-slot={slotId}
      />
      {showBigPlay && (
        <span style={bigPlayStyle} aria-hidden="true">
          <LineIcon name="play" size={32} filled />
        </span>
      )}
      <button
        type="button"
        className="pt-post-tag"
        style={tagStyle}
        onClick={() => toggleSound(slotId)}
        aria-label={soundOn ? t("video.soundOff") : t("video.soundOn")}
        aria-pressed={soundOn}
        title={soundOn ? t("video.soundOff") : t("video.soundOn")}
      >
        <LineIcon name={soundOn ? "soundOn" : "soundOff"} size={18} />
        {formatTime(remaining)}
      </button>
    </div>
  );
}

// Los links de un video aprobado, o null (en proceso o rechazado).
const approvedUrls = (video) => (video.status === "approved" ? videoPlaybackUrls(video) : null);
export const isVideoReady = (video) => !!video && !!approvedUrls(video);

export default function PostVideo({ postId, video, onOpen }) {
  const { t } = useLanguage();

  const urls = approvedUrls(video);
  if (urls) {
    return <ApprovedVideo postId={postId} video={video} urls={urls} onOpen={onOpen} />;
  }

  const noticeStyle = {
    marginTop: "10px",
    padding: "14px",
    borderRadius: "12px",
    border: "1px dashed var(--border)",
    background: "var(--surface-alt)",
    color: "var(--text-muted)",
    fontSize: "13px",
    textAlign: "center",
  };
  return (
    <div style={noticeStyle} role="status">
      {video.status === "rejected" ? t("video.rejected") : t("video.processing")}
    </div>
  );
}
