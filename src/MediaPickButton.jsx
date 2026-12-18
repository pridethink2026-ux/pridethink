import React, { useCallback, useRef, useState } from "react";
import { useLanguage } from "./LanguageContext";
import MediaPickerMenu, { IS_ANDROID, mediaMenuItems, openFileInput } from "./MediaPickerMenu";

/*
  MediaPickButton — punto 111.

  Botón único "Foto / Video" del editor de posts del Muro (Feed.jsx): una
  pastilla chica con borde en el degradado del tema (--accent → --accent2)
  y un ícono de dos fichas superpuestas, una foto atrás y un ▶ adelante,
  para que se entienda que sirve para las dos cosas. Al tocarlo las fichas
  se abren en abanico un instante (index.css, pt-media-fan-*; quietas con
  "reducir movimiento").

  Un solo selector que acepta fotos y videos (en el iPhone abre la fototeca
  con todo junto). Lo elegido se reparte así:
  - fotos → onPhotos(files) (MultiImageUploader, hasta `maxPhotos`);
  - un video → onVideo(file) (VideoPicker: recorte, compresión…);
  - fotos y videos mezclados → solo las fotos, con aviso;
  - varios videos → el primero, con aviso.
  Con fotos ya elegidas (`photoCount` > 0) sirve solo para agregar más
  fotos y muestra "N/M".

  Punto 136: en Android el toque abre primero MediaPickerMenu (Fototeca,
  Tomar foto y, si todavía no hay fotos, Grabar video). En iPhone y
  computadora el selector se abre directo, como siempre.

  Todos los colores salen de variables del tema, así se ve bien en los
  claros, los oscuros y los especiales (el dorado de Navidad incluido).
*/

const isVideo = (file) => (file.type || "").startsWith("video/");

export default function MediaPickButton({
  photoCount = 0,
  maxPhotos = 4,
  disabled = false,
  onPhotos,
  onVideo,
}) {
  const { t } = useLanguage();
  const inputRef = useRef(null);
  const [notice, setNotice] = useState("");
  // Cada toque vuelve a montar el ícono (key) para que el abanico se
  // reproduzca desde el principio.
  const [fanCount, setFanCount] = useState(0);
  const photosOnly = photoCount > 0;

  // Punto 136: en Android, primero el menú (Fototeca / Tomar foto / Grabar
  // video). En iPhone y computadora, el selector directo como siempre.
  const [menuOpen, setMenuOpen] = useState(false);
  const buttonRef = useRef(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const accept = photosOnly ? "image/*" : "image/*,video/*";

  const handleClick = () => {
    if (disabled) return;
    setFanCount((n) => n + 1);
    if (IS_ANDROID) {
      setMenuOpen(true);
      return;
    }
    if (inputRef.current) inputRef.current.click();
  };

  const handlePick = (kind) => {
    setMenuOpen(false);
    openFileInput(inputRef.current, kind, { accept, multiple: true });
  };

  const handleFile = (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    if (picked.length === 0) return;

    const videos = picked.filter(isVideo);
    const photos = picked.filter((f) => !isVideo(f));
    let nextNotice = "";

    if (photos.length > 0) {
      if (videos.length > 0) {
        nextNotice = photosOnly ? t("media.onlyPhotosNow") : t("media.mixedPicked");
      }
      onPhotos(photos);
    } else if (photosOnly) {
      nextNotice = t("media.onlyPhotosNow");
    } else {
      if (videos.length > 1) nextNotice = t("media.oneVideo");
      onVideo(videos[0]);
    }
    setNotice(nextNotice);
  };

  const label = photosOnly
    ? t("media.addMorePhotos", { count: photoCount, max: maxPhotos })
    : t("media.addLabel", { max: maxPhotos });

  const btnStyle = {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    padding: "5px 14px 5px 9px",
    borderRadius: "999px",
    border: "1.5px solid transparent",
    // Borde en degradado: el relleno va en padding-box y el degradado
    // asoma solo en el borde (border-box).
    background:
      "linear-gradient(var(--surface-alt), var(--surface-alt)) padding-box, linear-gradient(120deg, var(--accent), var(--accent2)) border-box",
    boxShadow: "0 1px 3px rgba(var(--shadow-rgb, 0, 0, 0), 0.18)",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
    fontSize: "13px",
    fontWeight: 600,
    lineHeight: 1,
    cursor: disabled ? "default" : "pointer",
    opacity: disabled ? "var(--disabled-opacity)" : 1,
    WebkitTapHighlightColor: "transparent",
  };
  const badgeStyle = {
    padding: "3px 7px",
    borderRadius: "999px",
    background: "var(--accent-soft)",
    border: "1px solid var(--accent-soft-border)",
    color: "var(--text)",
    fontSize: "11px",
    fontVariantNumeric: "tabular-nums",
  };
  const noticeStyle = {
    margin: "8px 0 0",
    fontSize: "12px",
    color: "var(--text-muted)",
    fontFamily: "var(--font-body)",
    lineHeight: 1.4,
  };

  return (
    <div>
      <button
        ref={buttonRef}
        type="button"
        className="pt-relief pt-media-btn"
        style={btnStyle}
        disabled={disabled}
        onClick={handleClick}
        aria-label={label}
        title={label}
      >
        <svg
          key={fanCount}
          className={fanCount > 0 ? "pt-media-fan" : undefined}
          width="28"
          height="22"
          viewBox="0 0 28 22"
          aria-hidden="true"
          style={{ overflow: "visible", flexShrink: 0 }}
        >
          {/* Ficha de atrás: la foto (montañita y sol). */}
          <g transform="rotate(-8 9 11)">
            <g className="pt-media-back">
              <rect
                x="2"
                y="3"
                width="15"
                height="13"
                rx="2.5"
                style={{ fill: "var(--surface)", stroke: "var(--accent)", strokeWidth: 1.6 }}
              />
              <circle cx="12.5" cy="7.2" r="1.5" style={{ fill: "var(--accent)" }} />
              <path
                d="M4.2 14l3.6-4.2 2.6 2.8 1.6-1.6 2.8 3"
                style={{
                  fill: "none",
                  stroke: "var(--accent)",
                  strokeWidth: 1.5,
                  strokeLinecap: "round",
                  strokeLinejoin: "round",
                }}
              />
            </g>
          </g>
          {/* Ficha de adelante: el video (▶). */}
          <g transform="rotate(7 19 14)">
            <g className="pt-media-front">
              <rect
                x="12"
                y="7.5"
                width="14"
                height="12"
                rx="2.5"
                style={{ fill: "var(--accent2)", stroke: "var(--surface)", strokeWidth: 1.4 }}
              />
              <path d="M17.4 10.6v5.8l4.8-2.9z" style={{ fill: "var(--surface)" }} />
            </g>
          </g>
        </svg>
        <span>{t("media.add")}</span>
        {photosOnly && (
          <span style={badgeStyle}>
            {photoCount}/{maxPhotos}
          </span>
        )}
      </button>

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple
        onChange={handleFile}
        style={{ display: "none" }}
      />

      <MediaPickerMenu
        open={menuOpen}
        anchorEl={buttonRef.current}
        onClose={closeMenu}
        ariaLabel={label}
        items={mediaMenuItems(t, { video: !photosOnly, onPick: handlePick })}
      />

      {notice && (
        <p style={noticeStyle} role="status">
          {notice}
        </p>
      )}
    </div>
  );
}
