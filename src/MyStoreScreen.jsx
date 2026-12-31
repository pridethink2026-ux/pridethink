import React, { useEffect, useMemo, useState } from "react";
import { auth } from "./firebase";
import { useLanguage } from "./LanguageContext";
import { getProductImages } from "./storeData";
import ProductPhoto from "./ProductPhoto";
import { productGroup, wallPhotoStore } from "./wallImages";
import { ShopLogo } from "./ShopLogoPicker";
import { useShopFollowerCount } from "./shopSocial";
import { findContactInfo } from "./shopContact";
import {
  CATALOG_DESCRIPTION_MAX,
  CATALOG_NAME_MAX,
  createShopCatalog,
  useShopCatalogs,
  validateCatalog,
} from "./shopCatalogs";
import {
  deleteShopProduct,
  formatProductPrice,
  isProductListed,
  reviewNoticeOf,
  reviewWhereText,
  setShopProductStatus,
  syncShopNameInProducts,
  useShopProducts,
} from "./shopProducts";

/*
  MyStoreScreen
  -------------
  Sub-vista de StoreScreen.jsx: el panel de MI tienda (Publicados /
  Borradores / Catálogos). Los productos son los de mi tienda, también los
  borradores (useShopProducts en shopProducts.js). Los catálogos son
  de la tienda y privados (shopCatalogs.js: llevan el shopId, nunca el uid).

  1H (2026-12-31): sin los productos de antes (con vendedor personal,
  vistas y regalos) ni el aviso "newProduct" a mis seguidores.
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
  headerRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    marginBottom: "18px",
  },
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
  title: {
    fontFamily: "var(--font-display)",
    fontSize: "20px",
    fontWeight: 700,
    margin: 0,
  },
  // Punto 151 (1A): tarjeta de la tienda, arriba de las pestañas.
  shopCard: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "16px",
    boxShadow: "0 4px 14px rgba(var(--shadow-rgb), 0.15)",
    padding: "14px 16px",
    marginBottom: "18px",
  },
  shopCardBody: { flex: 1, minWidth: 0 },
  shopName: { fontSize: "16px", fontWeight: 700, margin: "0 0 2px", overflowWrap: "anywhere" },
  shopText: { fontSize: "12px", color: "var(--text-muted)", margin: 0, lineHeight: 1.4 },
  tabsRow: { display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "18px" },
  tabBtn: (active) => ({
    padding: "7px 16px",
    borderRadius: "999px",
    border: `1px solid ${active ? "var(--accent2)" : "var(--border)"}`,
    background: active ? "var(--accent2-soft)" : "transparent",
    color: active ? "var(--accent2)" : "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  }),
  productCard: {
    display: "flex",
    gap: "12px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "16px",
    boxShadow: "0 4px 14px rgba(var(--shadow-rgb), 0.15)",
    padding: "14px 16px",
    marginBottom: "10px",
  },
  productThumb: {
    width: "48px",
    height: "48px",
    borderRadius: "10px",
    objectFit: "contain",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    flexShrink: 0,
  },
  productThumbPlaceholder: {
    width: "48px",
    height: "48px",
    borderRadius: "10px",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--text-muted)",
    flexShrink: 0,
  },
  productBody: { flex: 1, minWidth: 0 },
  productTitle: { fontSize: "14px", fontWeight: 700, margin: "0 0 4px" },
  productPrice: { fontSize: "13px", fontWeight: 600, margin: "0 0 6px" },
  metaRow: { display: "flex", gap: "12px", flexWrap: "wrap", marginBottom: "10px" },
  metaText: { fontSize: "11px", color: "var(--text-muted)", margin: 0 },
  actionsRow: { display: "flex", gap: "8px", flexWrap: "wrap" },
  smallBtn: {
    padding: "7px 14px",
    borderRadius: "10px",
    border: "1px solid var(--border)",
    background: "var(--surface-alt)",
    color: "var(--text)",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  smallBtnAccent: {
    padding: "7px 14px",
    borderRadius: "10px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontSize: "12px",
    fontWeight: 700,
    cursor: "pointer",
  },
  smallBtnDanger: {
    padding: "7px 14px",
    borderRadius: "10px",
    border: "1px solid var(--accent2)",
    background: "transparent",
    color: "var(--accent2)",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  empty: {
    textAlign: "center",
    color: "var(--text-muted)",
    fontSize: "14px",
    padding: "30px 0",
  },
  catalogRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    padding: "14px 16px",
    borderRadius: "16px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    boxShadow: "0 4px 14px rgba(var(--shadow-rgb), 0.15)",
    marginBottom: "10px",
    cursor: "pointer",
  },
  catalogName: { fontSize: "14px", fontWeight: 700, margin: 0 },
  catalogDescription: { fontSize: "12px", color: "var(--text-muted)", margin: "2px 0 0" },
  catalogCount: { fontSize: "12px", color: "var(--text-muted)", flexShrink: 0 },
  createCatalogBtn: {
    padding: "10px 18px",
    borderRadius: "999px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
    marginBottom: "14px",
  },
  createForm: {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "16px",
    padding: "16px",
    marginBottom: "16px",
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    borderRadius: "10px",
    padding: "10px 12px",
    fontSize: "14px",
    color: "var(--text)",
    outline: "none",
    marginBottom: "10px",
    fontFamily: "inherit",
  },
  formActions: { display: "flex", gap: "8px" },
  // "+ Nuevo producto", arriba de Publicados y de Borradores.
  newProductBtn: {
    padding: "10px 18px",
    borderRadius: "999px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontSize: "13px",
    fontWeight: 700,
    cursor: "pointer",
    marginBottom: "14px",
  },
  // Sin ningún producto: "Publica tu primer producto" con el botón al centro.
  firstProduct: {
    textAlign: "center",
    padding: "36px 16px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "16px",
    boxShadow: "0 4px 14px rgba(var(--shadow-rgb), 0.15)",
  },
  warn: { fontSize: "12px", color: "var(--accent2)", margin: "-4px 0 8px", lineHeight: 1.4, fontWeight: 600 },
  firstProductTitle: { fontSize: "16px", fontWeight: 700, margin: "0 0 16px", color: "var(--text)" },
};

// Ícono chico de cámara, mismo trazo que el de ProductDetailScreen.jsx/
// StoreScreen.jsx (ninguno de los dos lo exporta, es local a cada
// archivo) pero a un tamaño menor, acorde a la miniatura 48x48 de esta
// fila del dashboard.
function CameraIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

// Revisión en el servidor: qué corregir (dónde, nunca qué se encontró).
function ReviewLine({ item, waiting = false, t, part }) {
  const notice = reviewNoticeOf(item, { waiting });
  if (!notice) return null;
  const where = reviewWhereText(notice.where, t);
  const key = part === "catalog" && notice.key === "store.review.blockedContact" ? "store.review.catalogBlocked" : notice.key;
  return <p style={styles.warn}>{t(key, { where })}</p>;
}

// Mi tienda: lo que ven los demás es lo último aprobado ("public").
function ShopReviewLine({ shop, t }) {
  const pub = shop.public;
  const same = pub && pub.name === shop.name && (pub.description || "") === (shop.description || "") && (pub.logoUrl || "") === (shop.logoUrl || "");
  if (same) return null;
  const notice = reviewNoticeOf(shop, { waiting: true });
  if (notice.key !== "store.review.pending") return <ReviewLine item={shop} t={t} />;
  return <p style={styles.warn}>{t(pub ? "store.review.shopChanges" : "store.review.shopNew")}</p>;
}

function ProductRow({ product, t, onOpenProduct, onEditProduct, onDelete, onTogglePublish }) {
  const allImages = getProductImages(product);
  const cover = allImages[0];
  return (
    <div style={styles.productCard}>
      {cover ? (
        <ProductPhoto
          productId={product.id}
          src={cover}
          allImages={allImages}
          alt={product.title}
          style={styles.productThumb}
        />
      ) : (
        <div style={styles.productThumbPlaceholder}>
          <CameraIcon />
        </div>
      )}
      <div style={styles.productBody}>
        <p style={styles.productTitle} onClick={() => onOpenProduct(product.id)}>{product.title}</p>
        <p style={styles.productPrice}>{formatProductPrice(product)}</p>
        <div style={styles.metaRow}>
          <p style={styles.metaText}>{t("store.mine.quantityLabel", { count: product.quantity ?? 0 })}</p>
          {/* Punto 151 (1B): sin vistas ni regalos. */}
          <p style={styles.metaText}>{product.freeShipping ? t("store.product.freeShippingBadge") : t("store.product.paidShippingBadge")}</p>
          {product.status === "review" && <p style={styles.metaText}>{t("store.review.statusChip")}</p>}
        </div>
        <ReviewLine item={product} waiting={product.status === "review"} t={t} />
        <div style={styles.actionsRow}>
          <button style={styles.smallBtn} onClick={() => onEditProduct(product.id, product)}>
            {t("store.mine.editButton")}
          </button>
          {/* Despublicar es secundario; Publicar (un borrador) sigue principal. */}
          {isProductListed(product) ? (
            <button style={styles.smallBtn} onClick={() => onTogglePublish(product)}>
              {t("store.mine.unpublishButton")}
            </button>
          ) : (
            <button className="pt-relief" style={styles.smallBtnAccent} onClick={() => onTogglePublish(product)}>
              {t("store.mine.publishButton")}
            </button>
          )}
          <button style={styles.smallBtnDanger} onClick={() => onDelete(product)}>
            {t("store.mine.deleteButton")}
          </button>
        </div>
      </div>
    </div>
  );
}

function CreateCatalogForm({ shop, onCreated, onCancel, t }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);
  const contactName = findContactInfo(name);
  const contactDescription = findContactInfo(description);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!shop) return;
    const problem = validateCatalog({ name, description });
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setCreating(true);
    try {
      await createShopCatalog(shop, { name, description });
      onCreated();
    } catch (err) {
      console.error("tienda: no se pudo crear el catálogo", err.code || err.message);
      setError("store.mine.catalogErrorSave");
    } finally {
      setCreating(false);
    }
  };

  return (
    <form style={styles.createForm} onSubmit={handleCreate}>
      <input
        style={styles.input}
        type="text"
        placeholder={t("store.mine.catalogNamePlaceholder")}
        value={name}
        maxLength={CATALOG_NAME_MAX}
        onChange={(e) => setName(e.target.value)}
        autoFocus
      />
      {contactName && <p style={styles.warn}>{t("store.product.contactWarn")}</p>}
      <textarea
        style={{ ...styles.input, resize: "none", minHeight: "60px" }}
        placeholder={t("store.mine.catalogDescriptionPlaceholder")}
        value={description}
        maxLength={CATALOG_DESCRIPTION_MAX}
        onChange={(e) => setDescription(e.target.value)}
      />
      {contactDescription && <p style={styles.warn}>{t("store.product.contactWarn")}</p>}
      {error && <p style={styles.warn}>{t(error)}</p>}
      <div style={styles.formActions}>
        <button type="submit" className="pt-relief" style={styles.smallBtnAccent} disabled={creating || !name.trim()}>
          {t("store.mine.catalogSave")}
        </button>
        <button type="button" style={styles.smallBtn} onClick={onCancel}>
          {t("store.mine.catalogCancel")}
        </button>
      </div>
    </form>
  );
}

// Punto 151, Tienda 1E-2: cuántos siguen MI tienda. Con menos de 5 el
// servidor no guarda el número (functions/shopNotify.js): "menos de 5".
// Nadie más lo ve, ni quiénes son.
function ShopFollowersLine({ shopId }) {
  const { t } = useLanguage();
  const value = useShopFollowerCount(shopId);
  if (value === undefined || value === null) return null;
  return (
    <p style={{ ...styles.shopText, fontWeight: 600, color: "var(--text)" }}>
      {value === "lt5" ? t("shopSocial.followersUnder5") : t("shopSocial.followersCount", { count: value })}
    </p>
  );
}

export default function MyStoreScreen({
  shop = null,
  shopLoading = false,
  onOpenShopSetup,
  onBack,
  onOpenProduct,
  onEditProduct,
  onCreateProduct,
}) {
  const { t } = useLanguage();
  const [tab, setTab] = useState("published");
  const [creatingCatalog, setCreatingCatalog] = useState(false);
  const [viewingCatalogId, setViewingCatalogId] = useState(null);

  // Punto 151 (1B): los productos de mi tienda (también los borradores).
  const shopId = shop ? shop.id : null;
  const { products: myShopProducts, loading: shopProductsLoading } = useShopProducts(shopId);
  const allProducts = useMemo(
    () => [...myShopProducts].sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)),
    [myShopProducts]
  );

  // Si cambió el nombre de la tienda y algún producto quedó con el viejo
  // (se cortó la actualización), se arregla al abrir Mi tienda.
  const shopName = shop?.name;
  useEffect(() => {
    if (!shopId || !shopName) return;
    syncShopNameInProducts({ id: shopId, name: shopName }).catch(() => {});
  }, [shopId, shopName]);

  const catalogs = useShopCatalogs(shopId);

  const handleDelete = async (product) => {
    if (!window.confirm(t("store.mine.deleteConfirm"))) return;
    await deleteShopProduct(product);
    // Punto 116: y sus fotos guardadas en este teléfono (wallImages.js).
    wallPhotoStore.deleteGroup(auth.currentUser?.uid, productGroup(product.id));
  };

  const handleTogglePublish = async (product) => {
    // Punto 151 (1B): el aviso a los seguidores de la tienda lo manda el
    // servidor (1E-3), nunca a los seguidores del perfil (delataría quién
    // es el dueño).
    if (!shop) return;
    try {
      await setShopProductStatus(product, shop, isProductListed(product) ? "draft" : "published");
    } catch (err) {
      console.error("tienda: no se pudo cambiar el estado", err.code || err.message);
      window.alert(t("store.product.errorSave"));
    }
  };

  // Sin ningún producto (ni publicado ni borrador), ya cargado todo.
  const noProducts = !shopLoading && !shopProductsLoading && allProducts.length === 0;
  // "Publicados" también muestra los que esperan la revisión.
  const published = allProducts.filter((p) => isProductListed(p));
  const drafts = allProducts.filter((p) => !isProductListed(p));
  const viewingCatalog = catalogs.find((c) => c.id === viewingCatalogId);
  const catalogProducts = allProducts.filter((p) => p.catalogId === viewingCatalogId);

  return (
    <div style={styles.wrapper}>
      <div style={styles.column}>
        <div style={styles.headerRow}>
          <button style={styles.backBtn} onClick={onBack}>{t("store.mine.backLink")}</button>
          <h1 style={styles.title}>{t("store.mine.title")}</h1>
          <span />
        </div>

        {!shopLoading && (
          <div style={styles.shopCard}>
            {shop ? (
              <>
                <ShopLogo shop={shop} size={52} />
                <div style={styles.shopCardBody}>
                  <p style={styles.shopName}>{shop.name}</p>
                  <ShopFollowersLine shopId={shop.id} />
                  <p style={styles.shopText}>{t("store.shop.cardOwnerHint")}</p>
                  <ShopReviewLine shop={shop} t={t} />
                </div>
                <button style={styles.smallBtn} onClick={onOpenShopSetup}>
                  {t("store.shop.editButton")}
                </button>
              </>
            ) : (
              <>
                <div style={styles.shopCardBody}>
                  <p style={styles.shopName}>{t("store.shop.cardEmptyTitle")}</p>
                  <p style={styles.shopText}>{t("store.shop.cardEmptyText")}</p>
                </div>
                <button style={styles.smallBtnAccent} onClick={onOpenShopSetup}>
                  {t("store.shop.createButton")}
                </button>
              </>
            )}
          </div>
        )}

        <div style={styles.tabsRow}>
          <button style={styles.tabBtn(tab === "published")} onClick={() => setTab("published")}>
            {t("store.mine.tabPublished")}
          </button>
          <button style={styles.tabBtn(tab === "drafts")} onClick={() => setTab("drafts")}>
            {t("store.mine.tabDrafts")}
          </button>
          <button style={styles.tabBtn(tab === "catalogs")} onClick={() => setTab("catalogs")}>
            {t("store.mine.tabCatalogs")}
          </button>
        </div>

        {(tab === "published" || tab === "drafts") && onCreateProduct && noProducts && (
          <div style={styles.firstProduct}>
            <p style={styles.firstProductTitle}>{t("store.mine.firstProductTitle")}</p>
            <button type="button" className="pt-relief" style={{ ...styles.newProductBtn, marginBottom: 0 }} onClick={onCreateProduct}>
              {t("store.mine.newProductButton")}
            </button>
          </div>
        )}

        {(tab === "published" || tab === "drafts") && onCreateProduct && !noProducts && (
          <button type="button" className="pt-relief" style={styles.newProductBtn} onClick={onCreateProduct}>
            {t("store.mine.newProductButton")}
          </button>
        )}

        {tab === "published" && !(onCreateProduct && noProducts) && (
          published.length === 0 ? (
            <p style={styles.empty}>{t("store.mine.emptyPublished")}</p>
          ) : (
            published.map((p) => (
              <ProductRow
                key={p.id}
                product={p}
                t={t}
                onOpenProduct={onOpenProduct}
                onEditProduct={onEditProduct}
                onDelete={handleDelete}
                onTogglePublish={handleTogglePublish}
              />
            ))
          )
        )}

        {tab === "drafts" && !(onCreateProduct && noProducts) && (
          drafts.length === 0 ? (
            <p style={styles.empty}>{t("store.mine.emptyDrafts")}</p>
          ) : (
            drafts.map((p) => (
              <ProductRow
                key={p.id}
                product={p}
                t={t}
                onOpenProduct={onOpenProduct}
                onEditProduct={onEditProduct}
                onDelete={handleDelete}
                onTogglePublish={handleTogglePublish}
              />
            ))
          )
        )}

        {tab === "catalogs" && (
          viewingCatalogId ? (
            <>
              <button style={styles.backBtn} onClick={() => setViewingCatalogId(null)}>
                {t("store.mine.viewingCatalogBack")}
              </button>
              <p style={styles.catalogName}>{viewingCatalog?.name}</p>
              {catalogProducts.length === 0 ? (
                <p style={styles.empty}>{t("store.mine.emptyPublished")}</p>
              ) : (
                catalogProducts.map((p) => (
                  <ProductRow
                    key={p.id}
                    product={p}
                    t={t}
                    onOpenProduct={onOpenProduct}
                    onEditProduct={onEditProduct}
                    onDelete={handleDelete}
                    onTogglePublish={handleTogglePublish}
                  />
                ))
              )}
            </>
          ) : (
            <>
              {shop && (
                <button className="pt-relief" style={styles.createCatalogBtn} onClick={() => setCreatingCatalog((v) => !v)}>
                  {creatingCatalog ? t("store.mine.catalogCancel") : t("store.mine.createCatalogButton")}
                </button>
              )}
              {creatingCatalog && shop && (
                <CreateCatalogForm
                  shop={shop}
                  t={t}
                  onCreated={() => setCreatingCatalog(false)}
                  onCancel={() => setCreatingCatalog(false)}
                />
              )}
              {catalogs.length === 0 ? (
                <p style={styles.empty}>{t("store.mine.emptyCatalogs")}</p>
              ) : (
                catalogs.map((c) => (
                  <div key={c.id} style={styles.catalogRow} onClick={() => setViewingCatalogId(c.id)}>
                    <div style={{ minWidth: 0 }}>
                      <p style={styles.catalogName}>{c.name}</p>
                      {c.description && <p style={styles.catalogDescription}>{c.description}</p>}
                      <ReviewLine item={c} t={t} part="catalog" />
                    </div>
                    <span style={styles.catalogCount}>
                      {t("store.mine.catalogProductCount", { count: allProducts.filter((p) => p.catalogId === c.id).length })}
                    </span>
                  </div>
                ))
              )}
            </>
          )
        )}
      </div>
    </div>
  );
}
