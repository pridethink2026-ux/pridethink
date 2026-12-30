import React, { useEffect, useRef, useState } from "react";
import PhotoFrame from "./PhotoFrame";
import LineIcon from "./LineIcon";
import { useSavedPhoto } from "./photoStore";
import { postGroup, wallPhotoStore } from "./wallImages";
import { getPhotoRatio, rememberPhotoRatio } from "./photoRatios";
import { useLanguage } from "./LanguageContext";

/*
  PostPhotos (punto 150): las fotos de una publicación, enteras.
  - Una: casi a todo el ancho; solo se achica si no cabe de alto.
  - Varias: en fila, todas del mismo alto, se deslizan a los lados (con
    mouse, además, flechas).
  El tamaño lo pone el CSS (.pt-post-media y .pt-post-row en index.css) a
  partir de la proporción de cada foto: la recordada (photoRatios.js) o, la
  primera vez, 4:5 hasta que carga.
  `head` (autor y menú) va encima, en la esquina.
*/

const DEFAULT_RATIO = 4 / 5;

const frameStyle = {
  position: "absolute",
  inset: 0,
  // El tamaño lo da la caja de afuera, no la proporción de PhotoFrame.
  aspectRatio: "auto",
  // Capa propia: la foto (zIndex 1 en PhotoFrame) no tapa al autor.
  isolation: "isolate",
  borderRadius: "22px",
  background: "var(--surface-alt)",
  boxShadow: "var(--post-drop)",
  cursor: "pointer",
};

// Punto 116: si la foto ya se vio en este teléfono sale de ahí al instante
// (wallImages.js, useSavedPhoto); si no, baja de internet y se guarda.
function Photo({ acc, postId, src, label, onRatio, onOpen }) {
  const photo = useSavedPhoto(wallPhotoStore, acc, postGroup(postId), src, src);
  if (photo.reading) return <div className="pt-skeleton" style={frameStyle} onClick={onOpen} />;
  return (
    <PhotoFrame
      src={photo.src}
      alt=""
      frameStyle={frameStyle}
      onLoaded={photo.onLoaded}
      onNaturalSize={(w, h) => {
        rememberPhotoRatio(src, w / h);
        onRatio(src, w / h);
      }}
      onClick={onOpen}
      frameProps={{
        role: "button",
        tabIndex: 0,
        "aria-label": label,
        onKeyDown: (e) => {
          if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          onOpen();
        },
      }}
    />
  );
}

export default function PostPhotos({ acc, postId, images, onOpen, head }) {
  const { t } = useLanguage();
  const [measured, setMeasured] = useState({}); // dirección -> proporción
  const rowRef = useRef(null);
  const [edges, setEdges] = useState({ prev: false, next: false });

  const ratioOf = (src) => measured[src] || getPhotoRatio(src) || DEFAULT_RATIO;
  const onRatio = (src, ratio) => setMeasured((m) => (m[src] === ratio ? m : { ...m, [src]: ratio }));

  const updateEdges = () => {
    const row = rowRef.current;
    if (!row) return;
    const prev = row.scrollLeft > 4;
    const next = row.scrollLeft + row.clientWidth < row.scrollWidth - 4;
    setEdges((e) => (e.prev === prev && e.next === next ? e : { prev, next }));
  };
  // Después de cada cambio de fotos o de medidas.
  useEffect(updateEdges, [images, measured]);

  const photo = (src, i) => (
    <Photo
      acc={acc}
      postId={postId}
      src={src}
      label={t("feed.openPhoto", { n: i + 1, total: images.length })}
      onRatio={onRatio}
      onOpen={() => onOpen(i)}
    />
  );

  if (images.length === 1) {
    return (
      <div className="pt-post-media" style={{ "--r": ratioOf(images[0]) }}>
        {photo(images[0], 0)}
        {head}
      </div>
    );
  }

  const slide = (direction) =>
    rowRef.current?.scrollBy({ left: direction * rowRef.current.clientWidth * 0.8, behavior: "smooth" });
  // La más ancha decide el alto de la fila, para que todas quepan enteras.
  const widest = Math.max(1, ...images.map(ratioOf));

  return (
    <>
      <div style={{ position: "relative" }}>
        <div ref={rowRef} className="pt-post-row" style={{ "--wide": widest }} onScroll={updateEdges}>
          {images.map((src, i) => (
            <div key={src + i} className="pt-post-row-item" style={{ "--r": ratioOf(src) }}>
              {photo(src, i)}
            </div>
          ))}
        </div>
        {edges.prev && (
          <button
            type="button"
            className="pt-post-arrow"
            style={{ left: "8px" }}
            onClick={() => slide(-1)}
            aria-label={t("feed.prevPhoto")}
          >
            <LineIcon name="prev" />
          </button>
        )}
        {edges.next && (
          <button
            type="button"
            className="pt-post-arrow"
            style={{ right: "8px" }}
            onClick={() => slide(1)}
            aria-label={t("feed.nextPhoto")}
          >
            <LineIcon name="next" />
          </button>
        )}
        {head}
      </div>
      <p className="pt-post-free" style={{ fontSize: "14px", fontWeight: 600, marginTop: "12px" }}>
        {t("feed.photoCount", { n: images.length })}
      </p>
    </>
  );
}
