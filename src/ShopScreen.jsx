import React from "react";
import { useLanguage } from "./LanguageContext";
import { ShopLogo } from "./ShopLogoPicker";
import ProductPhoto from "./ProductPhoto";
import { getProductImages } from "./storeData";
import { useShop } from "./shops";
import { formatProductPrice } from "./shopProducts";
import { useProductPages } from "./useProductPages";
import ProductListFooter from "./ProductListFooter";

/*
  ShopScreen — punto 151, Tienda parte 1B
  ---------------------------------------
  La página pública de una tienda: logo, nombre, descripción y sus
  productos publicados (de 24 en 24, 1G). Es lo que se abre al tocar al vendedor de un
  producto de tienda, NUNCA el perfil social de la persona (no se sabe
  quién es: shops/{shopId} no guarda el uid).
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
};

export default function ShopScreen({ shopId, onBack, onOpenProduct }) {
  const { t } = useLanguage();
  const shop = useShop(shopId);
  const active = !!shop && shop.status === "active";
  const { items: products, status, loadMore, retry } = useProductPages({ shopId, enabled: active });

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
        ) : (
          <>
            <div style={styles.header}>
              <ShopLogo shop={shop} size={72} />
              <div style={{ minWidth: 0 }}>
                <h1 style={styles.name}>{shop.name}</h1>
                {shop.description && <p style={styles.description}>{shop.description}</p>}
              </div>
            </div>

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
      </div>
    </div>
  );
}
