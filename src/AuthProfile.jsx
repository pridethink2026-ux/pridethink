import React, { useState, useEffect, useCallback, Suspense } from "react";
import { auth, db, clearLocalData } from "./firebase";
import { signOut, onAuthStateChanged } from "firebase/auth";
import { clearAvatarImages } from "./avatarImages";
import { clearChatImages } from "./chatImages";
import { clearWallImages } from "./wallImages";
import { clearMomentImages } from "./momentImages";
import {
  doc,
  setDoc,
  getDoc,
  getDocs,
  onSnapshot,
  collection,
  query,
  where,
  writeBatch,
  Timestamp,
  serverTimestamp,
} from "firebase/firestore";
import Avatar from "./Avatar";
import { IdentityAvatar, IdentitySymbol } from "./IdentityParts";
import { NO_SYMBOL, cleanSymbol, readSymbol } from "./identityStyles";
import MySymbolScreen from "./MySymbolScreen";
import ProfilePhotoUploader from "./ProfilePhotoUploader";
import ImageViewer from "./ImageViewer";
import { PostCard } from "./Feed";
import FollowListModal from "./FollowListModal";
import ProfileAbout from "./ProfileAbout";
import HiddenShopsSection from "./HiddenShopsSection";
import VerifiedBadge from "./VerifiedBadge";
import { useLanguage } from "./LanguageContext";
import { useUserProfile } from "./AllUsersContext";
import { useMyFollows } from "./FollowsContext";
import { useAutoplayVideos, setAutoplayEnabled } from "./feedVideo";
import { markOffline } from "./presence";
import { syncFollowsPrivacy } from "./follows";
import { unblockUser, useMyBlocks } from "./Blocks";
import { formatMonthYear, formatLongDate } from "./utils";
import { authStyles as styles, IdentityForm } from "./AuthForms";
import { lazyWithReload } from "./lazyLoad";
import { usePushStatus, disablePushOnLogout } from "./push";
import { clearAllMySeenMarks } from "./chatMessages";
import { getAppVersion } from "./serviceWorkerRegistration";

const MusicCredits = lazyWithReload(() => import(/* webpackChunkName: "music-credits" */ "./MusicCredits"));

/*
  AuthProfile
  -----------
  Tu perfil (pestaña "Perfil") y editar tu identidad. Entrar y registrarse
  viven aparte, en AuthScreen.jsx (punto 68, commit 7): Root.jsx solo
  muestra la app, y por lo tanto este perfil, con sesión y perfil creado.

  YA CONECTADO A FIREBASE (Auth + Firestore reales):
  - Auth real -> signOut (crear cuenta y entrar: AuthScreen.jsx)
  - Firestore write -> setDoc(doc(db, "users", uid), perfil) al editar
  - Firestore read  -> getDoc de users/{uid} y users/{uid}/private/data (loadOwnProfile)

  Ahora los datos SÍ persisten al recargar la página, y dos personas
  distintas (tú y tu socio) ven la misma base de datos real.
*/

// Auditoría de seguridad (2026-07-28, hallazgo H2): los posts guardan una
// COPIA de isPrivate/isWallPrivate en el momento de publicarse
// (authorIsPrivate/authorIsWallPrivate, ver el docstring de Feed.jsx) para
// que firestore.rules pueda validar la privacidad directo sobre el post,
// sin tener que leer el perfil del autor aparte. Esta copia queda
// desactualizada si no se sincroniza cuando el usuario cambia el toggle
// más tarde — este helper actualiza TODOS los posts existentes de ese
// usuario en lotes de hasta 500 (el máximo de un writeBatch), llamado
// desde handleTogglePrivacy/handleToggleWallPrivacy más abajo.
async function syncPostsPrivacyField(uid, fieldName, newValue) {
  const snap = await getDocs(query(collection(db, "posts"), where("authorId", "==", uid)));
  const allDocs = snap.docs;
  for (let i = 0; i < allDocs.length; i += 500) {
    const chunk = allDocs.slice(i, i + 500);
    const batch = writeBatch(db);
    chunk.forEach((d) => batch.update(d.ref, { [fieldName]: newValue }));
    await batch.commit();
  }
}

function BlockedUserRow({ uid, onUnblock }) {
  const { t } = useLanguage();
  // De AllUsersContext (punto 70, commit 9c), sin un listener por fila.
  const profile = useUserProfile(uid);

  return (
    <div style={styles.blockedRow}>
      <Avatar
        uid={uid}
        name={profile?.displayName || profile?.identity}
        identity={profile?.identity}
        photoURL={profile?.photoURL}
        size="sm"
      />
      <div style={styles.blockedInfo}>
        <p style={styles.blockedName}>{profile?.displayName || t("profile.defaultUser")}</p>
        <p style={styles.blockedIdentity}>{profile?.identity}</p>
      </div>
      <button style={styles.unblockBtn} onClick={() => onUnblock(uid)}>
        {t("profile.unblock")}
      </button>
    </div>
  );
}

// Punto 97: notificaciones push en ESTE dispositivo + "Mostrar el texto del
// mensaje" (de la persona, en private/data). Ver push.js.
function PushSettings({ uid, showText, onToggleShowText }) {
  const { t } = useLanguage();
  const push = usePushStatus(uid);
  const canToggle = push.support === "supported" && (push.enabled || push.permission !== "denied");
  const hint = push.error
    ? t(push.error === "no-sw" ? "push.errorNoSw" : "push.errorFailed")
    : push.support === "ios-install"
    ? t("push.hintIosInstall")
    : push.support === "ios-update"
    ? t("push.hintIosUpdate")
    : push.support === "unsupported"
    ? t("push.hintUnsupported")
    : push.enabled
    ? t("push.hintOn")
    : push.permission === "denied"
    ? t("push.hintDenied")
    : t("push.hintOff");
  const disabledLook = { opacity: 0.5, cursor: "default" };

  return (
    <>
      <div style={styles.privacyRow}>
        <div>
          <p style={{ ...styles.privacyText, margin: 0, fontWeight: 600 }}>{t("push.toggle")}</p>
          <p style={styles.privacyHint}>{hint}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={push.enabled}
          aria-label={t("push.toggle")}
          disabled={!canToggle || push.busy}
          style={!canToggle || push.busy ? { ...styles.toggle(push.enabled), ...disabledLook } : styles.toggle(push.enabled)}
          onClick={() => (push.enabled ? push.disable() : push.enable())}
        >
          <span style={styles.toggleDot(push.enabled)} />
        </button>
      </div>

      <div style={styles.privacyRow}>
        <div>
          <p style={{ ...styles.privacyText, margin: 0, fontWeight: 600 }}>{t("push.showText")}</p>
          <p style={styles.privacyHint}>{showText ? t("push.showTextOn") : t("push.showTextOff")}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={showText}
          aria-label={t("push.showText")}
          style={styles.toggle(showText)}
          onClick={() => onToggleShowText(!showText)}
        >
          <span style={styles.toggleDot(showText)} />
        </button>
      </div>
    </>
  );
}

// Punto 150, fase 4: "Mi símbolo" (ver MySymbolScreen.jsx).
function SymbolSetting({ user, uid, onSave }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const chosen = cleanSymbol(user.symbol);
  const name =
    chosen === NO_SYMBOL
      ? t("symbol.none")
      : t(`symbol.${readSymbol(user.identity, chosen).figure || "heart"}`);

  return (
    <div style={styles.privacyRow}>
      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        <IdentitySymbol identity={user.identity} symbol={chosen} size={36} />
        <div>
          <p style={{ ...styles.privacyText, margin: 0, fontWeight: 600 }}>{t("symbol.title")}</p>
          <p style={styles.privacyHint}>{chosen ? name : `${t("symbol.auto")}: ${name}`}</p>
        </div>
      </div>
      <button
        type="button"
        style={{ ...styles.chip(false), minHeight: "44px", flexShrink: 0 }}
        aria-label={`${t("symbol.change")}: ${t("symbol.title")}`}
        onClick={() => setOpen(true)}
      >
        {t("symbol.change")}
      </button>
      {open && (
        <MySymbolScreen
          user={user}
          uid={uid}
          onClose={close}
          onSave={(symbol) => {
            close();
            if (symbol !== chosen) onSave(symbol);
          }}
        />
      )}
    </div>
  );
}

function ProfileView({
  user,
  uid,
  onSaveSymbol,
  onLogout,
  onEdit,
  onTogglePrivacy,
  onToggleWallPrivacy,
  onToggleSoundMuted,
  onTogglePushShowText,
  onToggleReadReceipts,
  onUnblock,
  onOpenProfile,
  onOpenSaved,
  onOpenMusicCredits,
}) {
  const { language, setLanguage, t } = useLanguage();
  const { blockedByMe: blockedUsers } = useMyBlocks(uid);
  // Seguidores y seguidos de follows/ (fuga B, punto 82), de los dos
  // listeners que FollowsContext.jsx ya tiene abiertos para toda la app.
  // Tus seguidores incluyen a los privados: las reglas te dejan leer toda
  // fila que te nombra.
  const { following: myFollowing, followers: myFollowers } = useMyFollows();
  const followersCount = myFollowers.length;
  const [followModal, setFollowModal] = useState(null); // null | "followers" | "following"
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);
  const [profileTab, setProfileTab] = useState("info"); // "info" | "posts"
  const [myPosts, setMyPosts] = useState([]);
  const followingCount = myFollowing.length;
  const autoplayVideos = useAutoplayVideos();

  // Pestaña "Posts": TODOS tus propios posts, sin filtrar por
  // authorIsPrivate/authorIsWallPrivate (sos el dueño, siempre te ves a vos
  // mismo — mismo criterio que usa la regla de posts/{postId} en
  // firestore.rules y que UserProfile.jsx usa cuando isMe). Sin orderBy()
  // en la consulta a propósito (evita un índice compuesto); se ordena acá.
  useEffect(() => {
    if (!uid) return;
    const q = query(collection(db, "posts"), where("authorId", "==", uid));
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setMyPosts(list);
    });
    return unsub;
  }, [uid]);

  return (
    <div>
      <div style={styles.tabsRow}>
        <button style={styles.tabBtn(profileTab === "info")} onClick={() => setProfileTab("info")}>
          {t("profile.tabInfo")}
        </button>
        <button style={styles.tabBtn(profileTab === "posts")} onClick={() => setProfileTab("posts")}>
          {t("profile.tabPosts")}
        </button>
      </div>

      {profileTab === "info" && (
        <>
          {/* marginTop: lugar para el detalle más alto (sombrero, cuerno), que
              si no taparía las pestañas. */}
          <div style={{ ...styles.profileHeader, marginTop: "34px" }}>
            <IdentityAvatar
              behind
              uid={uid}
              name={user.displayName || user.identity}
              identity={user.identity}
              symbol={user.symbol}
              photoURL={user.photoURL}
              size="lg"
              // Tocar la foto la abre en grande (como en UserProfile.jsx,
              // punto 63). Cambiarla sigue siendo solo el botón de abajo
              // (ProfilePhotoUploader): tocar la foto nunca la cambia. Sin
              // foto (o si no cargó) Avatar no llama a onPhotoClick.
              onPhotoClick={() => setPhotoViewerOpen(true)}
            />
            <div>
              <h1 style={{ ...styles.title, fontSize: "20px", margin: 0, display: "flex", alignItems: "center", gap: "6px" }}>
                {user.displayName}
                {user.isVerified && <VerifiedBadge size="md" />}
              </h1>
              <p style={{ ...styles.subtitle, margin: 0 }}>{user.identity}</p>
              {user.bio && <p style={styles.bioText}>{user.bio}</p>}
            </div>
          </div>

          {/* Punto 58: único lugar de la app donde se cambia la foto de
              perfil — siempre la propia (el uploader recibe TU uid). */}
          <div style={styles.photoUploaderRow}>
            <ProfilePhotoUploader uid={uid} photoURL={user.photoURL} photoLargeURL={user.photoLargeURL} />
          </div>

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

          {followModal && (
            <FollowListModal
              mode={followModal}
              targetUid={uid}
              currentUid={uid}
              myProfile={user}
              onClose={() => setFollowModal(null)}
              onOpenProfile={onOpenProfile}
            />
          )}

          {photoViewerOpen && user.photoURL && (
            <ImageViewer
              // Punto 118: la grande (1080 px); una foto de antes solo tiene photoURL.
              images={[user.photoLargeURL || user.photoURL]}
              alt={user.displayName || ""}
              onClose={() => setPhotoViewerOpen(false)}
            />
          )}

          <div style={{ marginBottom: "24px" }}>
            <div style={styles.fieldRow}>
              <span style={styles.fieldLabel}>{t("profile.emailField")}</span>
              <span style={styles.fieldValue}>{auth.currentUser?.email}</span>
            </div>
            <div style={styles.fieldRow}>
              <span style={styles.fieldLabel}>{t("profile.identityField")}</span>
              <span style={styles.fieldValue}>{user.identity}</span>
            </div>
            {user.identityUpdatedAt && (
              <div style={styles.fieldRow}>
                <span style={styles.fieldLabel}>{t("profile.lastUpdated")}</span>
                <span style={styles.fieldValue}>{formatLongDate(user.identityUpdatedAt, t)}</span>
              </div>
            )}
            {user.joinedAt && (
              <div style={styles.fieldRow}>
                <span style={styles.fieldLabel}>{t("profile.memberSince")}</span>
                <span style={styles.fieldValue}>{formatMonthYear(user.joinedAt, t)}</span>
              </div>
            )}

            <SymbolSetting user={user} uid={uid} onSave={onSaveSymbol} />

            <div style={styles.privacyRow}>
              <div>
                <p style={{ ...styles.privacyText, margin: 0, fontWeight: 600 }}>
                  {t("profile.privateProfile")}
                </p>
                <p style={styles.privacyHint}>
                  {user.isPrivate ? t("profile.privateOn") : t("profile.privateOff")}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={!!user.isPrivate}
                aria-label={t("profile.privateProfile")}
                style={styles.toggle(!!user.isPrivate)}
                onClick={() => onTogglePrivacy(!user.isPrivate)}
              >
                <span style={styles.toggleDot(!!user.isPrivate)} />
              </button>
            </div>

            <div style={styles.privacyRow}>
              <div>
                <p style={{ ...styles.privacyText, margin: 0, fontWeight: 600 }}>
                  {t("profile.privateWall")}
                </p>
                <p style={styles.privacyHint}>{t("profile.privateWallHint")}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={!!user.isWallPrivate}
                aria-label={t("profile.privateWall")}
                style={styles.toggle(!!user.isWallPrivate)}
                onClick={() => onToggleWallPrivacy(!user.isWallPrivate)}
              >
                <span style={styles.toggleDot(!!user.isWallPrivate)} />
              </button>
            </div>

            {/* Punto 115: Leído (encendidas salvo que readReceipts sea false). */}
            <div style={styles.privacyRow}>
              <div>
                <p style={{ ...styles.privacyText, margin: 0, fontWeight: 600 }}>
                  {t("profile.readReceipts")}
                </p>
                <p style={styles.privacyHint}>
                  {user.readReceipts !== false ? t("profile.readReceiptsOn") : t("profile.readReceiptsOff")}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={user.readReceipts !== false}
                aria-label={t("profile.readReceipts")}
                style={styles.toggle(user.readReceipts !== false)}
                onClick={() => onToggleReadReceipts(user.readReceipts === false)}
              >
                <span style={styles.toggleDot(user.readReceipts !== false)} />
              </button>
            </div>

            <div style={styles.privacyRow}>
              <div>
                <p style={{ ...styles.privacyText, margin: 0, fontWeight: 600 }}>
                  {t("profile.muteSounds")}
                </p>
                <p style={styles.privacyHint}>
                  {user.soundMuted ? t("profile.muteSoundsOn") : t("profile.muteSoundsOff")}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={!!user.soundMuted}
                aria-label={t("profile.muteSounds")}
                style={styles.toggle(!!user.soundMuted)}
                onClick={() => onToggleSoundMuted(!user.soundMuted)}
              >
                <span style={styles.toggleDot(!!user.soundMuted)} />
              </button>
            </div>

            {/* Punto 101: se guarda en este dispositivo (feedVideo.js). */}
            <div style={styles.privacyRow}>
              <div>
                <p style={{ ...styles.privacyText, margin: 0, fontWeight: 600 }}>
                  {t("profile.autoplayVideos")}
                </p>
                <p style={styles.privacyHint}>
                  {autoplayVideos ? t("profile.autoplayVideosOn") : t("profile.autoplayVideosOff")}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoplayVideos}
                aria-label={t("profile.autoplayVideos")}
                style={styles.toggle(autoplayVideos)}
                onClick={() => setAutoplayEnabled(!autoplayVideos)}
              >
                <span style={styles.toggleDot(autoplayVideos)} />
              </button>
            </div>

            <PushSettings uid={uid} showText={user.pushShowText !== false} onToggleShowText={onTogglePushShowText} />

            <div style={styles.privacyRow}>
              <p style={{ ...styles.privacyText, margin: 0, fontWeight: 600 }}>
                {t("profile.language")}
              </p>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  style={styles.chip(language === "es")}
                  aria-pressed={language === "es"}
                  onClick={() => setLanguage("es")}
                >
                  ES
                </button>
                <button
                  type="button"
                  style={styles.chip(language === "en")}
                  aria-pressed={language === "en"}
                  onClick={() => setLanguage("en")}
                >
                  EN
                </button>
              </div>
            </div>
          </div>

          <ProfileAbout profileUser={user} />

          <p style={styles.sectionTitle}>{t("profile.blockedUsers")}</p>
          {blockedUsers.length === 0 ? (
            <p style={styles.blockedEmpty}>{t("profile.blockedEmpty")}</p>
          ) : (
            blockedUsers.map((buid) => (
              <BlockedUserRow key={buid} uid={buid} onUnblock={onUnblock} />
            ))
          )}

          {/* Punto 151, Tienda 1F-1: tiendas ocultas (solo con el interruptor encendido). */}
          <HiddenShopsSection uid={uid} />

          <button style={{ ...styles.buttonGhost, marginTop: "20px" }} onClick={onOpenSaved}>
            {t("saved.openButton")}
          </button>
          <button style={{ ...styles.buttonGhost, marginTop: "10px" }} onClick={onOpenMusicCredits}>
            {t("musicCredits.openButton")}
          </button>
          <button style={{ ...styles.buttonGhost, marginTop: "10px" }} onClick={onEdit}>
            {t("profile.changeIdentity")}
          </button>
          <button
            style={{ ...styles.buttonGhost, marginTop: "10px" }}
            onClick={onLogout}
          >
            {t("profile.logout")}
          </button>

          <AppVersionNote />
        </>
      )}

      {profileTab === "posts" && (
        // Punto 150: aquí las publicaciones van dentro de una tarjeta de 420px
        // con 28px de relleno, no sobre el fondo (ver .pt-post en index.css).
        <div
          style={{
            "--post-bleed": "20px",
            "--post-width": "calc(min(420px, 100vw - 48px) - 18px)",
            "--post-halo": "var(--surface)",
            "--post-veil": "transparent",
          }}
        >
          {myPosts.length === 0 ? (
            <p style={styles.blockedEmpty}>{t("profile.noPostsYet")}</p>
          ) : (
            myPosts.map((p) => (
              <PostCard
                key={p.id}
                post={p}
                currentUid={uid}
                myProfile={user}
                onOpenProfile={onOpenProfile}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

// Versión de la app al final de Perfil (punto 102, diagnóstico): sirve
// para saber si el teléfono ya tiene la última versión publicada. "page"
// es el código en pantalla; si el service worker ("worker") ya tiene una
// más nueva, se avisa que se aplica al salir de la app. Ver getAppVersion
// en serviceWorkerRegistration.js.
function AppVersionNote() {
  const { t } = useLanguage();
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let alive = true;
    getAppVersion()
      .then((v) => {
        if (alive) setInfo(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  if (!info || (!info.page && !info.worker)) return null;
  const style = {
    margin: "18px 0 0",
    textAlign: "center",
    fontSize: "11px",
    color: "var(--text-muted)",
    fontFamily: "var(--font-body)",
    fontVariantNumeric: "tabular-nums",
  };
  return (
    <p style={style}>
      {t("profile.appVersion", { page: info.page || "—", worker: info.worker || "—" })}
    </p>
  );
}

// Auto-repara users/{uid}.joinedAt para cuentas viejas (de antes del
// 2026-08-04, cuando este campo se guardaba como string ya formateado en
// español en vez de un Timestamp — ver el punto 56 en CONTEXTO.md): si
// "data.joinedAt" sigue siendo un string, lo reemplaza acá mismo por un
// Timestamp construido con la fecha de creación REAL de la cuenta, que
// Firebase Auth ya guarda solo para toda cuenta (auth.currentUser.metadata.
// creationTime) — más preciso que poner "ahora" (perderíamos la fecha real
// de cuándo se unió) y no requiere entrar a mano a Firebase console. Se
// dispara solo, la primera vez que carga tu perfil después de este cambio;
// si "joinedAt" ya es un Timestamp (cuenta nueva, o ya reparada antes), no
// hace nada. El setDoc corre en segundo plano (no se espera, mismo patrón
// que markOnline/markOffline en presence.js) porque el valor corregido ya
// se devuelve acá mismo para el estado local — no hace falta bloquear la
// pantalla esperando a que la escritura termine.
function repairJoinedAtIfLegacy(uid, data) {
  if (typeof data?.joinedAt !== "string") return data;
  const creationTime = auth.currentUser?.metadata?.creationTime;
  if (!creationTime) return data;
  const repaired = Timestamp.fromDate(new Date(creationTime));
  setDoc(doc(db, "users", uid), { joinedAt: repaired }, { merge: true }).catch(() => {});
  return { ...data, joinedAt: repaired };
}

// Hallazgo H1 (2026-10-24): los datos personales del registro y los
// ajustes privados viven en users/{uid}/private/data (solo el dueño los
// lee), no en users/{uid}. Tu propio perfil necesita los dos documentos
// juntos (ProfileAbout, interruptor de sonidos), así que se leen los dos
// y se mezclan en el estado local "user". Los campos no se repiten: las
// cuentas viejas se migraron con scripts/migrate-private-profile.js y
// firestore.rules no deja volver a escribirlos en el documento público.
async function loadOwnProfile(uid) {
  const [publicSnap, privateSnap] = await Promise.all([
    getDoc(doc(db, "users", uid)),
    getDoc(doc(db, "users", uid, "private", "data")),
  ]);
  if (!publicSnap.exists()) return null;
  const data = { ...publicSnap.data(), ...(privateSnap.exists() ? privateSnap.data() : {}) };
  return repairJoinedAtIfLegacy(uid, data);
}

export default function AuthProfile({ onOpenProfile, onOpenSaved }) {
  const { t } = useLanguage();
  // profile | identity (editar)
  const [step, setStep] = useState("profile");
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [user, setUser] = useState(null);

  // Carga tu perfil (público + privado). Root.jsx ya garantiza que hay
  // sesión y que users/{uid} existe.
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) return;
      const profile = await loadOwnProfile(firebaseUser.uid);
      if (profile) setUser(profile);
    });
    return unsub;
  }, []);

  const handleIdentitySubmit = async ({ displayName, identity, bio, datingPreference }) => {
    setLoading(true);
    setError("");
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    // Al editar no se reenvían los datos personales: no tocarlos deja
    // intactos los que ya están guardados (país, fecha de nacimiento, etc.).
    const profileUpdate = {
      displayName,
      identity,
      bio: bio || "",
      datingPreference: datingPreference || "",
      // Timestamp, no string (ver joinedAt en AuthScreen.jsx).
      identityUpdatedAt: serverTimestamp(),
    };

    try {
      // FIREBASE: firestore write (real) - guarda el perfil en Firestore.
      await setDoc(doc(db, "users", uid), profileUpdate, { merge: true });
      // serverTimestamp() escribe bien en Firestore, pero devuelve un
      // sentinel (FieldValue) sin .toDate() — reflejarlo tal cual en el
      // estado local deja a formatMonthYear/formatLongDate sin nada que
      // formatear (ni Timestamp ni string) hasta el próximo getDoc real
      // (recién en el siguiente login/recarga). Timestamp.now() sí es un
      // Timestamp real con .toDate(), usado SOLO para esta actualización
      // optimista local — lo que se escribió en Firestore no cambia.
      setUser({ ...user, ...profileUpdate, identityUpdatedAt: Timestamp.now() });
      setStep("profile");
    } catch (err) {
      setError(t("errors.profileSaveFailed"));
    } finally {
      setLoading(false);
    }
  };

  // Punto 150, fase 4: "Mi símbolo". Solo este campo; el texto de la
  // identidad no cambia. Vacío = automático. Los demás lo reciben con el
  // perfil (AllUsersContext), sin lecturas aparte.
  const handleSaveSymbol = async (symbol) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setUser({ ...user, symbol });
    try {
      await setDoc(doc(db, "users", uid), { symbol }, { merge: true });
    } catch (err) {
      setUser(user); // revierte si falla
    }
  };

  const handleTogglePrivacy = async (newValue) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setUser({ ...user, isPrivate: newValue });
    try {
      // FIREBASE: firestore write (real) - guarda la preferencia de
      // privacidad. Solo este campo, nunca el objeto "user" entero: ese
      // estado local también tiene los datos de private/data (ver
      // loadOwnProfile), que no deben volver al documento público.
      await setDoc(doc(db, "users", uid), { isPrivate: newValue }, { merge: true });
    } catch (err) {
      setUser(user); // revierte si falla
      return;
    }
    try {
      // Hallazgo H2: sincroniza la copia guardada en cada post existente
      // (ver syncPostsPrivacyField arriba). Si esto falla, la preferencia
      // ya quedó guardada igual — los posts viejos pueden quedar
      // desincronizados temporalmente hasta el próximo toggle, no hace
      // falta revertir el cambio que el usuario sí pidió.
      await syncPostsPrivacyField(uid, "authorIsPrivate", newValue);
    } catch (err) {
      // silencioso a propósito, ver comentario de arriba.
    }
    try {
      // Fuga B (punto 82): misma copia en tus filas de follows. Si falla,
      // la corrige repairMyFollows al próximo inicio de sesión.
      await syncFollowsPrivacy(uid, newValue);
    } catch (err) {
      // silencioso a propósito, ver comentario de arriba.
    }
  };

  const handleToggleWallPrivacy = async (newValue) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setUser({ ...user, isWallPrivate: newValue });
    try {
      // FIREBASE: firestore write (real) - guarda la preferencia de muro
      // privado (solo este campo, ver handleTogglePrivacy).
      await setDoc(doc(db, "users", uid), { isWallPrivate: newValue }, { merge: true });
    } catch (err) {
      setUser(user); // revierte si falla
      return;
    }
    try {
      // Hallazgo H2 — ver el comentario en handleTogglePrivacy de arriba.
      await syncPostsPrivacyField(uid, "authorIsWallPrivate", newValue);
    } catch (err) {
      // silencioso a propósito, ver comentario de arriba.
    }
  };

  // Interruptor general de sonidos (2026-07-29): a diferencia de
  // isPrivate/isWallPrivate, no hay ningún otro documento que sincronizar
  // — SoundContext.jsx ya escucha users/{uid}/private/data en vivo y
  // actualiza el flag interno de sound.js apenas cambia este campo.
  const handleToggleSoundMuted = async (newValue) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setUser({ ...user, soundMuted: newValue });
    try {
      await setDoc(doc(db, "users", uid, "private", "data"), { soundMuted: newValue }, { merge: true });
    } catch (err) {
      setUser(user); // revierte si falla
    }
  };

  // Punto 97: "Mostrar el texto del mensaje" es de la persona (vale para
  // todos sus dispositivos), así que va en private/data; la Cloud Function
  // lo lee al armar cada aviso.
  const handleTogglePushShowText = async (newValue) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setUser({ ...user, pushShowText: newValue });
    try {
      await setDoc(doc(db, "users", uid, "private", "data"), { pushShowText: newValue }, { merge: true });
    } catch (err) {
      setUser(user); // revierte si falla
    }
  };

  // Punto 115: confirmaciones de lectura (Leído). Van en private/data (solo
  // las lees tú; el Chat las escucha en vivo, useReadReceiptsEnabled). Al
  // apagarlas se borra tu marca seenAt de todas tus conversaciones, por
  // detrás: si falla, cada conversación la borra al abrirla.
  const handleToggleReadReceipts = async (newValue) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setUser({ ...user, readReceipts: newValue });
    try {
      await setDoc(doc(db, "users", uid, "private", "data"), { readReceipts: newValue }, { merge: true });
    } catch (err) {
      setUser(user); // revierte si falla
      return;
    }
    if (!newValue) {
      clearAllMySeenMarks(uid).catch((err) =>
        console.error("chats: no se pudieron borrar las marcas de leído", err.code)
      );
    }
  };

  const handleUnblock = async (targetUid) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    // FIREBASE: firestore write (real) - borra el documento en blocks/
    // (ver Blocks.js). La lista de "Usuarios bloqueados" se actualiza sola
    // vía useMyBlocks (onSnapshot en vivo), no hace falta estado optimista.
    await unblockUser(uid, targetUid);
  };

  const handleLogout = async () => {
    // Punto 97: apaga las notificaciones de este dispositivo, para que otra
    // cuenta que entre acá no reciba tus avisos (necesita la sesión).
    await disablePushOnLogout(auth.currentUser?.uid);
    // Marca "offline" ANTES de cerrar sesión: una vez cerrada, la
    // escritura ya no pasaría las reglas de Firestore (exigen estar
    // autenticado) — ver presence.js.
    await markOffline(auth.currentUser?.uid);
    // FIREBASE: auth (real) - cierra la sesión. Root.jsx ve que ya no hay
    // sesión y vuelve a la pantalla de entrada.
    await signOut(auth);
    // Punto 114: borra la caché local de Firestore de este teléfono (ver
    // firebase.js). Firestore queda apagado, así que se recarga la página:
    // abre de nuevo en la pantalla de entrada.
    await clearLocalData();
    // Punto 116: también las fotos de perfil guardadas en el teléfono
    // (avatarImages.js).
    await clearAvatarImages();
    // Y las fotos del chat guardadas en el teléfono (chatImages.js).
    await clearChatImages();
    // Y las del Muro y la Tienda (wallImages.js).
    await clearWallImages();
    // Y las de los Momentos (momentImages.js, punto 123).
    await clearMomentImages();
    window.location.reload();
  };

  if (!user) {
    return (
      <div style={styles.page}>
        <div style={{ ...styles.card, textAlign: "center", color: "var(--text-muted)" }}>
          {t("common.loading")}
        </div>
      </div>
    );
  }

  // Créditos de música (punto 79): pantalla propia dentro del perfil, en su
  // propio archivo (lazy).
  if (creditsOpen) {
    return (
      <Suspense
        fallback={
          <div style={styles.page}>
            <div style={{ ...styles.card, textAlign: "center", color: "var(--text-muted)" }}>
              {t("common.loading")}
            </div>
          </div>
        }
      >
        <MusicCredits onBack={() => setCreditsOpen(false)} />
      </Suspense>
    );
  }

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        {step === "identity" && (
          <IdentityForm
            onSubmit={handleIdentitySubmit}
            loading={loading}
            initialValues={user}
            isEdit
            error={error}
          />
        )}
        {step === "profile" && (
          <ProfileView
            user={user}
            uid={auth.currentUser?.uid}
            onSaveSymbol={handleSaveSymbol}
            onLogout={handleLogout}
            onEdit={() => setStep("identity")}
            onTogglePrivacy={handleTogglePrivacy}
            onToggleWallPrivacy={handleToggleWallPrivacy}
            onToggleSoundMuted={handleToggleSoundMuted}
            onTogglePushShowText={handleTogglePushShowText}
            onToggleReadReceipts={handleToggleReadReceipts}
            onUnblock={handleUnblock}
            onOpenProfile={onOpenProfile}
            onOpenSaved={onOpenSaved}
            onOpenMusicCredits={() => setCreditsOpen(true)}
          />
        )}
      </div>
    </div>
  );
}
