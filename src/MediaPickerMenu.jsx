import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/*
  MediaPickerMenu — punto 135.

  Menú flotante para elegir de dónde sale una foto o un video, parecido al
  que muestra el iPhone: una tarjeta de vidrio (fondo semitransparente con
  desenfoque y un toque del color del tema) que aparece junto al botón que
  se tocó, creciendo desde él. Se cierra tocando fuera (o con Escape). Sin
  botón "Cancelar".

  Es reutilizable (Momentos hoy; Muro, chat y demás después). No abre nada
  por su cuenta: cada fila llama a su `onSelect` dentro del mismo toque,
  que es lo que hace falta para poder abrir el selector de archivos o la
  cámara.

  Props:
  - open: si se muestra.
  - anchorEl: el elemento junto al que aparece (su posición en pantalla).
  - items: [{ key, label, icon: "library" | "photo" | "video", onSelect }].
  - onClose: tocar fuera / Escape.
  - ariaLabel: nombre del menú para lectores de pantalla.

  Va en un portal a <body>, así ningún contenedor con overflow o transform
  lo recorta. Estilos y animación en index.css (pt-media-menu*): colores
  del tema activo, con un fondo sólido de respaldo donde no hay
  desenfoque o color-mix.
*/

const WIDTH = 240;
const GAP = 8; // separación con el botón
const EDGE = 10; // margen con los bordes de la pantalla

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

export default function MediaPickerMenu({ open, anchorEl, items, onClose, ariaLabel }) {
  const menuRef = useRef(null);
  const [pos, setPos] = useState(null); // { top, left, origin }

  // Posición junto al botón: abajo si cabe, si no arriba; sin salirse de
  // la pantalla. Se mide antes de pintar para que no "salte".
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const menu = menuRef.current;
    if (!menu) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = anchorEl
      ? anchorEl.getBoundingClientRect()
      : { left: vw / 2, right: vw / 2, top: vh / 2, bottom: vh / 2, width: 0 };
    const h = menu.offsetHeight;
    const w = Math.min(WIDTH, vw - EDGE * 2);
    const left = Math.min(Math.max(r.left, EDGE), vw - w - EDGE);
    const below = r.bottom + GAP + h <= vh - EDGE;
    const top = below ? r.bottom + GAP : Math.max(EDGE, r.top - GAP - h);
    // Crece desde el centro del botón.
    const ox = Math.min(Math.max(r.left + r.width / 2 - left, 0), w);
    setPos({ top, left, width: w, origin: `${ox}px ${below ? "0" : "100%"}` });
  }, [open, anchorEl]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    const onResize = () => onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const menuStyle = pos
    ? { top: pos.top, left: pos.left, width: pos.width, transformOrigin: pos.origin }
    : { top: 0, left: 0, width: WIDTH, visibility: "hidden" };

  return createPortal(
    <div className="pt-media-menu-backdrop" onClick={onClose} role="presentation">
      <div
        ref={menuRef}
        className={pos ? "pt-media-menu pt-media-menu-in" : "pt-media-menu"}
        style={menuStyle}
        role="menu"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
      >
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            className="pt-media-menu-item"
            onClick={item.onSelect}
          >
            <span className="pt-media-menu-icon">
              <Icon name={item.icon} />
            </span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body
  );
}
