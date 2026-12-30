import React, { useCallback, useEffect, useRef, useState } from "react";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { deleteObject, ref } from "firebase/storage";
import { db } from "./firebase";
import { storage } from "./firebaseStorage";
import { useLanguage } from "./LanguageContext";
import { CATEGORIES, TIERS } from "./storeData";
import MultiImageUploader from "./MultiImageUploader";
import { findContactInfo } from "./shopContact";
import {
  PRODUCT_PHOTOS_MAX,
  PRODUCT_TITLE_MAX,
  buildProductFields,
  isShopProduct,
  productToForm,
  saveShopProduct,
  shopImagesPath,
  validateShopProduct,
} from "./shopProducts";

/*
  ShopProductForm — punto 151, Tienda partes 1B y 1C
  --------------------------------------------------
  Crear o editar un producto DE TIENDA (shopProducts.js). Reemplaza a
  CreateProductScreen.jsx solo con el interruptor encendido
  (SHOPS_ENABLED); ese archivo queda igual para los productos de antes.
  Se publica con el nombre de la tienda, nunca con el de la persona.

  Igual que la pantalla de la tienda (1A): después de guardar no se sale
  sola; abajo dice "✓ Todo guardado" con el botón "Listo" (vuelve a Mi
  tienda), "Guardando…" o "Tienes cambios sin guardar". Las fotos que se
  suben y al final no se guardan se borran al salir.

  "¿Ofreces envío gratis?" no tiene respuesta marcada: hay que elegir Sí o
  No. Peso (libras y onzas) y medidas (pulgadas) del paquete ya empacado,
  para la guía de USPS (Shippo, más adelante).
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
  headerRow: { display: "flex", alignItems: "center", gap: "10px", marginBottom: "18px" },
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
  title: { fontFamily: "var(--font-display)", fontSize: "20px", fontWeight: 700, margin: 0 },
  privacy: {
    margin: "0 0 18px",
    padding: "10px 12px",
    borderRadius: "12px",
    background: "var(--accent-soft)",
    border: "1px solid var(--accent-soft-border)",
    fontSize: "13px",
    lineHeight: 1.45,
  },
  label: { display: "block", fontSize: "13px", color: "var(--text-muted)", margin: "0 0 6px", fontWeight: 600 },
  required: { color: "var(--accent2)", marginLeft: "3px" },
  counter: { float: "right", fontWeight: 400 },
  input: {
    width: "100%",
    boxSizing: "border-box",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    borderRadius: "12px",
    padding: "11px 14px",
    fontSize: "15px",
    color: "var(--text)",
    outline: "none",
    fontFamily: "inherit",
  },
  textarea: { resize: "none", minHeight: "90px" },
  field: { marginBottom: "18px" },
  hint: { fontSize: "12px", color: "var(--text-muted)", margin: "6px 0 0", lineHeight: 1.4 },
  warn: {
    fontSize: "12px",
    color: "var(--accent2)",
    margin: "6px 0 0",
    lineHeight: 1.4,
    fontWeight: 600,
  },
  row: { display: "flex", gap: "10px" },
  col: { flex: 1, minWidth: 0 },
  unit: { fontSize: "11px", color: "var(--text-muted)", margin: "4px 0 0", textAlign: "center" },
  toggleRow: { display: "flex", gap: "8px" },
  toggleBtn: (active) => ({
    flex: 1,
    padding: "10px",
    borderRadius: "12px",
    border: `1px solid ${active ? "var(--accent2)" : "var(--border)"}`,
    background: active ? "var(--accent2-soft)" : "var(--surface-alt)",
    color: active ? "var(--accent2)" : "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 700,
    cursor: "pointer",
  }),
  box: {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "14px",
    padding: "14px",
    marginBottom: "18px",
  },
  boxTitle: { fontSize: "14px", fontWeight: 700, margin: "0 0 4px" },
  switchRow: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" },
  switchText: { fontSize: "13px", margin: 0 },
  switch: (on) => ({
    width: "44px",
    height: "24px",
    borderRadius: "999px",
    background: on ? "var(--accent2)" : "var(--surface-alt)",
    border: `1px solid ${on ? "var(--accent2)" : "var(--border)"}`,
    position: "relative",
    cursor: "pointer",
    flexShrink: 0,
    padding: 0,
  }),
  switchDot: (on) => ({
    width: "18px",
    height: "18px",
    borderRadius: "50%",
    background: "#fff",
    position: "absolute",
    top: "2px",
    left: on ? "23px" : "2px",
    transition: "left 0.15s",
  }),
  tierRow: { display: "flex", flexDirection: "column", gap: "10px" },
  tierOption: (active) => ({
    padding: "14px",
    borderRadius: "14px",
    border: `1px solid ${active ? "var(--accent2)" : "var(--border)"}`,
    background: active ? "var(--accent2-soft)" : "var(--surface-alt)",
    cursor: "pointer",
    textAlign: "left",
    color: "var(--text)",
  }),
  tierLabel: (active) => ({ fontSize: "14px", fontWeight: 700, margin: 0, color: active ? "var(--accent2)" : "var(--text)" }),
  tierDescription: { fontSize: "12px", color: "var(--text-muted)", margin: "4px 0 0" },
  notice: (isError) => ({
    margin: "0 0 12px",
    padding: "10px 12px",
    borderRadius: "10px",
    background: isError ? "var(--accent2-soft)" : "var(--accent-soft)",
    border: `1px solid ${isError ? "var(--accent2-soft-border)" : "var(--accent-soft-border)"}`,
    fontSize: "13px",
    lineHeight: 1.4,
  }),
  statusChip: (published) => ({
    display: "inline-block",
    fontSize: "12px",
    fontWeight: 700,
    padding: "3px 10px",
    borderRadius: "999px",
    marginLeft: "auto",
    background: published ? "var(--accent-soft)" : "var(--surface-alt)",
    border: `1px solid ${published ? "var(--accent-soft-border)" : "var(--border)"}`,
    color: published ? "var(--accent)" : "var(--text-muted)",
  }),
  actions: { display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "12px" },
  // Igual que ShopSetupScreen.jsx: apagado se ve gris, con borde punteado.
  mainBtn: (disabled) =>
    disabled
      ? {
          flex: 1,
          padding: "13px",
          borderRadius: "12px",
          border: "1px dashed var(--border)",
          background: "var(--surface-alt)",
          boxShadow: "none",
          color: "var(--text-muted)",
          fontSize: "14px",
          fontWeight: 600,
          cursor: "not-allowed",
        }
      : {
          flex: 1,
          padding: "13px",
          borderRadius: "12px",
          border: "1px solid transparent",
          background: "var(--gradient-primary)",
          boxShadow: "var(--button-shine)",
          color: "var(--on-primary)",
          fontSize: "14px",
          fontWeight: 700,
          cursor: "pointer",
        },
  secondaryBtn: (disabled) => ({
    flex: 1,
    padding: "13px",
    borderRadius: "12px",
    border: `1px ${disabled ? "dashed" : "solid"} var(--border)`,
    background: disabled ? "var(--surface-alt)" : "transparent",
    color: disabled ? "var(--text-muted)" : "var(--text)",
    fontSize: "14px",
    fontWeight: 600,
    cursor: disabled ? "not-allowed" : "pointer",
  }),
  status: { display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "10px", flexWrap: "wrap" },
  statusText: (done) => ({ fontSize: "13px", fontWeight: 600, color: done ? "var(--accent)" : "var(--text-muted)" }),
  doneBtn: {
    padding: "10px 22px",
    borderRadius: "12px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontWeight: 700,
    fontSize: "14px",
    cursor: "pointer",
  },
};

const EMPTY_FORM = {
  title: "",
  description: "",
  category: "",
  condition: "new",
  manufacturer: "",
  isPersonalDesign: false,
  quantity: "1",
  price: "",
  freeShipping: null, // sin responder: hay que elegir Sí o No
  weightLb: "",
  weightOz: "",
  lengthIn: "",
  widthIn: "",
  heightIn: "",
  tier: "standard",
  catalogId: "",
  imageUrls: [],
};

function Label({ htmlFor, children, required, right }) {
  return (
    <label style={styles.label} htmlFor={htmlFor}>
      {children}
      {required && <span style={styles.required}>*</span>}
      {right != null && <span style={styles.counter}>{right}</span>}
    </label>
  );
}

export default function ShopProductForm({ productId, shop, currentUid, onDone, onCancel }) {
  const { t } = useLanguage();
  const [loading, setLoading] = useState(!!productId);
  const [missing, setMissing] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  // Lo último guardado (JSON del formulario); null = todavía no se guardó.
  const [savedSnapshot, setSavedSnapshot] = useState(null);
  const [status, setStatus] = useState(null); // "draft" | "published" | null (nuevo)
  const [catalogs, setCatalogs] = useState([]);
  const [saving, setSaving] = useState(false);
  const [photosBusy, setPhotosBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { text, isError }
  const uploaderRef = useRef(null);
  const previousCatalogRef = useRef(null);
  const savedImagesRef = useRef([]);
  // Id del producto: el real al editar, o uno nuevo (sin escribir nada)
  // para que las fotos ya vayan a su carpeta antes de guardar.
  const [effectiveProductId] = useState(() => productId || doc(collection(db, "products")).id);
  const isNew = status === null;
  const basePath = shop ? shopImagesPath(shop.id, effectiveProductId) : null;

  useEffect(() => {
    if (!currentUid) return;
    getDocs(query(collection(db, "catalogs"), where("sellerId", "==", currentUid)))
      .then((snap) => setCatalogs(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch(() => setCatalogs([]));
  }, [currentUid]);

  useEffect(() => {
    if (!productId) return;
    (async () => {
      try {
        const snap = await getDoc(doc(db, "products", productId));
        const p = snap.exists() ? snap.data() : null;
        if (!p || !isShopProduct(p) || p.shopId !== shop?.id) {
          setMissing(true);
        } else {
          const loaded = productToForm(p);
          setForm(loaded);
          setSavedSnapshot(JSON.stringify(loaded));
          setStatus(p.status === "published" ? "published" : "draft");
          previousCatalogRef.current = p.catalogId || null;
          savedImagesRef.current = loaded.imageUrls;
        }
      } catch (err) {
        console.error("tienda: no se pudo leer el producto", err.code || err.message);
        setMissing(true);
      }
      setLoading(false);
    })();
    // shop?.id: solo la tienda de esta persona.
  }, [productId, shop?.id]);

  const dirty = savedSnapshot === null || JSON.stringify(form) !== savedSnapshot;
  const allSaved = !isNew && !dirty && !saving && !photosBusy;

  const setField = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setNotice(null);
  };
  const onText = (key) => (e) => setField(key)(e.target.value);
  const setImages = useCallback((urls) => {
    setForm((f) => ({ ...f, imageUrls: urls }));
    setNotice(null);
  }, []);

  const handleSave = async (nextStatus) => {
    if (saving || !shop) return;
    if (photosBusy) {
      setNotice({ text: t("store.product.waitPhotos"), isError: true });
      return;
    }
    const fields = buildProductFields(form);
    const problem = validateShopProduct(fields);
    if (problem) {
      setNotice({ text: t(problem.key, problem.vars), isError: true });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await saveShopProduct({
        shop,
        productId: effectiveProductId,
        isNew,
        fields,
        status: nextStatus,
        previousCatalogId: previousCatalogRef.current,
      });
      previousCatalogRef.current = fields.catalogId || null;
      savedImagesRef.current = fields.imageUrls;
      // Las fotos quitadas con la ✕ se borran ahora que quedó guardado.
      uploaderRef.current?.deleteRemoved(fields.imageUrls);
      const wasPublished = status === "published";
      setStatus(nextStatus);
      setSavedSnapshot(JSON.stringify(form));
      if (nextStatus === "published" && !wasPublished) setNotice({ text: t("store.product.publishedNotice", { shop: shop.name }), isError: false });
      else if (nextStatus === "draft" && (isNew || wasPublished)) setNotice({ text: t("store.product.draftNotice"), isError: false });
    } catch (err) {
      console.error("tienda: no se pudo guardar el producto", err.code || err.message);
      setNotice({ text: t("store.product.errorSave"), isError: true });
    } finally {
      setSaving(false);
    }
  };

  // Al salir: las fotos que se subieron y no quedaron guardadas se borran
  // (solo de la carpeta de este producto).
  const leave = (then) => {
    const keep = new Set(savedImagesRef.current);
    form.imageUrls
      .filter((url) => !keep.has(url))
      .forEach((url) => {
        try {
          const fileRef = ref(storage, url);
          if (basePath && fileRef.fullPath.startsWith(`${basePath}/`)) deleteObject(fileRef).catch(() => {});
        } catch (ignored) {
          /* dirección que no es de Storage */
        }
      });
    then();
  };

  if (loading || missing || !shop) {
    return (
      <div style={styles.wrapper}>
        <div style={styles.column}>
          <div style={styles.headerRow}>
            <button style={styles.backBtn} onClick={onCancel}>{t("store.create.backLink")}</button>
          </div>
          <p>{loading ? t("common.loading") : t("store.detail.notFound")}</p>
        </div>
      </div>
    );
  }

  const contactTitle = findContactInfo(form.title);
  const contactDescription = findContactInfo(form.description);
  const contactManufacturer = findContactInfo(form.manufacturer);
  const busy = saving || photosBusy;

  return (
    <div style={styles.wrapper}>
      <div style={styles.column}>
        <div style={styles.headerRow}>
          <button style={styles.backBtn} onClick={() => leave(onCancel)}>{t("store.create.backLink")}</button>
          <h1 style={styles.title}>{isNew ? t("store.create.titleNew") : t("store.create.titleEdit")}</h1>
          {!isNew && (
            <span style={styles.statusChip(status === "published")}>
              {status === "published" ? t("store.product.statusPublished") : t("store.product.statusDraft")}
            </span>
          )}
        </div>

        <p style={styles.privacy}>{t("store.product.privacyNote", { shop: shop.name })}</p>

        <div style={styles.field}>
          <Label htmlFor="sp-title" required right={`${form.title.trim().length}/${PRODUCT_TITLE_MAX}`}>
            {t("store.create.titleLabel")}
          </Label>
          <input
            id="sp-title"
            style={styles.input}
            type="text"
            maxLength={PRODUCT_TITLE_MAX + 10}
            placeholder={t("store.create.titlePlaceholder")}
            value={form.title}
            onChange={onText("title")}
          />
          {contactTitle && <p style={styles.warn}>{t("store.product.contactWarn")}</p>}
        </div>

        <div style={styles.field}>
          <Label htmlFor="sp-description">{t("store.create.descriptionLabel")}</Label>
          <textarea
            id="sp-description"
            style={{ ...styles.input, ...styles.textarea }}
            maxLength={2100}
            placeholder={t("store.create.descriptionPlaceholder")}
            value={form.description}
            onChange={onText("description")}
          />
          {contactDescription ? (
            <p style={styles.warn}>{t("store.product.contactWarn")}</p>
          ) : (
            <p style={styles.hint}>{t("store.product.contactHint")}</p>
          )}
        </div>

        <div style={styles.field}>
          <Label htmlFor="sp-category" required>{t("store.create.categoryLabel")}</Label>
          <select id="sp-category" style={styles.input} value={form.category} onChange={onText("category")}>
            <option value="">{t("store.create.categoryPlaceholder")}</option>
            {CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.emoji} {t(c.labelKey)}
              </option>
            ))}
          </select>
        </div>

        <div style={{ ...styles.row, ...styles.field }}>
          <div style={styles.col}>
            <Label htmlFor="sp-price" required>{t("store.product.priceLabel")}</Label>
            <input
              id="sp-price"
              style={styles.input}
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              value={form.price}
              onChange={onText("price")}
            />
          </div>
          <div style={styles.col}>
            <Label htmlFor="sp-quantity" required>{t("store.create.quantityLabel")}</Label>
            <input
              id="sp-quantity"
              style={styles.input}
              type="text"
              inputMode="numeric"
              value={form.quantity}
              onChange={onText("quantity")}
            />
          </div>
        </div>

        <div style={styles.field}>
          <Label>{t("store.create.conditionLabel")}</Label>
          <div style={styles.toggleRow}>
            <button type="button" style={styles.toggleBtn(form.condition === "new")} onClick={() => setField("condition")("new")}>
              {t("store.create.conditionNewOption")}
            </button>
            <button type="button" style={styles.toggleBtn(form.condition === "used")} onClick={() => setField("condition")("used")}>
              {t("store.create.conditionUsedOption")}
            </button>
          </div>
        </div>

        <div style={styles.box}>
          <Label required>{t("store.product.freeShippingQuestion")}</Label>
          <div style={styles.toggleRow} role="radiogroup" aria-label={t("store.product.freeShippingQuestion")}>
            <button
              type="button"
              role="radio"
              aria-checked={form.freeShipping === true}
              style={styles.toggleBtn(form.freeShipping === true)}
              onClick={() => setField("freeShipping")(true)}
            >
              {t("store.product.freeShippingYes")}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={form.freeShipping === false}
              style={styles.toggleBtn(form.freeShipping === false)}
              onClick={() => setField("freeShipping")(false)}
            >
              {t("store.product.freeShippingNo")}
            </button>
          </div>
          <p style={styles.hint}>
            {form.freeShipping === true
              ? t("store.product.freeShippingYesHint")
              : form.freeShipping === false
              ? t("store.product.freeShippingNoHint")
              : t("store.product.freeShippingRequired")}
          </p>
        </div>

        <div style={styles.box}>
          <p style={styles.boxTitle}>
            {t("store.product.packageTitle")}
            <span style={styles.required}>*</span>
          </p>
          <p style={{ ...styles.hint, margin: "0 0 12px" }}>{t("store.product.packageHint")}</p>
          <Label>{t("store.product.weightLabel")}</Label>
          <div style={{ ...styles.row, marginBottom: "12px" }}>
            <div style={styles.col}>
              <input style={styles.input} type="text" inputMode="decimal" aria-label="lb" value={form.weightLb} onChange={onText("weightLb")} />
              <p style={styles.unit}>lb</p>
            </div>
            <div style={styles.col}>
              <input style={styles.input} type="text" inputMode="decimal" aria-label="oz" value={form.weightOz} onChange={onText("weightOz")} />
              <p style={styles.unit}>oz</p>
            </div>
          </div>
          <Label>{t("store.product.sizeLabel")}</Label>
          <div style={styles.row}>
            {[
              ["lengthIn", "store.product.length"],
              ["widthIn", "store.product.width"],
              ["heightIn", "store.product.height"],
            ].map(([key, labelKey]) => (
              <div style={styles.col} key={key}>
                <input style={styles.input} type="text" inputMode="decimal" aria-label={t(labelKey)} value={form[key]} onChange={onText(key)} />
                <p style={styles.unit}>{t(labelKey)} (in)</p>
              </div>
            ))}
          </div>
        </div>

        <div style={styles.field}>
          <Label htmlFor="sp-manufacturer">{t("store.create.manufacturerLabel")}</Label>
          <input
            id="sp-manufacturer"
            style={styles.input}
            type="text"
            maxLength={110}
            placeholder={t("store.create.manufacturerPlaceholder")}
            value={form.manufacturer}
            onChange={onText("manufacturer")}
          />
          {contactManufacturer && <p style={styles.warn}>{t("store.product.contactWarn")}</p>}
        </div>

        <div style={{ ...styles.field, ...styles.switchRow }}>
          <div>
            <p style={styles.switchText}>{t("store.create.personalDesignLabel")}</p>
            <p style={styles.hint}>{t("store.create.personalDesignHint")}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={form.isPersonalDesign}
            aria-label={t("store.create.personalDesignLabel")}
            style={styles.switch(form.isPersonalDesign)}
            onClick={() => setField("isPersonalDesign")(!form.isPersonalDesign)}
          >
            <span style={styles.switchDot(form.isPersonalDesign)} />
          </button>
        </div>

        {catalogs.length > 0 && (
          <div style={styles.field}>
            <Label htmlFor="sp-catalog">{t("store.create.catalogLabel")}</Label>
            <select id="sp-catalog" style={styles.input} value={form.catalogId} onChange={onText("catalogId")}>
              <option value="">{t("store.create.catalogNone")}</option>
              {catalogs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div style={styles.field}>
          <Label>{t("store.create.tierLabel")}</Label>
          <div style={styles.tierRow}>
            {TIERS.map((tierOption) => {
              const active = form.tier === tierOption.value;
              return (
                <button type="button" key={tierOption.value} style={styles.tierOption(active)} onClick={() => setField("tier")(tierOption.value)}>
                  <p style={styles.tierLabel(active)}>{t(tierOption.labelKey)}</p>
                  <p style={styles.tierDescription}>{t(tierOption.descriptionKey)}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div style={styles.field}>
          <Label>{t("store.create.imageLabel")}</Label>
          <MultiImageUploader
            ref={uploaderRef}
            basePath={basePath}
            images={form.imageUrls}
            onChange={setImages}
            maxImages={PRODUCT_PHOTOS_MAX}
            maxSize={1024}
            randomNames
            onBusyChange={setPhotosBusy}
          />
          <p style={styles.hint}>{t("store.product.photosHint")}</p>
        </div>

        {notice && (
          <p style={styles.notice(notice.isError)} role={notice.isError ? "alert" : "status"}>
            {notice.text}
          </p>
        )}

        <div style={styles.actions}>
          {isNew ? (
            <>
              <button type="button" style={styles.secondaryBtn(busy)} disabled={busy} onClick={() => handleSave("draft")}>
                {saving ? t("store.create.saving") : t("store.create.saveDraftButton")}
              </button>
              <button type="button" style={styles.mainBtn(busy)} disabled={busy} onClick={() => handleSave("published")}>
                {saving ? t("store.create.saving") : t("store.create.publishButton")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                style={styles.secondaryBtn(busy)}
                disabled={busy}
                onClick={() => handleSave(status === "published" ? "draft" : "published")}
              >
                {status === "published" ? t("store.product.toDraftButton") : t("store.product.publishNowButton")}
              </button>
              <button
                type="button"
                style={styles.mainBtn(busy || !dirty)}
                disabled={busy || !dirty}
                aria-disabled={busy || !dirty}
                onClick={() => handleSave(status)}
              >
                {saving ? t("store.create.saving") : t("store.create.saveChangesButton")}
              </button>
            </>
          )}
        </div>

        <div style={styles.status} role="status">
          {allSaved ? (
            <>
              <span style={styles.statusText(true)}>✓ {t("store.shop.allSaved")}</span>
              <button type="button" style={styles.doneBtn} onClick={() => leave(onDone)}>
                {t("store.shop.done")}
              </button>
            </>
          ) : (
            <span style={styles.statusText(false)}>
              {busy ? t("store.shop.saving") : isNew ? t("store.product.notSavedYet") : t("store.shop.unsaved")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
