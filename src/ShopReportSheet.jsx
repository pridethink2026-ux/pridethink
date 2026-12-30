import React, { useState } from "react";
import { useLanguage } from "./LanguageContext";
import {
  AlreadyReportedError,
  PRODUCT_REPORT_REASONS,
  REPORT_DETAILS_MAX,
  ReportLimitError,
  SHOP_REPORT_REASONS,
  hideShop,
  reportShopTarget,
  useHiddenShops,
  wasReported,
} from "./shopSocial";

/*
  ShopReportSheet — punto 151, Tienda 1F-2
  ----------------------------------------
  Reportar una tienda o un producto de tienda, con sus motivos
  (shopSocial.js). Aparte de ReportButton.jsx, que sigue igual para las
  publicaciones, los usuarios y los Momentos. El dueño nunca sabe quién lo
  reportó. Después de reportar ofrece "Ocultar esta tienda" (si no está
  oculta ya).
  target: { type: "shop" | "product", id, shopId, shopName, productTitle? }
*/

const styles = {
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.55)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "20px",
    zIndex: 50,
    boxSizing: "border-box",
  },
  panel: {
    width: "100%",
    maxWidth: "400px",
    maxHeight: "85vh",
    overflowY: "auto",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "22px",
    boxShadow: "0 20px 50px rgba(var(--shadow-rgb), 0.45)",
    padding: "22px 20px",
    boxSizing: "border-box",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
  },
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" },
  title: { fontFamily: "var(--font-display)", fontSize: "17px", fontWeight: 700, margin: 0 },
  closeBtn: {
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    borderRadius: "999px",
    width: "30px",
    height: "30px",
    color: "var(--text-muted)",
    fontSize: "14px",
    cursor: "pointer",
    flexShrink: 0,
  },
  subject: { fontSize: "13px", color: "var(--text-muted)", margin: "0 0 14px" },
  label: { display: "block", fontSize: "13px", color: "var(--text-muted)", margin: "0 0 6px", fontWeight: 500 },
  reasons: { display: "flex", flexDirection: "column", gap: "6px", marginBottom: "16px" },
  reason: (selected) => ({
    textAlign: "left",
    padding: "10px 12px",
    borderRadius: "12px",
    border: selected ? "1px solid var(--accent)" : "1px solid var(--border)",
    background: selected ? "var(--accent-softer)" : "var(--surface-alt)",
    color: "var(--text)",
    fontSize: "14px",
    cursor: "pointer",
    fontFamily: "inherit",
  }),
  textarea: {
    width: "100%",
    boxSizing: "border-box",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    borderRadius: "12px",
    padding: "11px 14px",
    fontSize: "14px",
    color: "var(--text)",
    marginBottom: "16px",
    outline: "none",
    resize: "none",
    minHeight: "70px",
    fontFamily: "inherit",
  },
  button: (disabled) => ({
    width: "100%",
    padding: "12px",
    borderRadius: "12px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontSize: "14px",
    fontWeight: 600,
    cursor: disabled ? "default" : "pointer",
    opacity: disabled ? 0.5 : 1,
  }),
  buttonGhost: {
    width: "100%",
    padding: "10px",
    borderRadius: "12px",
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 500,
    cursor: "pointer",
    marginTop: "8px",
  },
  error: {
    background: "var(--accent2-softer)",
    border: "1px solid var(--accent2-soft-border)",
    color: "var(--accent2)",
    fontSize: "13px",
    borderRadius: "8px",
    padding: "10px 12px",
    marginBottom: "14px",
  },
  success: {
    background: "var(--accent-softer)",
    border: "1px solid var(--accent-soft-border)",
    color: "var(--accent)",
    fontSize: "14px",
    lineHeight: 1.5,
    borderRadius: "10px",
    padding: "16px",
    textAlign: "center",
    marginBottom: "10px",
  },
};

export default function ShopReportSheet({ target, currentUid, onClose }) {
  const { t } = useLanguage();
  const reasons = target.type === "shop" ? SHOP_REPORT_REASONS : PRODUCT_REPORT_REASONS;
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  // idle | sending | sent | already | limit | error
  const [status, setStatus] = useState(() => (wasReported(currentUid, target) ? "already" : "idle"));
  // idle | hiding | hidden | error
  const [hideStatus, setHideStatus] = useState("idle");
  const hidden = useHiddenShops(currentUid);
  const alreadyHidden = hidden.ids.has(target.shopId);

  const send = async () => {
    if (!reason || status === "sending") return;
    setStatus("sending");
    try {
      await reportShopTarget(currentUid, target, reason, details);
      setStatus("sent");
    } catch (err) {
      if (err instanceof AlreadyReportedError) setStatus("already");
      else if (err instanceof ReportLimitError) setStatus("limit");
      else {
        console.error("tienda: no se pudo enviar el reporte", err.code || err.message);
        setStatus("error");
      }
    }
  };

  const hide = async () => {
    setHideStatus("hiding");
    try {
      await hideShop(currentUid, target.shopId);
      setHideStatus("hidden");
    } catch (err) {
      console.error("tienda: no se pudo ocultar", err.code || err.message);
      setHideStatus("error");
    }
  };

  const done = status === "sent" || status === "already";

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.panel} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div style={styles.header}>
          <h2 style={styles.title}>{t(target.type === "shop" ? "shopReport.titleShop" : "shopReport.titleProduct")}</h2>
          <button type="button" style={styles.closeBtn} onClick={onClose} title={t("report.close")}>
            ✕
          </button>
        </div>
        <p style={styles.subject}>
          {target.type === "shop" ? target.shopName : `${target.productTitle} · ${target.shopName}`}
        </p>

        {done ? (
          <>
            <div style={styles.success} role="status">
              {t(status === "sent" ? "shopReport.sent" : "shopReport.already")}
            </div>
            {hidden.loading ? null : hideStatus === "hidden" || alreadyHidden ? (
              <div style={styles.success} role="status">
                {t("shopSocial.hiddenDone")}
              </div>
            ) : (
              <>
                {hideStatus === "error" && <div style={styles.error}>{t("shopSocial.hideError")}</div>}
                <p style={styles.subject}>{t("shopReport.offerHide")}</p>
                <button type="button" className="pt-relief" style={styles.button(hideStatus === "hiding")} disabled={hideStatus === "hiding"} onClick={hide}>
                  {t("shopSocial.hide")}
                </button>
              </>
            )}
            <button type="button" style={styles.buttonGhost} onClick={onClose}>
              {t("shopReport.done")}
            </button>
          </>
        ) : status === "limit" ? (
          <>
            <div style={styles.error} role="alert">
              {t("shopReport.limit")}
            </div>
            <button type="button" style={styles.buttonGhost} onClick={onClose}>
              {t("report.close")}
            </button>
          </>
        ) : (
          <>
            {status === "error" && (
              <div style={styles.error} role="alert">
                {t("report.error")}
              </div>
            )}
            <span style={styles.label}>{t("report.reasonLabel")}</span>
            <div style={styles.reasons} role="radiogroup">
              {reasons.map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={reason === r}
                  style={styles.reason(reason === r)}
                  onClick={() => setReason(r)}
                >
                  {t(`shopReport.reason.${r}`)}
                </button>
              ))}
            </div>
            {reason === "other" && (
              <>
                <label style={styles.label} htmlFor="shopReportDetails">
                  {t("report.detailsLabel")}
                </label>
                <textarea
                  id="shopReportDetails"
                  style={styles.textarea}
                  placeholder={t("report.detailsPlaceholder")}
                  maxLength={REPORT_DETAILS_MAX}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                />
              </>
            )}
            <p style={styles.subject}>{t("shopReport.private")}</p>
            <button
              type="button"
              className="pt-relief"
              style={styles.button(!reason || status === "sending")}
              disabled={!reason || status === "sending"}
              onClick={send}
            >
              {status === "sending" ? t("report.submitting") : t("report.submit")}
            </button>
            <button type="button" style={styles.buttonGhost} onClick={onClose}>
              {t("report.cancel")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
