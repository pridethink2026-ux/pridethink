import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ref, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { storage, IMAGE_UPLOAD_METADATA } from "./firebaseStorage";
import { useLanguage } from "./LanguageContext";
import ImageEditor from "./ImageEditor";
import { sizeSuffix } from "./photoRatios";
import { jpegHasMetadata, randomFileId } from "./jpegMeta";
import MediaPickerMenu, { IS_ANDROID, mediaMenuItems, openFileInput } from "./MediaPickerMenu";

/*
  MultiImageUploader
  -------------------
  Fila horizontal de hasta `maxImages` fotos (genérico — punto 60, hecho
  genérico de verdad en el punto 61): cada foto ya subida se ve como una
  miniatura con una "✕" para quitarla, y mientras queden lugares libres
  aparece un cuadro "+" al final para agregar otra. Introducido como
  `ProductPhotosUploader.jsx` para `CreateProductScreen.jsx` (hasta 5
  fotos de un producto); renombrado en el punto 61 al reusarse también en
  `Feed.jsx` (hasta 4 fotos de un post) — el componente en sí no tenía
  nada específico de la Tienda, solo el nombre.

  EDITOR ANTES DE SUBIR (punto 65): elegir fotos (el selector acepta
  VARIAS a la vez, `multiple`) no sube nada todavía — cada foto pasa por
  `ImageEditor.jsx` (girar de a 90°, recorte Libre/Cuadrado), en el orden
  en que se eligieron. "Usar foto" sube el Blob que devuelve el editor (ya
  reducido a `maxSize` de lado, manteniendo el recorte elegido, JPEG 0.85
  — reemplaza a la función de redimensionado que este archivo tenía
  copiada); "Cancelar"/Escape salta SOLO esa foto y sigue con la próxima.
  El máximo (`maxImages`) se respeta igual que antes: si se eligen más
  fotos que lugares libres, se toman las primeras que entran y se avisa
  (`image.tooMany`). La validación de tipo/peso sigue siendo la misma, por
  archivo. Mientras haya fotos en la cola, el "+" queda deshabilitado.

  NUMERACIÓN DE ARCHIVOS Y POR QUÉ NO ES SIMPLEMENTE "images.length":
  cada foto se sube a "{basePath}/img_{N}.jpg". Si se numerara por la
  POSICIÓN en el array, borrar una foto del medio y agregar una nueva
  haría que la nueva pisara el ARCHIVO de una foto que sigue ahí (ej.:
  fotos en las posiciones 0,1,2 — se borra la 1 → quedan en las
  posiciones 0,1 pero siguen siendo los archivos "img_0.jpg"/"img_2.jpg"
  — si la próxima foto se subiera como "img_{length}.jpg" = "img_1.jpg",
  no chocaría con nada, PERO si en cambio se hubiera borrado la ÚLTIMA en
  vez de la del medio, sí: "img_2.jpg" quedaría libre pero "length" ya
  apunta a un número que NO es el máximo usado). Para evitar esto, un
  contador (`nextSlotRef`) SOLO avanza, nunca se reutiliza dentro de la
  sesión de edición — así puede haber huecos en la numeración
  ("img_0.jpg", "img_2.jpg", sin "img_1.jpg") pero nunca una colisión. Al
  editar un producto ya existente (o, desde el punto 61, mientras se
  compone un post nuevo), el contador arranca en la cantidad de fotos que
  ya tenía (se sincroniza con `Math.max` cada vez que cambia la cantidad
  de fotos, así que un borrado nunca lo hace retroceder).
  Punto 116 (paso 2): además, el nombre lleva la hora de subida
  ("img_{N}_{hora}.jpg"). Entre dos ediciones el contador vuelve a la
  cantidad de fotos, así que sin la hora una foto nueva podía pisar un
  archivo que seguía en uso; y como las fotos ahora se guardan un año en
  el navegador (IMAGE_UPLOAD_METADATA), pisarlo dejaría la foto vieja a la
  vista. Con la hora, cada foto subida es un archivo nuevo.

  QUITAR UNA FOTO (punto 116, 2026-12-13, pedido de Rorby): la ✕ solo la
  quita de la pantalla (onChange) y la anota; el archivo NO se borra en
  ese momento. Antes se borraba al instante, antes de "Guardar": si el
  vendedor salía sin guardar (o el guardado fallaba), el producto a la
  venta seguía apuntando a una foto que ya no existía. Ahora quien usa
  este componente llama a `ref.current.deleteRemoved(fotosGuardadas)`
  recién DESPUÉS de guardar bien: borra las quitadas que no están en lo
  guardado y solo dentro de `basePath` (nunca un archivo de otro lado).
  Si se sale sin guardar o el guardado falla, no se borra nada. Si el
  borrado falla (por ejemplo porque ya no estaba), se ignora.

  Props:
  - `basePath` (string): carpeta del bucket, ej.
    "productImages/{uid}/{productId}" o "postImages/{uid}/{postId}" (SIN
    barra final).
  - `images` (array de strings): fotos ya subidas, controlado por quien
    usa este componente.
  - `onChange(newArray)`: se llama con el array actualizado al agregar o
    quitar una foto.
  - `maxImages` (número, default 5): `CreateProductScreen.jsx` pasa 5,
    `Feed.jsx` pasa 4.
  - `maxSize` (número, default 1024): lado máximo de la foto, en píxeles.
  - `hideAddButton` (punto 111, default false): sin el cuadro "+" ni el
    texto "N de M fotos"; las fotos llegan desde afuera con
    `ref.current.addFiles(files)` (el botón único de Feed.jsx,
    MediaPickButton.jsx). Mientras sube una foto se ve igual una miniatura
    con la ruedita. La Tienda no lo usa y queda como siempre.
  - `sizeInName` (punto 150, fase 3, default false): el nombre termina con
    las medidas de la foto ("img_{N}_{hora}_{ancho}x{alto}.jpg"), para que
    el Muro reserve su lugar antes de bajarla (photoRatios.js). Solo el
    Muro.

  - `randomNames` (punto 151, 1C, default false): solo la Tienda. Cada
    foto se llama "{20 letras y números}.jpg" (storage.rules lo exige en
    shopImages/) y, antes de subirla, se comprueba que el JPEG que sale
    del editor no lleve datos de la cámara ni ubicación (EXIF/XMP,
    jpegMeta.js); si los llevara, no se sube y se avisa.
  - `onBusyChange(busy)` (opcional): avisa mientras hay fotos subiendo o
    esperando el editor (la Tienda no dice "Todo guardado" antes de tiempo).
  Punto 136: en Android el "+" abre primero MediaPickerMenu (Fototeca /
  Tomar foto). En iPhone y computadora, el selector directo como siempre.
*/

const MAX_INPUT_MB = 10;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

const MultiImageUploader = forwardRef(function MultiImageUploader(
  {
    basePath,
    images,
    onChange,
    maxImages = 5,
    maxSize = 1024,
    // Punto 105: filtros y ajustes en el editor. Solo el Muro (Feed.jsx);
    // la Tienda no los pidió.
    withFilters = false,
    // Punto 111: ver el docstring de arriba.
    hideAddButton = false,
    // Punto 150, fase 3: ver el docstring de arriba.
    sizeInName = false,
    // Punto 151 (1C): ver el docstring de arriba.
    randomNames = false,
    onBusyChange,
  },
  forwardedRef
) {
  const { t } = useLanguage();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Punto 136: en Android el "+" abre primero el menú (Fototeca / Tomar
  // foto; aquí solo fotos). En iPhone y computadora, directo como siempre.
  const [menuOpen, setMenuOpen] = useState(false);
  const addBtnRef = useRef(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const handleAddClick = () => {
    if (IS_ANDROID) {
      setMenuOpen(true);
      return;
    }
    if (inputRef.current) inputRef.current.click();
  };
  const handlePick = (kind) => {
    setMenuOpen(false);
    openFileInput(inputRef.current, kind, { accept: "image/*", multiple: true });
  };

  // Ver el docstring de arriba ("NUMERACIÓN DE ARCHIVOS"). Arranca en la
  // cantidad de fotos ya cargadas (0 para un producto nuevo); si más
  // tarde "images" trae más (carga asíncrona de un producto existente en
  // CreateProductScreen.jsx), el efecto lo sube — nunca baja, aunque se
  // borren fotos después.
  const nextSlotRef = useRef(images.length);
  useEffect(() => {
    nextSlotRef.current = Math.max(nextSlotRef.current, images.length);
  }, [images.length]);

  // Punto 65: fotos elegidas que esperan pasar por ImageEditor, en el
  // orden en que se eligieron. Se edita de a una (queue[0]); "Usar foto"
  // la sube y recién al terminar pasa a la siguiente, "Cancelar" la salta.
  // Cada entrada lleva un id para que el editor se vuelva a montar limpio
  // con cada foto (key).
  const [queue, setQueue] = useState([]); // [{ id, file }]

  // Punto 151 (1C): ver `onBusyChange` en el docstring.
  const working = busy || queue.length > 0;
  useEffect(() => {
    if (onBusyChange) onBusyChange(working);
  }, [working, onBusyChange]);
  const queueIdRef = useRef(0);
  const nextInQueue = () => setQueue((q) => q.slice(1));

  const handleFile = (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    addFiles(picked);
  };

  // Punto 116: fotos quitadas con la ✕ que todavía no se borraron de
  // Storage (ver "QUITAR UNA FOTO" arriba).
  const removedRef = useRef(new Set());

  // Después de guardar bien: borra de Storage las fotos quitadas que no
  // quedaron en lo guardado ("kept"), solo dentro de basePath.
  async function deleteRemoved(kept) {
    const keep = new Set(kept || []);
    const urls = [...removedRef.current].filter((url) => !keep.has(url));
    removedRef.current = new Set();
    await Promise.all(
      urls.map(async (url) => {
        try {
          const fileRef = ref(storage, url);
          if (fileRef.fullPath.startsWith(`${basePath}/`)) await deleteObject(fileRef);
        } catch (ignored) {
          /* el archivo ya no estaba, o la URL no se pudo resolver a una ruta */
        }
      })
    );
  }

  // Punto 111: lo mismo que elegir con el "+", pero con archivos que llegan
  // desde afuera (ver `hideAddButton`). Punto 116: deleteRemoved.
  useImperativeHandle(forwardedRef, () => ({ addFiles, deleteRemoved }));

  function addFiles(picked) {
    if (picked.length === 0 || !basePath) return;

    setError("");

    // Mismas validaciones de siempre, por archivo: los inválidos se saltan
    // (mostrando el error del último) y el resto sigue.
    const valid = [];
    picked.forEach((file) => {
      if (!TYPES.includes(file.type)) {
        setError(t("image.errorType"));
      } else if (file.size > MAX_INPUT_MB * 1024 * 1024) {
        setError(t("image.errorTooLarge", { max: MAX_INPUT_MB }));
      } else {
        valid.push(file);
      }
    });

    // Respeta el máximo: solo entran las que caben en los lugares libres
    // (descontando las que ya esperan en la cola).
    const free = maxImages - images.length - queue.length;
    if (free <= 0) return;
    if (valid.length > free) {
      setError(t("image.tooMany", { count: free, max: maxImages }));
    }
    const accepted = valid.slice(0, free).map((file) => {
      queueIdRef.current += 1;
      return { id: queueIdRef.current, file };
    });
    if (accepted.length > 0) setQueue((q) => [...q, ...accepted]);
  }

  // "Usar foto" en ImageEditor: el Blob ya viene girado, recortado,
  // reducido a maxSize y en JPEG 0.85.
  const handleEdited = async (blob, size) => {
    if (images.length >= maxImages) {
      nextInQueue();
      return;
    }
    const slot = nextSlotRef.current;
    nextSlotRef.current = slot + 1;

    setBusy(true);
    try {
      const suffix = sizeInName ? sizeSuffix(size) : "";
      let fileName = `img_${slot}_${Date.now()}${suffix}.jpg`;
      if (randomNames) {
        // Punto 151 (1C): el editor ya la volvió a dibujar (sin EXIF);
        // esto lo comprueba antes de subir, por si algún navegador lo
        // copiara.
        if (await jpegHasMetadata(blob)) {
          setError(t("image.errorMetadata"));
          return;
        }
        fileName = `${randomFileId()}.jpg`;
      }
      const fileRef = ref(storage, `${basePath}/${fileName}`);
      await uploadBytes(fileRef, blob, IMAGE_UPLOAD_METADATA);
      const url = await getDownloadURL(fileRef);
      onChange([...images, url]);
    } catch (err) {
      setError(t("image.errorUpload"));
    } finally {
      setBusy(false);
      nextInQueue();
    }
  };

  // La foto no se pudo abrir ("decode"/"empty"/"nocontext"/"noblob"): se
  // salta, igual que con Cancelar, y sigue con la siguiente.
  const handleEditorError = () => {
    setError(t("image.errorRead"));
    nextInQueue();
  };

  // Punto 116: solo la quita de la pantalla y la anota; se borra de
  // Storage recién después de guardar (deleteRemoved).
  const handleRemove = (index) => {
    if (busy) return;
    setError("");
    removedRef.current.add(images[index]);
    onChange(images.filter((_, i) => i !== index));
  };

  const rowStyle = { display: "flex", flexWrap: "wrap", gap: "10px" };
  const slotBase = {
    width: "84px",
    height: "84px",
    borderRadius: "12px",
    position: "relative",
    flexShrink: 0,
    overflow: "hidden",
  };
  const thumbStyle = {
    ...slotBase,
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
  };
  const thumbImgStyle = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  };
  const removeBtnStyle = {
    position: "absolute",
    top: "3px",
    right: "3px",
    width: "20px",
    height: "20px",
    borderRadius: "50%",
    border: "none",
    background: "rgba(0,0,0,0.6)",
    color: "#fff",
    fontSize: "12px",
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  };
  const addTileStyle = {
    ...slotBase,
    border: "1px dashed var(--border)",
    background: "var(--surface-alt)",
    color: "var(--text-muted)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "4px",
    cursor: busy ? "default" : "pointer",
    opacity: busy ? "var(--disabled-opacity)" : 1, // punto 83: se lee mientras sube
  };
  const spinnerStyle = {
    width: "18px",
    height: "18px",
    borderRadius: "50%",
    border: "2px solid var(--border)",
    borderTopColor: "var(--accent)",
    boxSizing: "border-box",
  };
  const hintStyle = {
    fontSize: "11px",
    color: "var(--text-muted)",
    margin: "8px 0 0",
  };
  const errorStyle = {
    margin: "8px 0 0",
    padding: "8px 12px",
    borderRadius: "10px",
    background: "var(--accent2-soft)",
    border: "1px solid var(--accent2-soft-border)",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
    fontSize: "12px",
    lineHeight: 1.4,
  };

  return (
    <div>
      <div style={rowStyle}>
        {images.map((url, i) => (
          <div key={url + i} style={thumbStyle}>
            <img src={url} alt="" style={thumbImgStyle} />
            <button
              type="button"
              style={removeBtnStyle}
              onClick={() => handleRemove(i)}
              title={t("image.remove")}
              aria-label={t("image.remove")}
            >
              ✕
            </button>
          </div>
        ))}

        {hideAddButton && busy && (
          <div style={{ ...thumbStyle, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span className="pt-spin" style={spinnerStyle} />
          </div>
        )}

        {!hideAddButton && images.length < maxImages && (
          <button
            ref={addBtnRef}
            type="button"
            style={addTileStyle}
            disabled={busy || queue.length > 0}
            onClick={handleAddClick}
            title={t("image.add")}
            aria-label={t("image.add")}
          >
            {busy ? (
              <span className="pt-spin" style={spinnerStyle} />
            ) : (
              <span style={{ fontSize: "24px", lineHeight: 1 }}>+</span>
            )}
          </button>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleFile}
          style={{ display: "none" }}
        />
      </div>

      <MediaPickerMenu
        open={menuOpen}
        anchorEl={addBtnRef.current}
        onClose={closeMenu}
        ariaLabel={t("image.add")}
        items={mediaMenuItems(t, { video: false, onPick: handlePick })}
      />

      {!hideAddButton && (
        <p style={hintStyle}>{t("image.countHint", { count: images.length, max: maxImages })}</p>
      )}

      {error && <p style={errorStyle}>{error}</p>}

      {queue.length > 0 && !busy && (
        <ImageEditor
          key={queue[0].id}
          file={queue[0].file}
          maxSize={maxSize}
          withFilters={withFilters}
          onConfirm={handleEdited}
          onCancel={nextInQueue}
          onError={handleEditorError}
        />
      )}
    </div>
  );
});

export default MultiImageUploader;
