import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { auth, db } from "./firebase";
import { useUserProfile } from "./AllUsersContext";
import { onAuthStateChanged } from "firebase/auth";
import {
  collection,
  doc,
  deleteDoc,
  deleteField,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import {
  SendLimitError,
  isLikelyWaitLimit,
  markSent,
  prepareHourlyLimit,
  sendLimitMessage,
  simpleLimit,
} from "./limits";
import MultiImageUploader from "./MultiImageUploader";
import VideoPicker from "./VideoPicker";
import MediaPickButton from "./MediaPickButton";
import { useVideoJob, clearVideoJob, publishVideo, VIDEO_DEST_FEED } from "./videoJob";
import PostVideo, { isVideoReady, videoRatio } from "./PostVideo";
import MomentsStrip from "./MomentsStrip";
import { useMoments } from "./MomentsContext";
import { useSavedPosts } from "./SavedPostsContext";
import PostFullscreen from "./PostFullscreen";
import PostPhotos, { MoreMark } from "./PostPhotos";
import { isTall } from "./photoRatios";
import LineIcon from "./LineIcon";
import { IdentityAvatar, IdentitySymbol, ReactionArt, ReactionStack } from "./IdentityParts";
import ReactionsListModal from "./ReactionsListModal";
import { postGroup, wallPhotoStore } from "./wallImages";
import { notify, timeAgo, extractHashtags, splitTextWithHashtags } from "./utils";
import { useLanguage } from "./LanguageContext";
import ReportButton from "./ReportButton";
import { useReactionPicker, ReactionPicker } from "./Reactions";
import SharePostModal from "./SharePostModal";
import {
  useAllUsers,
  useMentionAutocomplete,
  MentionSuggestions,
  extractMentionedUids,
  renderTextWithMentions,
} from "./Mentions";
import {
  TrendingHashtags,
  PeopleSuggestions,
  getTrendingHashtags,
  buildAuthorHashtagMap,
  getPeopleSuggestions,
  rankByPopularity,
} from "./Explore";
import { setCommentCount, useCommentCount, useCommentCounts } from "./commentCounts";
import { useFeedPosts, useExplorePool } from "./feedPosts";
import Groups from "./Groups";
import Events from "./Events";
import VerifiedBadge from "./VerifiedBadge";
import WeatherWidget from "./Weather";
import { useMyBlocks, isBlockedEitherWay } from "./Blocks";
import { useMyFollows } from "./FollowsContext";
import { playReactionSound, playCommentSound } from "./sound";

/*
  Feed
  ----
  Muro social en tiempo real: publicaciones + reacciones + comentarios +
  edición/borrado de tus propios posts + notificaciones a otros usuarios.
  También: pestañas "Todos" / "Siguiendo", hashtags clickeables con filtro,
  y perfiles públicos al tocar el avatar o el nombre de cualquier autor.

  Estructura en Firestore:
  - "posts/{postId}"
      -> { authorId, authorName, authorIdentity, text, createdAt, reactions: { [uid]: tipo }, hashtags: ["..."], authorIsPrivate, authorIsWallPrivate }
      "authorIsPrivate"/"authorIsWallPrivate" son nuevos (auditoría de
      seguridad, 2026-07-28, hallazgo H2): copia del isPrivate/
      isWallPrivate del autor en el momento de publicar. Antes, la
      privacidad de "no mostrar mis posts" era una decisión SOLO del
      cliente (este archivo filtraba `usersMap[p.authorId]?.isPrivate`
      antes de renderizar) — pero `firestore.rules` dejaba leer
      cualquier post a cualquier autenticado igual, así que el payload
      crudo ya traía los posts "privados" antes de que React decidiera
      esconderlos. Con la copia acá adentro, `firestore.rules` puede
      exigir `authorIsPrivate == false` directo sobre el documento, sin
      tener que mirar el perfil del autor aparte. Se mantiene
      sincronizado cuando cambia la privacidad del autor — ver
      `handleTogglePrivacy`/`handleToggleWallPrivacy` en
      `AuthProfile.jsx`.
  - "posts/{postId}/comments/{commentId}"
      -> { authorId, authorName, authorIdentity, text, createdAt }
  - "notifications/{uid}/items/{itemId}"
      -> { type: 'like' | 'comment' | 'message' | 'follow', fromUid, fromName, fromIdentity, createdAt, read }

  El número de comentarios NO se guarda como campo aparte: se escucha la
  subcolección de comentarios de cada post todo el tiempo (no solo cuando
  se abre) y el contador es simplemente la cantidad real de documentos.
  Así nunca puede desincronizarse. Lo mismo aplica a "Siguiendo": no se
  guarda una lista de posts filtrados, se filtra en el momento comparando
  contra a quién sigo (useMyFollows de FollowsContext.jsx, punto 82; antes
  myProfile.following), mismo patrón que el filtro de bloqueados.

  Los hashtags se detectan al publicar (utils.extractHashtags) y se guardan
  en minúsculas en el post. Al tocar un hashtag dentro de un post se activa
  un filtro sobre el muro (chip visible para quitarlo).

  REACCIONES (ver Reactions.jsx para la lista de tipos y el selector
  compartido con Chat.jsx): antes esto era un simple "like" guardado como
  arreglo de uids (arrayUnion/arrayRemove). Ahora es un mapa
  `{ [uid]: tipoDeReaccion }` — una reacción por persona, la última que
  elige pisa la anterior. Se actualiza con `updateDoc` sobre la ruta
  `reactions.${uid}` (no se puede usar arrayUnion/arrayRemove porque ya no
  es un arreglo) y se borra con `deleteField()` cuando alguien quita su
  reacción. Un clic simple en el botón alterna entre "sin reacción" y
  "like" (el comportamiento de "Me gusta" de siempre); mantener presionado
  (mobile) o pasar el mouse (desktop) abre el selector.

  DISEÑO (punto 150): foto o video casi a todo el ancho (PostPhotos.jsx,
  PostVideo.jsx, .pt-post en index.css), autor flotando en la esquina,
  texto libre sobre el fondo y el like con el símbolo de la identidad de cada quien
  (IdentityParts.jsx). Quién reaccionó: ReactionsListModal.jsx.

  GUARDAR: el botón con el ícono de marcapáginas (contorno/relleno según el
  estado) en cada post crea/borra un documento en
  savedPosts/{miUid}/items/{postId} — SOLO una referencia (el id del post
  ya es el propio id del documento; no se copia texto ni autor), igual que
  el botón "Guardados" del perfil (SavedPosts.jsx) resuelve esa lista de
  ids a posts completos en tiempo real. El id del documento (no
  autogenerado) hace que "está guardado" sea tan simple como que el
  documento exista — nunca hay dos referencias al mismo post.

  COMPARTIR POR CHAT: el botón de compartir abre SharePostModal.jsx (selector de
  contactos, mismo criterio de "quién es visible" que Chat.jsx) para
  mandar el post como un mensaje tipo "shared_post" en la conversación
  elegida — ver Chat.jsx para el formato de ese mensaje y cómo se muestra.

  MENCIONES (ver Mentions.jsx para la lógica y UI compartida): al escribir
  "@" + letras en el composer, un comentario, o al editar un post, se abre
  un menú de sugerencias de usuarios. Al publicar/comentar/editar se guarda
  `mentionedUids` (array de uids, sin duplicar ningún otro dato) y se
  notifica a cada persona mencionada (`type: "mention"`, con el id del post
  para poder llevar directo a él). Al renderizar, cualquier "@Nombre" que
  matchee a un usuario real se muestra clickeable; si no matchea a nadie,
  queda como texto normal.

  EXPLORAR (ver Explore.jsx para la lógica y UI compartida): tercera
  pestaña junto a "Todos"/"Siguiendo" (`feedTab === "explorar"`). Muestra
  hashtags en tendencia (últimas 72h), sugerencias de personas que no
  seguís, y un feed de publicaciones de gente que no seguís ordenado por
  popularidad (reacciones + comentarios) en vez de por fecha. A diferencia
  de "Todos", acá también se excluye a quien tiene el muro privado
  (`isWallPrivate`) — ver Explore.jsx para el porqué.

  GRUPOS (ver Groups.jsx/GroupView.jsx): cuarta pestaña (`feedTab ===
  "grupos"`), muestra la lista de grupos en vez de un feed de posts (se
  oculta el composer y todo lo demás de esta pantalla). Los posts DE UN
  GRUPO viven en esta misma colección "posts" con un campo "groupId"
  nuevo, así que "Todos"/"Siguiendo" y Explorar los excluyen explícitamente
  (`!p.groupId`) — nunca se mezclan con el muro general, solo se ven
  entrando al grupo (GroupView.jsx).

  EVENTOS (ver Events.jsx/EventView.jsx): quinta pestaña (`feedTab ===
  "eventos"`), muestra la lista de eventos en vez de un feed de posts
  (mismo patrón que "grupos": se oculta el composer y todo lo demás). Los
  eventos son una colección totalmente aparte ("events", sin relación con
  "posts"), así que no hace falta excluir nada de "Todos"/"Siguiendo"/
  Explorar por esto.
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
  column: {
    width: "100%",
    maxWidth: "560px",
  },
  weatherRow: {
    display: "flex",
    justifyContent: "flex-end",
    marginBottom: "12px",
  },
  composer: {
    background: "var(--big-card-bg)",
    border: "1px solid var(--border)",
    borderRadius: "20px",
    boxShadow: "0 6px 20px rgba(var(--shadow-rgb), 0.18), var(--shine)",
    padding: "20px",
    marginBottom: "18px",
  },
  textarea: {
    width: "100%",
    boxSizing: "border-box",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    boxShadow: "var(--field-shine)",
    borderRadius: "10px",
    padding: "12px 14px",
    fontSize: "14px",
    color: "var(--text)",
    outline: "none",
    resize: "none",
    minHeight: "70px",
    fontFamily: "inherit",
  },
  composerImagesWrap: { marginTop: "12px" },
  composerVideoWrap: { marginTop: "10px" },
  composerHint: { fontSize: "11px", color: "var(--text-muted)", margin: "8px 0 0" },
  composerNotice: {
    margin: "10px 0 0",
    padding: "8px 12px",
    borderRadius: "10px",
    background: "var(--accent2-soft)",
    border: "1px solid var(--accent2-soft-border)",
    color: "var(--text)",
    fontSize: "12px",
    lineHeight: 1.4,
  },
  postBtn: {
    marginTop: "10px",
    padding: "10px 20px",
    borderRadius: "12px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontWeight: 600,
    cursor: "pointer",
    float: "right",
  },
  tabsRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
    marginBottom: "12px",
  },
  tabBtn: (active) => ({
    padding: "7px 16px",
    borderRadius: "999px",
    border: `1px solid ${active ? "var(--tab-active-border)" : "var(--border)"}`,
    background: active ? "var(--tab-active-bg)" : "var(--tab-bg)",
    boxShadow: active ? "var(--button-shine)" : "var(--chip-shine)",
    color: active ? "var(--tab-active-text)" : "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  }),
  hashtagFilterChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 12px",
    borderRadius: "999px",
    background: "var(--accent2-soft)",
    color: "var(--accent2)",
    fontSize: "13px",
    fontWeight: 600,
    marginBottom: "16px",
  },
  hashtagFilterClose: {
    cursor: "pointer",
    fontWeight: 700,
  },
  // Publicación (punto 150). La caja y los tamaños de fotos y video están en
  // index.css (.pt-post…): dependen del alto de la pantalla.
  // Autor: la foto medio afuera de la esquina de arriba y una pastilla.
  // zIndex 0 lo agrupa sin taparle el paso a los menús de otras partes.
  author: {
    position: "absolute",
    left: "-2px",
    top: "-26px",
    // Deja lugar al menú "⋮"; en una foto angosta puede asomarse.
    maxWidth: "max(calc(100% - 46px), 230px)",
    display: "flex",
    alignItems: "center",
    zIndex: 0,
  },
  authorPill: {
    position: "relative",
    zIndex: -1, // detrás de la foto
    minWidth: 0,
    marginLeft: "-14px",
    padding: "5px 16px 5px 26px",
    border: "none",
    borderRadius: "999px",
    background: "var(--surface)",
    boxShadow: "var(--post-chip)",
    color: "var(--text)",
    fontFamily: "inherit",
    lineHeight: 1.25,
    textAlign: "left",
    cursor: "pointer",
  },
  authorName: { display: "flex", alignItems: "center", gap: "4px", fontSize: "15px", fontWeight: 700 },
  authorSub: { fontSize: "13px", color: "var(--text-muted)" },
  oneLine: { display: "block", minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  // Menú "⋮": sin transform ni zIndex, porque adentro se abre el aviso de
  // reportar a pantalla completa.
  menuCorner: { position: "absolute", right: 0, top: "-33px" },
  menuDots: {
    width: "44px",
    height: "44px",
    boxSizing: "border-box",
    border: "none",
    background: "none",
    // Los puntos quedan arriba de la imagen; el toque entra un poco en ella.
    padding: "0 0 13px",
    fontSize: "24px",
    lineHeight: 1,
    fontWeight: 700,
    color: "var(--text)",
    textShadow: "0 0 3px var(--post-halo, var(--bg)), 0 0 6px var(--post-halo, var(--bg))",
    cursor: "pointer",
  },
  menuPanel: {
    position: "absolute",
    top: "42px",
    right: 0,
    minWidth: "160px",
    padding: "6px",
    borderRadius: "14px",
    border: "1px solid var(--border)",
    background: "var(--surface)",
    boxShadow: "0 10px 30px rgba(var(--shadow-rgb), 0.4)",
    zIndex: 20,
  },
  menuItem: {
    display: "block",
    width: "100%",
    minHeight: "44px",
    padding: "8px 12px",
    border: "none",
    borderRadius: "10px",
    background: "transparent",
    color: "var(--text)",
    fontFamily: "inherit",
    fontSize: "15px",
    fontWeight: 500,
    textAlign: "left",
    cursor: "pointer",
  },
  // Hoja: publicaciones de solo texto, el editor y el aviso del video.
  sheet: {
    position: "relative",
    padding: "46px 20px 24px",
    borderRadius: "22px",
    background: "var(--surface-sheen)",
    boxShadow: "var(--post-chip)",
  },
  // Hoja de comentarios, debajo de los botones.
  commentsSheet: {
    marginTop: "12px",
    padding: "16px",
    borderRadius: "22px",
    background: "var(--surface-sheen)",
    boxShadow: "var(--post-chip)",
  },
  postText: { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  soloText: (short) => ({
    fontSize: short ? "20px" : "16px",
    fontWeight: short ? 500 : 400,
    lineHeight: short ? 1.45 : 1.5,
  }),
  captionText: { fontSize: "16px", lineHeight: 1.5 },
  readMore: {
    display: "block",
    minHeight: "44px",
    marginBottom: "-10px",
    padding: 0,
    border: "none",
    background: "none",
    color: "var(--accent2)",
    font: "inherit",
    fontSize: "16px",
    fontWeight: 700,
    textShadow: "inherit",
    cursor: "pointer",
  },
  hashtag: {
    color: "var(--accent2)",
    fontWeight: 600,
    cursor: "pointer",
  },
  editTextarea: {
    width: "100%",
    boxSizing: "border-box",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    borderRadius: "10px",
    padding: "10px 12px",
    fontSize: "14px",
    color: "var(--text)",
    outline: "none",
    resize: "none",
    fontFamily: "inherit",
    marginBottom: "8px",
  },
  editRow: { display: "flex", gap: "8px", marginTop: "12px" },
  editError: { margin: "8px 0", fontSize: "13px", color: "var(--danger)" },
  smallBtn: {
    padding: "6px 14px",
    borderRadius: "8px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  smallBtnGhost: {
    padding: "6px 14px",
    borderRadius: "8px",
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text-muted)",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  actionsRow: {
    display: "flex",
    // En lugares angostos con números grandes, pasa a otro renglón.
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: "8px",
    // Este margen y el alto de abajo cuentan en --post-max-h (index.css).
    marginTop: "8px",
  },
  actionsPill: {
    display: "flex",
    alignItems: "center",
    height: "50px",
    padding: "0 5px",
    borderRadius: "999px",
    background: "var(--surface)",
    boxShadow: "var(--post-chip)",
  },
  reactionWrapper: {
    position: "relative",
  },
  actionBtn: (active) => ({
    minWidth: "44px",
    height: "48px",
    padding: "0 6px",
    border: "none",
    background: "none",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "15px",
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
    color: active ? "var(--accent2)" : "var(--text)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    // Dejar el dedo presionado abre las reacciones, no selecciona el texto.
    userSelect: "none",
    WebkitUserSelect: "none",
    WebkitTouchCallout: "none",
    touchAction: "manipulation",
  }),
  comment: {
    display: "flex",
    gap: "10px",
    marginBottom: "6px",
  },
  // Lugar para el detalle que asoma sobre la foto.
  commentAvatar: { paddingTop: "8px" },
  commentBubble: {
    background: "var(--surface-alt)",
    borderRadius: "10px",
    padding: "8px 12px",
    fontSize: "14px",
    lineHeight: 1.4,
    overflowWrap: "anywhere",
  },
  commentAuthor: { fontWeight: 600, marginRight: "6px", cursor: "pointer" },
  commentBody: { flex: 1, minWidth: 0 },
  commentReactionRow: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    width: "fit-content",
  },
  commentReactionBtn: (active) => ({
    background: "none",
    border: "none",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "13px",
    fontWeight: 600,
    color: active ? "var(--accent2)" : "var(--text-muted)",
    display: "flex",
    alignItems: "center",
    gap: "6px",
    minWidth: "44px",
    minHeight: "44px",
    padding: "0 10px",
    userSelect: "none",
    WebkitUserSelect: "none",
    WebkitTouchCallout: "none",
    touchAction: "manipulation",
  }),
  commentForm: {
    display: "flex",
    gap: "8px",
    marginTop: "8px",
  },
  commentInputWrapper: { position: "relative", flex: 1 },
  commentInput: {
    width: "100%",
    boxSizing: "border-box",
    background: "var(--surface-alt)",
    border: "1px solid var(--border)",
    boxShadow: "var(--field-shine)",
    borderRadius: "999px",
    padding: "8px 14px",
    fontSize: "13px",
    color: "var(--text)",
    outline: "none",
  },
  commentSendBtn: {
    padding: "8px 16px",
    borderRadius: "999px",
    border: "none",
    background: "var(--gradient-primary)",
    boxShadow: "var(--button-shine)",
    color: "var(--on-primary)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  },
  // En el panel de la pantalla completa (PostFullscreen.jsx).
  panelComments: {
    flex: 1,
    minHeight: 0,
    overflowX: "hidden",
    overflowY: "auto",
    overscrollBehavior: "contain",
    touchAction: "pan-y",
    padding: "14px 16px 8px",
  },
  panelEmpty: { margin: "18px 0", textAlign: "center", fontSize: "14px", color: "var(--text-muted)" },
  panelForm: { flexShrink: 0, margin: 0, padding: "8px 14px 0" },
  empty: {
    textAlign: "center",
    color: "var(--text-muted)",
    fontSize: "14px",
    padding: "40px 0",
  },
  loginNotice: {
    textAlign: "center",
    color: "var(--text-muted)",
    padding: "40px 24px",
  },
  loadMoreRow: { display: "flex", justifyContent: "center", padding: "8px 0 24px" },
  loadMoreBtn: {
    padding: "9px 20px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  },
  skeletonMedia: { position: "absolute", inset: 0, borderRadius: "22px" },
  skeletonAvatar: { width: "60px", height: "60px", borderRadius: "50%", flexShrink: 0 },
  skeletonPill: (width, height) => ({ width, height, borderRadius: "999px" }),
};

// Convierte el texto de un post en piezas de texto normal + hashtags
// clickeables (utils.splitTextWithHashtags), y dentro de cada pieza de
// texto normal, además detecta menciones @usuario clickeables
// (Mentions.renderTextWithMentions).
function renderPostText(text, users, onHashtagClick, onOpenProfile) {
  return splitTextWithHashtags(text).map((part, i) => {
    if (!part) return null;
    if (part.startsWith("#")) {
      const tag = part.slice(1).toLowerCase();
      return (
        <span key={i} style={styles.hashtag} onClick={() => onHashtagClick(tag)}>
          {part}
        </span>
      );
    }
    return (
      <React.Fragment key={i}>{renderTextWithMentions(part, users, onOpenProfile)}</React.Fragment>
    );
  });
}

function PostSkeleton() {
  return (
    <div className="pt-post" aria-hidden="true">
      <div className="pt-post-media" style={{ "--r": 0.8 }}>
        <div className="pt-skeleton" style={styles.skeletonMedia} />
        <div style={styles.author}>
          <div className="pt-skeleton" style={styles.skeletonAvatar} />
          <div style={{ ...styles.authorPill, cursor: "default", width: "120px", height: "34px" }} />
        </div>
      </div>
      <div style={styles.actionsRow}>
        <div className="pt-skeleton" style={styles.skeletonPill("110px", "50px")} />
        <div className="pt-skeleton" style={styles.skeletonPill("150px", "50px")} />
      </div>
    </div>
  );
}

// Menú "⋮" de tus publicaciones (punto 150). En las de los demás va
// ReportButton, con el mismo aspecto.
function OwnPostMenu({ onEdit, onDelete }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (e) => {
      if (!wrapperRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", closeOutside);
    return () => document.removeEventListener("mousedown", closeOutside);
  }, [open]);

  const choose = (action) => () => {
    setOpen(false);
    action();
  };
  return (
    <div ref={wrapperRef} style={{ position: "relative" }}>
      <button
        type="button"
        style={styles.menuDots}
        onClick={() => setOpen((v) => !v)}
        aria-label={t("feed.options")}
        aria-expanded={open}
      >
        ⋮
      </button>
      {open && (
        <div style={styles.menuPanel}>
          <button type="button" style={styles.menuItem} onClick={choose(onEdit)}>
            {t("feed.edit")}
          </button>
          <button type="button" style={styles.menuItem} onClick={choose(onDelete)}>
            {t("feed.delete")}
          </button>
        </div>
      )}
    </div>
  );
}

// El texto que acompaña una foto o un video, debajo de los botones: 2
// renglones y, si no entra, "más" (punto 150). Se mide de verdad: depende
// del ancho y de la letra de cada tema.
function PostCaption({ text, children }) {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  const textRef = useRef(null);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (expanded) return undefined;
    let active = true;
    const measure = () => {
      if (active) setLong(el.scrollHeight > el.clientHeight + 2);
    };
    measure();
    window.addEventListener("resize", measure);
    if (document.fonts) document.fonts.ready.then(measure);
    return () => {
      active = false;
      window.removeEventListener("resize", measure);
    };
  }, [text, expanded]);
  return (
    <div className="pt-post-free" style={{ ...styles.captionText, marginTop: "12px" }}>
      <p ref={textRef} className={expanded ? undefined : "pt-post-clamp"} style={styles.postText}>
        {children}
      </p>
      {(long || expanded) && (
        <button
          type="button"
          style={styles.readMore}
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {t(expanded ? "feed.less" : "feed.more")}
        </button>
      )}
    </div>
  );
}

// Una publicación de solo texto va en letra grande si es corta.
const SOLO_BIG_CHARS = 240;

// Los seis puntitos al dar like (.pt-like-dot en index.css).
const LIKE_DOTS = [0, 60, 120, 180, 240, 300];

// Cada comentario es su propio componente (no un simple .map() inline)
// por la misma razón exacta por la que Chat.jsx extrae MessageBubble:
// useReactionPicker() es un hook y cada comentario necesita su propia
// instancia de estado (si abrís el selector de uno no debe abrirse el de
// todos). Mismo sistema de reacciones que posts/mensajes (Reactions.jsx):
// guardadas como reactions:{[uid]:tipo} directo en el propio documento del
// comentario (posts/{postId}/comments/{commentId}), nunca un contador
// aparte — el total se deriva en vivo, igual que en PostCard.
function CommentRow({ comment, postId, currentUid, myProfile, allUsers, onOpenProfile }) {
  const { t } = useLanguage();
  const { open: pickerOpen, setOpen: setPickerOpen, containerRef: reactionRef, triggerProps: reactionTriggerProps, consumeLongPress } =
    useReactionPicker();
  const myReaction = (comment.reactions || {})[currentUid] || null;
  const reactionCount = Object.keys(comment.reactions || {}).length;
  // Foto de perfil en vivo desde allUsers (ya recibido como prop para las
  // menciones), mismo criterio que en PostCard — ver el comentario ahi.
  const commentAuthor = allUsers.find((u) => u.uid === comment.authorId);

  const setMyReaction = async (type) => {
    const commentRef = doc(db, "posts", postId, "comments", comment.id);
    const hadReaction = !!myReaction;
    playReactionSound(!!type);
    if (type) {
      await updateDoc(commentRef, { [`reactions.${currentUid}`]: type });
      if (!hadReaction) {
        await notify(comment.authorId, {
          type: "like",
          fromUid: currentUid,
          fromName: myProfile?.displayName || "Alguien",
          fromIdentity: myProfile?.identity || "",
          postId,
          commentId: comment.id,
        });
      }
    } else {
      await updateDoc(commentRef, { [`reactions.${currentUid}`]: deleteField() });
    }
  };

  const handleQuickReact = () => {
    if (consumeLongPress()) return;
    setMyReaction(myReaction ? null : "like");
  };

  return (
    <div style={styles.comment}>
      <div style={styles.commentAvatar}>
        <IdentityAvatar
          uid={comment.authorId}
          name={comment.authorName || comment.authorIdentity}
          identity={commentAuthor ? commentAuthor.identity : comment.authorIdentity}
          symbol={commentAuthor?.symbol}
          photoURL={commentAuthor?.photoURL}
          size="sm"
          onClick={() => onOpenProfile(comment.authorId)}
        />
      </div>
      <div style={styles.commentBody}>
        <div style={styles.commentBubble}>
          <span style={styles.commentAuthor} onClick={() => onOpenProfile(comment.authorId)}>
            {comment.authorName}
          </span>
          {renderTextWithMentions(comment.text, allUsers, onOpenProfile)}
        </div>
        <div ref={reactionRef} style={styles.commentReactionRow} {...reactionTriggerProps}>
          <button
            type="button"
            style={styles.commentReactionBtn(!!myReaction)}
            onClick={handleQuickReact}
            aria-label={reactionCount ? `${t("feed.like")}, ${reactionCount}` : t("feed.like")}
            aria-pressed={!!myReaction}
          >
            {myReaction ? (
              <ReactionArt type={myReaction} identity={myProfile?.identity} symbol={myProfile?.symbol} size={22} />
            ) : (
              <IdentitySymbol identity={myProfile?.identity} symbol={myProfile?.symbol} size={22} muted />
            )}
            {reactionCount > 0 && reactionCount}
            {/* Solo si alguien más reaccionó: la tuya ya se ve. */}
            {reactionCount > (myReaction ? 1 : 0) && <ReactionStack reactions={comment.reactions} size={22} />}
          </button>
          {pickerOpen && (
            <ReactionPicker
              renderIcon={(type) => (
                <ReactionArt type={type} identity={myProfile?.identity} symbol={myProfile?.symbol} size={32} />
              )}
              myReaction={myReaction}
              onSelect={(type) => {
                setMyReaction(type);
                setPickerOpen(false);
              }}
              style={{ bottom: "100%", left: 0 }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// Los comentarios de una publicación y el campo para escribir: en su hoja
// debajo del post (solo texto) o, con inPanel, en el panel de la pantalla
// completa (PostFullscreen.jsx): ahí la lista se desliza y el campo queda
// siempre a la vista, abajo. Lo escrito (draft) lo guarda PostCard.
function PostComments({ post, comments, draft, setDraft, currentUid, myProfile, allUsers, onOpenProfile, inPanel }) {
  const { t } = useLanguage();
  const { blockedByMe, blockedMe } = useMyBlocks(currentUid);
  const mention = useMentionAutocomplete(allUsers, currentUid, blockedByMe, blockedMe);
  const listRef = useRef(null);
  const sentRef = useRef(false);
  // Punto 107, parte 5A: aviso si el comentario no se pudo enviar (por
  // ejemplo, menos de 5 s después del anterior). Lo escrito queda.
  const [commentError, setCommentError] = useState("");

  // En el panel, al mandar un comentario se baja hasta verlo.
  useEffect(() => {
    if (!sentRef.current || !listRef.current) return;
    sentRef.current = false;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [comments.length]);

  const handleComment = async (e) => {
    e.preventDefault();
    if (!draft.trim()) return;
    const trimmed = draft.trim();
    const mentionedUids = extractMentionedUids(trimmed, allUsers, currentUid);
    setCommentError("");
    // Punto 107, parte 5A: el comentario va junto con su hora en
    // limits/{uid} (5 s entre comentarios). Si falla, se avisa y el texto
    // queda en el campo.
    // El id del comentario se sabe antes de guardarlo: los avisos lo llevan.
    const commentRef = doc(collection(db, "posts", post.id, "comments"));
    try {
      const sendLimit = simpleLimit(currentUid, "comment");
      const batch = writeBatch(db);
      batch.set(commentRef, {
        authorId: currentUid,
        authorName: myProfile?.displayName || "Sin nombre",
        authorIdentity: myProfile?.identity || "",
        text: trimmed,
        mentionedUids,
        createdAt: serverTimestamp(),
      });
      batch.set(sendLimit.ref, sendLimit.data, { merge: true });
      await batch.commit();
      markSent("comment");
    } catch (err) {
      console.error("comentario: no se pudo enviar", err.code || err.message);
      const limitErr =
        isLikelyWaitLimit(err, "comment") && !(err instanceof SendLimitError)
          ? new SendLimitError("comment", "wait", 5)
          : err;
      setCommentError(sendLimitMessage(t, limitErr) || t("feed.commentError"));
      return;
    }
    sentRef.current = inPanel;
    playCommentSound();
    await notify(post.authorId, {
      type: "comment",
      fromUid: currentUid,
      fromName: myProfile?.displayName || "Alguien",
      fromIdentity: myProfile?.identity || "",
      postId: post.id,
      commentId: commentRef.id,
    });
    await Promise.all(
      mentionedUids.map((uid) =>
        notify(uid, {
          type: "mention",
          fromUid: currentUid,
          fromName: myProfile?.displayName || "Alguien",
          fromIdentity: myProfile?.identity || "",
          postId: post.id,
          commentId: commentRef.id,
        })
      )
    );
    setDraft("");
    mention.closeMentions();
  };

  const rows = comments.map((c) => (
    <CommentRow
      key={c.id}
      comment={c}
      postId={post.id}
      currentUid={currentUid}
      myProfile={myProfile}
      allUsers={allUsers}
      onOpenProfile={onOpenProfile}
    />
  ));

  return (
    <>
      {inPanel ? (
        <div ref={listRef} style={styles.panelComments}>
          {rows}
          {comments.length === 0 && <p style={styles.panelEmpty}>{t("feed.commentsEmpty")}</p>}
        </div>
      ) : (
        rows
      )}
      <form
        style={inPanel ? { ...styles.commentForm, ...styles.panelForm } : styles.commentForm}
        onSubmit={handleComment}
      >
        <div style={styles.commentInputWrapper}>
          <input
            ref={mention.inputRef}
            style={inPanel ? { ...styles.commentInput, height: "44px" } : styles.commentInput}
            type="text"
            placeholder={t("feed.commentPlaceholder")}
            aria-label={t("feed.commentPlaceholder")}
            value={draft}
            onChange={(e) => mention.handleMentionChange(e, setDraft)}
          />
          {mention.mentionOpen && (
            <MentionSuggestions
              suggestions={mention.mentionSuggestions}
              onSelect={(u) => mention.selectMention(u, draft, setDraft)}
              style={inPanel ? { top: "auto", bottom: "100%", margin: "0 0 4px", maxHeight: "160px" } : undefined}
            />
          )}
        </div>
        <button
          type="submit"
          className="pt-relief"
          style={inPanel ? { ...styles.commentSendBtn, minHeight: "44px" } : styles.commentSendBtn}
          // Que mandar no cierre el teclado.
          onMouseDown={inPanel ? (e) => e.preventDefault() : undefined}
        >
          {t("feed.send")}
        </button>
      </form>
      {commentError && (
        <p style={inPanel ? { ...styles.composerNotice, margin: "0 12px 10px" } : styles.composerNotice} role="alert">
          {commentError}
        </p>
      )}
    </>
  );
}

export function PostCard({ post, currentUid, myProfile, onOpenProfile, onHashtagClick = () => {} }) {
  const { t } = useLanguage();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState("");
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text || "");
  // Punto 116 (paso 9): al editar se ven y se cambian también las fotos
  // (como en la Tienda). editImages es lo que se ve en el editor; las
  // quitadas con la ✕ se borran de Storage recién después de guardar bien
  // (editUploaderRef → deleteRemoved).
  const [editImages, setEditImages] = useState([]);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const editUploaderRef = useRef(null);
  const [likePop, setLikePop] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  // Punto 61: fotos del post (siempre un array, [] si no tiene ninguna) y
  // la pantalla completa (PostFullscreen.jsx, punto 150) — cada PostCard
  // maneja la suya, así los lugares que reusan PostCard (UserProfile.jsx,
  // SavedPosts.jsx, PostView.jsx, GroupView.jsx) la obtienen gratis.
  const images = post.imageUrls || [];
  const postRef = useRef(null);
  // { index, slotId (el del video, o null), comments (panel abierto) } | null
  const [viewer, setViewer] = useState(null);
  // Punto 116: si el autor cambió o quitó fotos, se borran las copias
  // viejas guardadas en el teléfono (wallImages.js).
  const imagesKey = images.join("\n");
  useEffect(() => {
    wallPhotoStore.keepOnly(currentUid, postGroup(post.id), imagesKey ? imagesKey.split("\n") : []);
  }, [currentUid, post.id, imagesKey]);
  const { open: pickerOpen, setOpen: setPickerOpen, containerRef: reactionRef, triggerProps: reactionTriggerProps, consumeLongPress } =
    useReactionPicker();
  const allUsers = useAllUsers();
  const { getMomentState } = useMoments();
  const { blockedByMe, blockedMe } = useMyBlocks(currentUid);
  const editMention = useMentionAutocomplete(allUsers, currentUid, blockedByMe, blockedMe);
  // Badge de verificado y foto de perfil: el post guarda
  // authorName/authorIdentity como copia del momento en que se publicó,
  // pero isVerified y photoURL se buscan en vivo en allUsers (ya cargado
  // para las menciones) para reflejar el estado actual, no una copia
  // vieja. La foto, en particular, NO se denormaliza en el post a
  // propósito (punto 58): si se copiara, cambiarla obligaría a reescribir
  // en lote todos los posts de esa persona (como hace
  // syncPostsPrivacyField en AuthProfile.jsx) y a migrar los posts viejos,
  // cuando acá ya tenemos el dato fresco gratis.
  const author = allUsers.find((u) => u.uid === post.authorId);
  const authorIsVerified = !!author?.isVerified;

  const myReaction = (post.reactions || {})[currentUid] || null;
  const reactionCount = Object.keys(post.reactions || {}).length;
  const isMine = post.authorId === currentUid;

  // "Está guardado" = existe savedPosts/{miUid}/items/{postId} (el id del
  // documento es el propio id del post). Sale del único listener de
  // SavedPostsContext.jsx (punto 70, commit 9a), no de uno por post.
  const { isSaved } = useSavedPosts();
  const saved = isSaved(post.id);

  const toggleSave = async () => {
    const ref = doc(db, "savedPosts", currentUid, "items", post.id);
    if (saved) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, { savedAt: serverTimestamp() });
    }
  };

  // Los comentarios se escuchan solo mientras están abiertos (punto 70,
  // commit 9b); cerrados, el número sale de commentCounts.js (un conteo
  // por post, sin listener). Abiertos, cada cambio actualiza esa caché,
  // así el número queda exacto al cerrarlos.
  const commentCount = useCommentCount(post.id);
  const listenComments = commentsOpen || !!viewer?.comments;
  useEffect(() => {
    if (!listenComments) {
      setComments([]);
      return;
    }
    const q = query(
      collection(db, "posts", post.id, "comments"),
      orderBy("createdAt", "asc")
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        // Una respuesta de la caché local (sin red) puede estar incompleta.
        if (!snap.metadata.fromCache) setCommentCount(post.id, snap.size);
      },
      // Punto 100: si mientras están abiertos dejas de poder ver el post
      // (el autor se puso privado, hay un bloqueo o lo borró), las reglas
      // cortan la lectura. La lista se vacía en silencio.
      () => setComments([])
    );
    return unsub;
  }, [post.id, listenComments]);

  const setMyReaction = async (type) => {
    const postRef = doc(db, "posts", post.id);
    const hadReaction = !!myReaction;
    playReactionSound(!!type);
    if (type) {
      if (!hadReaction) {
        setLikePop(true);
        setTimeout(() => setLikePop(false), 520);
      }
      await updateDoc(postRef, { [`reactions.${currentUid}`]: type });
      if (!hadReaction) {
        await notify(post.authorId, {
          type: "like",
          fromUid: currentUid,
          fromName: myProfile?.displayName || "Alguien",
          fromIdentity: myProfile?.identity || "",
          postId: post.id,
        });
      }
    } else {
      await updateDoc(postRef, { [`reactions.${currentUid}`]: deleteField() });
    }
  };

  // Clic simple (sin long-press ni hover previo): alterna "sin reacción" /
  // "like", igual que el botón de "Me gusta" de siempre.
  const handleQuickReact = () => {
    if (consumeLongPress()) return;
    setMyReaction(myReaction ? null : "like");
  };

  // Abrir el editor con el texto y las fotos que el post tiene AHORA.
  const startEdit = () => {
    setEditText(post.text || "");
    setEditImages(post.imageUrls || []);
    setEditError("");
    setEditing(true);
  };

  // Cancelar: todo queda como estaba (no se borra nada de Storage).
  const cancelEdit = () => {
    setEditText(post.text || "");
    setEditImages(post.imageUrls || []);
    setEditError("");
    setEditing(false);
    editMention.closeMentions();
  };

  const handleSaveEdit = async () => {
    const trimmed = editText.trim();
    // Como al publicar: hace falta texto o alguna foto (o el video, que no
    // se edita). Con el texto vacío y fotos, se guarda sin texto y las
    // fotos quedan.
    if (!trimmed && editImages.length === 0 && !post.video) return;
    if (editSaving) return;
    const mentionedUids = extractMentionedUids(trimmed, allUsers, currentUid);
    const previouslyMentioned = post.mentionedUids || [];
    const newlyMentioned = mentionedUids.filter((uid) => !previouslyMentioned.includes(uid));
    const oldImages = post.imageUrls || [];
    const imagesChanged =
      editImages.length !== oldImages.length || editImages.some((url, i) => url !== oldImages[i]);
    setEditSaving(true);
    setEditError("");
    try {
      await updateDoc(doc(db, "posts", post.id), {
        text: trimmed,
        hashtags: extractHashtags(trimmed),
        mentionedUids,
        // Solo si cambiaron (firestore.rules valida las fotos nuevas).
        ...(imagesChanged ? { imageUrls: editImages } : null),
      });
    } catch (err) {
      // No se guardó: no se borra nada y el editor sigue abierto.
      console.error("feed: no se pudo guardar la edición", err.code);
      setEditError(t("feed.saveEditError"));
      setEditSaving(false);
      return;
    }
    // Ya guardado: recién ahora se borran de Storage las fotos quitadas.
    editUploaderRef.current?.deleteRemoved(editImages);
    setEditSaving(false);
    await Promise.all(
      newlyMentioned.map((uid) =>
        notify(uid, {
          type: "mention",
          fromUid: currentUid,
          fromName: myProfile?.displayName || "Alguien",
          fromIdentity: myProfile?.identity || "",
          postId: post.id,
        })
      )
    );
    setEditing(false);
    editMention.closeMentions();
  };

  const handleDelete = async () => {
    if (!window.confirm(t("feed.deleteConfirm"))) return;
    await deleteDoc(doc(db, "posts", post.id));
    // Punto 116: y sus fotos guardadas en este teléfono (wallImages.js).
    wallPhotoStore.deleteGroup(currentUid, postGroup(post.id));
  };

  // Punto 101: un post con video solo se muestra a los demás cuando la
  // Cloud Function lo aprobó (hasta entonces no tiene links: nadie más
  // podría verlo igual). El autor sí lo ve, con "Procesando…".
  if (post.video && post.video.status !== "approved" && !isMine) return null;

  // Punto 150: el autor y el menú van sobre la esquina de lo que se muestre
  // (la foto, el video o la hoja), después en el DOM para quedar encima.
  const head = (
    <>
      <div style={styles.author}>
        <IdentityAvatar
          uid={post.authorId}
          name={post.authorName || post.authorIdentity}
          // El dibujo sale del perfil de hoy, también en publicaciones viejas
          // (fase 4); el texto de abajo sigue siendo el de cuando publicó.
          identity={author ? author.identity : post.authorIdentity}
          symbol={author?.symbol}
          photoURL={author?.photoURL}
          size="post"
          shadow="0 0 0 2px var(--post-halo, var(--bg)), var(--post-drop)"
          onClick={() => onOpenProfile(post.authorId)}
          // Punto 66: el destello solo avisa que hay momentos sin ver;
          // tocar sigue llevando al perfil (se abren desde la tira o
          // desde el avatar grande del perfil).
          momentRing={getMomentState(post.authorId) === "unseen" ? "unseen" : null}
        />
        <button type="button" style={styles.authorPill} onClick={() => onOpenProfile(post.authorId)}>
          <span style={styles.authorName}>
            <span style={styles.oneLine}>{post.authorName}</span>
            {authorIsVerified && <VerifiedBadge size="sm" />}
          </span>
          <span style={{ ...styles.oneLine, ...styles.authorSub }}>
            {[post.authorIdentity, timeAgo(post.createdAt, t)].filter(Boolean).join(" · ")}
          </span>
        </button>
      </div>
      {!editing && (
        <div style={styles.menuCorner}>
          {isMine ? (
            <OwnPostMenu onEdit={startEdit} onDelete={handleDelete} />
          ) : (
            <ReportButton
              targetType="post"
              targetId={post.id}
              currentUid={currentUid}
              blockUid={post.authorId}
              menuButtonStyle={styles.menuDots}
            />
          )}
        </div>
      )}
    </>
  );
  const videoReady = isVideoReady(post.video);
  const openViewer = (index, slotId = null, withComments = false) =>
    setViewer({ index, slotId, comments: withComments });
  const videoTall = videoReady && isTall(videoRatio(post.video));
  const videoBox = (children) => (
    <div
      className="pt-post-media"
      data-tall={videoTall || undefined}
      style={{ "--r": videoRatio(post.video) }}
    >
      <PostVideo
        postId={post.id}
        video={post.video}
        onOpen={editing ? undefined : (slotId) => openViewer(0, slotId)}
      />
      {videoTall && !editing && <MoreMark />}
      {children}
    </div>
  );
  const text = post.text ? renderPostText(post.text, allUsers, onHashtagClick, onOpenProfile) : null;
  const hasMedia = videoReady || images.length > 0;

  // Con foto o video, los comentarios se abren en la pantalla completa, con
  // la imagen a la vista. Solo texto (o editando): en su hoja, debajo.
  const handleCommentsButton = () => {
    if (!hasMedia || editing || commentsOpen) {
      setCommentsOpen((v) => !v);
      return;
    }
    const slot = postRef.current.querySelector("[data-video-slot]");
    openViewer(0, slot ? slot.dataset.videoSlot : null, true);
  };

  // Desde la pantalla completa, ir a otro lado la cierra.
  const leaveTo = (go) => (target) => {
    setViewer(null);
    go(target);
  };

  const likeArt = (size) => (
    <span style={{ position: "relative" }}>
      <span className={likePop ? "pt-like-pop" : undefined} style={{ display: "block" }}>
        {myReaction ? (
          <ReactionArt type={myReaction} identity={myProfile?.identity} symbol={myProfile?.symbol} size={size} />
        ) : (
          <IdentitySymbol identity={myProfile?.identity} symbol={myProfile?.symbol} size={size} muted />
        )}
      </span>
      {likePop &&
        LIKE_DOTS.map((angle, i) => (
          <span
            key={angle}
            className="pt-like-dot"
            style={{ "--a": `${angle}deg`, background: i % 2 ? "var(--accent)" : "var(--accent2)" }}
          />
        ))}
    </span>
  );

  const commentsProps = {
    post,
    comments,
    draft: commentText,
    setDraft: setCommentText,
    currentUid,
    myProfile,
    allUsers,
  };

  const viewerOpen = !!viewer && hasMedia && !editing;
  // En la pantalla completa van adentro de ella, para quedar encima.
  const sheets = (
    <>
      {reactionsOpen && reactionCount > 0 && (
        <ReactionsListModal
          reactions={post.reactions}
          currentUid={currentUid}
          myProfile={myProfile}
          onClose={() => setReactionsOpen(false)}
          onOpenProfile={viewerOpen ? leaveTo(onOpenProfile) : onOpenProfile}
        />
      )}
      {shareOpen && <SharePostModal post={post} currentUid={currentUid} onClose={() => setShareOpen(false)} />}
    </>
  );

  return (
    <div ref={postRef} className="pt-post">
      {editing ? (
        <div style={styles.sheet}>
          <div style={{ position: "relative" }}>
            <textarea
              ref={editMention.inputRef}
              style={styles.editTextarea}
              value={editText}
              onChange={(e) => editMention.handleMentionChange(e, setEditText)}
            />
            {editMention.mentionOpen && (
              <MentionSuggestions
                suggestions={editMention.mentionSuggestions}
                onSelect={(u) => editMention.selectMention(u, editText, setEditText)}
              />
            )}
          </div>
          {/* Punto 116 (paso 9): las fotos del post, con la ✕ en cada una
              y "+" para agregar (hasta 4, como al publicar). Un post con
              video no lleva fotos: el video se ve igual, sin editarse. */}
          {videoReady ? (
            videoBox()
          ) : post.video ? (
            <PostVideo postId={post.id} video={post.video} />
          ) : (
            <MultiImageUploader
              ref={editUploaderRef}
              basePath={`postImages/${currentUid}/${post.id}`}
              images={editImages}
              onChange={setEditImages}
              maxImages={4}
              maxSize={1024}
              withFilters
              sizeInName
            />
          )}
          {editError && <p style={styles.editError}>{editError}</p>}
          <div style={styles.editRow}>
            <button className="pt-relief" style={styles.smallBtn} onClick={handleSaveEdit} disabled={editSaving}>
              {t("feed.save")}
            </button>
            <button style={styles.smallBtnGhost} onClick={cancelEdit} disabled={editSaving}>
              {t("feed.cancelEdit")}
            </button>
          </div>
          {head}
        </div>
      ) : hasMedia ? (
        // Fotos: PostPhotos reserva el lugar antes de que carguen, solo baja
        // las que están por verse y deja reintentar si falla.
        videoReady ? (
          videoBox(head)
        ) : (
          <PostPhotos
            acc={currentUid}
            postId={post.id}
            images={images}
            onOpen={(i) => openViewer(i)}
            head={head}
          />
        )
      ) : (
        <div style={styles.sheet}>
          {text && (
            <p style={{ ...styles.postText, ...styles.soloText(post.text.length <= SOLO_BIG_CHARS) }}>{text}</p>
          )}
          {/* Un video en proceso o rechazado (solo llega aquí su autor). */}
          {post.video && <PostVideo postId={post.id} video={post.video} />}
          {head}
        </div>
      )}

      <div style={styles.actionsRow}>
        <div style={styles.actionsPill}>
          <div ref={reactionRef} style={styles.reactionWrapper} {...reactionTriggerProps}>
            <button
              type="button"
              style={styles.actionBtn(!!myReaction)}
              onClick={handleQuickReact}
              aria-label={reactionCount ? `${t("feed.like")}, ${reactionCount}` : t("feed.like")}
              aria-pressed={!!myReaction}
            >
              {likeArt()}
              {reactionCount > 0 && reactionCount}
            </button>
            {pickerOpen && (
              // bottom: "100%" pega el borde inferior del selector justo al
              // borde superior del botón (cero espacio entre los dos), para
              // que mover el mouse de uno a otro no pase por una "zona
              // muerta" fuera de ambos que dispare el cierre por accidente.
              <ReactionPicker
                renderIcon={(type) => (
                  <ReactionArt type={type} identity={myProfile?.identity} symbol={myProfile?.symbol} size={32} />
                )}
                myReaction={myReaction}
                onSelect={(type) => {
                  setMyReaction(type);
                  setPickerOpen(false);
                }}
                style={{ bottom: "100%", left: 0 }}
              />
            )}
          </div>
          {reactionCount > 0 && (
            <button
              type="button"
              style={{ ...styles.actionBtn(false), padding: "0 6px 0 0" }}
              onClick={() => setReactionsOpen(true)}
              aria-label={t("feed.seeReactions")}
              title={t("feed.seeReactions")}
            >
              <ReactionStack reactions={post.reactions} />
            </button>
          )}
        </div>
        <div style={styles.actionsPill}>
          <button
            type="button"
            style={styles.actionBtn(commentsOpen)}
            onClick={handleCommentsButton}
            aria-label={commentCount > 0 ? `${t("feed.comment")}, ${commentCount}` : t("feed.comment")}
            aria-expanded={commentsOpen}
            title={t("feed.comment")}
          >
            <LineIcon name="comment" />
            {commentCount > 0 && commentCount}
          </button>
          <button
            type="button"
            style={styles.actionBtn(false)}
            onClick={() => setShareOpen(true)}
            aria-label={t("feed.sharePost")}
            title={t("feed.sharePost")}
          >
            <LineIcon name="share" />
          </button>
          <button
            type="button"
            style={styles.actionBtn(saved)}
            onClick={toggleSave}
            aria-label={t(saved ? "feed.unsavePost" : "feed.savePost")}
            title={t(saved ? "feed.unsavePost" : "feed.savePost")}
          >
            <LineIcon name="save" filled={saved} />
          </button>
        </div>
      </div>

      {hasMedia && !editing && text && <PostCaption text={post.text}>{text}</PostCaption>}

      {!viewerOpen && sheets}

      {commentsOpen && (
        <div style={styles.commentsSheet}>
          <PostComments {...commentsProps} onOpenProfile={onOpenProfile} />
        </div>
      )}

      {viewerOpen && (
        <PostFullscreen
          post={post}
          images={images}
          slotId={viewer.slotId}
          startIndex={viewer.index}
          currentUid={currentUid}
          myProfile={myProfile}
          postRef={postRef}
          text={
            post.text
              ? renderPostText(post.text, allUsers, leaveTo(onHashtagClick), leaveTo(onOpenProfile))
              : null
          }
          like={{
            mine: myReaction,
            count: reactionCount,
            art: likeArt,
            quick: () => setMyReaction(myReaction ? null : "like"),
            pick: setMyReaction,
          }}
          commentCount={commentCount}
          saved={saved}
          onSave={toggleSave}
          onShare={() => setShareOpen(true)}
          onSeeReactions={() => setReactionsOpen(true)}
          commentsOpen={viewer.comments}
          onCommentsOpen={(open) => setViewer((v) => (v ? { ...v, comments: open } : v))}
          comments={<PostComments {...commentsProps} onOpenProfile={leaveTo(onOpenProfile)} inPanel />}
          sheets={sheets}
          sheetOpen={shareOpen || (reactionsOpen && reactionCount > 0)}
          onCloseSheets={() => {
            setShareOpen(false);
            setReactionsOpen(false);
          }}
          onOpenProfile={leaveTo(onOpenProfile)}
          onClose={() => setViewer(null)}
        />
      )}
    </div>
  );
}

// Punto 101: borrador del editor del Muro (texto, fotos ya subidas e id del
// próximo post) guardado fuera del componente, porque el Muro se desmonta
// al ir a otra sección y antes el texto se perdía (y las fotos ya subidas
// quedaban huérfanas en Storage). Igual que el video (videoJob.js): solo en
// memoria, al recargar la página se pierde. Es de UNA cuenta: si entra
// otra (uid distinto), se descarta.
const composerDraft = { uid: null, text: "", images: [], postId: null };

// Punto 87: el filtro del muro (feedTab) y el hashtag elegido
// (activeHashtag) viven en App.js y llegan como props, así no se pierden al
// ir a otra pestaña y volver (el muro se desmonta al cambiar de pantalla).
// Solo en memoria durante la sesión: al recargar vuelven a "todos"/null.
export default function Feed({
  onOpenProfile,
  onOpenGroup,
  onOpenEvent,
  feedTab,
  setFeedTab,
  activeHashtag,
  setActiveHashtag,
}) {
  const { t } = useLanguage();
  const [currentUid, setCurrentUid] = useState(null);
  // Tu perfil en vivo, de AllUsersContext (punto 70, commit 9c).
  const myProfile = useUserProfile(currentUid);
  const [text, setText] = useState(() => composerDraft.text);
  const [posting, setPosting] = useState(false);
  const [composerImages, setComposerImages] = useState(() => composerDraft.images);
  // Punto 101: el video del próximo post vive en videoJob.js (no aquí),
  // para que la compresión siga si la persona se va a otra sección. Un post
  // lleva fotos O un video.
  const videoJob = useVideoJob(VIDEO_DEST_FEED);
  const hasVideo = videoJob.status !== "idle";
  const videoBusy =
    videoJob.status === "working" || videoJob.status === "paused" || videoJob.status === "uploading";
  const [composerNotice, setComposerNotice] = useState("");
  // Punto 111: un solo botón "Foto / Video" (MediaPickButton.jsx) le pasa
  // lo elegido al uploader de fotos o al de video, que ya no muestran sus
  // propios botones. Se ve mientras quepan fotos y no haya un video en curso.
  const photoPickerRef = useRef(null);
  const videoPickerRef = useRef(null);
  const videoFree = videoJob.status === "idle" || (videoJob.status === "error" && !videoJob.canRetry);
  const showMediaButton = videoFree && composerImages.length < 4;
  const handlePickPhotos = (files) => {
    if (videoJob.status !== "idle") clearVideoJob(VIDEO_DEST_FEED);
    if (photoPickerRef.current) photoPickerRef.current.addFiles(files);
  };
  useEffect(() => {
    if (!hasVideo) setComposerNotice("");
  }, [hasVideo]);
  // Id del PRÓXIMO post a publicar, generado del lado del cliente (punto
  // 61): las fotos se suben a "postImages/{uid}/{postId}/img_N.jpg" ANTES
  // de que el post exista en Firestore, así que hace falta un id de
  // antemano — mismo problema y misma solución que "productId" en
  // CreateProductScreen.jsx (punto 59). Diferencia importante: ese
  // formulario se abre y cierra por producto, pero el composer del muro
  // es UNA sola instancia que vive todo el tiempo — así que este id se
  // "rota" a uno nuevo después de cada post exitoso (ver handlePost), si
  // no, el segundo post subiría sus fotos a la carpeta del primero y
  // pisaría sus archivos.
  const [composerPostId, setComposerPostId] = useState(
    () => composerDraft.postId || doc(collection(db, "posts")).id
  );
  // Borrador fuera del componente (ver composerDraft): se copia en cada cambio.
  useEffect(() => {
    composerDraft.text = text;
    composerDraft.images = composerImages;
    composerDraft.postId = composerPostId;
  }, [text, composerImages, composerPostId]);
  // Punto 101: cuando videoJob.js termina de publicar el post de este
  // borrador (aunque haya terminado con el Muro cerrado), se limpia el
  // editor y se rota el id, igual que después de un post normal.
  const publishedPostId = videoJob.status === "idle" ? videoJob.publishedId : null;
  useEffect(() => {
    if (!publishedPostId || publishedPostId !== composerPostId) return;
    setText("");
    setComposerImages([]);
    setComposerPostId(doc(collection(db, "posts")).id);
  }, [publishedPostId, composerPostId]);
  const allUsers = useAllUsers();
  // Mismos datos de allUsers (AllUsersContext, ver Mentions.jsx), como mapa
  // por uid para lookup O(1) por autor (antes era su propio onSnapshot
  // sobre toda la colección "users" — ver auditoría de rendimiento más abajo).
  const usersMap = useMemo(() => {
    const map = {};
    allUsers.forEach((u) => {
      map[u.uid] = u;
    });
    return map;
  }, [allUsers]);
  const { blockedByMe, blockedMe } = useMyBlocks(currentUid);
  const postMention = useMentionAutocomplete(allUsers, currentUid, blockedByMe, blockedMe);

  // Detecta sesión activa y trae tu propio perfil (nombre/identidad para firmar tus posts)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUid(user ? user.uid : null);
    });
    return unsub;
  }, []);

  // El borrador (y el video en preparación) son de una sola cuenta: si
  // entra otra en esta misma pestaña, se descartan.
  useEffect(() => {
    if (!currentUid) return;
    if (composerDraft.uid && composerDraft.uid !== currentUid) {
      setText("");
      setComposerImages([]);
      setComposerPostId(doc(collection(db, "posts")).id);
      clearVideoJob(VIDEO_DEST_FEED);
    }
    composerDraft.uid = currentUid;
  }, [currentUid]);

  // El feed, paginado y en vivo (punto 70, commit 9e): ver feedPosts.js.
  // Las consultas siguen exigiendo authorIsPrivate == false (o ser el
  // autor) para poder demostrarse ante firestore.rules (auditoría de
  // seguridad, 2026-07-28, hallazgo H2). Solo con sesión (punto 68).
  const {
    posts,
    loading: postsLoading,
    hasMore,
    loadingMore,
    loadMore,
    pageCount,
  } = useFeedPosts(currentUid);
  // Explorar ya no sale del feed cargado: su propio listener de los últimos
  // posts públicos, abierto solo mientras la pestaña está activa.
  const { pool: explorePool, loading: exploreLoading } = useExplorePool(
    currentUid,
    feedTab === "explorar"
  );

  // Punto 61: un post puede tener texto solo, imágenes solas, o ambos —
  // antes exigía texto sí o sí. "setDoc" con el id pre-generado
  // (composerPostId, ver el useState de arriba) en vez de "addDoc": las
  // fotos, si las hay, ya se subieron a "postImages/{uid}/{composerPostId}/
  // img_N.jpg" ANTES de este guardado (MultiImageUploader las sube apenas
  // se eligen, no recién al publicar), así que el documento tiene que
  // nacer con ese mismo id.
  const handlePost = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    // Punto 101: un post con video lo publica videoJob.js (sube y después
    // crea el post), para que siga aunque la persona cambie de sección. El
    // editor se limpia cuando el post ya existe (ver el efecto de
    // publishedPostId más abajo); mientras tanto queda bloqueado.
    if (hasVideo) {
      if (videoJob.status !== "ready") {
        setComposerNotice(t("video.notReady"));
        return;
      }
      if (!currentUid || !myProfile) return;
      // Punto 107, parte 5A: se revisa el límite ANTES de subir el video
      // (al crear el post se vuelve a revisar, en videoJob.js). Si no se
      // puede, el video y el texto quedan en el editor.
      setPosting(true);
      try {
        await prepareHourlyLimit(currentUid, "post");
      } catch (err) {
        if (err instanceof SendLimitError) {
          setComposerNotice(sendLimitMessage(t, err));
          return;
        }
        // Sin conexión u otro error al leer: sigue; videoJob.js avisa si falla.
      } finally {
        setPosting(false);
      }
      setComposerNotice("");
      postMention.closeMentions();
      publishVideo(VIDEO_DEST_FEED, {
        uid: currentUid,
        postId: composerPostId,
        fields: {
          authorName: myProfile.displayName || "Sin nombre",
          authorIdentity: myProfile.identity || "",
          text: trimmed,
          hashtags: extractHashtags(trimmed),
          mentionedUids: extractMentionedUids(trimmed, allUsers, currentUid),
          authorIsPrivate: myProfile.isPrivate || false,
          authorIsWallPrivate: myProfile.isWallPrivate || false,
        },
        notifyFrom: {
          fromName: myProfile.displayName || "Alguien",
          fromIdentity: myProfile.identity || "",
        },
      });
      return;
    }
    if ((!trimmed && composerImages.length === 0) || !currentUid || !myProfile) return;
    setPosting(true);
    setComposerNotice("");
    let published = false;
    try {
      const mentionedUids = extractMentionedUids(trimmed, allUsers, currentUid);
      // Punto 107, parte 5A: el post va junto con limits/{uid} (30 s entre
      // posts y 20 por hora). Si se rechaza, el texto y las fotos ya
      // subidas quedan en el editor para reintentar.
      const sendLimit = await prepareHourlyLimit(currentUid, "post");
      const batch = writeBatch(db);
      batch.set(doc(db, "posts", composerPostId), {
        authorId: currentUid,
        authorName: myProfile.displayName || "Sin nombre",
        authorIdentity: myProfile.identity || "",
        text: trimmed,
        imageUrls: composerImages,
        hashtags: extractHashtags(trimmed),
        mentionedUids,
        createdAt: serverTimestamp(),
        reactions: {},
        // Copia del momento de publicar — ver docstring de arriba (hallazgo H2).
        authorIsPrivate: myProfile.isPrivate || false,
        authorIsWallPrivate: myProfile.isWallPrivate || false,
      });
      batch.set(sendLimit.ref, sendLimit.data, { merge: true });
      await batch.commit();
      markSent("post");
      published = true;
      // Punto 116: el post ya quedó guardado: recién ahora se borran de
      // Storage las fotos quitadas con la ✕ antes de publicar. Si no se
      // publica (o falla), no se borra nada. En segundo plano.
      photoPickerRef.current?.deleteRemoved(composerImages);
      await Promise.all(
        mentionedUids.map((uid) =>
          notify(uid, {
            type: "mention",
            fromUid: currentUid,
            fromName: myProfile.displayName || "Alguien",
            fromIdentity: myProfile.identity || "",
            postId: composerPostId,
          })
        )
      );
      setText("");
      setComposerImages([]);
      // Rota a un id nuevo para el PRÓXIMO post — ver el comentario junto
      // al useState de composerPostId.
      setComposerPostId(doc(collection(db, "posts")).id);
      postMention.closeMentions();
    } catch (err) {
      console.error("post: no se pudo publicar", err.code || err.message);
      // Si el post ya se guardó y falló algo después (un aviso de mención),
      // no se dice "No se pudo publicar".
      if (!published) setComposerNotice(sendLimitMessage(t, err) || t("feed.postError"));
    } finally {
      setPosting(false);
    }
  };

  const { following: myFollowing } = useMyFollows();
  const visiblePosts = posts.filter((p) => {
    if (p.groupId) return false; // los posts de grupo solo se ven dentro del grupo
    if (p.authorId === currentUid) return true; // siempre ves tus propios posts
    const author = usersMap[p.authorId];
    if (author?.isPrivate) return false;
    if (isBlockedEitherWay(blockedByMe, blockedMe, p.authorId)) return false;
    return true;
  });

  const tabPosts =
    feedTab === "siguiendo"
      ? visiblePosts.filter((p) => myFollowing.includes(p.authorId))
      : visiblePosts;

  const finalPosts = activeHashtag
    ? tabPosts.filter((p) => (p.hashtags || []).includes(activeHashtag))
    : tabPosts;

  // EXPLORAR: candidatos = de gente que NO seguís (ni sos vos), excluyendo
  // bloqueados en cualquier dirección, perfiles privados Y muro privado —
  // esto último a propósito distinto de "Todos" (ver docstring más arriba).
  const exploreCandidates =
    feedTab === "explorar"
      ? explorePool.filter((p) => {
          if (p.groupId) return false; // los posts de grupo no aparecen en Explorar
          if (p.authorId === currentUid) return false;
          const author = usersMap[p.authorId];
          if (author?.isPrivate || author?.isWallPrivate) return false;
          if (isBlockedEitherWay(blockedByMe, blockedMe, p.authorId)) return false;
          if (myFollowing.includes(p.authorId)) return false;
          return true;
        })
      : [];

  const exploreFiltered = activeHashtag
    ? exploreCandidates.filter((p) => (p.hashtags || []).includes(activeHashtag))
    : exploreCandidates;

  // Un pre-orden barato (solo reacciones, ya disponibles sin consultas
  // extra) para acotar a cuántas publicaciones les pedimos el conteo de
  // comentarios (EXPLORE_CANDIDATE_CAP) — evita una consulta por cada post
  // del muro entero a medida que crezca la cantidad de publicaciones.
  const EXPLORE_CANDIDATE_CAP = 60;
  const roughRanked = [...exploreFiltered]
    .sort((a, b) => {
      const rA = Object.keys(a.reactions || {}).length;
      const rB = Object.keys(b.reactions || {}).length;
      if (rB !== rA) return rB - rA;
      const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      return tB - tA;
    })
    .slice(0, EXPLORE_CANDIDATE_CAP);

  const commentCounts = useCommentCounts(roughRanked.map((p) => p.id));
  const explorePosts = rankByPopularity(roughRanked, commentCounts);

  // Tendencias y sugerencias solo se muestran en Explorar: salen de los
  // mismos últimos posts públicos (más los tuyos ya cargados del feed).
  const trendingHashtags = getTrendingHashtags(
    explorePool.filter((p) => {
      if (p.groupId) return false;
      if (p.authorId === currentUid) return true;
      if (usersMap[p.authorId]?.isPrivate) return false;
      return !isBlockedEitherWay(blockedByMe, blockedMe, p.authorId);
    })
  );
  const authorHashtagMap = buildAuthorHashtagMap([...explorePool, ...posts]);

  // "Grupos" y "Eventos" reemplazan por completo el feed de posts (lista de
  // grupos/eventos en su lugar) — ocultan composer, hashtags, skeletons y
  // la lista de PostCard, que solo tienen sentido en Todos/Siguiendo/Explorar.
  const isSpecialTab = feedTab === "grupos" || feedTab === "eventos";
  const isPagedTab = !isSpecialTab && feedTab !== "explorar";
  const listLoading = feedTab === "explorar" ? exploreLoading : postsLoading;

  // Relleno automático (punto 70, commit 9e): si los filtros del cliente
  // (bloqueos, posts de grupo, "Siguiendo", hashtag) dejan pocos posts a la
  // vista, carga sola hasta AUTO_FILL_PAGES páginas; de ahí en más, solo al
  // llegar al final (IntersectionObserver) o con el botón "Cargar más".
  const AUTO_FILL_PAGES = 3;
  const AUTO_FILL_MIN = 10;
  const shownCount = finalPosts.length;
  useEffect(() => {
    if (!isPagedTab || postsLoading || !hasMore || loadingMore) return;
    if (pageCount < AUTO_FILL_PAGES && shownCount < AUTO_FILL_MIN) loadMore();
  }, [isPagedTab, postsLoading, hasMore, loadingMore, pageCount, shownCount, loadMore]);

  // El observer solo avisa cuando el final ENTRA en pantalla: si una página
  // no agrega nada visible, no encadena cargas solas, queda el botón.
  const sentinelRef = useRef(null);
  const showPager = isPagedTab && !postsLoading && hasMore;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!showPager || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMore();
      },
      { rootMargin: "400px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [showPager, loadMore]);
  const peopleSuggestions = getPeopleSuggestions(
    Object.entries(usersMap).map(([uid, data]) => ({ uid, ...data })),
    currentUid,
    myProfile,
    myFollowing,
    authorHashtagMap,
    blockedByMe,
    blockedMe
  );

  if (!currentUid) {
    return (
      <div style={styles.wrapper}>
        <div style={styles.column}>
          <p style={styles.loginNotice}>{t("feed.loginNotice")}</p>
        </div>
      </div>
    );
  }

  let emptyMessage = t("feed.emptyDefault");
  if (activeHashtag) emptyMessage = t("feed.emptyHashtag", { hashtag: activeHashtag });
  else if (feedTab === "siguiendo") emptyMessage = t("feed.emptyFollowing");

  return (
    <div style={styles.wrapper}>
      <div style={styles.column}>
        <div style={styles.weatherRow}>
          <WeatherWidget />
        </div>

        {!isSpecialTab && <MomentsStrip currentUid={currentUid} myProfile={myProfile} />}

        {feedTab !== "explorar" && !isSpecialTab && (
          <form style={styles.composer} onSubmit={handlePost}>
            <div style={{ position: "relative" }}>
              <textarea
                ref={postMention.inputRef}
                style={styles.textarea}
                placeholder={t("feed.composerPlaceholder")}
                value={text}
                disabled={videoJob.status === "uploading"}
                onChange={(e) => postMention.handleMentionChange(e, setText)}
              />
              {postMention.mentionOpen && (
                <MentionSuggestions
                  suggestions={postMention.mentionSuggestions}
                  onSelect={(u) => postMention.selectMention(u, text, setText)}
                />
              )}
            </div>
            <div style={styles.composerImagesWrap}>
              <MultiImageUploader
                ref={photoPickerRef}
                basePath={`postImages/${currentUid}/${composerPostId}`}
                images={composerImages}
                onChange={setComposerImages}
                maxImages={4}
                maxSize={1024}
                withFilters
                sizeInName
                hideAddButton
              />
              <VideoPicker ref={videoPickerRef} disabled={posting} hideAddButton />
              {showMediaButton && (
                <div style={composerImages.length > 0 || hasVideo ? styles.composerVideoWrap : undefined}>
                  <MediaPickButton
                    photoCount={composerImages.length}
                    maxPhotos={4}
                    disabled={posting}
                    onPhotos={handlePickPhotos}
                    onVideo={(file) => videoPickerRef.current && videoPickerRef.current.pickFile(file)}
                  />
                </div>
              )}
              {composerNotice && <p style={styles.composerNotice}>{composerNotice}</p>}
            </div>
            <button
              type="submit"
              className="pt-relief"
              style={styles.postBtn}
              disabled={posting || videoBusy}
            >
              {posting ? t("feed.posting") : t("feed.postButton")}
            </button>
            <div style={{ clear: "both" }} />
          </form>
        )}

        <div style={styles.tabsRow}>
          <button className="pt-relief" style={styles.tabBtn(feedTab === "todos")} onClick={() => setFeedTab("todos")}>
            {t("feed.tabAll")}
          </button>
          <button
            className="pt-relief"
            style={styles.tabBtn(feedTab === "siguiendo")}
            onClick={() => setFeedTab("siguiendo")}
          >
            {t("feed.tabFollowing")}
          </button>
          <button
            className="pt-relief"
            style={styles.tabBtn(feedTab === "explorar")}
            onClick={() => setFeedTab("explorar")}
          >
            {t("feed.tabExplore")}
          </button>
          <button
            className="pt-relief"
            style={styles.tabBtn(feedTab === "grupos")}
            onClick={() => setFeedTab("grupos")}
          >
            {t("feed.tabGroups")}
          </button>
          <button
            className="pt-relief"
            style={styles.tabBtn(feedTab === "eventos")}
            onClick={() => setFeedTab("eventos")}
          >
            {t("feed.tabEvents")}
          </button>
        </div>

        {feedTab === "grupos" && <Groups onOpenGroup={onOpenGroup} />}
        {feedTab === "eventos" && <Events onOpenEvent={onOpenEvent} />}

        {feedTab === "explorar" && (
          <>
            <TrendingHashtags
              hashtags={trendingHashtags}
              activeHashtag={activeHashtag}
              onSelect={setActiveHashtag}
            />
            <PeopleSuggestions
              suggestions={peopleSuggestions}
              currentUid={currentUid}
              myProfile={myProfile}
              onOpenProfile={onOpenProfile}
            />
          </>
        )}

        {!isSpecialTab && activeHashtag && (
          <div style={styles.hashtagFilterChip}>
            #{activeHashtag}
            <span
              style={styles.hashtagFilterClose}
              onClick={() => setActiveHashtag(null)}
            >
              ✕
            </span>
          </div>
        )}

        {!isSpecialTab && listLoading && (
          <>
            <PostSkeleton />
            <PostSkeleton />
            <PostSkeleton />
          </>
        )}

        {!isSpecialTab && !listLoading && feedTab === "explorar" && explorePosts.length === 0 && (
          <p style={styles.empty}>{t("explore.emptyFeed")}</p>
        )}

        {isPagedTab && !postsLoading && finalPosts.length === 0 && !hasMore && (
          <p style={styles.empty}>{emptyMessage}</p>
        )}

        {!isSpecialTab &&
          !listLoading &&
          (feedTab === "explorar" ? explorePosts : finalPosts).map((p) => (
            <PostCard
              key={p.id}
              post={p}
              currentUid={currentUid}
              myProfile={myProfile}
              onOpenProfile={onOpenProfile}
              onHashtagClick={setActiveHashtag}
            />
          ))}

        {showPager && (
          <div ref={sentinelRef} style={styles.loadMoreRow}>
            <button style={styles.loadMoreBtn} onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? t("feed.loadingMore") : t("feed.loadMore")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
