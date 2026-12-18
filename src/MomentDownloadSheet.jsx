import React, { useEffect, useRef, useState } from "react";
import { useLanguage } from "./LanguageContext";
import { exportMomentVideo } from "./momentVideoExport";

/*
  MomentDownloadSheet — punto 131
  -------------------------------
  Hoja del visor (MomentViewer.jsx) para descargar como video un momento
  propio con música. Al abrirse empieza a armar el video
  (momentVideoExport.js) y muestra el avance; al terminar:
  - "Guardar / Compartir": abre el menú Compartir del sistema con el MP4
    (en iPhone: "Guardar video" lo manda a Fotos). Safari solo lo abre
    dentro de un toque, por eso es un segundo toque y no automático.
  - "Descargar archivo": lo baja como archivo (Android: Descargas, que se
    ve en la Galería; computadora: la carpeta de descargas). Si el
    navegador no puede compartir archivos, es la única opción.
  Al cerrarla (o si el visor se cierra, por ejemplo al salir de la app) se
  cancela el armado y se suelta el archivo.

  Props: imageURL, audioUrl, startSec, credit (la línea del crédito ya
  traducida), onClose.
*/

const FILE_NAME = "pridethink-momento.mp4";

const styles = {
  sheet: {
    position: "absolute",
    zIndex: 5,
    left: "12px",
    right: "12px",
    bottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
    boxSizing: "border-box",
    padding: "14px",
    borderRadius: "16px",
    background: "rgba(20,20,20,0.92)",
    border: "1px solid rgba(255,255,255,0.2)",
    color: "#fff",
    fontSize: "14px",
    textAlign: "center",
  },
  text: { margin: "0 0 12px" },
  error: { margin: "0 0 12px", color: "var(--veil-error-text)", fontSize: "13px" },
  track: { height: "6px", borderRadius: "3px", background: "rgba(255,255,255,0.2)", margin: "0 0 12px", overflow: "hidden" },
  fill: (p) => ({ width: `${Math.round(p * 100)}%`, height: "100%", background: "var(--accent)", transition: "width 0.2s" }),
  row: { display: "flex", gap: "10px", flexWrap: "wrap" },
  primary: (hover) => ({
    flex: 1,
    padding: "10px",
    borderRadius: "12px",
    border: "none",
    background: hover ? "var(--accent2)" : "var(--accent)",
    color: "var(--bg)",
    fontSize: "14px",
    fontWeight: 700,
    cursor: "pointer",
  }),
  secondary: (hover) => ({
    flex: 1,
    padding: "10px",
    borderRadius: "12px",
    border: "1px solid rgba(255,255,255,0.3)",
    background: hover ? "rgba(255,255,255,0.15)" : "transparent",
    color: "#fff",
    fontSize: "14px",
    fontWeight: 600,
    cursor: "pointer",
    textDecoration: "none",
    textAlign: "center",
    boxSizing: "border-box",
  }),
};

function canShareFile(file) {
  try {
    return !!(navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

export default function MomentDownloadSheet({ imageURL, audioUrl, startSec, credit, onClose }) {
  const { t } = useLanguage();
  // { status: "working", progress } | { status: "ready", file, url } | { status: "error", code }
  const [state, setState] = useState({ status: "working", progress: 0 });
  const [attempt, setAttempt] = useState(0);
  const [shareError, setShareError] = useState(false);
  const [hover, setHover] = useState(null);
  const urlRef = useRef(null);

  useEffect(() => {
    setState({ status: "working", progress: 0 });
    setShareError(false);
    let active = true;
    const job = exportMomentVideo({
      imageURL,
      audioUrl,
      startSec,
      credit,
      onProgress: (progress) => {
        if (active) setState({ status: "working", progress });
      },
    });
    job.promise.then(
      ({ blob }) => {
        if (!active) return;
        const file = new File([blob], FILE_NAME, { type: "video/mp4" });
        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        setState({ status: "ready", file, url });
      },
      (err) => {
        if (active && err.code !== "canceled") setState({ status: "error", code: err.code });
      }
    );
    return () => {
      active = false;
      job.cancel();
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, [imageURL, audioUrl, startSec, credit, attempt]);

  const share = () => {
    if (state.status !== "ready") return;
    setShareError(false);
    navigator.share({ files: [state.file] }).catch((err) => {
      // Cerrar el menú sin elegir nada no es un error.
      if (!err || err.name !== "AbortError") setShareError(true);
    });
  };

  const canShare = state.status === "ready" && canShareFile(state.file);
  const errorText =
    state.status === "error"
      ? state.code === "unsupported"
        ? t("moments.downloadUnsupported")
        : state.code === "network"
          ? t("moments.downloadNetwork")
          : t("moments.downloadFailed")
      : null;

  return (
    <div style={styles.sheet} role="dialog" aria-label={t("moments.download")}>
      {state.status === "working" && (
        <>
          <p style={styles.text} role="status">
            {t("moments.downloadPreparing", { n: Math.round(state.progress * 100) })}
          </p>
          <div style={styles.track}>
            <div style={styles.fill(state.progress)} />
          </div>
        </>
      )}
      {state.status === "ready" && <p style={styles.text}>{t("moments.downloadReady")}</p>}
      {errorText && <p style={styles.error}>{errorText}</p>}
      {shareError && <p style={styles.error}>{t("moments.downloadShareError")}</p>}
      <div style={styles.row}>
        {canShare && (
          <button
            type="button"
            style={styles.primary(hover === "share")}
            onClick={share}
            onMouseEnter={() => setHover("share")}
            onMouseLeave={() => setHover(null)}
          >
            {t("moments.downloadShare")}
          </button>
        )}
        {state.status === "ready" && (
          <a
            href={state.url}
            download={FILE_NAME}
            style={canShare ? styles.secondary(hover === "file") : styles.primary(hover === "file")}
            onMouseEnter={() => setHover("file")}
            onMouseLeave={() => setHover(null)}
          >
            {t("moments.downloadFile")}
          </a>
        )}
        {state.status === "error" && state.code !== "unsupported" && (
          <button
            type="button"
            style={styles.primary(hover === "retry")}
            onClick={() => setAttempt((n) => n + 1)}
            onMouseEnter={() => setHover("retry")}
            onMouseLeave={() => setHover(null)}
          >
            {t("moments.downloadRetry")}
          </button>
        )}
        <button
          type="button"
          style={styles.secondary(hover === "close")}
          onClick={onClose}
          onMouseEnter={() => setHover("close")}
          onMouseLeave={() => setHover(null)}
        >
          {state.status === "working" ? t("moments.downloadCancel") : t("moments.downloadClose")}
        </button>
      </div>
    </div>
  );
}
