import React, { useEffect, useMemo, useRef, useState } from "react";
import { auth, db } from "./firebase";
import { onAuthStateChanged } from "firebase/auth";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import Avatar from "./Avatar";
import { useAllUsersContext, useUserProfile } from "./AllUsersContext";
import { useLanguage } from "./LanguageContext";
import { useIsMobile } from "./utils";
import { CATEGORIES, getProductImages } from "./storeData";
import ProductPhoto from "./ProductPhoto";
import ProductDetailScreen from "./ProductDetailScreen";
import CreateProductScreen from "./CreateProductScreen";
import MyStoreScreen from "./MyStoreScreen";
import ShopSetupScreen from "./ShopSetupScreen";
import { SHOPS_ENABLED, useMyShop } from "./shops";
import ShopProductForm from "./ShopProductForm";
import ShopScreen from "./ShopScreen";
import { ShopLogo } from "./ShopLogoPicker";
import { formatProductPrice, isShopProduct } from "./shopProducts";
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
  router" interno de toda la Tienda: en vez de sumar tres estados de
  overlay más a App.js (uno por ProductDetailScreen/CreateProductScreen/
  MyStoreScreen), esos tres viven como sub-vistas manejadas ACÁ con
  estado local ("subView"), mismo espíritu que GroupView/PostView son
  overlays de App.js pero un nivel más abajo. Solo "onOpenProfile" viaja
  hasta acá desde App.js (para el enlace al perfil del vendedor en
  ProductDetailScreen), porque ESE overlay sí es a nivel de toda la app.

  currentUid/myProfile se escuchan UNA vez acá (no en cada subpantalla)
  y se pasan como prop hacia abajo — evita repetir el mismo listener de
  auth/perfil en cuatro componentes distintos.

  Los productos publicados se escuchan con onSnapshot filtrando SOLO por
  "isPublished" (sin orderBy, para no necesitar un índice compuesto en
  Firestore — mismo motivo/patrón que ya usa GroupView.jsx con
  "authorIsPrivate"), y se ordenan/filtran (búsqueda, categoría,
  oficial/comunidad) del lado del cliente.

  FIX (punto 60): el where("isPublished","==",true) de arriba FALTABA —
  este archivo escuchaba collection(db,"products") a secas, sin ningún
  filtro. La regla de firestore.rules exige "isPublished==true ||
  sellerId==miUid", y Firestore rechaza por completo un "list" si, dado
  SOLO lo que la query restringe (acá: nada), podría llegar a devolver un
  documento que la regla no permitiría — no evalúa la regla documento por
  documento como un filtro. Sin el where, la consulta entera fallaba con
  "permission-denied" para CUALQUIER usuario (el onSnapshot no tenía
  manejador de error, así que fallaba en silencio y la lista quedaba
  vacía) — parecía "no veo productos de otros" porque MyStoreScreen.jsx
  SÍ filtra por "sellerId" (esa rama del OR se puede probar segura) y
  siempre funcionó, dando la falsa impresión de que "lo mío se ve, lo de
  otros no".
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
  sectionHeader: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    marginBottom: "14px",
  },
  sectionTitle: {
    fontSize: "13px",
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    fontWeight: 700,
    fontFamily: "var(--font-display)",
    color: "var(--text-muted)",
    margin: 0,
  },
  officialCheck: {
    width: "16px",
    height: "16px",
    borderRadius: "50%",
    background: "var(--accent)",
    color: "var(--bg)",
    fontSize: "10px",
    fontWeight: 900,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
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

function ProductCard({ product, sellerPhotoURL, onOpen, onViewImages }) {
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
        {isShopProduct(product) ? (
          // Punto 151 (1B): de una tienda, con su nombre; nunca la persona.
          <div style={styles.sellerRow}>
            <ShopLogo shop={{ name: product.shopName }} size={24} />
            <p style={styles.sellerName}>{product.shopName}</p>
          </div>
        ) : (
          <div style={styles.sellerRow}>
            <Avatar uid={product.sellerId} name={product.sellerName} identity={product.sellerIdentity} photoURL={sellerPhotoURL} size="sm" />
            <p style={styles.sellerName}>{product.sellerName}</p>
          </div>
        )}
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

export default function StoreScreen({ onOpenProfile, initialProductId, onConsumeInitialProductId, onGoToSearch }) {
  const { t } = useLanguage();
  const isMobile = useIsMobile();
  const [currentUid, setCurrentUid] = useState(null);
  // Tu perfil en vivo, de AllUsersContext (punto 70, commit 9c).
  const myProfile = useUserProfile(currentUid);
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(null);
  const [subView, setSubView] = useState({ type: "list" });
  // Punto 151 (1A): tu tienda (nombre de tienda, sin datos personales).
  // Con el interruptor apagado no se lee nada (SHOPS_ENABLED, shops.js).
  const { loading: shopLoading, shop: myShop } = useMyShop(SHOPS_ENABLED ? currentUid : null);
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

  // Solo con sesión: firestore.rules exige sesión para leer "products", y
  // un listener abierto sin ella fallaba y no se volvía a abrir.
  // Interruptor apagado: la lista de siempre (todos los publicados de antes,
  // en vivo). Encendido: la de abajo, por páginas (1G).
  useEffect(() => {
    if (!currentUid || SHOPS_ENABLED) {
      setProducts([]);
      return;
    }
    const q = query(collection(db, "products"), where("isPublished", "==", true));
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setProducts(list);
    });
    return unsub;
  }, [currentUid]);

  // Punto 151 (1G): con el interruptor encendido, solo productos de tienda
  // publicados, de 24 en 24, y la categoría se filtra en la consulta (revisa
  // todos, no solo los cargados). Los de antes ya no salen en la lista
  // (siguen abriendo por su enlace o desde Guardados) hasta la limpieza 1H.
  // Búsqueda (opción A): en todos los productos, no solo los cargados
  // (productPages.js). Espera a que se deje de escribir (400 ms) para no
  // consultar letra por letra.
  const [searchWords, setSearchWords] = useState([]);
  useEffect(() => {
    if (!SHOPS_ENABLED) return undefined;
    const timer = setTimeout(() => {
      const next = parseSearchQuery(search);
      setSearchWords((prev) => (prev.join(" ") === next.join(" ") ? prev : next));
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);
  // 1F-1: sin los productos de las tiendas que oculté (si la página queda
  // corta, productPages.js pide más sola).
  const hiddenShops = useHiddenShops(SHOPS_ENABLED ? currentUid : null);
  const pages = useProductPages({
    category,
    words: searchWords,
    hiddenShopIds: hiddenShops.ids,
    enabled: SHOPS_ENABLED && !!currentUid && !hiddenShops.loading,
  });

  // Foto de perfil del vendedor (punto 58): el producto guarda
  // sellerName/sellerIdentity como copia, pero la foto se resuelve en vivo
  // por uid desde el listener único de AllUsersContext — mismo criterio
  // que el badge de verificado en Feed.jsx. El mapa se arma una sola vez
  // para toda la grilla, no una vez por tarjeta.
  const allUsers = useAllUsersContext();
  const sellerPhotos = useMemo(() => {
    const map = {};
    allUsers.forEach((u) => {
      if (u.photoURL) map[u.uid] = u.photoURL;
    });
    return map;
  }, [allUsers]);

  const searchLower = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    // Encendido: la categoría y la búsqueda ya vienen filtradas de la
    // consulta (productPages.js).
    if (SHOPS_ENABLED) return pages.items;
    // Los de antes nunca son de tienda (isPublished), pero por si acaso se
    // descarta cualquiera con shopId de esa lista.
    return products.filter((p) => {
      if (isShopProduct(p)) return false;
      if (category && p.category !== category) return false;
      if (searchLower && !(p.title || "").toLowerCase().includes(searchLower)) return false;
      return true;
    });
  }, [products, pages.items, category, searchLower]);

  const officialProducts = filtered.filter((p) => p.isOfficialBrand);
  const communityProducts = filtered.filter((p) => !p.isOfficialBrand);

  const openProduct = (productId) => setSubView({ type: "detail", productId });
  // Punto 151 (1B): con el interruptor encendido, publicar es de la
  // tienda. Sin tienda, primero "Crear mi tienda" y al terminar se vuelve
  // al producto nuevo.
  // `fromMyStore`: el botón "+ Nuevo producto" de Mi tienda; al cancelar
  // se vuelve ahí y no a la lista.
  const openCreate = (fromMyStore = false) => {
    if (!SHOPS_ENABLED) {
      setSubView({ type: "create" });
      return;
    }
    if (shopLoading) return;
    setSubView(myShop ? { type: "shopProduct", productId: null, fromMyStore } : { type: "shopSetup", returnTo: "shopProduct" });
  };
  // `product` (opcional): si es de tienda, se edita con ShopProductForm.
  const openEdit = (productId, product) =>
    setSubView(SHOPS_ENABLED && isShopProduct(product) ? { type: "shopProduct", productId } : { type: "edit", productId });
  const openMyStore = () => setSubView({ type: "mystore" });
  const openShopSetup = () => setSubView({ type: "shopSetup" });
  const openShop = (shopId) => setSubView({ type: "shop", shopId });
  const backToList = () => setSubView({ type: "list" });

  if (subView.type === "detail") {
    return (
      <ProductDetailScreen
        productId={subView.productId}
        currentUid={currentUid}
        myProfile={myProfile}
        onBack={backToList}
        onOpenProfile={onOpenProfile}
        onEdit={openEdit}
        onGoToSearch={onGoToSearch}
        myShopId={SHOPS_ENABLED ? myShop?.id || null : null}
        myShopReady={SHOPS_ENABLED && !shopLoading}
        onOpenShop={openShop}
      />
    );
  }
  if (subView.type === "create" || subView.type === "edit") {
    return (
      <CreateProductScreen
        productId={subView.type === "edit" ? subView.productId : null}
        currentUid={currentUid}
        myProfile={myProfile}
        onDone={backToList}
        onCancel={backToList}
      />
    );
  }
  if (SHOPS_ENABLED && subView.type === "shopSetup") {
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
  if (SHOPS_ENABLED && subView.type === "shopProduct") {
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
  if (SHOPS_ENABLED && subView.type === "shop") {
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
        myProfile={myProfile}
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

        {SHOPS_ENABLED ? (
          // Punto 151 (1G): productos de tienda por páginas.
          <div style={styles.section}>
            {searchWords.length > 0 && <p style={styles.empty}>{t("store.list.searchHint")}</p>}
            {filtered.length > 0 && (
              <div style={styles.grid}>
                {filtered.map((p) => (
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
        ) : (
          <>
          <div style={styles.section}>
            <div style={styles.sectionHeader}>
              <span style={styles.officialCheck} title={t("store.officialBadge")}>✓</span>
              <h2 style={styles.sectionTitle}>{t("store.officialBrandsSection")}</h2>
            </div>
            {officialProducts.length === 0 ? (
              <p style={styles.empty}>{t("store.emptySection")}</p>
            ) : (
              <div style={styles.grid}>
                {officialProducts.map((p) => (
                  <ProductCard key={p.id} product={p} sellerPhotoURL={sellerPhotos[p.sellerId]} onOpen={openProduct} onViewImages={openViewer} />
                ))}
              </div>
            )}
          </div>

          <div style={styles.section}>
            <div style={styles.sectionHeader}>
              <h2 style={styles.sectionTitle}>{t("store.communitySection")}</h2>
            </div>
            {communityProducts.length === 0 ? (
              <p style={styles.empty}>{t("store.emptySection")}</p>
            ) : (
              <div style={styles.grid}>
                {communityProducts.map((p) => (
                  <ProductCard key={p.id} product={p} sellerPhotoURL={sellerPhotos[p.sellerId]} onOpen={openProduct} onViewImages={openViewer} />
                ))}
              </div>
            )}
          </div>
          </>
        )}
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
