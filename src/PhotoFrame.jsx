import React, { useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "./LanguageContext";

/*
  PhotoFrame (punto 114, pasos 6 y 7)
  ----------
  Una foto del Muro o del chat con su lugar reservado ANTES de que cargue:
  - Mientras carga, un marco con la proporción `ratio` (por defecto 4:5,
    la de casi todas las fotos de teléfono) y el brillo de carga
    (pt-skeleton) detrás. Si la descarga se corta a medias, lo que falta se
    ve como "cargando" y no como un hueco vacío.
  - Al cargar, el marco toma la proporción real de la foto (salvo con
    `fixedRatio`, la grilla cuadrada del Muro). Ese único cambio de alto se
    avisa con `onSizeChange(marco, diferencia)` para que la lista no salte
    (el chat lo usa); sin `onSizeChange`, si la foto está arriba de la
    pantalla y el navegador no lo corrige solo (Safari, ver
    NATIVE_SCROLL_ANCHORING), se corrige el desplazamiento de la página.
  - loading="lazy": solo baja las fotos que están por verse.
  - Si falla, se reintenta una vez sola; si vuelve a fallar, un botón
    "Reintentar" (sin abrir el visor).
  Los posts y mensajes no guardan el tamaño de sus fotos (ver el paso 9 en
  CONTEXTO.md), por eso la proporción real se conoce recién al cargar.
*/

// ¿El navegador mantiene solo lo que estás viendo cuando algo de arriba
// cambia de alto (scroll anchoring)? Chrome y Android sí; Safari no.
export const NATIVE_SCROLL_ANCHORING =
  typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("overflow-anchor", "auto");

const AUTO_RETRIES = 1;

const retryButtonStyle = {
  position: "absolute",
  inset: 0,
  margin: "auto",
  width: "fit-content",
  height: "fit-content",
  zIndex: 1,
  padding: "8px 14px",
  borderRadius: "999px",
  border: "1px solid var(--border)",
  background: "var(--surface)",
  color: "var(--text)",
  fontSize: "13px",
  fontWeight: 600,
  cursor: "pointer",
};

export default function PhotoFrame({
  src,
  alt = "",
  ratio = "4 / 5",
  fixedRatio = false,
  frameStyle,
  imgStyle,
  onClick,
  onSizeChange,
  // Punto 116 (opcional): se llama cuando la foto terminó de cargar. Lo usa
  // el chat y el Muro para guardarla en el teléfono (useSavedPhoto en
  // photoStore.js).
  onLoaded,
  // Punto 150 (opcional): onNaturalSize(ancho, alto) al cargar, para quien
  // pone el tamaño del marco desde afuera (PostPhotos.jsx).
  onNaturalSize,
  // Atributos extra del marco (teclado y lector de pantalla).
  frameProps,
}) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("loading"); // "loading" | "loaded" | "error"
  const [natural, setNatural] = useState(null); // { w, h } al cargar
  const [shownSrc, setShownSrc] = useState(src);
  const frameRef = useRef(null);
  const heightBeforeRef = useRef(null);

  // Otra foto en el mismo lugar: se empieza de cero.
  if (shownSrc !== src) {
    setShownSrc(src);
    setAttempt(0);
    setStatus("loading");
    setNatural(null);
  }

  const handleLoad = (e) => {
    const img = e.currentTarget;
    if (!fixedRatio && img.naturalWidth && img.naturalHeight && frameRef.current) {
      heightBeforeRef.current = frameRef.current.getBoundingClientRect().height;
      setNatural({ w: img.naturalWidth, h: img.naturalHeight });
      if (onNaturalSize) onNaturalSize(img.naturalWidth, img.naturalHeight);
    }
    setStatus("loaded");
    if (onLoaded) onLoaded();
  };

  const handleError = () => {
    if (attempt < AUTO_RETRIES) {
      setAttempt((n) => n + 1);
    } else {
      setStatus("error");
    }
  };

  const retry = (e) => {
    e.stopPropagation();
    setStatus("loading");
    setAttempt((n) => n + 1);
  };

  // Después de tomar la proporción real (antes de pintar): avisa cuánto
  // cambió el alto.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const before = heightBeforeRef.current;
    if (!frame || before === null) return;
    heightBeforeRef.current = null;
    const delta = frame.getBoundingClientRect().height - before;
    if (onSizeChange) {
      onSizeChange(frame, delta);
    } else if (delta && !NATIVE_SCROLL_ANCHORING && frame.getBoundingClientRect().top < 0) {
      window.scrollBy(0, delta);
    }
  }, [natural, onSizeChange]);

  const loaded = status === "loaded";
  const aspectRatio = !fixedRatio && natural ? `${natural.w} / ${natural.h}` : ratio;

  return (
    <div
      ref={frameRef}
      className={loaded ? undefined : "pt-skeleton"}
      style={{ position: "relative", overflow: "hidden", aspectRatio, ...frameStyle }}
      onClick={onClick}
      {...frameProps}
    >
      {status === "error" ? (
        <button type="button" style={retryButtonStyle} onClick={retry}>
          ↻ {t("common.retry")}
        </button>
      ) : (
        <img
          // Un elemento nuevo en cada intento: vuelve a pedir la foto.
          key={attempt}
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={handleLoad}
          onError={handleError}
          style={{
            position: "relative",
            zIndex: 1,
            display: "block",
            width: "100%",
            height: "100%",
            objectFit: "cover",
            ...imgStyle,
          }}
        />
      )}
    </div>
  );
}
