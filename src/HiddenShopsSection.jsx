import React, { useState } from "react";
import { useLanguage } from "./LanguageContext";
import { ShopLogo } from "./ShopLogoPicker";
import { SHOPS_ENABLED, useShop } from "./shops";
import { SHOP_NOTICES_READY, setShopNoticesEnabled, unhideShop, useHiddenShops } from "./shopSocial";

/*
  HiddenShopsSection — punto 151, Tienda 1F-1
  -------------------------------------------
  En Ajustes (AuthProfile.jsx, debajo de "Usuarios bloqueados"): las
  tiendas que oculté, con "Mostrar" para volver a verlas. El nombre y el
  logo se leen en vivo de la tienda. Solo con el interruptor encendido.
  "Avisos de tiendas" (1E-3) está listo pero escondido mientras
  SHOP_NOTICES_READY sea false (shopSocial.js).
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
};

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
        {shop ? <ShopLogo shop={shop} size={32} /> : <div style={{ width: 32, height: 32 }} />}
        <span style={styles.name}>{shop === undefined ? t("common.loading") : shop ? shop.name : t("shopSocial.unavailable")}</span>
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
  const hidden = useHiddenShops(SHOPS_ENABLED ? uid : null);
  if (!SHOPS_ENABLED || !uid) return null;
  return (
    <>
      <p style={styles.title}>{t("shopSocial.hiddenListTitle")}</p>
      {hidden.loading ? (
        <p style={styles.empty}>{t("common.loading")}</p>
      ) : hidden.list.length === 0 ? (
        <p style={styles.empty}>{t("shopSocial.hiddenListEmpty")}</p>
      ) : (
        hidden.list.map((x) => <HiddenShopRow key={x.shopId} uid={uid} shopId={x.shopId} />)
      )}
      {SHOP_NOTICES_READY && (
        // 1E-3: interruptor general "Avisos de tiendas" (escondido por ahora).
        <button type="button" style={{ ...styles.btn, marginTop: "12px" }} onClick={() => setShopNoticesEnabled(uid, false)}>
          {t("shopSocial.noticesOff")}
        </button>
      )}
    </>
  );
}
