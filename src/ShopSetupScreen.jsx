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
  saveBtn: (disabled) => ({
    padding: "10px 20px",
    borderRadius: "12px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontWeight: 700,
    fontSize: "14px",
    cursor: disabled ? "default" : "pointer",
    opacity: disabled ? "var(--disabled-opacity)" : 1,
  }),
};

export default function ShopSetupScreen({ currentUid, shop, onBack }) {
  const { t } = useLanguage();
  const isEdit = !!shop;
  const [name, setName] = useState(shop?.name || "");
  const [description, setDescription] = useState(shop?.description || "");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null); // { text, isError }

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

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving || unchanged || !currentUid) return;
    const problem = validateShop({ name, description });
    if (problem) {
      setNotice({ text: t(problem, { min: 3, max: SHOP_NAME_MAX, maxDescription: SHOP_DESCRIPTION_MAX }), isError: true });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      if (isEdit) {
        await updateShop(shop, { name, description });
        setNotice({ text: t("store.shop.saved"), isError: false });
      } else {
        await createShop(currentUid, { name, description });
        setNotice({ text: t("store.shop.created"), isError: false });
      }
    } catch (err) {
      console.error("tienda: no se pudo guardar", err.code || err.message);
      setNotice({
        text: err instanceof ShopNameTakenError ? t("store.shop.errorNameTaken") : t("store.shop.errorSave"),
        isError: true,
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

        <p style={styles.privacy}>{t("store.shop.privacyNote")}</p>

        {isEdit && (
          <div style={styles.card}>
            <span style={styles.label}>{t("store.shop.logoLabel")}</span>
            <ShopLogoPicker shop={shop} />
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
            onChange={(e) => setName(e.target.value)}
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
            onChange={(e) => setDescription(e.target.value)}
          />
          <p style={styles.hint}>{t("store.shop.contactHint")}</p>

          {notice && (
            <p style={styles.notice(notice.isError)} role={notice.isError ? "alert" : "status"}>
              {notice.text}
            </p>
          )}

          <button type="submit" style={styles.saveBtn(saving || unchanged)} disabled={saving || unchanged}>
            {saving ? t("store.shop.saving") : isEdit ? t("store.shop.save") : t("store.shop.create")}
          </button>
        </form>
      </div>
    </div>
  );
}
