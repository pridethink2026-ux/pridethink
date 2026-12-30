import React, { useEffect, useState } from "react";
import { useLanguage } from "./LanguageContext";
import ShopLogoPicker from "./ShopLogoPicker";
import {
  SHOP_DESCRIPTION_MAX,
  SHOP_NAME_MAX,
  ShopNameTakenError,
  createShop,
  normalizeShopName,
  normalizeShopDescription,
  updateShop,
  validateShop,
} from "./shops";

/*
  ShopSetupScreen — punto 151, Tienda Fase 1, parte 1A
  ----------------------------------------------------
  Sub-vista de StoreScreen.jsx (se abre desde MyStoreScreen.jsx): crear la
  tienda (nombre y descripción) o editarla. El logo se sube cuando la
  tienda ya existe, porque su carpeta lleva el id de la tienda
  (ShopLogoPicker.jsx). Al crearla, la misma pantalla pasa a "editar" y
  aparece el logo.

  Antes de guardar se avisa si hay teléfonos, correos, enlaces o @usuarios
  (validateShop en shops.js). Nada de esta pantalla usa el nombre, la
  identidad, la foto ni el perfil de la persona.
*/

const styles = {
  wrapper: {
    minHeight: "100vh",
    background: "var(--page-bg)",
    display: "flex",
    justifyContent: "center",
    padding: "24px",
    fontFamily: "var(--font-body)",
    color: "var(--text)",
    boxSizing: "border-box",
  },
  column: { width: "100%", maxWidth: "640px" },
  headerRow: { display: "flex", alignItems: "center", gap: "10px", marginBottom: "18px" },
  backBtn: {
    background: "none",
    border: "1px solid var(--border)",
    borderRadius: "999px",
    padding: "8px 16px",
    color: "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  },
  title: { fontFamily: "var(--font-display)", fontSize: "20px", fontWeight: 700, margin: 0 },
  card: {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "16px",
    boxShadow: "0 4px 14px rgba(var(--shadow-rgb), 0.15)",
    padding: "18px",
    marginBottom: "14px",
  },
  privacy: {
    margin: "0 0 14px",
    padding: "10px 12px",
    borderRadius: "12px",
    background: "var(--accent-soft)",
    border: "1px solid var(--accent-soft-border)",
    fontSize: "13px",
    lineHeight: 1.45,
  },
  label: { display: "block", fontSize: "13px", fontWeight: 700, margin: "0 0 6px" },
  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: "10px 12px",
    borderRadius: "12px",
    border: "1px solid var(--border)",
    background: "var(--surface-alt)",
    color: "var(--text)",
    fontFamily: "inherit",
    fontSize: "14px",
    outline: "none",
  },
  textarea: { minHeight: "90px", resize: "vertical" },
  hint: { fontSize: "12px", color: "var(--text-muted)", margin: "6px 0 14px", lineHeight: 1.4 },
  counter: { float: "right", fontWeight: 400 },
  notice: (isError) => ({
    margin: "0 0 12px",
    padding: "8px 12px",
    borderRadius: "10px",
    background: isError ? "var(--accent2-soft)" : "var(--accent-soft)",
    border: `1px solid ${isError ? "var(--accent2-soft-border)" : "var(--accent-soft-border)"}`,
    fontSize: "13px",
    lineHeight: 1.4,
  }),
  // Apagado (nada que guardar o guardando): gris, con borde y sin el
  // degradado, para que no parezca un botón que se puede tocar.
  saveBtn: (disabled) =>
    disabled
      ? {
          padding: "10px 20px",
          borderRadius: "12px",
          border: "1px dashed var(--border)",
          background: "var(--surface-alt)",
          boxShadow: "none",
          color: "var(--text-muted)",
          fontWeight: 600,
          fontSize: "14px",
          cursor: "not-allowed",
        }
      : {
          padding: "10px 20px",
          borderRadius: "12px",
          border: "1px solid transparent",
          background: "var(--gradient-primary)",
          boxShadow: "var(--button-shine)",
          color: "var(--on-primary)",
          fontWeight: 700,
          fontSize: "14px",
          cursor: "pointer",
        },
  actions: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" },
  status: { display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginLeft: "auto" },
  statusText: (done) => ({
    fontSize: "13px",
    fontWeight: 600,
    color: done ? "var(--accent)" : "var(--text-muted)",
  }),
  doneBtn: {
    padding: "10px 22px",
    borderRadius: "12px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontWeight: 700,
    fontSize: "14px",
    cursor: "pointer",
  },
};

// onDone (opcional): el botón "Listo" (por defecto, onBack). doneLabel e
// introNote (claves de translations.js, opcionales): 1B, cuando se llega
// aquí al querer publicar sin tienda ("Seguir con mi producto").
export default function ShopSetupScreen({ currentUid, shop, onBack, onDone, doneLabel, introNote }) {
  const { t } = useLanguage();
  const isEdit = !!shop;
  const [name, setName] = useState(shop?.name || "");
  const [description, setDescription] = useState(shop?.description || "");
  const [saving, setSaving] = useState(false);
  // { kind: "error", text } o { kind: "created" } (tienda recién creada:
  // invita a subir el logo y se va solo cuando ya hay logo).
  const [notice, setNotice] = useState(null);
  const [logoBusy, setLogoBusy] = useState(false);

  // Al crearla, llega la tienda nueva: se toman sus datos guardados.
  const shopId = shop?.id;
  useEffect(() => {
    if (!shop) return;
    setName(shop.name || "");
    setDescription(shop.description || "");
    // Solo cuando cambia de tienda (crear), no en cada cambio del logo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopId]);

  const unchanged =
    isEdit &&
    normalizeShopName(name) === shop.name &&
    normalizeShopDescription(description) === (shop.description || "");
  // "Todo guardado": la tienda existe, el texto es el guardado y no se
  // está guardando nada (ni el texto ni el logo).
  const allSaved = unchanged && !saving && !logoBusy;

  // Al escribir se borra el aviso de error (el de "creada" se queda).
  const onField = (setter) => (e) => {
    setter(e.target.value);
    setNotice((n) => (n && n.kind === "error" ? null : n));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving || unchanged || !currentUid) return;
    const problem = validateShop({ name, description });
    if (problem) {
      setNotice({ kind: "error", text: t(problem, { min: 3, max: SHOP_NAME_MAX, maxDescription: SHOP_DESCRIPTION_MAX }) });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      if (isEdit) {
        await updateShop(shop, { name, description });
      } else {
        await createShop(currentUid, { name, description });
        setNotice({ kind: "created" });
      }
    } catch (err) {
      console.error("tienda: no se pudo guardar", err.code || err.message);
      setNotice({
        kind: "error",
        text: err instanceof ShopNameTakenError ? t("store.shop.errorNameTaken") : t("store.shop.errorSave"),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={styles.wrapper}>
      <div style={styles.column}>
        <div style={styles.headerRow}>
          <button style={styles.backBtn} onClick={onBack}>
            {t("store.shop.back")}
          </button>
          <h1 style={styles.title}>{isEdit ? t("store.shop.titleEdit") : t("store.shop.titleNew")}</h1>
        </div>

        {introNote && !isEdit && <p style={styles.notice(false)}>{t(introNote)}</p>}
        <p style={styles.privacy}>{t("store.shop.privacyNote")}</p>

        {isEdit && (
          <div style={styles.card}>
            <span style={styles.label}>{t("store.shop.logoLabel")}</span>
            <ShopLogoPicker shop={shop} onBusyChange={setLogoBusy} />
          </div>
        )}

        <form style={styles.card} onSubmit={handleSubmit}>
          <label style={styles.label} htmlFor="shop-name">
            {t("store.shop.nameLabel")}
            <span style={styles.counter}>
              {normalizeShopName(name).length}/{SHOP_NAME_MAX}
            </span>
          </label>
          <input
            id="shop-name"
            style={styles.input}
            type="text"
            value={name}
            maxLength={SHOP_NAME_MAX + 10}
            placeholder={t("store.shop.namePlaceholder")}
            onChange={onField(setName)}
          />
          <p style={styles.hint}>{t("store.shop.nameHint")}</p>

          <label style={styles.label} htmlFor="shop-description">
            {t("store.shop.descriptionLabel")}
            <span style={styles.counter}>
              {normalizeShopDescription(description).length}/{SHOP_DESCRIPTION_MAX}
            </span>
          </label>
          <textarea
            id="shop-description"
            style={{ ...styles.input, ...styles.textarea }}
            value={description}
            maxLength={SHOP_DESCRIPTION_MAX + 20}
            placeholder={t("store.shop.descriptionPlaceholder")}
            onChange={onField(setDescription)}
          />
          <p style={styles.hint}>{t("store.shop.contactHint")}</p>

          {notice && notice.kind === "error" && (
            <p style={styles.notice(true)} role="alert">
              {notice.text}
            </p>
          )}
          {notice && notice.kind === "created" && !shop?.logoUrl && (
            <p style={styles.notice(false)} role="status">
              {t("store.shop.created")}
            </p>
          )}

          <div style={styles.actions}>
            <button
              type="submit"
              style={styles.saveBtn(saving || unchanged)}
              disabled={saving || unchanged}
              aria-disabled={saving || unchanged}
            >
              {saving ? t("store.shop.saving") : isEdit ? t("store.shop.save") : t("store.shop.create")}
            </button>
            {isEdit && (
              <div style={styles.status} role="status">
                {allSaved ? (
                  <>
                    <span style={styles.statusText(true)}>✓ {t("store.shop.allSaved")}</span>
                    <button type="button" style={styles.doneBtn} onClick={onDone || onBack}>
                      {t(doneLabel || "store.shop.done")}
                    </button>
                  </>
                ) : (
                  <span style={styles.statusText(false)}>
                    {saving || logoBusy ? t("store.shop.saving") : t("store.shop.unsaved")}
                  </span>
                )}
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
