import React, { useEffect, useMemo, useState } from "react";
import { auth, db } from "./firebase";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { useLanguage } from "./LanguageContext";
import { getProductImages, notifyFollowersOfNewProduct } from "./storeData";
import ProductPhoto from "./ProductPhoto";
import { productGroup, wallPhotoStore } from "./wallImages";
import { ShopLogo } from "./ShopLogoPicker";
import { useShopFollowerCount } from "./shopSocial";
import { SHOPS_ENABLED } from "./shops";
import {
  deleteShopProduct,
  formatProductPrice,
  isProductPublished,
  isShopProduct,
  setShopProductStatus,
  syncShopNameInProducts,
  useShopProducts,
} from "./shopProducts";

/*
  MyStoreScreen
  -------------
  Sub-vista de StoreScreen.jsx: dashboard del vendedor (Publicados /
  Borradores / Catálogos). Escucha SOLO products/{*} donde
  sellerId == currentUid (sin orderBy, para no necesitar un índice
  compuesto — mismo motivo que StoreScreen.jsx) y separa publicados de
  borradores en el cliente con "isPublished".

  "myProfile" es nuevo (punto 60): antes esta pantalla no lo necesitaba
  (solo mostraba y administraba TUS propios productos, nunca escribía
  nada que necesitara tu nombre/identidad) — ahora hace falta para poder
  notificar a los seguidores al publicar un borrador desde acá (ver
  handleTogglePublish), con tu nombre/identidad real (exigido por
  notificacionValida() en firestore.rules). StoreScreen.jsx ya lo tenía
  cargado, así que solo hizo falta pasarlo hacia abajo.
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
  firstProductTitle: { fontSize: "16px", fontWeight: 700, margin: "0 0 16px", color: "var(--text)" },
  // Productos de antes de las tiendas (sin shopId), hasta la limpieza.
  legacyBadge: {
    fontSize: "11px",
    fontWeight: 700,
    color: "var(--text-muted)",
    border: "1px solid var(--border)",
    borderRadius: "999px",
    padding: "1px 8px",
    margin: 0,
  },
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

function ProductRow({ product, t, onOpenProduct, onEditProduct, onDelete, onTogglePublish }) {
  // getProductImages: retrocompatible con productos de antes del punto 60
  // que solo tenían "imageUrl" — ver storeData.js.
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
          {isShopProduct(product) ? (
            // Punto 151 (1B): sin vistas ni regalos; se ve que es de la tienda.
            // 1D: con el interruptor encendido, tampoco en los de antes.
            <p style={styles.metaText}>{product.freeShipping ? t("store.product.freeShippingBadge") : t("store.product.paidShippingBadge")}</p>
          ) : SHOPS_ENABLED ? (
            // Mientras existan, los de antes se marcan para no confundirlos.
            <p style={styles.legacyBadge}>{t("store.mine.legacyBadge")}</p>
          ) : (
            <>
              <p style={styles.metaText}>{t("store.mine.viewsLabel", { count: product.viewCount || 0 })}</p>
              <p style={styles.metaText}>{t("store.mine.giftsLabel", { count: product.giftCount || 0 })}</p>
            </>
          )}
        </div>
        <div style={styles.actionsRow}>
          <button style={styles.smallBtn} onClick={() => onEditProduct(product.id, product)}>
            {t("store.mine.editButton")}
          </button>
          {/* Despublicar es secundario; Publicar (un borrador) sigue principal. */}
          {isProductPublished(product) ? (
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

function CreateCatalogForm({ currentUid, onCreated, onCancel, t }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!name.trim() || !currentUid) return;
    setCreating(true);
    try {
      await addDoc(collection(db, "catalogs"), {
        name: name.trim(),
        description: description.trim(),
        sellerId: currentUid,
        productCount: 0,
        createdAt: serverTimestamp(),
      });
      onCreated();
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
        onChange={(e) => setName(e.target.value)}
        autoFocus
      />
      <textarea
        style={{ ...styles.input, resize: "none", minHeight: "60px" }}
        placeholder={t("store.mine.catalogDescriptionPlaceholder")}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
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
  currentUid,
  myProfile,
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
  const [products, setProducts] = useState([]);
  const [legacyLoaded, setLegacyLoaded] = useState(false);
  const [catalogs, setCatalogs] = useState([]);
  const [creatingCatalog, setCreatingCatalog] = useState(false);
  const [viewingCatalogId, setViewingCatalogId] = useState(null);

  useEffect(() => {
    if (!currentUid) return;
    const q = query(collection(db, "products"), where("sellerId", "==", currentUid));
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setProducts(list);
      setLegacyLoaded(true);
    }, () => setLegacyLoaded(true));
    return unsub;
  }, [currentUid]);

  // Punto 151 (1B): los productos de mi tienda (también los borradores),
  // junto a los de antes, que siguen igual hasta la limpieza.
  const shopId = SHOPS_ENABLED && shop ? shop.id : null;
  const { products: myShopProducts, loading: shopProductsLoading } = useShopProducts(shopId);
  const allProducts = useMemo(() => {
    const list = [...products.filter((p) => !isShopProduct(p)), ...myShopProducts];
    return list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
  }, [products, myShopProducts]);

  // Si cambió el nombre de la tienda y algún producto quedó con el viejo
  // (se cortó la actualización), se arregla al abrir Mi tienda.
  const shopName = shop?.name;
  useEffect(() => {
    if (!shopId || !shopName) return;
    syncShopNameInProducts({ id: shopId, name: shopName }).catch(() => {});
  }, [shopId, shopName]);

  useEffect(() => {
    if (!currentUid) return;
    const q = query(collection(db, "catalogs"), where("sellerId", "==", currentUid));
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setCatalogs(list);
    });
    return unsub;
  }, [currentUid]);

  const handleDelete = async (product) => {
    if (!window.confirm(t("store.mine.deleteConfirm"))) return;
    if (isShopProduct(product)) await deleteShopProduct(product);
    else await deleteDoc(doc(db, "products", product.id));
    // Punto 116: y sus fotos guardadas en este teléfono (wallImages.js).
    wallPhotoStore.deleteGroup(auth.currentUser?.uid, productGroup(product.id));
    if (product.catalogId) {
      await updateDoc(doc(db, "catalogs", product.catalogId), { productCount: increment(-1) });
    }
  };

  const handleTogglePublish = async (product) => {
    // Punto 151 (1B): los de tienda no avisan a los seguidores del perfil
    // (eso delataría quién es el dueño); el aviso de la tienda va en la 1E.
    if (isShopProduct(product)) {
      if (!shop) return;
      try {
        await setShopProductStatus(product, shop, isProductPublished(product) ? "draft" : "published");
      } catch (err) {
        console.error("tienda: no se pudo cambiar el estado", err.code || err.message);
        window.alert(t("store.product.errorSave"));
      }
      return;
    }
    const willPublish = !product.isPublished;
    await updateDoc(doc(db, "products", product.id), {
      isPublished: willPublish,
      updatedAt: serverTimestamp(),
    });
    // Notificar a los seguidores SOLO al pasar de borrador a publicado
    // (punto 60) — no al despublicar. Mismo criterio y misma función
    // compartida que CreateProductScreen.jsx.
    if (willPublish) {
      notifyFollowersOfNewProduct({
        sellerId: currentUid,
        sellerName: myProfile?.displayName,
        sellerIdentity: myProfile?.identity,
        productId: product.id,
        productTitle: product.title,
      }).catch(() => {});
    }
  };

  // Sin ningún producto (ni publicado ni borrador), ya cargado todo.
  const noProducts = legacyLoaded && !shopLoading && !shopProductsLoading && allProducts.length === 0;
  const published = allProducts.filter((p) => isProductPublished(p));
  const drafts = allProducts.filter((p) => !isProductPublished(p));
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

        {SHOPS_ENABLED && !shopLoading && (
          <div style={styles.shopCard}>
            {shop ? (
              <>
                <ShopLogo shop={shop} size={52} />
                <div style={styles.shopCardBody}>
                  <p style={styles.shopName}>{shop.name}</p>
                  <ShopFollowersLine shopId={shop.id} />
                  <p style={styles.shopText}>{t("store.shop.cardOwnerHint")}</p>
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
              <button className="pt-relief" style={styles.createCatalogBtn} onClick={() => setCreatingCatalog((v) => !v)}>
                {creatingCatalog ? t("store.mine.catalogCancel") : t("store.mine.createCatalogButton")}
              </button>
              {creatingCatalog && (
                <CreateCatalogForm
                  currentUid={currentUid}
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
                    </div>
                    <span style={styles.catalogCount}>
                      {t("store.mine.catalogProductCount", { count: c.productCount || 0 })}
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
