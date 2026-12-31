import React, { useEffect, useRef, useState } from "react";
import { auth } from "./firebase";
import { onAuthStateChanged } from "firebase/auth";
import { useLanguage } from "./LanguageContext";
import { useIsMobile } from "./utils";
import { CATEGORIES, getProductImages } from "./storeData";
import ProductPhoto from "./ProductPhoto";
import ProductDetailScreen from "./ProductDetailScreen";
import MyStoreScreen from "./MyStoreScreen";
import ShopSetupScreen from "./ShopSetupScreen";
import { useMyShop } from "./shops";
import ShopProductForm from "./ShopProductForm";
import ShopScreen from "./ShopScreen";
import { ShopLogo } from "./ShopLogoPicker";
import { formatProductPrice } from "./shopProducts";
import { useProductPages } from "./useProductPages";
import { parseSearchQuery } from "./productPages";
import { useHiddenShops } from "./shopSocial";
import ProductListFooter from "./ProductListFooter";
import ImageViewer from "./ImageViewer";

/*
  StoreScreen
  -----------
  Pantalla principal de la Tienda (Marketplace, Fase 1) — pestaña "tienda"
  de App.js, mismo nivel que Feed/Chat/Search. También hace de "mini
  router" interno de toda la Tienda: el detalle de un producto, Mi tienda,
  crear o editar la tienda y sus productos, y la página de una tienda
  viven como sub-vistas manejadas ACÁ con estado local ("subView"), mismo
  espíritu que GroupView/PostView son overlays de App.js pero un nivel más
  abajo.

  currentUid se escucha UNA vez acá (no en cada subpantalla) y se pasa
  como prop hacia abajo.

  La lista son los productos de tienda publicados, de 24 en 24
  (useProductPages.js, 1G). Desde la 1H (2026-12-31) ya no hay productos
  de antes ni el interruptor SHOPS_ENABLED.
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
    position: "relative",
  },
  column: { width: "100%", maxWidth: "720px" },
  headerRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    marginBottom: "16px",
  },
  title: {
    fontFamily: "var(--font-display)",
    fontSize: "24px",
    fontWeight: 700,
    margin: 0,
    background: "var(--gradient-text)",
    filter: "var(--title-depth)",
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    WebkitTextFillColor: "transparent",
    color: "transparent",
  },
  headerActions: { display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 },
  // "+ Vender": el botón principal (mismo estilo que los demás botones
  // principales de la app: --gradient-primary con --on-primary, que cada
  // tema elige para que se lea). En la computadora va arriba, junto a
  // "Mi tienda"; en el teléfono, flotante abajo a la derecha (sellFab).
  sellBtn: {
    padding: "9px 18px",
    borderRadius: "999px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontSize: "14px",
    fontWeight: 700,
    cursor: "pointer",
    whiteSpace: "nowrap",
    fontFamily: "inherit",
  },
  myStoreBtn: {
    padding: "8px 16px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  searchInput: {
    width: "100%",
    boxSizing: "border-box",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    borderRadius: "999px",
    padding: "12px 18px",
    fontSize: "14px",
    color: "var(--text)",
    outline: "none",
    marginBottom: "16px",
  },
  // La barra de desplazamiento la estiliza .pt-chip-row (index.css).
  categoryRow: {
    display: "flex",
    gap: "8px",
    overflowX: "auto",
    paddingBottom: "6px",
    marginBottom: "22px",
  },
  categoryChip: (active) => ({
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "8px 14px",
    borderRadius: "999px",
    border: `1px solid ${active ? "var(--accent2)" : "var(--border)"}`,
    background: active ? "var(--accent2-soft)" : "var(--surface)",
    color: active ? "var(--accent2)" : "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
    flexShrink: 0,
    userSelect: "none",
    fontFamily: "inherit",
  }),
  section: { marginBottom: "30px" },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
    gap: "14px",
  },
  card: {
    background: "var(--surface-sheen)",
    border: "1px solid var(--border)",
    borderRadius: "18px",
    boxShadow: "0 6px 20px rgba(var(--shadow-rgb), 0.15), var(--shine)",
    overflow: "hidden",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
  },
  cardImagePlaceholder: {
    width: "100%",
    aspectRatio: "1 / 1",
    background: "var(--surface-alt)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--text-muted)",
  },
  cardImage: {
    width: "100%",
    aspectRatio: "1 / 1",
    background: "var(--surface-alt)",
    objectFit: "contain",
    display: "block",
  },
  cardImageWrap: { position: "relative" },
  // Punto 60: indica que hay más de una foto para ver en el visor — sin
  // esto, nadie se enteraría de que tocar la imagen abre un visor con
  // flechas para navegar entre varias.
  photoCountBadge: {
    position: "absolute",
    bottom: "6px",
    right: "6px",
    padding: "2px 8px",
    borderRadius: "999px",
    background: "rgba(0,0,0,0.55)",
    color: "#fff",
    fontSize: "10px",
    fontWeight: 700,
  },
  cardBody: { padding: "10px 12px 12px" },
  cardTitle: {
    fontSize: "13px",
    fontWeight: 600,
    margin: "0 0 6px",
    color: "var(--text)",
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    lineHeight: 1.3,
    minHeight: "2.6em",
  },
  cardPrice: {
    fontSize: "15px",
    fontWeight: 700,
    margin: "0 0 8px",
    color: "var(--text)",
  },
  badgeRow: { display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "8px" },
  conditionBadge: (isNew) => ({
    fontSize: "10px",
    fontWeight: 700,
    padding: "3px 8px",
    borderRadius: "999px",
    // Variables del tema (punto 83): verde/naranja fijos de siempre, más
    // oscuros en Pinky.
    background: isNew ? "var(--badge-new-bg)" : "var(--badge-used-bg)",
    color: isNew ? "var(--badge-new-text)" : "var(--badge-used-text)",
  }),
  pridePlusBadge: {
    fontSize: "10px",
    fontWeight: 700,
    padding: "3px 8px",
    borderRadius: "999px",
    background: "var(--accent-soft)",
    color: "var(--accent)",
  },
  sellerRow: { display: "flex", alignItems: "center", gap: "6px" },
  sellerName: {
    fontSize: "11px",
    color: "var(--text-muted)",
    margin: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  empty: {
    textAlign: "center",
    color: "var(--text-muted)",
    fontSize: "13px",
    padding: "20px 0",
  },
  sellFab: {
    position: "fixed",
    right: "16px",
    // Punto 96: encima de la barra inferior y de la línea de inicio del iPhone.
    bottom: "calc(78px + env(safe-area-inset-bottom, 0px))",
    height: "48px",
    padding: "0 22px",
    borderRadius: "999px",
    border: "none",
    background: "var(--gradient-primary)",
    color: "var(--on-primary)",
    fontSize: "15px",
    fontWeight: 700,
    fontFamily: "inherit",
    cursor: "pointer",
    whiteSpace: "nowrap",
    boxShadow: "0 10px 26px rgba(var(--shadow-rgb), 0.35), var(--button-shine)",
    zIndex: 20,
  },
  // Lugar libre al final de la lista en el teléfono, para que el botón
  // flotante nunca tape el último producto.
  fabSpacer: { height: "72px" },
};

function CameraIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

function ProductCard({ product, onOpen, onViewImages }) {
  const { t } = useLanguage();
  const images = getProductImages(product);
  return (
    <div style={styles.card} onClick={() => onOpen(product.id)}>
      {images.length > 0 ? (
        <div
          style={styles.cardImageWrap}
          onClick={(e) => {
            // Tocar la imagen abre el visor en vez de navegar al detalle
            // — el resto de la tarjeta sigue llevando al detalle.
            e.stopPropagation();
            onViewImages(images, 0);
          }}
        >
          <ProductPhoto
            productId={product.id}
            src={images[0]}
            allImages={images}
            alt={product.title}
            style={styles.cardImage}
          />
          {images.length > 1 && <span style={styles.photoCountBadge}>📷 {images.length}</span>}
        </div>
      ) : (
        <div style={styles.cardImagePlaceholder}>
          <CameraIcon />
        </div>
      )}
      <div style={styles.cardBody}>
        <p style={styles.cardTitle}>{product.title}</p>
        <p style={styles.cardPrice}>{formatProductPrice(product)}</p>
        <div style={styles.badgeRow}>
          <span style={styles.conditionBadge(product.condition === "new")}>
            {product.condition === "new" ? t("store.conditionNew") : t("store.conditionUsed")}
          </span>
          {product.tier === "prime" && <span style={styles.pridePlusBadge}>{t("store.pridePlusBadge")}</span>}
        </div>
        {/* Punto 151 (1B): de una tienda, con su nombre; nunca la persona. */}
        <div style={styles.sellerRow}>
          <ShopLogo shop={{ name: product.shopName }} size={24} />
          <p style={styles.sellerName}>{product.shopName}</p>
        </div>
      </div>
    </div>
  );
}

// Fila de categorías que se desliza de lado. En la computadora: barra
// fina con los colores de la app (.pt-chip-row en index.css, se puede
// arrastrar), la rueda del mouse la mueve de lado y con Tab cada
// categoría es un botón que el navegador trae a la vista. En el teléfono,
// sin barra (se desliza con el dedo).
function ChipRow({ style, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const atStart = el.scrollLeft <= 0 && e.deltaY < 0;
      const atEnd = el.scrollLeft >= max - 1 && e.deltaY > 0;
      if (atStart || atEnd) return; // en los bordes, la página sigue bajando
      e.preventDefault();
      el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  return (
    <div ref={ref} className="pt-chip-row" style={style}>
      {children}
    </div>
  );
}

export default function StoreScreen({ initialProductId, onConsumeInitialProductId }) {
  const { t } = useLanguage();
  const isMobile = useIsMobile();
  const [currentUid, setCurrentUid] = useState(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(null);
  const [subView, setSubView] = useState({ type: "list" });
  // Punto 151 (1A): tu tienda (nombre de tienda, sin datos personales).
  const { loading: shopLoading, shop: myShop } = useMyShop(currentUid);
  // Visor de imagen completa (punto 60), disparado al tocar la foto de
  // cualquier tarjeta de la grilla — null cuando está cerrado.
  const [viewer, setViewer] = useState(null); // { images, startIndex } | null
  const openViewer = (images, startIndex) => setViewer({ images, startIndex });

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setCurrentUid(u ? u.uid : null));
    return unsub;
  }, []);

  // Llegada desde un regalo en el chat (ver App.js -> openStoreProduct):
  // abre ESE producto directo, sin pasar por la lista, y avisa al padre
  // para "consumir" el pedido (si no, volver a esta pantalla más tarde
  // reabriría el mismo producto sin que nadie lo haya tocado de nuevo).
  useEffect(() => {
    if (!initialProductId) return;
    setSubView({ type: "detail", productId: initialProductId });
    onConsumeInitialProductId && onConsumeInitialProductId();
  }, [initialProductId, onConsumeInitialProductId]);

  // Punto 151 (1G): productos de tienda publicados, de 24 en 24, y la
  // categoría se filtra en la consulta (revisa todos, no solo los
  // cargados). Búsqueda (opción A): en todos los productos, no solo los cargados
  // (productPages.js). Espera a que se deje de escribir (400 ms) para no
  // consultar letra por letra.
  const [searchWords, setSearchWords] = useState([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = parseSearchQuery(search);
      setSearchWords((prev) => (prev.join(" ") === next.join(" ") ? prev : next));
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);
  // 1F-1: sin los productos de las tiendas que oculté (si la página queda
  // corta, productPages.js pide más sola).
  const hiddenShops = useHiddenShops(currentUid);
  const pages = useProductPages({
    category,
    words: searchWords,
    hiddenShopIds: hiddenShops.ids,
    enabled: !!currentUid && !hiddenShops.loading,
  });

  const openProduct = (productId) => setSubView({ type: "detail", productId });
  // Punto 151 (1B): publicar es de la tienda. Sin tienda, primero "Crear
  // mi tienda" y al terminar se vuelve al producto nuevo.
  // `fromMyStore`: el botón "+ Nuevo producto" de Mi tienda; al cancelar
  // se vuelve ahí y no a la lista.
  const openCreate = (fromMyStore = false) => {
    if (shopLoading) return;
    setSubView(myShop ? { type: "shopProduct", productId: null, fromMyStore } : { type: "shopSetup", returnTo: "shopProduct" });
  };
  const openEdit = (productId) => setSubView({ type: "shopProduct", productId });
  const openMyStore = () => setSubView({ type: "mystore" });
  const openShopSetup = () => setSubView({ type: "shopSetup" });
  const openShop = (shopId) => setSubView({ type: "shop", shopId });
  const backToList = () => setSubView({ type: "list" });

  if (subView.type === "detail") {
    return (
      <ProductDetailScreen
        productId={subView.productId}
        currentUid={currentUid}
        onBack={backToList}
        onEdit={openEdit}
        myShopId={myShop?.id || null}
        myShopReady={!shopLoading}
        onOpenShop={openShop}
      />
    );
  }
  if (subView.type === "shopSetup") {
    const toProduct = subView.returnTo === "shopProduct";
    return (
      <ShopSetupScreen
        currentUid={currentUid}
        shop={myShop}
        onBack={openMyStore}
        onDone={toProduct ? () => setSubView({ type: "shopProduct", productId: null }) : openMyStore}
        doneLabel={toProduct ? "store.shop.continueToProduct" : undefined}
        introNote={toProduct ? "store.shop.needShopNote" : undefined}
      />
    );
  }
  if (subView.type === "shopProduct") {
    if (shopLoading) return null;
    if (!myShop) {
      // No debería pasar (openCreate lleva antes a crear la tienda).
      return (
        <div style={styles.wrapper}>
          <div style={styles.column}>
            <p style={styles.empty}>{t("store.shop.needShopNote")}</p>
            <button style={styles.myStoreBtn} onClick={() => setSubView({ type: "shopSetup", returnTo: "shopProduct" })}>
              {t("store.shop.createButton")}
            </button>
          </div>
        </div>
      );
    }
    return (
      <ShopProductForm
        key={subView.productId || "new"}
        productId={subView.productId}
        shop={myShop}
        currentUid={currentUid}
        onDone={openMyStore}
        onCancel={subView.productId || subView.fromMyStore ? openMyStore : backToList}
      />
    );
  }
  if (subView.type === "shop") {
    return (
      <ShopScreen
        shopId={subView.shopId}
        onBack={backToList}
        onOpenProduct={openProduct}
        currentUid={currentUid}
        myShopId={myShop?.id || null}
        myShopReady={!shopLoading}
      />
    );
  }
  if (subView.type === "mystore") {
    return (
      <MyStoreScreen
        currentUid={currentUid}
        shop={myShop}
        shopLoading={shopLoading}
        onOpenShopSetup={openShopSetup}
        onBack={backToList}
        onOpenProduct={openProduct}
        onEditProduct={openEdit}
        onCreateProduct={() => openCreate(true)}
      />
    );
  }

  return (
    <div style={styles.wrapper}>
      <div style={styles.column}>
        <div style={styles.headerRow}>
          <h1 style={styles.title}>{t("store.title")}</h1>
          <div style={styles.headerActions}>
            <button style={styles.myStoreBtn} onClick={openMyStore}>
              {t("store.myStoreButton")}
            </button>
            {currentUid && !isMobile && (
              <button type="button" className="pt-relief" style={styles.sellBtn} onClick={() => openCreate()}>
                {t("store.sellButton")}
              </button>
            )}
          </div>
        </div>

        <input
          style={styles.searchInput}
          type="text"
          placeholder={t("store.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <ChipRow style={styles.categoryRow}>
          <button type="button" aria-pressed={category === null} style={styles.categoryChip(category === null)} onClick={() => setCategory(null)}>
            {t("store.categoryAll")}
          </button>
          {CATEGORIES.map((c) => (
            <button
              type="button"
              key={c.key}
              aria-pressed={category === c.key}
              style={styles.categoryChip(category === c.key)}
              onClick={() => setCategory(category === c.key ? null : c.key)}
            >
              {c.emoji} {t(c.labelKey)}
            </button>
          ))}
        </ChipRow>

        {/* Punto 151 (1G): productos de tienda por páginas. */}
        <div style={styles.section}>
          {searchWords.length > 0 && <p style={styles.empty}>{t("store.list.searchHint")}</p>}
          {pages.items.length > 0 && (
            <div style={styles.grid}>
              {pages.items.map((p) => (
                <ProductCard key={p.id} product={p} onOpen={openProduct} onViewImages={openViewer} />
              ))}
            </div>
          )}
          <ProductListFooter
            status={pages.status}
            count={pages.items.length}
            onLoadMore={pages.loadMore}
            onRetry={pages.retry}
            emptyText={
              searchWords.length > 0
                ? t("store.list.emptySearch")
                : category
                ? t("store.list.emptyCategory")
                : t("store.list.empty")
            }
          />
        </div>
        {currentUid && isMobile && <div style={styles.fabSpacer} aria-hidden="true" />}
      </div>

      {currentUid && isMobile && (
        <button type="button" className="pt-relief" style={styles.sellFab} onClick={() => openCreate()}>
          {t("store.sellButton")}
        </button>
      )}

      {viewer && (
        <ImageViewer
          images={viewer.images}
          startIndex={viewer.startIndex}
          onClose={() => setViewer(null)}
        />
      )}
    </div>
  );
}
