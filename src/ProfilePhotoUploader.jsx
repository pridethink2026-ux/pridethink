import React, { useCallback, useRef, useState } from "react";
import { ref, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "./firebase";
import { storage, IMAGE_UPLOAD_METADATA } from "./firebaseStorage";
import { useLanguage } from "./LanguageContext";
import ImageEditor from "./ImageEditor";
import MediaPickerMenu, { IS_ANDROID, mediaMenuItems, openFileInput } from "./MediaPickerMenu";
import { shrinkImage } from "./imageCopy";

/*
  ProfilePhotoUploader
  --------------------
  Botón "Cambiar foto" (+ "Quitar foto" si ya hay una) para la foto de
  perfil. Lo usa `AuthProfile.jsx` (tu propio perfil) — nadie puede cambiar
  la foto de otra persona, ni en la interfaz ni en `storage.rules`.

  Flujo completo de una subida:
  1. Un <input type="file" accept="image/*"> OCULTO: el botón visible lo
     dispara con .click(), así el botón puede tener el mismo estilo que el
     resto de la app (los controles nativos de archivo no se pueden
     estilar de forma consistente entre navegadores). Punto 136: en
     Android el botón abre primero MediaPickerMenu (Fototeca / Tomar foto);
     en iPhone y computadora, el selector directo como siempre.
  2. Se valida tipo y peso ANTES de tocar la red.
  3. Se abre `ImageEditor.jsx` (punto 65): la persona puede girar la foto
     de a 90° y mover/achicar el recorte, siempre CUADRADO (`squareOnly`),
     con una guía circular de lo que se ve en `Avatar.jsx`. Sin tocar nada,
     el recorte es el cuadrado centrado más grande — lo mismo que hacía
     este archivo antes del editor. El editor devuelve el resultado ya
     reducido a 512x512 como máximo y en JPEG 0.85, que para fotos pesa
     mucho menos que PNG: una foto de cámara de varios MB queda en unas
     decenas de KB. "Cancelar" (o Escape) no sube nada.
  4. Punto 116 (paso 2): cada foto nueva tiene su PROPIO nombre,
     `profilePhotos/{uid}/avatar-{hora}.jpg`, y se sube con
     IMAGE_UPLOAD_METADATA (el navegador la guarda un año). Antes iba
     siempre a `avatar.jpg` y pisaba a la anterior; con la caché de un año
     eso dejaría la foto vieja a la vista de los demás. Después de guardar
     la URL nueva se borra el archivo anterior (deleteOldPhoto), así cada
     persona sigue ocupando un solo archivo. Si falla guardar la URL, se
     borra el recién subido. storage.rules ya no deja escribir
     `avatar.jpg`, solo `avatar-{números}.jpg`.
  5. La URL de descarga se guarda en `users/{uid}.photoURL`. Como toda la
     app ya lee ese documento en vivo (AllUsersContext, y los onSnapshot
     de cada pantalla), la foto aparece sola en el muro, el chat, la
     búsqueda y las notificaciones sin ningún refresco manual.

  6. Punto 118 (2026-12-14): DOS tamaños de cada foto nueva. La grande
     (LARGE_SIDE, `avatar-{hora}-large.jpg`, campo `photoLargeURL`) solo
     para verla en pantalla completa (ImageViewer en UserProfile.jsx y
     AuthProfile.jsx). La chica (SMALL_SIDE, `avatar-{hora}.jpg`, campo
     `photoURL` de siempre) para todos los círculos de la app: como el
     campo no cambió de nombre, Avatar.jsx y los ~20 archivos que leen
     photoURL ya usan la chica sin tocarlos. La chica sale de la grande
     (shrinkImage); si el navegador no puede achicarla, se sube igual la
     grande en su lugar. Fotos de antes: solo tienen photoURL (512 px) y
     el visor la usa a ella.

  "Quitar foto" borra los archivos del bucket (los de las URLs actuales,
  sea `avatar.jpg` de antes, `avatar-{hora}.jpg` o la grande) Y vacía los
  campos. Si el archivo
  ya no estaba (por ejemplo lo borró Rorby a mano desde la consola), el
  error de borrado se ignora a propósito: lo que de verdad importa para la
  interfaz es que `photoURL` quede vacío.

  Estilos inline y colores del tema activo (var(--...)), como el resto de
  la app. El único class="" es "pt-spin", el spinner: un @keyframes no se
  puede escribir inline, así que vive en index.css igual que el resto de
  las animaciones del proyecto (pt-shimmer, pt-mic-pulse, etc.).
*/

// Punto 118: lado máximo de cada tamaño guardado. La grande, para verla
// en pantalla completa con buena calidad. La chica, para los círculos: el
// avatar más grande de la app (`Avatar.jsx`, size "lg") mide 72 puntos,
// unos 216 px en un iPhone (3 px por punto), así que 256 se ve nítido en
// todos (decisión de Rorby, 2026-12-14).
const LARGE_SIDE = 1080;
const SMALL_SIDE = 256;

// Tope del archivo ORIGINAL que se acepta procesar (el resultado subido
// siempre pesa muchísimo menos). Evita que alguien intente cargar en
// memoria un archivo enorme antes de que el canvas lo reduzca.
const MAX_INPUT_MB = 10;

const TYPES = ["image/jpeg", "image/png", "image/webp"];

export default function ProfilePhotoUploader({ uid, photoURL, photoLargeURL }) {
  const { t } = useLanguage();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hovered, setHovered] = useState(null); // null | "change" | "remove"
  const [editingFile, setEditingFile] = useState(null); // File abierto en ImageEditor

  // Punto 136: en Android "Cambiar foto" abre primero el menú (Fototeca /
  // Tomar foto). En iPhone y computadora, el selector directo como siempre.
  const [menuOpen, setMenuOpen] = useState(false);
  const changeBtnRef = useRef(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const handleChangeClick = () => {
    if (IS_ANDROID) {
      setMenuOpen(true);
      return;
    }
    if (inputRef.current) inputRef.current.click();
  };
  const handlePick = (kind) => {
    setMenuOpen(false);
    openFileInput(inputRef.current, kind, { accept: "image/*" });
  };

  // Borra la foto de la URL dada, solo si es de tu carpeta (no se toca una
  // URL de otro lado). Si ya no estaba, no pasa nada.
  const deleteOldPhoto = async (url) => {
    if (!url) return;
    try {
      const oldRef = ref(storage, url);
      if (oldRef.fullPath.startsWith(`profilePhotos/${uid}/`)) await deleteObject(oldRef);
    } catch (ignored) {
      /* el archivo ya no estaba, o la URL no se pudo resolver a una ruta */
    }
  };

  const handleFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    // El input se limpia SIEMPRE: si no, elegir el mismo archivo dos veces
    // seguidas (por ejemplo tras un error) no dispara "change" de nuevo.
    e.target.value = "";
    if (!file || !uid) return;

    setError("");

    if (!TYPES.includes(file.type)) {
      setError(t("photo.errorType"));
      return;
    }
    if (file.size > MAX_INPUT_MB * 1024 * 1024) {
      setError(t("photo.errorTooLarge", { max: MAX_INPUT_MB }));
      return;
    }

    // Punto 65: antes de subir, se abre el editor (girar/recortar).
    setEditingFile(file);
  };

  // "Usar foto" en ImageEditor: el Blob ya viene girado, recortado al
  // cuadrado, reducido a LARGE_SIDE y en JPEG 0.85. La chica sale de él.
  const handleEdited = async (blob) => {
    setEditingFile(null);
    setBusy(true);
    const oldURLs = [photoURL, photoLargeURL];
    const stamp = Date.now();
    const smallRef = ref(storage, `profilePhotos/${uid}/avatar-${stamp}.jpg`);
    const largeRef = ref(storage, `profilePhotos/${uid}/avatar-${stamp}-large.jpg`);
    const uploaded = [];
    try {
      const small = await shrinkImage(blob, SMALL_SIDE);
      await Promise.all([
        uploadBytes(smallRef, small, IMAGE_UPLOAD_METADATA).then(() => uploaded.push(smallRef)),
        uploadBytes(largeRef, blob, IMAGE_UPLOAD_METADATA).then(() => uploaded.push(largeRef)),
      ]);
      const [smallURL, largeURL] = await Promise.all([getDownloadURL(smallRef), getDownloadURL(largeRef)]);
      await updateDoc(doc(db, "users", uid), { photoURL: smallURL, photoLargeURL: largeURL });
      await Promise.all(oldURLs.map(deleteOldPhoto));
    } catch (err) {
      // La foto nueva no quedó guardada en el perfil: no se deja suelta.
      await Promise.all(uploaded.map((r) => deleteObject(r).catch(() => {})));
      // Fallo de red, de permisos de Storage o de Firestore (los errores
      // de "no se pudo abrir la imagen" llegan por handleEditorError).
      setError(t("photo.errorUpload"));
    } finally {
      setBusy(false);
    }
  };

  // "decode"/"noblob"/"empty"/"nocontext" de ImageEditor: archivo corrupto
  // o formato que el navegador no puede abrir.
  const handleEditorError = () => {
    setEditingFile(null);
    setError(t("photo.errorRead"));
  };

  const handleRemove = async () => {
    if (!uid || busy) return;
    setError("");
    setBusy(true);
    try {
      // Si el archivo ya no existe en el bucket, no es un problema: lo que
      // importa es dejar el campo vacío. Por eso el borrado va en su
      // propio try, separado del updateDoc de abajo.
      await Promise.all([deleteOldPhoto(photoURL), deleteOldPhoto(photoLargeURL)]);
      await updateDoc(doc(db, "users", uid), { photoURL: "", photoLargeURL: "" });
    } catch (err) {
      setError(t("photo.errorRemove"));
    } finally {
      setBusy(false);
    }
  };

  const baseBtn = {
    padding: "8px 14px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "var(--surface-alt)",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: busy ? "default" : "pointer",
    opacity: busy ? "var(--disabled-opacity)" : 1, // punto 83: se lee mientras sube
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    transition: "background 0.15s ease, border-color 0.15s ease",
  };

  const changeBtnStyle = {
    ...baseBtn,
    background: hovered === "change" && !busy ? "var(--accent-soft)" : "var(--surface-alt)",
    borderColor: hovered === "change" && !busy ? "var(--accent-soft-border)" : "var(--border)",
  };

  const removeBtnStyle = {
    ...baseBtn,
    color: "var(--text-muted)",
    background: hovered === "remove" && !busy ? "var(--accent2-soft)" : "transparent",
    borderColor: hovered === "remove" && !busy ? "var(--accent2-soft-border)" : "var(--border)",
  };

  const spinnerStyle = {
    width: "13px",
    height: "13px",
    borderRadius: "50%",
    border: "2px solid var(--border)",
    borderTopColor: "var(--accent)",
    boxSizing: "border-box",
    flexShrink: 0,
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
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          onChange={handleFile}
          style={{ display: "none" }}
        />
        <button
          ref={changeBtnRef}
          type="button"
          style={changeBtnStyle}
          disabled={busy}
          onClick={handleChangeClick}
          onMouseEnter={() => setHovered("change")}
          onMouseLeave={() => setHovered(null)}
        >
          {busy && <span className="pt-spin" style={spinnerStyle} />}
          {busy ? t("photo.uploading") : photoURL ? t("photo.change") : t("photo.add")}
        </button>

        {photoURL && !busy && (
          <button
            type="button"
            style={removeBtnStyle}
            onClick={handleRemove}
            onMouseEnter={() => setHovered("remove")}
            onMouseLeave={() => setHovered(null)}
          >
            {t("photo.remove")}
          </button>
        )}
      </div>

      {error && <p style={errorStyle}>{error}</p>}

      <MediaPickerMenu
        open={menuOpen}
        anchorEl={changeBtnRef.current}
        onClose={closeMenu}
        ariaLabel={photoURL ? t("photo.change") : t("photo.add")}
        items={mediaMenuItems(t, { video: false, onPick: handlePick })}
      />

      {editingFile && (
        <ImageEditor
          file={editingFile}
          squareOnly
          circleGuide
          maxSize={LARGE_SIDE}
          onConfirm={handleEdited}
          onCancel={() => setEditingFile(null)}
          onError={handleEditorError}
        />
      )}
    </div>
  );
}
