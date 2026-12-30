import React, { useEffect, useState } from "react";
import HomeIcon from "./HomeNavIcon";
import { IdentityAvatar, IdentitySymbol } from "./IdentityParts";
import { useBackLayer } from "./backLayers";
import { useLanguage } from "./LanguageContext";
import { NO_SYMBOL, SYMBOLS, cleanSymbol, readIdentity, readSymbol } from "./identityStyles";

/*
  MySymbolScreen (punto 150, fase 4): "Mi símbolo", desde tu perfil
  (AuthProfile.jsx). Automático, todos los dibujos y "Sin símbolo". Arriba
  se ve cómo quedan las tres cosas (foto, like e ícono del Muro) antes de
  guardar; cerrar sin guardar no cambia nada.

  Va encima del perfil, que sigue montado: al volver queda donde estaba y
  no se piden otra vez tus publicaciones.
*/

const styles = {
  overlay: {
    position: "fixed",
    inset: 0,
    zIndex: 50,
    background: "var(--bg)",
    color: "var(--text)",
    fontFamily: "var(--font-body)",
    display: "flex",
    justifyContent: "center",
    paddingTop: "env(safe-area-inset-top)",
    paddingBottom: "env(safe-area-inset-bottom)",
    boxSizing: "border-box",
  },
  column: { width: "100%", maxWidth: "560px", minHeight: 0, display: "flex", flexDirection: "column" },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "10px 12px 10px 20px",
    flexShrink: 0,
  },
  title: { fontFamily: "var(--font-display)", fontSize: "20px", fontWeight: 700, margin: 0 },
  closeBtn: {
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    borderRadius: "999px",
    width: "44px",
    height: "44px",
    color: "var(--text-muted)",
    fontSize: "15px",
    cursor: "pointer",
    flexShrink: 0,
  },
  preview: {
    display: "flex",
    justifyContent: "space-around",
    margin: "0 16px",
    padding: "26px 8px 12px",
    borderRadius: "20px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    flexShrink: 0,
  },
  previewItem: { flex: 1, textAlign: "center", minWidth: 0 },
  previewArt: { height: "64px", display: "flex", alignItems: "center", justifyContent: "center" },
  previewLabel: { display: "block", marginTop: "8px", fontSize: "13px", color: "var(--text-muted)" },
  list: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    overscrollBehavior: "contain",
    padding: "14px 16px",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))",
    gap: "10px",
    margin: "10px 0",
  },
  option: (selected) => ({
    boxSizing: "border-box",
    width: "100%",
    border: `2px solid ${selected ? "var(--accent)" : "var(--border)"}`,
    background: selected ? "var(--accent-soft)" : "var(--surface)",
    borderRadius: "16px",
    color: "var(--text)",
    font: "inherit",
    cursor: "pointer",
  }),
  cell: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "6px",
    padding: "12px 4px 10px",
    fontSize: "13px",
    fontWeight: 600,
  },
  row: { display: "flex", alignItems: "center", gap: "14px", padding: "12px 16px", textAlign: "left" },
  rowName: { display: "block", fontSize: "15px", fontWeight: 700 },
  rowHint: { display: "block", fontSize: "13px", color: "var(--text-muted)", marginTop: "2px" },
  footer: { padding: "10px 16px 14px", flexShrink: 0 },
  saveBtn: {
    width: "100%",
    minHeight: "48px",
    borderRadius: "14px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontFamily: "inherit",
    fontSize: "16px",
    fontWeight: 700,
    cursor: "pointer",
  },
};

export default function MySymbolScreen({ uid, user, onSave, onClose }) {
  const { t } = useLanguage();
  const { identity } = user;
  const [choice, setChoice] = useState(() => cleanSymbol(user.symbol));
  useBackLayer(true, onClose);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const wideOption = (value, name, hint) => (
    <button
      type="button"
      style={{ ...styles.option(choice === value), ...styles.row }}
      aria-pressed={choice === value}
      onClick={() => setChoice(value)}
    >
      <IdentitySymbol identity={identity} symbol={value} size={40} />
      <span>
        <span style={styles.rowName}>{name}</span>
        <span style={styles.rowHint}>{hint}</span>
      </span>
    </button>
  );

  return (
    <div style={styles.overlay} role="dialog" aria-modal="true" aria-label={t("symbol.title")}>
      <div style={styles.column}>
        <div style={styles.header}>
          <h2 style={styles.title}>{t("symbol.title")}</h2>
          <button type="button" style={styles.closeBtn} onClick={onClose} aria-label={t("report.close")}>
            ✕
          </button>
        </div>

        <div style={styles.preview} data-symbol-preview={readSymbol(identity, choice).figure || "heart"}>
          <div style={styles.previewItem}>
            <div style={styles.previewArt}>
              <IdentityAvatar
                uid={uid}
                name={user.displayName || identity}
                identity={identity}
                symbol={choice}
                photoURL={user.photoURL}
                size="post"
              />
            </div>
            <span style={styles.previewLabel}>{t("symbol.previewPhoto")}</span>
          </div>
          <div style={styles.previewItem}>
            <div style={styles.previewArt}>
              <IdentitySymbol identity={identity} symbol={choice} size={46} />
            </div>
            <span style={styles.previewLabel}>{t("symbol.previewLike")}</span>
          </div>
          <div style={styles.previewItem}>
            <div style={styles.previewArt}>
              <HomeIcon identityText={identity} symbol={choice} active size={42} />
            </div>
            <span style={styles.previewLabel}>{t("symbol.previewHome")}</span>
          </div>
        </div>

        <div style={styles.list}>
          {wideOption(
            "",
            t("symbol.auto"),
            t("symbol.autoHint", { name: t(`symbol.${readIdentity(identity).figure || "heart"}`) })
          )}
          <div style={styles.grid}>
            {SYMBOLS.map((key) => (
              <button
                key={key}
                type="button"
                style={{ ...styles.option(choice === key), ...styles.cell }}
                aria-pressed={choice === key}
                onClick={() => setChoice(key)}
              >
                <IdentitySymbol identity={identity} symbol={key} size={40} />
                {t(`symbol.${key}`)}
              </button>
            ))}
          </div>
          {wideOption(NO_SYMBOL, t("symbol.none"), t("symbol.noneHint"))}
        </div>

        <div style={styles.footer}>
          <button type="button" style={styles.saveBtn} onClick={() => onSave(choice)}>
            {t("feed.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
