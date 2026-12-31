import { useEffect, useState } from "react";
import { collection, deleteDoc, doc, getDoc, onSnapshot, serverTimestamp, setDoc, writeBatch } from "firebase/firestore";
import { db } from "./firebase";
import { AlreadyReportedError, sendCountedReport } from "./reportLimits";

/*
  shopSocial.js — punto 151, Tienda 1E-1 (seguir tiendas) y 1F (ocultar
  tiendas y reportar tiendas o productos)
  --------------------------------------------------------------------
  Nada de esto guarda ni deja ver quién es el dueño de una tienda
  (firestore.rules, sección 1E-1 y 1F):
    shopFollows/{miUid}_{shopId}      → sigo esa tienda (solo lo leo yo; el
                                        dueño NO ve quién lo sigue).
    shopPrefs/{miUid}                 → mis ajustes de la Tienda ("Avisos
                                        de tiendas"), para la 1E-3.
    hiddenShops/{miUid}/items/{shopId} → tiendas que oculté (privado).
    reports/{miUid}_{shop|product}_{id} → un reporte por persona para
                                        cada tienda o producto; nadie lo
                                        lee desde la app.
    reportLimits/{miUid}              → hasta 5 reportes de tienda o
                                        producto por hora (mismo batch).
  La propia tienda no se puede seguir, ocultar ni reportar (las reglas lo
  rechazan; la app ni muestra los botones).

  SHOP_NOTICES_READY: los avisos de producto nuevo (1E-3, función
  notifyShopProductPublished en functions/shopNotify.js). En true, la app
  muestra "Seguir sin avisos" (en la tienda) y "Avisos de tiendas" (en
  Ajustes). Al seguir, "notify" queda en true.
  shopStats/{shopId} (1E-2, lo escribe solo el servidor y lo lee solo el
  dueño): { followers: "lt5" | número desde 5 }.
*/

export const SHOP_NOTICES_READY = true;
// El límite de reportes vive en reportLimits.js (lo usan también los
// reportes de posts, personas y Momentos).
export { REPORTS_PER_HOUR, ReportLimitError, AlreadyReportedError } from "./reportLimits";

export const SHOP_REPORT_REASONS = [
  "fraud",
  "prohibited_items",
  "off_app_contact",
  "impersonation",
  "sexual_or_offensive",
  "hate_or_harassment",
  "minor_risk",
  "other",
];

export const PRODUCT_REPORT_REASONS = [
  "prohibited_item",
  "counterfeit",
  "misleading",
  "inappropriate_photos",
  "off_app_contact",
  "dangerous_or_stolen",
  "minor_risk",
  "other",
];

export const REPORT_DETAILS_MAX = 500;

const followRef = (uid, shopId) => doc(db, "shopFollows", `${uid}_${shopId}`);
const hiddenRef = (uid, shopId) => doc(db, "hiddenShops", uid, "items", shopId);

// ¿Sigo esta tienda? undefined = cargando, null = no, { notify } = sí.
export function useShopFollow(uid, shopId) {
  const [follow, setFollow] = useState(undefined);
  useEffect(() => {
    setFollow(undefined);
    if (!uid || !shopId) return undefined;
    return onSnapshot(
      followRef(uid, shopId),
      (snap) => setFollow(snap.exists() ? snap.data() : null),
      () => setFollow(null)
    );
  }, [uid, shopId]);
  return follow;
}

export function followShop(uid, shopId) {
  return setDoc(followRef(uid, shopId), { followerUid: uid, shopId, notify: true, createdAt: serverTimestamp() });
}

export function unfollowShop(uid, shopId) {
  return deleteDoc(followRef(uid, shopId));
}

// "Seguir sin avisos" (1E-3).
export function setShopFollowNotify(uid, shopId, notify) {
  return setDoc(followRef(uid, shopId), { notify: !!notify }, { merge: true });
}

// Mis ajustes: { loading, shopNotices } (sin documento = avisos encendidos).
export function useShopPrefs(uid) {
  const [state, setState] = useState({ loading: true, shopNotices: true });
  useEffect(() => {
    if (!uid) {
      setState({ loading: false, shopNotices: true });
      return undefined;
    }
    return onSnapshot(
      doc(db, "shopPrefs", uid),
      (snap) => setState({ loading: false, shopNotices: !snap.exists() || snap.data().shopNotices !== false }),
      () => setState({ loading: false, shopNotices: true })
    );
  }, [uid]);
  return state;
}

// Seguidores de MI tienda (1E-2): undefined = cargando, "lt5" = menos de
// 5 (también si todavía no hay contador), o el número.
export function useShopFollowerCount(shopId) {
  const [value, setValue] = useState(undefined);
  useEffect(() => {
    setValue(undefined);
    if (!shopId) return undefined;
    return onSnapshot(
      doc(db, "shopStats", shopId),
      (snap) => setValue(snap.exists() && typeof snap.data().followers === "number" ? snap.data().followers : "lt5"),
      () => setValue(null)
    );
  }, [shopId]);
  return value;
}

export function setShopNoticesEnabled(uid, enabled) {
  return setDoc(doc(db, "shopPrefs", uid), { shopNotices: !!enabled, updatedAt: serverTimestamp() });
}

// Mis tiendas ocultas, en vivo: { loading, ids (Set), list [{ shopId, createdAt }] }.
export function useHiddenShops(uid) {
  const [state, setState] = useState({ loading: true, ids: new Set(), list: [] });
  useEffect(() => {
    if (!uid) {
      setState({ loading: false, ids: new Set(), list: [] });
      return undefined;
    }
    setState((s) => ({ ...s, loading: true }));
    return onSnapshot(
      collection(db, "hiddenShops", uid, "items"),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ shopId: d.id, createdAt: d.data().createdAt || null }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setState({ loading: false, ids: new Set(list.map((x) => x.shopId)), list });
      },
      (err) => {
        console.error("tienda: no se pudo leer las tiendas ocultas", err.code);
        setState({ loading: false, ids: new Set(), list: [] });
      }
    );
  }, [uid]);
  return state;
}

// Ocultar una tienda: también la dejo de seguir (en el mismo batch), así
// sus avisos (1E-3) dejan de llegar.
export async function hideShop(uid, shopId) {
  const following = (await getDoc(followRef(uid, shopId))).exists();
  const batch = writeBatch(db);
  batch.set(hiddenRef(uid, shopId), { createdAt: serverTimestamp() });
  if (following) batch.delete(followRef(uid, shopId));
  await batch.commit();
}

export function unhideShop(uid, shopId) {
  return deleteDoc(hiddenRef(uid, shopId));
}

// --- Reportes ---------------------------------------------------------


// Recuerdo en el teléfono lo que ya reporté (los reportes no se pueden
// leer), para decir "ya lo reportaste" sin volver a intentarlo.
const reportedKey = (uid) => `pt_shop_reported_${uid}`;
function readReported(uid) {
  try {
    return new Set(JSON.parse(localStorage.getItem(reportedKey(uid)) || "[]"));
  } catch {
    return new Set();
  }
}
function rememberReported(uid, id) {
  try {
    const set = readReported(uid);
    set.add(id);
    localStorage.setItem(reportedKey(uid), JSON.stringify([...set].slice(-500)));
  } catch {
    // sin localStorage: no pasa nada
  }
}
export function wasReported(uid, target) {
  return readReported(uid).has(`${target.type}_${target.id}`);
}

// target: { type: "shop" | "product", id, shopId, shopName, productTitle? }
// Manda el reporte y suma uno al contador de la hora en el MISMO batch.
export async function reportShopTarget(uid, target, reason, details = "") {
  const key = `${target.type}_${target.id}`;
  if (readReported(uid).has(key)) throw new AlreadyReportedError();

  const data = {
    reporterUid: uid,
    targetType: target.type,
    targetId: target.id,
    reason,
    details: reason === "other" ? String(details || "").trim().slice(0, REPORT_DETAILS_MAX) : "",
    createdAt: serverTimestamp(),
    status: "pending",
    shopId: target.shopId,
    shopName: target.shopName,
  };
  if (target.type === "product") data.productTitle = target.productTitle;

  try {
    await sendCountedReport(uid, `${uid}_${key}`, data, "shop");
  } catch (err) {
    // Lo más probable: ya lo había reportado (no se puede reescribir).
    if (err instanceof AlreadyReportedError) rememberReported(uid, key);
    throw err;
  }
  rememberReported(uid, key);
}
