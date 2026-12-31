import React, { useEffect, useRef, useState } from "react";
import { auth, db } from "./firebase";
import {
  doc,
  onSnapshot,
  deleteDoc,
  updateDoc,
  increment,
  setDoc,
  deleteField,
  serverTimestamp,
} from "firebase/firestore";
import Avatar from "./Avatar";
import { useAllUsersContext } from "./AllUsersContext";
import { useLanguage } from "./LanguageContext";
import { getCategoryEmoji, getCategoryLabelKey, getProductImages } from "./storeData";
import ProductPhoto from "./ProductPhoto";
import { productGroup, wallPhotoStore } from "./wallImages";
import { getReactionEmoji, getReactionSummary, useReactionPicker, ReactionPicker } from "./Reactions";
import { playReactionSound } from "./sound";
import { notify } from "./utils";
import GiftFriendModal from "./GiftFriendModal";
import ImageViewer from "./ImageViewer";
import { ShopLogo } from "./ShopLogoPicker";
import { SHOPS_ENABLED, useShop } from "./shops";
import { deleteShopProduct, formatProductPrice, isShopProduct } from "./shopProducts";
import ShopReportSheet from "./ShopReportSheet";

/*
  ProductDetailScreen
  --------------------
  Sub-vista de StoreScreen.jsx (no un overlay de App.js — ver el
  docstring de StoreScreen.jsx). Muestra el detalle completo de un
  producto y suma una vista (products/{productId}.viewCount) una sola
  vez al entrar, con el carve-out de firestore.rules que permite a
  CUALQUIER autenticado tocar solo ese campo (no es el vendedor quien
  suma la vista).

  REACCIONES Y GUARDAR (2026-08-04): mismo sistema que los posts del muro
  (ver Feed.jsx -> PostCard), reutilizado tal cual desde Reactions.jsx —
  reacciones guardadas como products/{productId}.reactions:{[uid]:tipo}
  (mapa, una por persona, la última pisa la anterior) y favoritos como
  savedProducts/{miUid}/items/{productId} (id del documento = id del
  producto, "está guardado" es solo "existe el documento", igual que
  savedPosts). Ambos botones se muestran siempre, incluso viendo tu propio
  producto, igual que en el muro.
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
  reactionWrapper: {
    position: "relative",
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
  giftBtn: {
    padding: "13px",
    borderRadius: "12px",
    border: "1px solid var(--accent2)",
    background: "var(--accent2-soft)",
    color: "var(--accent2)",
    fontSize: "15px",
    fontWeight: 700,
    cursor: "pointer",
  },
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
export default function ProductDetailScreen({ productId, currentUid, myProfile, onBack, onOpenProfile, onEdit, onGoToSearch, myShopId = null, myShopReady = false, onOpenShop }) {
  const { t } = useLanguage();
  const [product, setProduct] = useState(undefined); // undefined: cargando | null: no existe
  const [giftOpen, setGiftOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reactionHover, setReactionHover] = useState(false);
  const [saveHover, setSaveHover] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const {
    open: pickerOpen,
    setOpen: setPickerOpen,
    containerRef: reactionRef,
    triggerProps: reactionTriggerProps,
    consumeLongPress,
  } = useReactionPicker();
  const viewCounted = useRef(false);

  // Foto de perfil del vendedor (punto 58): el producto guarda
  // sellerName/sellerIdentity como copia del momento en que se publicó,
  // pero la foto se busca en vivo por uid en el listener único de
  // AllUsersContext — mismo criterio que el badge de verificado en
  // Feed.jsx.
  const allUsers = useAllUsersContext();
  const sellerPhotoURL = product
    ? allUsers.find((u) => u.uid === product.sellerId)?.photoURL
    : undefined;

  useEffect(() => {
    setProduct(undefined);
    viewCounted.current = false;
    // Si la lectura falla (borrado, sin permiso): "no encontrado".
    const unsub = onSnapshot(
      doc(db, "products", productId),
      (snap) => setProduct(snap.exists() ? { id: snap.id, ...snap.data() } : null),
      () => setProduct(null)
    );
    return unsub;
  }, [productId]);

  // Punto 151 (1B): la tienda del producto, en vivo (nombre y logo al día).
  const fromShop = isShopProduct(product);
  const liveShop = useShop(fromShop ? product.shopId : null);
  // Punto 151 (1D): con el interruptor encendido, NINGÚN producto (tampoco
  // los de antes) muestra reacciones, "Regalar" ni suma vistas. Apagado,
  // los de antes siguen como siempre. Los datos no se tocan (1H).
  const noExtras = fromShop || SHOPS_ENABLED;

  useEffect(() => {
    if (!product || viewCounted.current) return;
    viewCounted.current = true;
    // Los de tienda no cuentan vistas, ni ninguno con el interruptor
    // encendido (decisión de Ernesto, 1D).
    if (isShopProduct(product) || SHOPS_ENABLED) return;
    updateDoc(doc(db, "products", productId), { viewCount: increment(1) }).catch(() => {});
  }, [product, productId]);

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

  const isMine = fromShop ? !!myShopId && product.shopId === myShopId : currentUid && product.sellerId === currentUid;
  const shopName = (liveShop && liveShop.name) || product.shopName;
  const images = getProductImages(product);
  const myReaction = (product.reactions || {})[currentUid] || null;
  const reactionSummary = getReactionSummary(product.reactions);

  const handleDelete = async () => {
    if (!window.confirm(t("store.detail.deleteConfirm"))) return;
    if (fromShop) await deleteShopProduct(product);
    else await deleteDoc(doc(db, "products", productId));
    // Punto 116: y sus fotos guardadas en este teléfono (wallImages.js).
    wallPhotoStore.deleteGroup(auth.currentUser?.uid, productGroup(productId));
    onBack();
  };

  // Mismo patrón que setMyReaction en Feed.jsx -> PostCard: mapa
  // reactions:{[uid]:tipo} en el propio documento, updateDoc con la ruta
  // "reactions.<uid>" (o deleteField() al quitarla). La primera vez que
  // alguien reacciona (no al cambiar de tipo) se notifica al vendedor.
  const setMyReaction = async (type) => {
    const productRef = doc(db, "products", productId);
    const hadReaction = !!myReaction;
    playReactionSound(!!type);
    if (type) {
      await updateDoc(productRef, { [`reactions.${currentUid}`]: type });
      if (!hadReaction) {
        await notify(product.sellerId, {
          type: "like",
          fromUid: currentUid,
          fromName: myProfile?.displayName || "Alguien",
          fromIdentity: myProfile?.identity || "",
          productId,
        });
      }
    } else {
      await updateDoc(productRef, { [`reactions.${currentUid}`]: deleteField() });
    }
  };

  // Clic simple (sin long-press ni hover previo): alterna "sin reacción" /
  // "❤️", igual que el botón de "Me gusta" del muro.
  const handleQuickReact = () => {
    if (consumeLongPress()) return;
    setMyReaction(myReaction ? null : "like");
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
        {fromShop && (
          <p style={styles.sellerLink}>
            {product.freeShipping ? t("store.product.freeShippingBadge") : t("store.product.shippingAtCheckout")}
          </p>
        )}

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

        {fromShop ? (
          <div
            style={styles.sellerCard}
            role="button"
            tabIndex={0}
            onClick={() => onOpenShop && onOpenShop(product.shopId)}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && onOpenShop) onOpenShop(product.shopId);
            }}
          >
            <ShopLogo shop={liveShop || { name: shopName }} size={44} />
            <div>
              <p style={styles.sellerName}>{shopName}</p>
              <p style={styles.sellerLink}>{t("store.detail.viewShop")}</p>
            </div>
          </div>
        ) : (
        <div style={styles.sellerCard} onClick={() => onOpenProfile(product.sellerId)}>
          <Avatar
            uid={product.sellerId}
            name={product.sellerName}
            identity={product.sellerIdentity}
            photoURL={sellerPhotoURL}
            size="md"
          />
          <div>
            <p style={styles.sellerName}>{product.sellerName}</p>
            <p style={styles.sellerLink}>{t("store.detail.viewProfile")}</p>
          </div>
        </div>
        )}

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
            {!noExtras && (
            <div ref={reactionRef} style={styles.reactionWrapper} {...reactionTriggerProps}>
              <button
                style={styles.actionBtn(!!myReaction, reactionHover)}
                onClick={handleQuickReact}
                onMouseEnter={() => setReactionHover(true)}
                onMouseLeave={() => setReactionHover(false)}
              >
                {myReaction ? getReactionEmoji(myReaction) : "🤍"}{" "}
                {reactionSummary.length > 0
                  ? reactionSummary.map((r) => `${r.emoji} ${r.count}`).join(" · ")
                  : t("feed.like")}
              </button>
              {pickerOpen && (
                <ReactionPicker
                  myReaction={myReaction}
                  onSelect={(type) => {
                    setMyReaction(type);
                    setPickerOpen(false);
                  }}
                  style={{ bottom: "100%", left: 0 }}
                />
              )}
            </div>
            )}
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
              {currentUid && !noExtras && (
                <button style={styles.giftBtn} onClick={() => setGiftOpen(true)}>
                  {t("store.detail.giftButton")}
                </button>
              )}
              <button style={styles.buyBtn} disabled title={t("store.detail.buySoon")}>
                {t("store.detail.buyButton")} — {t("store.detail.buySoon")}
              </button>
              {fromShop && currentUid && myShopReady && (
                <button type="button" style={styles.reportLink} onClick={() => setReportOpen(true)}>
                  {t("shopReport.titleProduct")}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {giftOpen && (
        <GiftFriendModal
          product={product}
          currentUid={currentUid}
          myProfile={myProfile}
          onClose={() => setGiftOpen(false)}
          onGoToSearch={onGoToSearch}
        />
      )}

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
