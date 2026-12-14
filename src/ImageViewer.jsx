import React, { useEffect, useRef, useState } from "react";
import { useLanguage } from "./LanguageContext";

/*
  ImageViewer
  -----------
  Visor de imagen a pantalla completa (lightbox), punto 60. Overlay fijo
  con fondo oscuro semi-transparente sobre la imagen elegida; si el
  producto tiene más de una foto, permite navegar entre todas con flechas
  (circular: después de la última vuelve a la primera) además de con las
  flechas del teclado. Se cierra con el botón ✕, tocando fuera de la
  imagen, con Escape o deslizando hacia abajo con un dedo (2026-12-14:
  la foto sigue al dedo y el fondo se aclara; pasando SWIPE_CLOSE_PX se
  cierra, si no vuelve a su lugar). Un deslizamiento más horizontal que
  vertical, o con dos dedos (pellizcar para hacer zoom), no cuenta.

  Genérico a propósito (no sabe nada de "producto"): recibe el array de
  URLs y el índice inicial, y solo avisa "cerrar" hacia arriba — quien lo
  usa (ProductDetailScreen.jsx, StoreScreen.jsx) decide de dónde salieron
  esas URLs. También lo usan las fotos del Muro (Feed.jsx), del chat
  (Chat.jsx) y la foto de perfil (UserProfile.jsx y AuthProfile.jsx).

  Props:
  - `images` (array de strings, obligatoria): las URLs a mostrar.
  - `startIndex` (número, default 0): con cuál empezar.
  - `onClose()` (obligatoria).
  - `alt` (string, default ""): texto alternativo de la imagen (punto 63:
    el nombre de la persona, para la foto de perfil).
  - `preventSave` (booleano, default false, punto 63 — solo lo activa la
    foto de perfil en UserProfile.jsx): desactiva, SOLO sobre la imagen, el
    menú de clic derecho ("Guardar imagen como…"), arrastrarla fuera de la
    página y el menú de mantener presionado en iOS (WebkitTouchCallout).
    No toca el teclado, el botón ✕ ni el texto alternativo. Es solo una
    traba de "un clic": no impide capturas de pantalla ni sacar la URL
    desde las herramientas de desarrollo (photoURL es un campo público).

  Fondo `rgba(0,0,0,0.85)` fijo (no de tema) a propósito: mismo criterio
  ya documentado en GiftFriendModal.jsx/SharePostModal.jsx para sus
  overlays — un fondo de "apagar la pantalla" tiene que verse igual sin
  importar el tema visual activo, y ninguna variable de themes.js
  representa ese concepto.
*/

const styles = {
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.85)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px",
    zIndex: 60,
    boxSizing: "border-box",
    // Solo pellizcar (zoom) queda en manos del navegador: así deslizar
    // hacia abajo no mueve la página de atrás ni la recarga.
    touchAction: "pinch-zoom",
    overscrollBehavior: "contain",
  },
  image: {
    maxWidth: "90vw",
    maxHeight: "85vh",
    objectFit: "contain",
    borderRadius: "8px",
    display: "block",
    userSelect: "none",
  },
  closeBtn: {
    position: "absolute",
    top: "18px",
    right: "18px",
    width: "40px",
    height: "40px",
    borderRadius: "50%",
    border: "1px solid rgba(255,255,255,0.3)",
    background: "rgba(0,0,0,0.4)",
    color: "#fff",
    fontSize: "20px",
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  },
  navBtn: (side) => ({
    position: "absolute",
    top: "50%",
    [side]: "18px",
    transform: "translateY(-50%)",
    width: "44px",
    height: "44px",
    borderRadius: "50%",
    border: "1px solid rgba(255,255,255,0.3)",
    background: "rgba(0,0,0,0.4)",
    color: "#fff",
    fontSize: "22px",
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  }),
  counter: {
    position: "absolute",
    bottom: "18px",
    left: "50%",
    transform: "translateX(-50%)",
    padding: "5px 14px",
    borderRadius: "999px",
    background: "rgba(0,0,0,0.4)",
    color: "#fff",
    fontSize: "12px",
    fontWeight: 600,
  },
};

// Cuánto hay que bajar la foto (px) para que se cierre al soltar.
const SWIPE_CLOSE_PX = 100;

export default function ImageViewer({ images, startIndex = 0, onClose, alt = "", preventSave = false }) {
  const { t } = useLanguage();
  const [index, setIndex] = useState(startIndex);
  const count = images.length;
  // Deslizar hacia abajo: dónde empezó el dedo y cuánto bajó.
  const touchRef = useRef(null); // null | { x, y, vertical: null | true | false }
  const [dragY, setDragY] = useState(0);

  const cancelSwipe = () => {
    touchRef.current = null;
    setDragY(0);
  };

  const handleTouchStart = (e) => {
    if (e.touches.length !== 1) {
      cancelSwipe();
      return;
    }
    const touch = e.touches[0];
    touchRef.current = { x: touch.clientX, y: touch.clientY, vertical: null };
  };

  const handleTouchMove = (e) => {
    const start = touchRef.current;
    if (!start) return;
    if (e.touches.length !== 1) {
      cancelSwipe();
      return;
    }
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    // Se decide una sola vez, con los primeros 10 px de movimiento.
    if (start.vertical === null) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      start.vertical = Math.abs(dy) > Math.abs(dx);
    }
    if (start.vertical) setDragY(Math.max(0, dy));
  };

  const handleTouchEnd = () => {
    if (!touchRef.current) return;
    const close = dragY > SWIPE_CLOSE_PX;
    cancelSwipe();
    if (close) onClose();
  };

  const dragging = dragY > 0;
  // El fondo se aclara mientras baja la foto (hasta un 60%).
  const overlayStyle = dragging
    ? { ...styles.overlay, background: `rgba(0,0,0,${0.85 * (1 - Math.min(dragY / 400, 0.6))})` }
    : styles.overlay;
  const imageStyle = {
    ...styles.image,
    ...(preventSave ? { WebkitTouchCallout: "none" } : null),
    transform: dragging ? `translateY(${dragY}px)` : undefined,
    // Mientras sigue al dedo, sin animación; al soltar, vuelve suave.
    transition: touchRef.current ? "none" : "transform 0.2s ease",
  };

  const goPrev = () => setIndex((i) => (i - 1 + count) % count);
  const goNext = () => setIndex((i) => (i + 1) % count);

  // Escape cierra, ← / → navegan — se agrega/quita el listener con el
  // componente (se monta/desmonta cada vez que se abre/cierra el visor).
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && count > 1) goPrev();
      else if (e.key === "ArrowRight" && count > 1) goNext();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  if (count === 0) return null;

  return (
    <div
      style={overlayStyle}
      onClick={onClose}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={cancelSwipe}
    >
      <img
        src={images[index]}
        alt={alt}
        style={imageStyle}
        onClick={(e) => e.stopPropagation()}
        draggable={preventSave ? false : undefined}
        onDragStart={preventSave ? (e) => e.preventDefault() : undefined}
        onContextMenu={preventSave ? (e) => e.preventDefault() : undefined}
      />

      <button
        style={styles.closeBtn}
        onClick={onClose}
        title={t("imageViewer.close")}
        aria-label={t("imageViewer.close")}
      >
        ✕
      </button>

      {count > 1 && (
        <>
          <button
            style={styles.navBtn("left")}
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            title={t("imageViewer.previous")}
            aria-label={t("imageViewer.previous")}
          >
            ‹
          </button>
          <button
            style={styles.navBtn("right")}
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            title={t("imageViewer.next")}
            aria-label={t("imageViewer.next")}
          >
            ›
          </button>
          <span style={styles.counter}>
            {t("imageViewer.counter", { current: index + 1, total: count })}
          </span>
        </>
      )}
    </div>
  );
}
