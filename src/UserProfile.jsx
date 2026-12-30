import React, { useEffect, useState } from "react";
import { auth, db } from "./firebase";
import { useAllUsersReady, useUserProfile } from "./AllUsersContext";
import { useFollowUids, useMyFollows } from "./FollowsContext";
import { onAuthStateChanged } from "firebase/auth";
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { followUser, unfollowUser } from "./follows";
import { IdentityAvatar } from "./IdentityParts";
import { PostCard } from "./Feed";
import { notify, formatMonthYear } from "./utils";
import FollowListModal from "./FollowListModal";
import ProfileAbout from "./ProfileAbout";
import ReportButton from "./ReportButton";
import ImageViewer from "./ImageViewer";
import MomentViewer from "./MomentViewer";
import { unlockMomentMusic } from "./useMomentMusic";
import { useMoments } from "./MomentsContext";
import VerifiedBadge from "./VerifiedBadge";
import { isEffectivelyOnline, canSeeOnlineStatus, usePresence } from "./presence";
import { unblockUser, useMyBlocks, isBlockedEitherWay } from "./Blocks";
import { useLanguage } from "./LanguageContext";

/*
  UserProfile
  -----------
  Perfil público de cualquier usuario: avatar grande, nombre, identidad,
  fecha de registro, contadores de seguidores/seguidos, sus publicaciones,
  y botón para seguir/dejar de seguir (nunca en tu propio perfil).

  Reglas de visibilidad:
  - Si hay bloqueo en cualquiera de las dos direcciones (mismo criterio que
    ya se usa en Chat.jsx y Feed.jsx para ocultar contactos/posts), el
    perfil no se puede ver en absoluto.
  - Si el perfil es privado (isPrivate) y no eres tú, se muestra lo mínimo
    (avatar, nombre, identidad) con un aviso, sin publicaciones, sin la
    sección "Acerca de" y, desde el punto 82, sin contadores ni listas de
    seguidores/seguidos ("🔒 Perfil privado" en su lugar).
  - El puntito de "en línea" sobre el avatar (ver presence.js) respeta esa
    misma privacidad: si el perfil es privado, solo se muestra si hay
    seguimiento MUTUO entre vos y esa persona (`canSeeOnlineStatus`) — a
    quien no te sigue y no seguís, no le mostrás si estás conectado o no.
    Desde el commit 9g lo hacen cumplir las reglas de presence/{uid}; acá
    solo se escucha si `canSeeOnlineStatus` lo permite y no hay bloqueo,
    para no pedir algo que el servidor va a rechazar.

  Seguir vive en "follows/{followerUid}_{followedUid}" (fuga B, punto 82;
  ver follows.js y FollowsContext.jsx), igual que los bloqueos viven en
  "blocks/{blockerUid}_{blockedUid}" (ver Blocks.js): no en un arreglo
  dentro de users/{uid}, que lee cualquier autenticado, para que nadie
  pueda leer a quién sigue un perfil privado. Los contadores se derivan en
  vivo de esas filas, no se guardan aparte.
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
  backBtn: {
    background: "none",
    border: "1px solid var(--border)",
    borderRadius: "999px",
    padding: "8px 16px",
    color: "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
    marginBottom: "18px",
  },
  header: {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "22px",
    boxShadow: "0 8px 26px rgba(var(--shadow-rgb), 0.2)",
    padding: "30px 22px",
    textAlign: "center",
    marginBottom: "22px",
  },
  name: {
    fontFamily: "var(--font-display)",
    fontSize: "21px",
    fontWeight: 700,
    margin: "14px 0 0",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
  },
  identity: {
    fontSize: "14px",
    color: "var(--text-muted)",
    margin: "2px 0 0",
  },
  bioText: {
    fontSize: "13px",
    color: "var(--text)",
    lineHeight: 1.4,
    margin: "10px 0 0",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
  joined: {
    fontSize: "12px",
    color: "var(--text-muted)",
    margin: "8px 0 0",
  },
  countsRow: {
    display: "flex",
    justifyContent: "center",
    gap: "36px",
    margin: "18px 0 4px",
  },
  countItem: { cursor: "pointer" },
  countNumber: { fontSize: "17px", fontWeight: 700, margin: 0 },
  countLabel: { fontSize: "12px", color: "var(--text-muted)", margin: "2px 0 0" },
  // Punto 66: con momentos activos, la foto de perfil en grande se abre
  // desde acá (tocar el avatar abre los momentos).
  viewPhotoBtn: (hover) => ({
    display: "block",
    margin: "8px auto 0",
    background: "none",
    border: "none",
    padding: "2px 6px",
    fontSize: "12px",
    fontFamily: "var(--font-body)",
    color: hover ? "var(--accent)" : "var(--text-muted)",
    textDecoration: "underline",
    cursor: "pointer",
  }),
  followBtn: (following) => ({
    marginTop: "18px",
    padding: "10px 26px",
    borderRadius: "999px",
    border: following ? "1px solid var(--border)" : "none",
    background: following ? "transparent" : "var(--gradient-primary)",
    boxShadow: following ? undefined : "var(--button-shine)",
    // --on-primary: texto sobre --gradient-primary (punto 83).
    color: following ? "var(--text-muted)" : "var(--on-primary)",
    fontSize: "13px",
    fontWeight: 700,
    cursor: "pointer",
  }),
  notice: {
    textAlign: "center",
    color: "var(--text-muted)",
    fontSize: "14px",
    padding: "30px 20px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "20px",
    boxShadow: "0 6px 20px rgba(var(--shadow-rgb), 0.18)",
  },
  unblockBtn: {
    marginTop: "14px",
    padding: "9px 20px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text-muted)",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  },
};

export default function UserProfile({ uid, onBack, onOpenProfile }) {
  const { t } = useLanguage();
  const [currentUid, setCurrentUid] = useState(null);
  // Tu perfil en vivo, de AllUsersContext (punto 70, commit 9c).
  const myProfile = useUserProfile(currentUid);
  // El perfil que se mira, también de AllUsersContext (punto 70, commit
  // 9c): antes, un listener sobre users/{uid} que cada latido de presencia
  // volvía a leer.
  const profileUser = useUserProfile(uid);
  const profileLoading = !useAllUsersReady();
  const [posts, setPosts] = useState([]);
  const [followModal, setFollowModal] = useState(null); // null | "followers" | "following"
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);
  const [momentsOpen, setMomentsOpen] = useState(false);
  const [viewPhotoHover, setViewPhotoHover] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setCurrentUid(u ? u.uid : null));
    return unsub;
  }, []);

  // Hallazgo H1: los datos personales viven en users/{uid}/private/data,
  // que solo el dueño puede leer — así que solo se piden si es tu propio
  // perfil, para que "Acerca de" muestre lo mismo que en AuthProfile.jsx.
  const [myPrivateData, setMyPrivateData] = useState(null);
  useEffect(() => {
    if (!uid || uid !== currentUid) {
      setMyPrivateData(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, "users", uid, "private", "data"),
      (snap) => setMyPrivateData(snap.exists() ? snap.data() : null),
      () => setMyPrivateData(null)
    );
    return unsub;
  }, [uid, currentUid]);

  const isMe = uid === currentUid;
  const { blockedByMe, blockedMe } = useMyBlocks(currentUid);
  const isBlocked = isBlockedEitherWay(blockedByMe, blockedMe, uid);
  const isPrivateForMe = !!profileUser?.isPrivate && !isMe;
  // Contadores de follows/ (fuga B, punto 82). En un perfil privado ajeno
  // ni se piden (uid null): se ocultan, mismo criterio que "Acerca de".
  const countsUid = isPrivateForMe ? null : uid;
  const followersCount = useFollowUids(countsUid, "followers").uids.length;
  const followingCount = useFollowUids(countsUid, "following").uids.length;
  const { following: myFollowing, followers: myFollowers } = useMyFollows();
  // isWallPrivate es independiente de isPrivate: solo oculta la lista de
  // publicaciones (el resto del perfil sigue visible), mientras que
  // isPrivate ya ocultaba el muro además de otras cosas (chat, feed
  // principal). El dueño del perfil (isMe) siempre ve su propio muro.
  const isWallPrivateForMe = !!profileUser?.isWallPrivate && !isMe;
  const isWallHidden = isPrivateForMe || isWallPrivateForMe;
  // Punto 66: momentos de este perfil. MomentsContext ya aplica el mismo
  // criterio que firestore.rules (privado, seguidores, bloqueos), así que
  // un estado distinto de null siempre se puede abrir.
  const { getMomentState } = useMoments();
  const momentState = getMomentState(uid);

  useEffect(() => {
    if (!uid || isBlocked || isWallHidden) {
      setPosts([]);
      return;
    }
    // Auditoría de seguridad (2026-07-28, hallazgo H2): firestore.rules
    // ahora exige authorIsPrivate == false O ser el autor para leer un
    // post. Viendo tu PROPIO perfil (isMe), "authorId == uid" ya equivale
    // a "authorId == request.auth.uid" y esa consulta sola alcanza — pero
    // viendo el perfil de OTRA persona hace falta agregar
    // where("authorIsPrivate","==",false) para que la consulta sea
    // demostrable ante Firestore (si no, se rechazaría entera). Como acá
    // arriba ya se cortó temprano si el perfil ajeno es privado
    // (isWallHidden), este filtro nunca esconde nada que antes se
    // mostrara — solo hace la MISMA restricción real del lado del servidor.
    const q = isMe
      ? query(collection(db, "posts"), where("authorId", "==", uid))
      : query(
          collection(db, "posts"),
          where("authorId", "==", uid),
          where("authorIsPrivate", "==", false)
        );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setPosts(list);
      },
      () => setPosts([])
    );
    return unsub;
  }, [uid, isBlocked, isWallHidden, isMe]);

  const isFollowing = myFollowing.includes(uid);
  const canSeeOnline = canSeeOnlineStatus(profileUser, uid, currentUid, myFollowing, myFollowers);
  const presence = usePresence(canSeeOnline && !isBlocked ? uid : null);

  const handleUnblock = async () => {
    if (!currentUid) return;
    await unblockUser(currentUid, uid);
  };

  const handleToggleFollow = async () => {
    if (!currentUid || isMe) return;
    if (isFollowing) {
      await unfollowUser(currentUid, uid);
    } else {
      await followUser(currentUid, uid, myProfile?.isPrivate);
    }
    if (!isFollowing) {
      await notify(uid, {
        type: "follow",
        fromUid: currentUid,
        fromName: myProfile?.displayName || "Alguien",
        fromIdentity: myProfile?.identity || "",
      });
    }
  };

  if (profileLoading) {
    return (
      <div style={styles.wrapper}>
        <div style={styles.column}>
          <button style={styles.backBtn} onClick={onBack}>
            {t("userProfile.backLink")}
          </button>
          <p style={styles.notice}>{t("userProfile.loadingProfile")}</p>
        </div>
      </div>
    );
  }

  if (!profileUser) {
    return (
      <div style={styles.wrapper}>
        <div style={styles.column}>
          <button style={styles.backBtn} onClick={onBack}>
            {t("userProfile.backLink")}
          </button>
          <p style={styles.notice}>{t("userProfile.notFound")}</p>
        </div>
      </div>
    );
  }

  if (isBlocked) {
    // Si el bloqueo lo hiciste tú, te dejamos desbloquear desde aquí mismo.
    // Si te bloquearon a ti, dejamos el mensaje genérico: no revelamos quién bloqueó a quién.
    const iBlockedThem = blockedByMe.includes(uid);
    return (
      <div style={styles.wrapper}>
        <div style={styles.column}>
          <button style={styles.backBtn} onClick={onBack}>
            {t("userProfile.backLink")}
          </button>
          <div style={styles.notice}>
            <p style={{ margin: 0 }}>{t("userProfile.cannotView")}</p>
            {iBlockedThem && (
              <button style={styles.unblockBtn} onClick={handleUnblock}>
                {t("profile.unblock")}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.wrapper}>
      <div style={styles.column}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <button style={styles.backBtn} onClick={onBack}>
            {t("userProfile.backLink")}
          </button>
          {!isMe && currentUid && (
            <ReportButton targetType="user" targetId={uid} currentUid={currentUid} />
          )}
        </div>

        <div style={styles.header}>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <IdentityAvatar
              behind
              uid={uid}
              name={profileUser.displayName || profileUser.identity}
              identity={profileUser.identity}
              symbol={profileUser.symbol}
              photoURL={profileUser.photoURL}
              size="lg"
              online={isEffectivelyOnline(presence)}
              // Punto 66: con momentos activos, tocar el avatar los abre
              // (destello si hay alguno sin ver) y la foto en grande pasa
              // al botón de abajo.
              momentRing={momentState}
              onClick={
                momentState
                  ? () => {
                      unlockMomentMusic(); // punto 125: en el mismo toque (iPhone)
                      setMomentsOpen(true);
                    }
                  : undefined
              }
              // Punto 63: tocar la foto la abre en grande — salvo perfil
              // privado ajeno (isPrivateForMe). Con bloqueo este avatar ni
              // se dibuja (return temprano de arriba), y sin foto (o si no
              // cargó) Avatar no llama a onPhotoClick.
              onPhotoClick={isPrivateForMe || momentState ? undefined : () => setPhotoViewerOpen(true)}
            />
          </div>
          {momentState && profileUser.photoURL && !isPrivateForMe && (
            <button
              type="button"
              style={styles.viewPhotoBtn(viewPhotoHover)}
              onClick={() => setPhotoViewerOpen(true)}
              onMouseEnter={() => setViewPhotoHover(true)}
              onMouseLeave={() => setViewPhotoHover(false)}
            >
              {t("moments.viewProfilePhoto")}
            </button>
          )}
          <h1 style={styles.name}>
            {profileUser.displayName}
            {profileUser.isVerified && <VerifiedBadge size="md" />}
          </h1>
          <p style={styles.identity}>{profileUser.identity}</p>
          {profileUser.bio && <p style={styles.bioText}>{profileUser.bio}</p>}
          {profileUser.joinedAt && (
            <p style={styles.joined}>
              {t("profile.memberSince")} {formatMonthYear(profileUser.joinedAt, t)}
            </p>
          )}

          {isPrivateForMe ? (
            <div style={styles.countsRow}>
              <p style={styles.countLabel}>🔒 {t("profile.privateProfile")}</p>
            </div>
          ) : (
            <div style={styles.countsRow}>
              <div style={styles.countItem} onClick={() => setFollowModal("followers")}>
                <p style={styles.countNumber}>{followersCount}</p>
                <p style={styles.countLabel}>{t("profile.followers")}</p>
              </div>
              <div style={styles.countItem} onClick={() => setFollowModal("following")}>
                <p style={styles.countNumber}>{followingCount}</p>
                <p style={styles.countLabel}>{t("profile.following")}</p>
              </div>
            </div>
          )}

          {!isMe && currentUid && (
            <button className="pt-relief" style={styles.followBtn(isFollowing)} onClick={handleToggleFollow}>
              {isFollowing ? t("userProfile.unfollow") : t("userProfile.follow")}
            </button>
          )}

          {/* Detrás del chequeo de perfil privado (hallazgo H1): en un
              perfil privado, ni siquiera datingPreference se muestra. */}
          {!isPrivateForMe && <ProfileAbout profileUser={{ ...profileUser, ...(myPrivateData || {}) }} />}
        </div>

        {isPrivateForMe ? (
          <p style={styles.notice}>{t("userProfile.privateProfileNotice")}</p>
        ) : isWallPrivateForMe ? (
          <p style={styles.notice}>{t("userProfile.privateWallNotice")}</p>
        ) : posts.length === 0 ? (
          <p style={styles.notice}>{t("userProfile.noPosts")}</p>
        ) : (
          posts.map((p) => (
            <PostCard
              key={p.id}
              post={p}
              currentUid={currentUid}
              myProfile={myProfile}
              onOpenProfile={onOpenProfile}
            />
          ))
        )}
      </div>

      {momentsOpen && <MomentViewer authorUids={[uid]} onClose={() => setMomentsOpen(false)} />}

      {photoViewerOpen && profileUser.photoURL && !isPrivateForMe && (
        <ImageViewer
          // Punto 118: la grande (1080 px); una foto de antes solo tiene photoURL.
          images={[profileUser.photoLargeURL || profileUser.photoURL]}
          alt={profileUser.displayName || ""}
          preventSave
          onClose={() => setPhotoViewerOpen(false)}
        />
      )}

      {followModal && !isPrivateForMe && (
        <FollowListModal
          mode={followModal}
          targetUid={uid}
          currentUid={currentUid}
          myProfile={myProfile}
          onClose={() => setFollowModal(null)}
          onOpenProfile={onOpenProfile}
        />
      )}
    </div>
  );
}
