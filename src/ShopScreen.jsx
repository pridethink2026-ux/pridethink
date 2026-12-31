import React, { useState } from "react";
import { useLanguage } from "./LanguageContext";
import { ShopLogo } from "./ShopLogoPicker";
import ProductPhoto from "./ProductPhoto";
import { getProductImages } from "./storeData";
import { useShop, publicShop } from "./shops";
import { formatProductPrice } from "./shopProducts";
import { useProductPages } from "./useProductPages";
import ProductListFooter from "./ProductListFooter";
import ShopReportSheet from "./ShopReportSheet";
import {
  SHOP_NOTICES_READY,
  followShop,
  hideShop,
  setShopFollowNotify,
  unfollowShop,
  unhideShop,
  useHiddenShops,
  useShopFollow,
} from "./shopSocial";

/*
  ShopScreen — punto 151, Tienda parte 1B
  ---------------------------------------
  La página pública de una tienda: logo, nombre, descripción y sus
  productos publicados (de 24 en 24, 1G). Es lo que se abre al tocar al vendedor de un
  producto de tienda, NUNCA el perfil social de la persona (no se sabe
  quién es: shops/{shopId} no guarda el uid).

  1E-1 y 1F (shopSocial.js): Seguir, Ocultar y Reportar. En MI tienda no
  salen (solo "Esta es tu tienda"); mientras no se sabe cuál es mi tienda
  (myShopReady false), tampoco. Si la oculté, en vez de los productos sale
  "Ocultaste esta tienda" con "Mostrar".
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
  column: { width: "100%", maxWidth: "720px" },
  backBtn: {
    background: "none",
    border: "1px solid var(--border)",
    borderRadius: "999px",
    padding: "8px 16px",
    color: "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
    marginBottom: "18px",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: "16px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "16px",
    padding: "18px",
    marginBottom: "18px",
  },
  name: { fontFamily: "var(--font-display)", fontSize: "22px", fontWeight: 700, margin: 0 },
  description: { fontSize: "14px", color: "var(--text-muted)", margin: "6px 0 0", lineHeight: 1.45, whiteSpace: "pre-wrap" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: "14px" },
  card: {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "14px",
    overflow: "hidden",
    cursor: "pointer",
    textAlign: "left",
    padding: 0,
    color: "var(--text)",
    fontFamily: "inherit",
  },
  cardImage: { width: "100%", aspectRatio: "1 / 1", objectFit: "cover", display: "block" },
  cardPlaceholder: { width: "100%", aspectRatio: "1 / 1", background: "var(--surface-alt)" },
  cardBody: { padding: "10px 12px" },
  cardTitle: { fontSize: "14px", fontWeight: 600, margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  cardPrice: { fontSize: "14px", fontWeight: 700, margin: "4px 0 0", color: "var(--accent2)" },
  freeShipping: { fontSize: "11px", color: "var(--accent)", margin: "4px 0 0", fontWeight: 600 },
  empty: { fontSize: "14px", color: "var(--text-muted)", textAlign: "center", padding: "30px 0" },
  actions: { display: "flex", flexWrap: "wrap", gap: "8px", margin: "-6px 0 18px" },
  followBtn: (on) => ({
    padding: "8px 16px",
    borderRadius: "999px",
    border: on ? "1px solid var(--border)" : "none",
    background: on ? "var(--surface)" : "var(--gradient-primary)",
    color: on ? "var(--text)" : "var(--on-primary)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  }),
  ghostBtn: {
    padding: "8px 14px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 500,
    cursor: "pointer",
  },
  note: { fontSize: "13px", color: "var(--text-muted)", margin: "-6px 0 18px" },
  error: { fontSize: "13px", color: "var(--accent2)", margin: "-10px 0 14px", fontWeight: 600 },
  hiddenBox: {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "14px",
    padding: "18px",
    textAlign: "center",
    fontSize: "14px",
    color: "var(--text-muted)",
  },
};

export default function ShopScreen({ shopId, onBack, onOpenProduct, currentUid = null, myShopId = null, myShopReady = false }) {
  const { t } = useLanguage();
  const liveShop = useShop(shopId);
  const isMine = !!myShopId && myShopId === shopId;
  // Los demás ven lo aprobado; el dueño, lo suyo (con su estado en Mi tienda).
  const shop = liveShop && !isMine ? publicShop(liveShop) || (liveShop.status === "active" ? { ...liveShop, inReview: true } : liveShop) : liveShop;
  const active = !!shop && shop.status === "active" && !shop.inReview;
  const hidden = useHiddenShops(currentUid);
  const isHidden = hidden.ids.has(shopId);
  const follow = useShopFollow(isMine ? null : currentUid, shopId);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const { items: products, status, loadMore, retry } = useProductPages({ shopId, enabled: active && !hidden.loading && !isHidden });

  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    setActionError(false);
    try {
      await fn();
    } catch (err) {
      console.error("tienda: no se pudo completar", err.code || err.message);
      setActionError(true);
    } finally {
      setBusy(false);
    }
  };
  const showSocial = !!currentUid && myShopReady && !isMine && !hidden.loading;

  return (
    <div style={styles.wrapper}>
      <div style={styles.column}>
        <button style={styles.backBtn} onClick={onBack}>
          {t("store.detail.backLink")}
        </button>

        {shop === undefined ? (
          <p>{t("common.loading")}</p>
        ) : shop === null || shop.status !== "active" ? (
          <p style={styles.empty}>{t("store.shopPage.notFound")}</p>
        ) : shop.inReview ? (
          <p style={styles.empty}>{t("store.review.shopUnavailable")}</p>
        ) : (
          <>
            <div style={styles.header}>
              <ShopLogo shop={shop} size={72} />
              <div style={{ minWidth: 0 }}>
                <h1 style={styles.name}>{shop.name}</h1>
                {shop.description && <p style={styles.description}>{shop.description}</p>}
              </div>
            </div>

            {isMine && <p style={styles.note}>{t("shopSocial.yourShop")}</p>}
            {actionError && (
              <p style={styles.error} role="alert">
                {t("shopSocial.actionError")}
              </p>
            )}
            {showSocial && !isHidden && (
              <div style={styles.actions}>
                {follow !== undefined && (
                  <button
                    type="button"
                    style={styles.followBtn(!!follow)}
                    disabled={busy}
                    aria-pressed={!!follow}
                    onClick={() => run(() => (follow ? unfollowShop(currentUid, shopId) : followShop(currentUid, shopId)))}
                  >
                    {follow ? t("shopSocial.following") : t("shopSocial.follow")}
                  </button>
                )}
                {SHOP_NOTICES_READY && follow && (
                  // 1E-3: "Seguir sin avisos".
                  <button
                    type="button"
                    style={styles.ghostBtn}
                    disabled={busy}
                    aria-pressed={follow.notify !== false}
                    onClick={() => run(() => setShopFollowNotify(currentUid, shopId, follow.notify === false))}
                  >
                    {follow.notify === false ? t("shopSocial.noticesOffForShop") : t("shopSocial.noticesOnForShop")}
                  </button>
                )}
                <button type="button" style={styles.ghostBtn} disabled={busy} onClick={() => run(() => hideShop(currentUid, shopId))}>
                  {t("shopSocial.hide")}
                </button>
                <button type="button" style={styles.ghostBtn} onClick={() => setReportOpen(true)}>
                  {t("shopReport.titleShop")}
                </button>
              </div>
            )}

            {isHidden ? (
              <div style={styles.hiddenBox}>
                <p style={{ margin: "0 0 12px" }}>{t("shopSocial.hiddenBanner")}</p>
                <button type="button" style={styles.followBtn(false)} disabled={busy} onClick={() => run(() => unhideShop(currentUid, shopId))}>
                  {t("shopSocial.unhide")}
                </button>
              </div>
            ) : (
            <>
            {products.length > 0 && (
              <div style={styles.grid}>
                {products.map((p) => {
                  const images = getProductImages(p);
                  return (
                    <button key={p.id} type="button" style={styles.card} onClick={() => onOpenProduct(p.id)}>
                      {images[0] ? (
                        <ProductPhoto productId={p.id} src={images[0]} allImages={images} alt={p.title} style={styles.cardImage} />
                      ) : (
                        <div style={styles.cardPlaceholder} />
                      )}
                      <div style={styles.cardBody}>
                        <p style={styles.cardTitle}>{p.title}</p>
                        <p style={styles.cardPrice}>{formatProductPrice(p)}</p>
                        {p.freeShipping && <p style={styles.freeShipping}>{t("store.product.freeShippingBadge")}</p>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            <ProductListFooter
              status={status}
              count={products.length}
              onLoadMore={loadMore}
              onRetry={retry}
              emptyText={t("store.shopPage.empty")}
            />
            </>
            )}
          </>
        )}
      </div>
      {reportOpen && shop && (
        <ShopReportSheet
          target={{ type: "shop", id: shopId, shopId, shopName: shop.name }}
          currentUid={currentUid}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
}
