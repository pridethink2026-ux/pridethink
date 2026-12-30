import React from "react";
import { useAllUsers } from "./Mentions";
import { IdentityAvatar, ReactionArt } from "./IdentityParts";
import { useMyBlocks, isBlockedEitherWay } from "./Blocks";
import { useLanguage } from "./LanguageContext";

/*
  ReactionsListModal (punto 150): quién reaccionó a una publicación y con
  qué. Primero tú. Como en las listas de seguidores, no se nombra a perfiles
  privados ni a quien tenga un bloqueo contigo (en cualquier dirección): van
  sumados al final, "y N más", para que el total cuadre.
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
    maxHeight: "80vh",
    background: "var(--surface)",
    color: "var(--text)",
    border: "1px solid var(--border)",
    borderRadius: "22px",
    boxShadow: "0 20px 50px rgba(var(--shadow-rgb), 0.45)",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "12px 12px 12px 20px",
    borderBottom: "1px solid var(--border)",
    flexShrink: 0,
  },
  title: { fontFamily: "var(--font-display)", fontSize: "16px", fontWeight: 700, margin: 0 },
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
  list: { overflowY: "auto", padding: "14px 10px 10px" },
  row: {
    display: "flex",
    alignItems: "center",
    gap: "14px",
    width: "100%",
    padding: "10px",
    border: "none",
    background: "transparent",
    color: "inherit",
    font: "inherit",
    textAlign: "left",
    cursor: "pointer",
  },
  text: { flex: 1, minWidth: 0 },
  name: { display: "block", fontSize: "15px", fontWeight: 600, overflowWrap: "anywhere" },
  identity: { display: "block", fontSize: "13px", color: "var(--text-muted)", overflowWrap: "anywhere" },
  more: { textAlign: "center", color: "var(--text-muted)", fontSize: "13px", margin: "8px 0 10px" },
};

export default function ReactionsListModal({ reactions, currentUid, myProfile, onClose, onOpenProfile }) {
  const { t } = useLanguage();
  const allUsers = useAllUsers();
  const { blockedByMe, blockedMe } = useMyBlocks(currentUid);

  const entries = Object.entries(reactions || {});
  const byUid = new Map(allUsers.map((u) => [u.uid, u]));
  const people = entries
    .map(([uid, type]) => ({ uid, type, profile: uid === currentUid ? myProfile || byUid.get(uid) : byUid.get(uid) }))
    .filter(({ uid, profile }) => {
      if (uid === currentUid) return true;
      return !!profile && !profile.isPrivate && !isBlockedEitherWay(blockedByMe, blockedMe, uid);
    })
    .sort((a, b) => (b.uid === currentUid) - (a.uid === currentUid));
  const hidden = entries.length - people.length;

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div
        style={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-label={t("feed.reactions")}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={styles.header}>
          <h2 style={styles.title}>{t("feed.reactions")}</h2>
          <button type="button" style={styles.closeBtn} onClick={onClose} aria-label={t("report.close")}>
            ✕
          </button>
        </div>
        <div style={styles.list}>
          {people.map(({ uid, type, profile }) => (
            <button
              key={uid}
              type="button"
              style={styles.row}
              onClick={() => {
                onClose();
                onOpenProfile(uid);
              }}
            >
              <IdentityAvatar
                uid={uid}
                name={profile?.displayName || profile?.identity}
                identity={profile?.identity}
                symbol={profile?.symbol}
                photoURL={profile?.photoURL}
                size="md"
              />
              <span style={styles.text}>
                <span style={styles.name}>{profile?.displayName || t("chat.defaultName")}</span>
                <span style={styles.identity}>{profile?.identity}</span>
              </span>
              <ReactionArt type={type} identity={profile?.identity} symbol={profile?.symbol} size={32} />
            </button>
          ))}
          {hidden > 0 && (
            <p style={styles.more}>
              {t(people.length ? "feed.reactionsMore" : "feed.reactionsOnly", { n: hidden })}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
