import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/*
  MediaPickerMenu — punto 135.

  Menú flotante para elegir de dónde sale una foto o un video, con un
  diseño propio parecido al del iPhone: una tarjeta oscura junto al botón
  que se tocó, con filas "ícono + texto" y una línea fina entre ellas.
  Aparece con un fundido suave (solo opacidad) y se cierra tocando fuera
  (o con Escape). Sin botón "Cancelar".

  Reglas (después del daño del punto 135, ver CONTEXTO.md):
  - SIN backdrop-filter, sin blur, sin efecto vidrio (Chromium en Android).
  - Todos los estilos en línea, aquí mismo: nada en index.css, body, html
    ni :root, y ningún contenedor padre cambia.
  - Se monta solo mientras está abierto (cerrado devuelve null). Va en un
    portal a <body> para que ningún contenedor lo recorte; solo se agrega
    ahí su propio elemento, que se quita al cerrarse.

  Reutilizable (punto 136, solo Android): Momentos, Muro (publicar y
  editar), chat, foto de perfil y Tienda. Cada lugar usa IS_ANDROID,
  mediaMenuItems y openFileInput (abajo). No abre nada por
  su cuenta: cada fila llama a su `onSelect` dentro del mismo toque, que es
  lo que hace falta para poder abrir la cámara o el selector de archivos.

  Props:
  - open, anchorEl (junto a qué elemento aparece), onClose, ariaLabel.
  - items: [{ key, label, icon: "library" | "photo" | "video", onSelect }].
*/

// Punto 136: el menú es SOLO para Android. En iPhone y computadora cada
// lugar sigue haciendo exactamente lo de antes (input.click() directo).
export const IS_ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");

// Las filas del menú: Fototeca y Tomar foto siempre; Grabar video solo si
// ese lugar acepta video. `onPick(kind)` recibe "library", "photo" o "video".
export function mediaMenuItems(t, { video = false, onPick }) {
  return [
    { key: "library", icon: "library", label: t("media.pickLibrary"), onSelect: () => onPick("library") },
    { key: "photo", icon: "photo", label: t("media.takePhoto"), onSelect: () => onPick("photo") },
    ...(video
      ? [{ key: "video", icon: "video", label: t("media.recordVideo"), onSelect: () => onPick("video") }]
      : []),
  ];
}

// Abre el <input type="file"> de ese lugar según la fila elegida (solo se
// llama desde el menú, o sea solo en Android). "photo" / "video": la cámara
// (capture), un archivo. "library": exactamente como estaba el input
// (`accept` y `multiple` de ese lugar), sin capture. Lo que pasa después
// (el onChange del input) no cambia.
export function openFileInput(input, kind, { accept, multiple = false }) {
  if (!input) return;
  if (kind === "photo" || kind === "video") {
    input.accept = kind === "photo" ? "image/*" : "video/*";
    input.multiple = false;
    input.setAttribute("capture", "environment");
  } else {
    input.accept = accept;
    input.multiple = multiple;
    input.removeAttribute("capture");
  }
  input.click();
}

const WIDTH = 240;
const GAP = 8; // separación con el botón
const EDGE = 10; // margen con los bordes de la pantalla
const TEXT = "#f5f5f7";
const LINE = "rgba(255, 255, 255, 0.12)";
const PRESSED = "rgba(255, 255, 255, 0.08)";

// Fondo oscuro casi sólido (99 %: no se lee lo de atrás) con un toque del
// color del tema. Si el navegador no entiende color-mix, queda el oscuro
// sin el toque.
function cardBackground() {
  const mix = "color-mix(in srgb, color-mix(in srgb, #17171c 84%, var(--accent)) 99%, transparent)";
  const ok = typeof CSS !== "undefined" && CSS.supports && CSS.supports("background-color", mix);
  return ok ? mix : "rgba(23, 23, 28, 0.99)";
}

function Icon({ name }) {
  const common = {
    width: 22,
    height: 22,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    style: { flexShrink: 0 },
  };
  if (name === "photo") {
    // Cámara de fotos.
    return (
      <svg {...common}>
        <path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.4-2h5.2l1.4 2h2a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
        <circle cx="12" cy="12.5" r="3.4" />
      </svg>
    );
  }
  if (name === "video") {
    // Cámara de video.
    return (
      <svg {...common}>
        <rect x="3" y="6.5" width="12.5" height="11" rx="2.2" />
        <path d="M15.5 10.5l5-3v9l-5-3z" />
      </svg>
    );
  }
  // Fototeca: dos fotos, una detrás de otra.
  return (
    <svg {...common}>
      <path d="M7 4.5h11a2 2 0 0 1 2 2V15" />
      <rect x="4" y="7.5" width="13" height="12" rx="2" />
      <path d="M4.5 17l3.6-3.6 2.6 2.6 1.8-1.8 3.8 3.8" />
      <circle cx="13" cy="11" r="1.2" />
    </svg>
  );
}

function Menu({ anchorEl, items, onClose, ariaLabel }) {
  const menuRef = useRef(null);
  const [pos, setPos] = useState(null); // { top, left, width }
  const [shown, setShown] = useState(false);
  const [pressed, setPressed] = useState(null);

  // Junto al botón: abajo si cabe, si no arriba; sin salirse de la
  // pantalla. Se mide antes de pintar para que no "salte".
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = anchorEl
      ? anchorEl.getBoundingClientRect()
      : { left: vw / 2, top: vh / 2, bottom: vh / 2 };
    const h = menu.offsetHeight;
    const width = Math.min(WIDTH, vw - EDGE * 2);
    const left = Math.min(Math.max(r.left, EDGE), vw - width - EDGE);
    const top = r.bottom + GAP + h <= vh - EDGE ? r.bottom + GAP : Math.max(EDGE, r.top - GAP - h);
    setPos({ top, left, width });
  }, [anchorEl]);

  // Fundido de entrada: se pinta con opacidad 0 y en el cuadro siguiente
  // pasa a 1 (la transición está en el estilo en línea).
  useEffect(() => {
    if (!pos) return undefined;
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, [pos]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  const backdropStyle = {
    position: "fixed",
    inset: 0,
    zIndex: 1000,
    background: "transparent",
    WebkitTapHighlightColor: "transparent",
  };
  const menuStyle = {
    position: "fixed",
    top: pos ? pos.top : 0,
    left: pos ? pos.left : 0,
    width: pos ? pos.width : WIDTH,
    boxSizing: "border-box",
    borderRadius: "18px",
    overflow: "hidden",
    background: cardBackground(),
    border: `1px solid ${LINE}`,
    boxShadow: "0 10px 30px rgba(0, 0, 0, 0.28), 0 2px 8px rgba(0, 0, 0, 0.16)",
    color: TEXT,
    fontFamily: "var(--font-body)",
    visibility: pos ? "visible" : "hidden",
    opacity: shown ? 1 : 0,
    transition: "opacity 0.18s ease-out",
  };
  const rowStyle = (key, index) => ({
    display: "flex",
    alignItems: "center",
    gap: "14px",
    width: "100%",
    minHeight: "48px",
    padding: "12px 18px",
    margin: 0,
    border: "none",
    borderTop: index > 0 ? `1px solid ${LINE}` : "none",
    background: pressed === key ? PRESSED : "transparent",
    color: TEXT,
    fontFamily: "inherit",
    fontSize: "17px",
    fontWeight: 400,
    lineHeight: 1.2,
    textAlign: "left",
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
  });

  return createPortal(
    <div style={backdropStyle} onClick={onClose} role="presentation">
      <div
        ref={menuRef}
        style={menuStyle}
        role="menu"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
      >
        {items.map((item, index) => (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            style={rowStyle(item.key, index)}
            onPointerDown={() => setPressed(item.key)}
            onPointerUp={() => setPressed(null)}
            onPointerLeave={() => setPressed(null)}
            onClick={item.onSelect}
          >
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body
  );
}

export default function MediaPickerMenu({ open, ...rest }) {
  // Cerrado no se monta nada.
  if (!open || typeof document === "undefined") return null;
  return <Menu {...rest} />;
}
