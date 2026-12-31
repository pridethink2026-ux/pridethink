import React, { useEffect, useState } from "react";
import { auth, db } from "./firebase";
import { doc, onSnapshot, deleteDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { useLanguage } from "./LanguageContext";
import { getCategoryEmoji, getCategoryLabelKey, getProductImages } from "./storeData";
import ProductPhoto from "./ProductPhoto";
import { productGroup, wallPhotoStore } from "./wallImages";
import ImageViewer from "./ImageViewer";
import { ShopLogo } from "./ShopLogoPicker";
import { publicShop, useShop } from "./shops";
import { deleteShopProduct, formatProductPrice, isShopProduct, reviewNoticeOf, reviewWhereText } from "./shopProducts";
import ShopReportSheet from "./ShopReportSheet";

/*
  ProductDetailScreen
  --------------------
  Sub-vista de StoreScreen.jsx (no un overlay de App.js — ver el
  docstring de StoreScreen.jsx). Muestra el detalle completo de un
  producto de tienda: fotos, precio, envío, la tienda (nunca la persona),
  guardar (savedProducts/{miUid}/items/{productId}: "está guardado" es
  solo que el documento exista) y "Reportar producto".

  1H (2026-12-31): los productos de antes (sin "shopId", con vendedor
  personal, vistas, regalos y reacciones) se borraron. Si llega uno (un
  enlace o un regalo viejo en el chat), se ve como "no encontrado".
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
  column: { width: "100%", maxWidth: "560px" },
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
  notice: {
    textAlign: "center",
    color: "var(--text-muted)",
    fontSize: "14px",
    padding: "30px 20px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "20px",
    boxShadow: "0 6px 20px rgba(var(--shadow-rgb), 0.18)",
  },
  imagePlaceholder: {
    width: "100%",
    aspectRatio: "1 / 1",
    borderRadius: "20px",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--text-muted)",
    marginBottom: "18px",
  },
  productImage: {
    width: "100%",
    aspectRatio: "1 / 1",
    borderRadius: "20px",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    objectFit: "contain",
    display: "block",
    cursor: "pointer",
  },
  productImageWrap: { position: "relative", marginBottom: "18px" },
  // Punto 60: mismo criterio que StoreScreen.jsx -> ProductCard, indica
  // que hay más de una foto y que tocar la imagen abre el visor.
  photoCountBadge: {
    position: "absolute",
    bottom: "10px",
    right: "10px",
    padding: "4px 10px",
    borderRadius: "999px",
    background: "rgba(0,0,0,0.55)",
    color: "#fff",
    fontSize: "12px",
    fontWeight: 700,
  },
  title: {
    fontFamily: "var(--font-display)",
    fontSize: "22px",
    fontWeight: 700,
    margin: "0 0 8px",
  },
  price: {
    fontSize: "24px",
    fontWeight: 700,
    margin: "0 0 12px",
  },
  badgeRow: { display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "16px" },
  badge: {
    fontSize: "12px",
    fontWeight: 700,
    padding: "5px 12px",
    borderRadius: "999px",
    background: "var(--surface-alt)",
    color: "var(--text-muted)",
    border: "1px solid var(--border)",
  },
  conditionBadge: (isNew) => ({
    fontSize: "12px",
    fontWeight: 700,
    padding: "5px 12px",
    borderRadius: "999px",
    // Variables del tema (punto 83), mismas que StoreScreen.jsx.
    background: isNew ? "var(--badge-new-bg)" : "var(--badge-used-bg)",
    color: isNew ? "var(--badge-new-text)" : "var(--badge-used-text)",
  }),
  pridePlusBadge: {
    fontSize: "12px",
    fontWeight: 700,
    padding: "5px 12px",
    borderRadius: "999px",
    background: "var(--accent-soft)",
    color: "var(--accent)",
  },
  designBadge: {
    fontSize: "12px",
    fontWeight: 700,
    padding: "5px 12px",
    borderRadius: "999px",
    background: "var(--accent2-soft)",
    color: "var(--accent2)",
  },
  reviewNote: { fontSize: "13px", color: "var(--accent2)", fontWeight: 600, lineHeight: 1.4, margin: "0 0 14px" },
  description: {
    fontSize: "14px",
    lineHeight: 1.6,
    color: "var(--text)",
    margin: "0 0 20px",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
  sellerCard: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "14px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "16px",
    marginBottom: "18px",
    cursor: "pointer",
  },
  sellerName: { fontSize: "14px", fontWeight: 700, margin: 0 },
  sellerLink: { fontSize: "12px", color: "var(--accent2)", margin: "2px 0 0" },
  infoRow: {
    display: "flex",
    justifyContent: "space-between",
    padding: "10px 0",
    borderBottom: "1px solid var(--border)",
    fontSize: "13px",
  },
  infoLabel: { color: "var(--text-muted)" },
  infoValue: { fontWeight: 600 },
  actionsRow: {
    display: "flex",
    alignItems: "center",
    gap: "16px",
    borderTop: "1px solid var(--border)",
    borderBottom: "1px solid var(--border)",
    padding: "12px 0",
    marginBottom: "4px",
  },
  actionBtn: (active, hovered) => ({
    background: hovered ? "var(--surface-alt)" : "transparent",
    // Con hover, anillo de 3:1 (punto 85, solo Ángel; ver themes.js).
    boxShadow: hovered ? "var(--control-ring)" : "none",
    border: "none",
    borderRadius: "999px",
    cursor: "pointer",
    fontSize: "13px",
    fontWeight: 600,
    color: active ? "var(--accent2)" : "var(--text-muted)",
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 10px",
  }),
  actionsCol: { display: "flex", flexDirection: "column", gap: "10px", marginTop: "20px" },
  reportLink: {
    background: "none",
    border: "none",
    color: "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 500,
    cursor: "pointer",
    padding: "6px",
    textDecoration: "underline",
  },
  buyBtn: {
    padding: "13px",
    borderRadius: "12px",
    border: "1px solid var(--border)",
    background: "var(--surface-alt)",
    color: "var(--text-muted)",
    fontSize: "15px",
    fontWeight: 700,
    cursor: "not-allowed",
  },
  editBtn: {
    padding: "13px",
    borderRadius: "12px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontSize: "15px",
    fontWeight: 700,
    cursor: "pointer",
  },
  deleteBtn: {
    padding: "13px",
    borderRadius: "12px",
    border: "1px solid var(--accent2)",
    background: "transparent",
    color: "var(--accent2)",
    fontSize: "15px",
    fontWeight: 700,
    cursor: "pointer",
  },
};

function CameraIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

// Mismo ícono de 2 estados que ya usa Feed.jsx -> PostCard (contorno/
// relleno) — duplicado acá en vez de importado porque Feed.jsx no lo
// exporta (es local a ese archivo, igual que CameraIcon es local a este).
function BookmarkIcon({ filled }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
    </svg>
  );
}

// Punto 151 (1B): myShopId (el id de mi tienda, o null) y onOpenShop(shopId)
// para los productos de tienda: se ve la tienda, nunca el perfil social.
// 1F-2: myShopReady (ya se sabe cuál es mi tienda) para mostrar "Reportar
// producto" solo en productos de tiendas ajenas.
export default function ProductDetailScreen({ productId, currentUid, onBack, onEdit, myShopId = null, myShopReady = false, onOpenShop }) {
  const { t } = useLanguage();
  const [product, setProduct] = useState(undefined); // undefined: cargando | null: no existe
  const [saved, setSaved] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [saveHover, setSaveHover] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);

  useEffect(() => {
    setProduct(undefined);
    // Si la lectura falla (borrado, sin permiso) o no es de una tienda:
    // "no encontrado".
    const unsub = onSnapshot(
      doc(db, "products", productId),
      (snap) => setProduct(snap.exists() && isShopProduct(snap.data()) ? { id: snap.id, ...snap.data() } : null),
      () => setProduct(null)
    );
    return unsub;
  }, [productId]);

  // Punto 151 (1B): la tienda del producto, en vivo (nombre y logo al día).
  const liveShop = useShop(product ? product.shopId : null);

  // Escucha si el producto ya está en savedProducts/{miUid}/items/{productId}
  // — el id del documento es el propio id del producto, así que "está
  // guardado" es solo que el documento exista (mismo patrón que savedPosts
  // en Feed.jsx -> PostCard).
  useEffect(() => {
    if (!currentUid || !productId) return;
    const unsub = onSnapshot(
      doc(db, "savedProducts", currentUid, "items", productId),
      (snap) => setSaved(snap.exists()),
      () => setSaved(false)
    );
    return unsub;
  }, [currentUid, productId]);

  if (product === undefined) {
    return (
      <div style={styles.wrapper}>
        <div style={styles.column}>
          <button style={styles.backBtn} onClick={onBack}>{t("store.detail.backLink")}</button>
          <p style={styles.notice}>{t("common.loading")}</p>
        </div>
      </div>
    );
  }

  if (product === null) {
    return (
      <div style={styles.wrapper}>
        <div style={styles.column}>
          <button style={styles.backBtn} onClick={onBack}>{t("store.detail.backLink")}</button>
          <p style={styles.notice}>{t("store.detail.notFound")}</p>
        </div>
      </div>
    );
  }

  const isMine = !!myShopId && product.shopId === myShopId;
  // El nombre que se revisó con el producto; el logo, el aprobado de la
  // tienda (publicShop). El dueño ve su logo de siempre.
  const shopName = product.shopName;
  const shownShop = isMine ? liveShop : publicShop(liveShop);
  const images = getProductImages(product);

  const handleDelete = async () => {
    if (!window.confirm(t("store.detail.deleteConfirm"))) return;
    await deleteShopProduct(product);
    // Punto 116: y sus fotos guardadas en este teléfono (wallImages.js).
    wallPhotoStore.deleteGroup(auth.currentUser?.uid, productGroup(productId));
    onBack();
  };

  const toggleSave = async () => {
    const ref = doc(db, "savedProducts", currentUid, "items", productId);
    if (saved) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, { savedAt: serverTimestamp() });
    }
  };

  return (
    <div style={styles.wrapper}>
      <div style={styles.column}>
        <button style={styles.backBtn} onClick={onBack}>{t("store.detail.backLink")}</button>

        {images.length > 0 ? (
          <div style={styles.productImageWrap}>
            <ProductPhoto
              productId={product.id}
              src={images[0]}
              allImages={images}
              alt={product.title}
              style={styles.productImage}
              onClick={() => setViewerOpen(true)}
            />
            {images.length > 1 && <span style={styles.photoCountBadge}>📷 {images.length}</span>}
          </div>
        ) : (
          <div style={styles.imagePlaceholder}>
            <CameraIcon />
          </div>
        )}

        <h1 style={styles.title}>{product.title}</h1>
        <p style={styles.price}>{formatProductPrice(product)}</p>
        {isMine && product.status === "review" && (() => {
          // Revisión en el servidor: solo el dueño ve el estado y qué corregir.
          const notice = reviewNoticeOf(product, { waiting: true });
          return <p style={styles.reviewNote}>{t(notice.key, { where: reviewWhereText(notice.where, t) })}</p>;
        })()}
        <p style={styles.sellerLink}>
          {product.freeShipping ? t("store.product.freeShippingBadge") : t("store.product.shippingAtCheckout")}
        </p>

        <div style={styles.badgeRow}>
          <span style={styles.badge}>
            {getCategoryEmoji(product.category)}{" "}
            {getCategoryLabelKey(product.category) ? t(getCategoryLabelKey(product.category)) : product.category}
          </span>
          <span style={styles.conditionBadge(product.condition === "new")}>
            {product.condition === "new" ? t("store.conditionNew") : t("store.conditionUsed")}
          </span>
          {product.tier === "prime" && (
            <span style={styles.pridePlusBadge}>{t("store.pridePlusBadge")}</span>
          )}
          {product.isPersonalDesign && (
            <span style={styles.designBadge}>{t("store.detail.personalDesignBadge")}</span>
          )}
        </div>

        {product.description && <p style={styles.description}>{product.description}</p>}

        <div
          style={styles.sellerCard}
          role="button"
          tabIndex={0}
          onClick={() => onOpenShop && onOpenShop(product.shopId)}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && onOpenShop) onOpenShop(product.shopId);
          }}
        >
          <ShopLogo shop={shownShop ? { ...shownShop, name: shopName } : { name: shopName }} size={44} />
          <div>
            <p style={styles.sellerName}>{shopName}</p>
            <p style={styles.sellerLink}>{t("store.detail.viewShop")}</p>
          </div>
        </div>

        <div style={styles.infoRow}>
          <span style={styles.infoLabel}>{t("store.detail.quantityLabel")}</span>
          <span style={styles.infoValue}>{product.quantity}</span>
        </div>
        {product.manufacturer && (
          <div style={styles.infoRow}>
            <span style={styles.infoLabel}>{t("store.detail.manufacturerLabel")}</span>
            <span style={styles.infoValue}>{product.manufacturer}</span>
          </div>
        )}

        {currentUid && (
          <div style={styles.actionsRow}>
            <button
              style={styles.actionBtn(saved, saveHover)}
              onClick={toggleSave}
              onMouseEnter={() => setSaveHover(true)}
              onMouseLeave={() => setSaveHover(false)}
              title={t(saved ? "store.detail.unsaveProduct" : "store.detail.saveProduct")}
            >
              <BookmarkIcon filled={saved} />
              {t(saved ? "store.detail.unsaveProduct" : "store.detail.saveProduct")}
            </button>
          </div>
        )}

        <div style={styles.actionsCol}>
          {isMine ? (
            <>
              <button className="pt-relief" style={styles.editBtn} onClick={() => onEdit(productId, product)}>
                {t("store.detail.editButton")}
              </button>
              <button style={styles.deleteBtn} onClick={handleDelete}>
                {t("store.detail.deleteButton")}
              </button>
            </>
          ) : (
            <>
              <button style={styles.buyBtn} disabled title={t("store.detail.buySoon")}>
                {t("store.detail.buyButton")} — {t("store.detail.buySoon")}
              </button>
              {currentUid && myShopReady && (
                <button type="button" style={styles.reportLink} onClick={() => setReportOpen(true)}>
                  {t("shopReport.titleProduct")}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {viewerOpen && (
        <ImageViewer images={images} startIndex={0} onClose={() => setViewerOpen(false)} />
      )}

      {reportOpen && (
        <ShopReportSheet
          target={{ type: "product", id: productId, shopId: product.shopId, shopName: product.shopName, productTitle: product.title }}
          currentUid={currentUid}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
}
