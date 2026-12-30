import React, { useEffect, useRef } from "react";
import { useLanguage } from "./LanguageContext";

/*
  ProductListFooter — punto 151, Tienda parte 1G
  ----------------------------------------------
  El final de una lista por páginas (useProductPages): al acercarse al
  final (IntersectionObserver, 600 px antes) pide la página siguiente
  sola; además hay un botón "Ver más" por si el teléfono no avisa. Dice
  claramente si está cargando, si ya no hay más o si falló la conexión
  (con "Reintentar").
*/

const styles = {
  wrap: { display: "flex", flexDirection: "column", alignItems: "center", gap: "10px", padding: "20px 0 90px" },
  text: (isError) => ({
    fontSize: "13px",
    color: isError ? "var(--accent2)" : "var(--text-muted)",
    fontWeight: isError ? 600 : 400,
    margin: 0,
    textAlign: "center",
  }),
  btn: {
    padding: "9px 20px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "var(--surface)",
    color: "var(--text)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  },
};

export default function ProductListFooter({ status, count, onLoadMore, onRetry, emptyText }) {
  const { t } = useLanguage();
  const sentinelRef = useRef(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || status !== "ready" || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onLoadMore();
      },
      { rootMargin: "600px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [status, onLoadMore]);

  return (
    <div style={styles.wrap} ref={sentinelRef}>
      {status === "loading" && (
        <p style={styles.text(false)} role="status">
          {count === 0 ? t("store.list.loadingFirst") : t("store.list.loadingMore")}
        </p>
      )}
      {status === "ready" && (
        <button type="button" style={styles.btn} onClick={onLoadMore}>
          {t("store.list.showMore")}
        </button>
      )}
      {status === "end" && (
        <p style={styles.text(false)} role="status">
          {count === 0 ? emptyText || t("store.list.empty") : t("store.list.end", { count })}
        </p>
      )}
      {status === "error" && (
        <>
          <p style={styles.text(true)} role="alert">
            {t("store.list.error")}
          </p>
          <button type="button" style={styles.btn} onClick={onRetry}>
            {t("common.retry")}
          </button>
        </>
      )}
    </div>
  );
}
