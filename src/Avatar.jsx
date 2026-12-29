import React, { useRef, useState } from "react";
import { getIdentityColors } from "./identityStyles";
import { auth } from "./firebase";
import { useAllUsersReady } from "./AllUsersContext";
import { saveAvatarImage, useStoredAvatar } from "./avatarImages";

// Fotos que ya terminaron de bajar de internet en esta sesión (también
// sirve para los avatares sin uid, que no se guardan en el teléfono).
const loadedThisSession = new Set();

/*
  Avatar
  ------
  Foto de perfil del usuario (prop `photoURL`) o, si no tiene, un círculo
  con sus iniciales sobre un gradiente de color. En los dos casos lleva
  alrededor el mismo anillo que refleja su identidad libre (`identity`),
  usando la misma detección de palabras clave/paleta que ya usa el ícono de
  Inicio de la nav (`identityStyles.js`, compartido con `homeIcon.js`).

  El color de fondo de las iniciales se genera de forma determinista a
  partir del uid (un hash simple elige un tono), así que el mismo usuario
  siempre tiene el mismo color en toda la app.

  FOTO DE PERFIL (`photoURL`, punto 58): es la URL de descarga que
  `ProfilePhotoUploader.jsx` deja en `users/{uid}.photoURL` tras subir la
  imagen a Cloud Storage. Es una prop NORMAL, que cada pantalla pasa desde
  el documento del usuario que ya tiene en la mano — a propósito NO se
  resuelve acá adentro leyendo `AllUsersContext` por uid, aunque sería más
  cómodo: `Avatar` es el componente que más veces se instancia en toda la
  app (muro, comentarios, chat, notificaciones, búsqueda...), y suscribirlo
  al contexto de `users` haría que TODOS los avatares en pantalla se
  volvieran a renderizar con cada cambio de cualquier perfil (hasta el
  commit 9g, también con cada latido de presencia de cada usuario) — que
  es exactamente el problema de rendimiento que se resolvió en la auditoría
  del 2026-07-28. Si falta la prop, simplemente se muestran las iniciales.

  Si la imagen no carga (URL vencida, foto borrada del bucket, sin
  conexión), `onError` la descarta y se vuelve a las iniciales, así que
  nunca queda un cuadro roto.

  FOTO AL INSTANTE (punto 116, 2026-12-13, pedido de Rorby: "como en
  Instagram"). Las iniciales salen SOLO si la persona no tiene foto (o si
  su foto no carga):
  - La imagen de cada foto de perfil ya vista se guarda EN EL TELÉFONO
    (IndexedDB, avatarImages.js, paso 6). Mientras no llegan los perfiles
    (useAllUsersReady) se usa la guardada para ese uid; cuando llegan,
    manda el photoURL de la prop, y si es la misma foto se sigue mostrando
    la guardada.
  - Foto guardada: se muestra desde el teléfono, entera, sin internet y
    sin fundido. Ya bajada en esta sesión: igual, sin fundido.
  - Primera vez: brillo de carga (pt-skeleton) y la foto aparece con un
    fundido corto al terminar de bajar; ahí se guarda en el teléfono (se
    usa desde la próxima vez: no se cambia la que está en pantalla).
  - Sin perfiles todavía y sin foto guardada: brillo de carga (todavía no
    se sabe si la persona tiene foto).
  Al Avatar le alcanza con useAllUsersReady (cambia una sola vez) y la
  foto guardada de SU uid: no lee la lista de usuarios, así que no se
  redibuja con cada cambio de perfil.

  `onPhotoClick` (opcional, punto 63): a diferencia de `onClick` (que se
  dispara siempre), solo se llama si de verdad se está mostrando la foto —
  nunca con las iniciales, ni cuando la persona no tiene foto ni cuando
  la URL falló (onError). Lo usa UserProfile.jsx para abrir la foto en
  grande con ImageViewer.jsx sin tener que saber si la imagen cargó. El
  cursor solo cambia a "pointer" en ese caso.

  EXCEPCIONES INTENCIONALES a la regla de "solo variables CSS de temas":
  - El gradiente de fondo (iniciales) es un color de IDENTIDAD por usuario,
    no un color de tema — por diseño debe verse igual sin importar qué tema
    visual esté activo, para que sigas reconociendo a cada persona por su
    color. El texto se deja en blanco fijo porque debe tener buen contraste
    contra cualquiera de los tonos generados, algo que las variables de
    tema no garantizan.
  - El anillo, cuando `identity` matchea una bandera pride conocida, usa los
    colores fijos de esa bandera (misma excepción que `homeIcon.js`): son
    los colores oficiales de la bandera, no colores de identidad visual de
    la app, así que no deben cambiar con el tema. Si no se detecta ninguna
    bandera, el anillo cae al degradado de acento del tema activo
    (`var(--accent)` / `var(--accent2)`), igual que hace `HomeNavIcon.jsx`
    como fallback — ese sí respeta los 4 temas y el modo Rotativo.
  - El puntito de "en línea" (prop `online`, ver presence.js -> useOnlinePresence
    / isEffectivelyOnline) usa un verde fijo, no un color de tema: es una
    señal semántica universal ("verde = conectado") que debe verse igual
    sin importar qué tema visual esté activo, mismo criterio que las
    banderas pride de arriba. El borde del puntito sí usa `var(--surface)`
    (para "recortarlo" del fondo detrás del avatar, que en casi todos los
    lugares donde se usa `Avatar` es justo esa variable).

  `momentRing` (opcional, punto 66): "unseen" dibuja un destello por
  FUERA del anillo de identidad (no lo reemplaza) — hay momentos que
  todavía no viste; "seen" un aro fino con el borde del tema — los viste
  todos (solo lo usan la tira de Momentos y el perfil); null/ausente,
  nada. Colores de acento del tema (`--accent`/`--accent2` y sus
  "soft-border"). El destello fijo (accent2) va en el estilo inline del
  aro; encima, una capa hermana con el destello en accent pulsa cambiando
  solo su opacidad (`.pt-moment-glow` en `index.css`). Con "reducir
  movimiento" del sistema queda solo el destello fijo. Va con box-shadow,
  así que no cambia el tamaño del avatar.

  Tamaños: "sm" (comentarios), "md" (posts, contactos), "lg" (perfil).
*/

// "unseen" y el destello que pulsa vienen del tema (--avatar-new-*; por
// defecto, las --moment-* de siempre). En Ángel (punto 85) el aro es
// arcoíris: una capa de fondo detrás del avatar (--moment-ring-image, vacía
// en los otros temas) asoma entre el corte de --surface y el borde de 4px.
// En Classic (punto 146), blanco y plata, con un destello que lo recorre.
const MOMENT_RING_SHADOW = {
  unseen: "var(--avatar-new-shadow)",
  seen: "var(--avatar-seen-shadow)",
};

// Anillo de quien no tiene una bandera en su identidad.
const PLAIN_RING = {
  unseen: "var(--avatar-ring-new)",
  seen: "var(--avatar-ring-seen)",
};

// Capa del destello que pulsa (momentRing="unseen"): el envoltorio tiene
// el tamaño del avatar y la capa lo cubre, con el destello en accent.
const glowWrapStyle = (box) => ({
  position: "relative",
  width: `${box}px`,
  height: `${box}px`,
  minWidth: `${box}px`,
  flexShrink: 0,
});

const glowLayerStyle = {
  position: "absolute",
  inset: 0,
  borderRadius: "50%",
  boxShadow: "var(--avatar-new-glow)",
  animationDuration: "var(--avatar-new-beat)",
  pointerEvents: "none",
  opacity: 0,
};

// Destello que recorre el aro (solo existe si el tema lo pide): el círculo
// de afuera queda quieto y recorta; adentro gira la capa con la lucecita
// (.pt-ring-spark, index.css).
const sparkWrapStyle = {
  display: "var(--avatar-new-spark)",
  position: "absolute",
  inset: "-12px",
  borderRadius: "50%",
  overflow: "hidden",
  pointerEvents: "none",
};
const sparkStyle = {
  position: "absolute",
  inset: 0,
  opacity: 0,
  background: [
    "radial-gradient(10px 1.5px at 50% 10px, #ffffff, rgba(255, 255, 255, 0))",
    "radial-gradient(1.5px 10px at 50% 10px, #ffffff, rgba(255, 255, 255, 0))",
    "radial-gradient(circle 6px at 50% 10px, #ffffff 25%, rgba(255, 255, 255, 0))",
  ].join(", "),
};

// Aro arcoíris de Ángel, detrás del avatar (va antes en el DOM y el aro es
// position: relative, así que queda abajo). 4px más grande por lado.
const ringImageStyle = {
  position: "absolute",
  inset: "-4px",
  borderRadius: "50%",
  background: "var(--avatar-new-image)",
  boxShadow: "var(--avatar-new-halo)",
  pointerEvents: "none",
};

const SIZES = {
  sm: { box: 26, font: 11, ring: 3 },
  md: { box: 38, font: 15, ring: 3 },
  lg: { box: 72, font: 26, ring: 4 },
};

function hashToHue(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) % 360;
}

function getInitials(name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return "?";
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export default function Avatar({
  uid,
  name,
  identity,
  photoURL,
  size = "md",
  online = false,
  onClick,
  onPhotoClick,
  momentRing = null,
}) {
  // Se guarda la URL que falló (no un booleano) para que, si la persona
  // cambia su foto por otra, la nueva se vuelva a intentar sola sin
  // necesidad de un useEffect que resetee el estado.
  const [failedPhoto, setFailedPhoto] = useState(null);
  // Igual que failedPhoto: la imagen (src) que ya terminó de cargar.
  const [loadedPhoto, setLoadedPhoto] = useState(null);
  // Solo para volver a dibujar cuando la guardada no abre (handleError).
  const [, setRetries] = useState(0);

  // Punto 116 (paso 6): la foto guardada en el teléfono para este uid.
  const profilesReady = useAllUsersReady();
  const account = auth.currentUser?.uid || null;
  const stored = useStoredAvatar(account, uid);
  // La dirección de Storage de la foto: la del perfil, o la guardada
  // mientras no llegan los perfiles.
  const url = photoURL || (!profilesReady && stored ? stored.url : null) || null;

  // Qué imagen se pone y si va sin fundido: se decide una vez por foto (si
  // se guarda mientras está en pantalla, no se cambia la que ya se ve).
  // Excepción: si la guardada llega del teléfono DESPUÉS de decidir (al
  // abrir en frío IndexedDB puede tardar más que PRELOAD_WAIT_MS) y la de
  // internet todavía no terminó de bajar, se pasa a la guardada.
  const sourceRef = useRef({ url: null, src: null, local: false, instant: false });
  const lateStored =
    sourceRef.current.url === url &&
    !sourceRef.current.local &&
    !sourceRef.current.localFailed &&
    !!url &&
    !!stored &&
    stored.url === url &&
    loadedPhoto !== sourceRef.current.src;
  if (lateStored) {
    sourceRef.current = { url, src: stored.src, local: true, instant: true };
  } else if (sourceRef.current.url !== url) {
    const local = !!url && !!stored && stored.url === url;
    sourceRef.current = {
      url,
      src: local ? stored.src : url,
      local,
      instant: local || (!!url && loadedThisSession.has(url)),
    };
  }
  const { src, local, instant } = sourceRef.current;

  const showPhoto = !!src && failedPhoto !== src;
  const photoReady = showPhoto && (instant || loadedPhoto === src);
  // Todavía no se sabe si tiene foto: brillo de carga, no iniciales.
  const unknownYet = !url && !profilesReady && !!uid;

  const handleLoad = () => {
    if (!local) {
      loadedThisSession.add(url);
      saveAvatarImage(account, uid, url);
    }
    setLoadedPhoto(src);
  };
  const handleError = () => {
    if (local) {
      // La guardada no abre: se baja de internet como la primera vez.
      sourceRef.current = { url, src: url, local: false, instant: false, localFailed: true };
      setLoadedPhoto(null);
      setRetries((n) => n + 1);
      return;
    }
    setFailedPhoto(src);
  };
  // Una foto que ya estaba en la caché puede terminar de cargar antes de
  // que React escuche "load": se mira si ya está completa al montarla.
  const photoRef = (img) => {
    if (img && img.complete && img.naturalWidth > 0 && loadedPhoto !== src) handleLoad();
  };
  const photoClickable = showPhoto && !!onPhotoClick;
  const handleClick = (e) => {
    onClick?.(e);
    if (photoClickable) onPhotoClick(e);
  };

  const { box, font, ring } = SIZES[size] || SIZES.md;
  const seed = uid || name || "?";
  const hue = hashToHue(seed);
  const hue2 = (hue + 40) % 360;

  const identityColors = getIdentityColors(identity);
  const ringBackground =
    identityColors && identityColors.length > 0
      ? `linear-gradient(135deg, ${identityColors.join(", ")})`
      : PLAIN_RING[momentRing] || "var(--avatar-ring)";

  const ringStyle = {
    position: "relative",
    width: `${box}px`,
    height: `${box}px`,
    minWidth: `${box}px`,
    borderRadius: "50%",
    background: ringBackground,
    padding: `${ring}px`,
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    cursor: onClick || photoClickable ? "pointer" : "default",
    userSelect: "none",
    overflow: "hidden",
    boxShadow: MOMENT_RING_SHADOW[momentRing] || undefined,
  };

  const style = {
    position: "relative",
    width: "100%",
    height: "100%",
    borderRadius: "50%",
    background: `linear-gradient(135deg, hsl(${hue}, 65%, 55%), hsl(${hue2}, 70%, 45%))`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: `${font}px`,
    lineHeight: 1,
    fontWeight: 700,
    color: "#fff",
    overflow: "hidden",
  };

  // Con foto: fondo liso del tema (ya guardada) o brillo de carga (primera
  // vez, clase pt-skeleton hasta que carga), nunca las iniciales.
  const photoBoxStyle = {
    position: "relative",
    width: "100%",
    height: "100%",
    borderRadius: "50%",
    background: "var(--surface-alt)",
    overflow: "hidden",
  };

  // Ya guardada: visible desde el principio, sin fundido. Primera vez:
  // invisible hasta que termina de cargar, con un fundido corto.
  const photoStyle = {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    borderRadius: "50%",
    objectFit: "cover",
    display: "block",
    opacity: photoReady ? 1 : 0,
    transition: instant ? "none" : "opacity 0.2s ease",
  };

  const dotSize = Math.max(10, Math.round(box * 0.28));
  const onlineDotStyle = {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: `${dotSize}px`,
    height: `${dotSize}px`,
    borderRadius: "50%",
    background: "#22c55e",
    border: "2px solid var(--surface)",
    boxSizing: "border-box",
  };

  const avatar = (
    <div style={ringStyle} onClick={handleClick} title={name || undefined}>
      {showPhoto ? (
        <div className={photoReady ? undefined : "pt-skeleton"} style={photoBoxStyle}>
          <img
            ref={photoRef}
            src={src}
            alt={name || ""}
            style={photoStyle}
            onLoad={handleLoad}
            onError={handleError}
          />
        </div>
      ) : unknownYet ? (
        <div className="pt-skeleton" style={photoBoxStyle} />
      ) : (
        <div style={style}>{getInitials(name)}</div>
      )}
      {online && <span style={onlineDotStyle} />}
    </div>
  );

  if (momentRing !== "unseen") return avatar;

  // Destello que "respira" (punto 68): una capa hermana del aro, del mismo
  // tamaño, con el destello en accent; la clase .pt-moment-glow (index.css)
  // solo le cambia la opacidad. No va adentro del aro porque su
  // overflow: hidden la recortaría. fontSize: 1em = el tamaño de la foto,
  // para que el resplandor sea proporcional. El destello no sale a la vez
  // en todas las fotos.
  const em = { fontSize: `${box}px` };
  return (
    <div style={glowWrapStyle(box)}>
      <span style={{ ...ringImageStyle, ...em }} aria-hidden="true" />
      {avatar}
      <span className="pt-moment-glow" style={{ ...glowLayerStyle, ...em }} aria-hidden="true" />
      <span style={sparkWrapStyle} aria-hidden="true">
        <span className="pt-ring-spark" style={{ ...sparkStyle, animationDelay: `-${hue % 8}s` }} />
      </span>
    </div>
  );
}
