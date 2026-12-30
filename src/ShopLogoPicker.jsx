import React, { useCallback, useEffect, useRef, useState } from "react";
import { ref, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { storage, IMAGE_UPLOAD_METADATA } from "./firebaseStorage";
import { useLanguage } from "./LanguageContext";
import ImageEditor from "./ImageEditor";
import MediaPickerMenu, { IS_ANDROID, mediaMenuItems, openFileInput } from "./MediaPickerMenu";
import { setShopLogo } from "./shops";

/*
  ShopLogoPicker — punto 151, Tienda Fase 1, parte 1A
  ---------------------------------------------------
  Logo de la tienda: mismo flujo que ProfilePhotoUploader.jsx (elegir,
  ImageEditor cuadrado, subir, guardar la dirección, borrar el anterior),
  pero en `shopLogos/{shopId}/logo-{hora}.jpg`: la ruta y la dirección de
  descarga llevan el id de la TIENDA, nunca el uid del dueño. storage.rules
  deja escribir ahí solo al dueño (shopOwners/{shopId}, con
  firestore.get()).

  ImageEditor vuelve a dibujar la foto en un canvas y la guarda en JPEG,
  así que el archivo subido no lleva los datos EXIF de la cámara (por
  ejemplo, dónde se tomó).

  Por ahora la app solo AVISA que el logo no puede mostrar teléfonos,
  correos, enlaces ni @usuarios; revisarlo en el servidor (Vision) va en su
  fase.
*/

const LOGO_SIDE = 512;
const MAX_INPUT_MB = 10;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

const styles = {
  row: { display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" },
  logo: {
    width: "72px",
    height: "72px",
    borderRadius: "18px",
    objectFit: "cover",
    border: "1px solid var(--border)",
    background: "var(--surface-alt)",
    flexShrink: 0,
  },
  buttons: { display: "flex", gap: "8px", flexWrap: "wrap" },
  btn: (busy) => ({
    padding: "8px 14px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "var(--surface-alt)",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: busy ? "default" : "pointer",
    opacity: busy ? "var(--disabled-opacity)" : 1,
  }),
  hint: { fontSize: "12px", color: "var(--text-muted)", margin: "8px 0 0", lineHeight: 1.4 },
  error: {
    margin: "8px 0 0",
    padding: "8px 12px",
    borderRadius: "10px",
    background: "var(--accent2-soft)",
    border: "1px solid var(--accent2-soft-border)",
    color: "var(--text)",
    fontSize: "12px",
    lineHeight: 1.4,
  },
};

export function ShopLogo({ shop, size = 72 }) {
  const box = { ...styles.logo, width: `${size}px`, height: `${size}px`, borderRadius: `${Math.round(size / 4)}px` };
  if (shop && shop.logoUrl) return <img src={shop.logoUrl} alt="" style={box} />;
  return (
    <div
      aria-hidden="true"
      style={{
        ...box,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "var(--font-display)",
        fontWeight: 700,
        fontSize: `${Math.round(size * 0.42)}px`,
        color: "var(--accent2)",
      }}
    >
      {(shop?.name || "?").charAt(0).toUpperCase()}
    </div>
  );
}

// onBusyChange(busy) (opcional): avisa mientras se sube o se quita el logo,
// para que ShopSetupScreen no diga "Todo guardado" antes de tiempo.
export default function ShopLogoPicker({ shop, onBusyChange }) {
  const { t } = useLanguage();
  const inputRef = useRef(null);
  const btnRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editingFile, setEditingFile] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (onBusyChange) onBusyChange(busy);
  }, [busy, onBusyChange]);

  const folder = `shopLogos/${shop.id}/`;

  // Borra el logo de esa dirección, solo si es de la carpeta de esta tienda.
  const deleteOldLogo = async (url) => {
    if (!url) return;
    try {
      const oldRef = ref(storage, url);
      if (oldRef.fullPath.startsWith(folder)) await deleteObject(oldRef);
    } catch (ignored) {
      /* ya no estaba, o la dirección no es de Storage */
    }
  };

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

  const handleFile = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    if (!TYPES.includes(file.type)) {
      setError(t("photo.errorType"));
      return;
    }
    if (file.size > MAX_INPUT_MB * 1024 * 1024) {
      setError(t("photo.errorTooLarge", { max: MAX_INPUT_MB }));
      return;
    }
    setEditingFile(file);
  };

  const handleEdited = async (blob) => {
    setEditingFile(null);
    setBusy(true);
    const oldUrl = shop.logoUrl;
    const fileRef = ref(storage, `${folder}logo-${Date.now()}.jpg`);
    let uploaded = false;
    try {
      await uploadBytes(fileRef, blob, IMAGE_UPLOAD_METADATA);
      uploaded = true;
      const url = await getDownloadURL(fileRef);
      await setShopLogo(shop.id, url);
      await deleteOldLogo(oldUrl);
    } catch (err) {
      console.error("tienda: no se pudo subir el logo", err.code || err.message);
      if (uploaded) deleteObject(fileRef).catch(() => {});
      setError(t("store.shop.logoError"));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const oldUrl = shop.logoUrl;
      await setShopLogo(shop.id, "");
      await deleteOldLogo(oldUrl);
    } catch (err) {
      console.error("tienda: no se pudo quitar el logo", err.code || err.message);
      setError(t("store.shop.logoError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div style={styles.row}>
        <ShopLogo shop={shop} />
        <div style={styles.buttons}>
          <input ref={inputRef} type="file" accept="image/*" onChange={handleFile} style={{ display: "none" }} />
          <button ref={btnRef} type="button" style={styles.btn(busy)} disabled={busy} onClick={handleChangeClick}>
            {busy ? t("photo.uploading") : shop.logoUrl ? t("store.shop.logoChange") : t("store.shop.logoAdd")}
          </button>
          {shop.logoUrl && !busy && (
            <button type="button" style={styles.btn(false)} onClick={handleRemove}>
              {t("store.shop.logoRemove")}
            </button>
          )}
        </div>
      </div>
      <p style={styles.hint}>{t("store.shop.logoHint")}</p>
      {error && (
        <p style={styles.error} role="alert">
          {error}
        </p>
      )}

      <MediaPickerMenu
        open={menuOpen}
        anchorEl={btnRef.current}
        onClose={closeMenu}
        ariaLabel={shop.logoUrl ? t("store.shop.logoChange") : t("store.shop.logoAdd")}
        items={mediaMenuItems(t, { video: false, onPick: handlePick })}
      />

      {editingFile && (
        <ImageEditor
          file={editingFile}
          squareOnly
          maxSize={LOGO_SIDE}
          onConfirm={handleEdited}
          onCancel={() => setEditingFile(null)}
          onError={() => {
            setEditingFile(null);
            setError(t("photo.errorRead"));
          }}
        />
      )}
    </div>
  );
}
