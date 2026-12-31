import React, { useState } from "react";
import { useLanguage } from "./LanguageContext";
import { ShopLogo } from "./ShopLogoPicker";
import { publicShop, useShop } from "./shops";
import { SHOP_NOTICES_READY, setShopNoticesEnabled, unhideShop, useHiddenShops, useShopPrefs } from "./shopSocial";

/*
  HiddenShopsSection — punto 151, Tienda 1F-1
  -------------------------------------------
  En Ajustes (AuthProfile.jsx, debajo de "Usuarios bloqueados"): las
  tiendas que oculté, con "Mostrar" para volver a verlas. El nombre y el
  logo se leen en vivo de la tienda. Solo con el interruptor encendido.
  Arriba, "Avisos de tiendas" (1E-3): el interruptor general de los avisos
  de producto nuevo de las tiendas que sigo (shopPrefs/{uid}).
*/

const styles = {
  title: { fontSize: "13px", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.04em", margin: "22px 0 10px" },
  empty: { fontSize: "14px", color: "var(--text-muted)", margin: 0 },
  row: { display: "flex", alignItems: "center", gap: "10px", padding: "8px 0", borderBottom: "1px solid var(--border)" },
  name: { flex: 1, minWidth: 0, fontSize: "14px", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  btn: {
    padding: "6px 12px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text)",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
    flexShrink: 0,
  },
  error: { fontSize: "13px", color: "var(--accent2)", margin: "6px 0 0", fontWeight: 600 },
  toggleRow: { display: "flex", alignItems: "center", gap: "12px", padding: "8px 0" },
  toggleText: { flex: 1, minWidth: 0 },
  toggleLabel: { fontSize: "14px", fontWeight: 600, margin: 0 },
  toggleHint: { fontSize: "12px", color: "var(--text-muted)", margin: "2px 0 0", lineHeight: 1.4 },
  switch: (on) => ({
    width: "46px",
    height: "26px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: on ? "var(--gradient-primary)" : "var(--surface-alt)",
    position: "relative",
    cursor: "pointer",
    flexShrink: 0,
    padding: 0,
  }),
  knob: (on) => ({
    position: "absolute",
    top: "2px",
    left: on ? "22px" : "2px",
    width: "20px",
    height: "20px",
    borderRadius: "999px",
    background: "#fff",
    transition: "left 0.15s",
  }),
};

function ShopNoticesToggle({ uid }) {
  const { t } = useLanguage();
  const prefs = useShopPrefs(uid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (prefs.loading) return null;
  const on = prefs.shopNotices;
  const toggle = async () => {
    setBusy(true);
    setError(false);
    try {
      await setShopNoticesEnabled(uid, !on);
    } catch (err) {
      console.error("tienda: no se pudo cambiar los avisos", err.code || err.message);
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div style={styles.toggleRow}>
        <div style={styles.toggleText}>
          <p style={styles.toggleLabel}>{t("shopSocial.noticesTitle")}</p>
          <p style={styles.toggleHint}>{t("shopSocial.noticesHint")}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label={t("shopSocial.noticesTitle")} style={styles.switch(on)} disabled={busy} onClick={toggle}>
          <span style={styles.knob(on)} />
        </button>
      </div>
      {error && <p style={styles.error}>{t("shopSocial.actionError")}</p>}
    </>
  );
}

function HiddenShopRow({ uid, shopId }) {
  const { t } = useLanguage();
  const shop = useShop(shopId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const show = async () => {
    setBusy(true);
    setError(false);
    try {
      await unhideShop(uid, shopId);
    } catch (err) {
      console.error("tienda: no se pudo mostrar", err.code || err.message);
      setError(true);
      setBusy(false);
    }
  };
  return (
    <div>
      <div style={styles.row}>
        {publicShop(shop) ? <ShopLogo shop={publicShop(shop)} size={32} /> : <div style={{ width: 32, height: 32 }} />}
        <span style={styles.name}>{shop === undefined ? t("common.loading") : publicShop(shop) ? publicShop(shop).name : t("shopSocial.unavailable")}</span>
        <button type="button" style={styles.btn} disabled={busy} onClick={show}>
          {t("shopSocial.unhide")}
        </button>
      </div>
      {error && <p style={styles.error}>{t("shopSocial.actionError")}</p>}
    </div>
  );
}

export default function HiddenShopsSection({ uid }) {
  const { t } = useLanguage();
  const hidden = useHiddenShops(uid);
  if (!uid) return null;
  return (
    <>
      {SHOP_NOTICES_READY && (
        <>
          <p style={styles.title}>{t("shopSocial.settingsTitle")}</p>
          <ShopNoticesToggle uid={uid} />
        </>
      )}
      <p style={styles.title}>{t("shopSocial.hiddenListTitle")}</p>
      {hidden.loading ? (
        <p style={styles.empty}>{t("common.loading")}</p>
      ) : hidden.list.length === 0 ? (
        <p style={styles.empty}>{t("shopSocial.hiddenListEmpty")}</p>
      ) : (
        hidden.list.map((x) => <HiddenShopRow key={x.shopId} uid={uid} shopId={x.shopId} />)
      )}
    </>
  );
}
