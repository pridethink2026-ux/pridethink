import React, { useState, useEffect, useRef, Suspense } from "react";
import { auth } from "./firebase";
import { onAuthStateChanged } from "firebase/auth";
import { useUserProfile } from "./AllUsersContext";
import AuthProfile from "./AuthProfile";
import Feed from "./Feed";
import Notifications, { useNotifications, NotificationsScreen } from "./Notifications";
import MomentViewer from "./MomentViewer";
import { unlockMomentMusic } from "./useMomentMusic";
import { StarRainHost } from "./StarRain";
import VideoJobBadge from "./VideoJobBadge";
import { getVideoJobState, VIDEO_DEST_FEED } from "./videoJob";
import HomeIcon from "./HomeNavIcon";
import { lazyWithReload, LoadErrorBoundary, ScreenLoading } from "./lazyLoad";
import { useIsMobile } from "./utils";
import { useOnlinePresence } from "./presence";
import { usePushRefresh } from "./push";
import { useFollowsMigration } from "./follows";
import { useChatsMigration, useChatUnread } from "./chatMessages";
import { setAppBadge } from "./appBadge";
import { useLanguage } from "./LanguageContext";
import {
  THEMES,
  SPECIAL_THEMES,
  ROTATIVO_KEY,
  resolveThemeKey,
  getThemeDef,
  getActiveSpecialThemeKeys,
  themeHasBgFx,
  themeHasParallax,
} from "./themes";
import { useTheme } from "./ThemeContext";
import { playThemeSound } from "./themeSounds";
import PinkyHeartIcon from "./PinkyHeartIcon";
import AngelWingsIcon from "./AngelWingsIcon";
import PrideSnowflakeIcon from "./PrideSnowflakeIcon";
import SnowLayer from "./SnowLayer";
import StarsLayer from "./StarsLayer";
import PetalsLayer from "./PetalsLayer";
import BubblesLayer from "./BubblesLayer";
import OceanLayer from "./OceanLayer";
import EmbersLayer from "./EmbersLayer";
import FeathersLayer from "./FeathersLayer";
import TiltPrompt from "./TiltPrompt";
import { disableTilt, enableTilt, tiltNeedsPermission, tiltSupported, useTiltPref } from "./deviceTilt";
import FoilSweep from "./FoilSweep";

/*
  App
  ---
  Navegación principal. En escritorio: barra superior con pestañas
  (Perfil / Muro / Chat / Buscar) + botón de temas + campanita de
  notificaciones. En pantallas angostas (móvil): la barra superior se
  reduce a logo + botón de temas, y las pestañas + notificaciones se
  mueven a una barra de navegación fija inferior tipo app (Muro / Buscar /
  Chat / Notificaciones / Perfil), con puntito rojo si hay avisos sin leer.

  Los perfiles públicos (UserProfile), la pantalla de "Guardados"
  (SavedPosts), una publicación individual (PostView, a donde se navega
  al tocar la vista previa de un post compartido en el chat), un grupo
  específico (GroupView, a donde se navega desde la pestaña "Grupos" del
  muro) y un evento específico (EventView, a donde se navega desde la
  pestaña "Eventos" del muro) se abren todas como una vista superpuesta,
  con el mismo patrón: se guarda qué se está viendo en un estado aparte
  ("viewingProfileUid" / "viewingSaved" / "viewingPostId" /
  "viewingGroupId" / "viewingEventId") y se restaura la pestaña anterior
  al volver, sin perder en qué pestaña estabas. Las cinco son mutuamente
  excluyentes: abrir una cierra las otras cuatro.
*/

// Pantallas que bajan aparte, recién al abrirlas (punto 68, commit 8).
// Perfil y Muro quedan en el archivo de la app: el Muro es la primera
// pantalla y la que más se usa, y el perfil ya trae el muro (PostCard).
// MomentViewer también, porque lo usa la tira de Momentos del muro.
const Chat = lazyWithReload(() => import(/* webpackChunkName: "chat" */ "./Chat"));
const Search = lazyWithReload(() => import(/* webpackChunkName: "search" */ "./Search"));
const StoreScreen = lazyWithReload(() => import(/* webpackChunkName: "store" */ "./StoreScreen"));
const UserProfile = lazyWithReload(() => import(/* webpackChunkName: "user-profile" */ "./UserProfile"));
const SavedPosts = lazyWithReload(() => import(/* webpackChunkName: "saved" */ "./SavedPosts"));
const PostView = lazyWithReload(() => import(/* webpackChunkName: "post" */ "./PostView"));
const GroupView = lazyWithReload(() => import(/* webpackChunkName: "group" */ "./GroupView"));
const EventView = lazyWithReload(() => import(/* webpackChunkName: "event" */ "./EventView"));

// Punto 146: el smoking de Classic (dibujos y humo) baja aparte, solo con
// ese tema puesto. Si no se puede bajar, queda el fondo negro liso: nunca
// recarga ni tumba la app por un adorno.
const SuitLayer = React.lazy(() =>
  import(/* webpackChunkName: "suit" */ "./SuitLayer").catch(() => ({ default: () => null }))
);

// Las etiquetas de las pestañas dependen del idioma activo (LanguageContext),
// así que se arman con "t" en vez de ser un arreglo fijo a nivel de módulo.
function getDesktopTabs(t) {
  return [
    { key: "perfil", label: t("nav.profile") },
    { key: "feed", label: t("nav.wall") },
    { key: "chat", label: t("nav.chat") },
    { key: "buscar", label: t("nav.search") },
    { key: "tienda", label: t("nav.store") },
  ];
}

function getBottomTabs(t) {
  return [
    { key: "feed", label: t("nav.wall"), icon: "🏠" },
    { key: "buscar", label: t("nav.search"), icon: "🔍" },
    { key: "chat", label: t("nav.chat"), icon: "💬" },
    { key: "notificaciones", label: t("nav.alerts"), icon: "🔔" },
    { key: "tienda", label: t("nav.store"), icon: "🛍️" },
    { key: "perfil", label: t("nav.profile"), icon: "👤" },
  ];
}

// Ícono de la pestaña "Tienda": una bolsa de compras trazada (SVG, no
// emoji — a diferencia de "buscar"/"chat"/"notificaciones"/"perfil", que
// todavía usan el emoji fijo de getBottomTabs de arriba, este ícono nuevo
// se pidió explícitamente en SVG). currentColor hereda el color
// activo/inactivo que ya calcula el botón que lo contiene (mismo truco
// que MicIcon/StickerIcon en Chat.jsx), así que no necesita su propia
// prop "active".
function StoreIcon({ size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 8h12l1 12.5a2 2 0 0 1-2 1.5H7a2 2 0 0 1-2-1.5L6 8z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

// Íconos de línea de la barra inferior para los temas con lineIcons
// (punto 85, Ángel; 146, Classic; 148, los 7 temas): mismo trazo que
// StoreIcon, en currentColor (monocromos, el color activo/inactivo del
// botón). En los temas especiales siguen los emojis de getBottomTabs.
const LINE_ICON_PATHS = {
  buscar: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  chat: (
    <>
      <path d="M4 12a8 7 0 1 1 3.6 5.9L4 19.5l1.1-3.6A6.6 6.6 0 0 1 4 12z" />
      <path d="M8.5 12h.01M12 12h.01M15.5 12h.01" />
    </>
  ),
  notificaciones: (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15L6 16.5z" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </>
  ),
  perfil: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </>
  ),
};

function LineNavIcon({ name, size = 19 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {LINE_ICON_PATHS[name]}
    </svg>
  );
}

const navStyles = {
  bar: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    padding: "14px 20px",
    background: "var(--bar-bg)",
    borderBottom: "1px solid var(--border)",
  },
  // Punto 87: en escritorio la barra queda fija arriba al hacer scroll.
  // "sticky" (no "fixed") para que siga ocupando su lugar: no tapa el
  // inicio del contenido ni da un salto al empezar a bajar. --bar-bg es
  // opaco en todos los temas (themes.js), así que no se transparenta lo de
  // abajo. z-index 45: arriba de los menús del contenido (reacciones 30,
  // menciones 40) y abajo de los modales (50), el visor de Momentos (60) y
  // la lluvia de estrellas (70). En celular no se aplica.
  stickyBar: (scrolled) => ({
    position: "sticky",
    top: 0,
    zIndex: 45,
    boxShadow: scrolled ? "0 4px 14px rgba(var(--shadow-rgb), 0.18)" : "none",
    transition: "box-shadow 0.2s ease",
  }),
  buttonsGroup: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: "8px",
    flex: "1 1 auto",
    order: 2,
  },
  button: (active) => ({
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "8px 20px",
    borderRadius: "999px",
    border: `1px solid ${active ? "var(--tab-active-border)" : "var(--border)"}`,
    background: active ? "var(--tab-active-bg)" : "var(--tab-bg)",
    boxShadow: active ? "var(--button-shine)" : "var(--chip-shine)",
    color: active ? "var(--tab-active-text)" : "var(--text-muted)",
    fontSize: "14px",
    fontWeight: 600,
    cursor: "pointer",
  }),
  actionsSlot: {
    flexShrink: 0,
    order: 3,
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  logoSlot: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexShrink: 0,
    order: 1,
  },
  logoImg: {
    width: "30px",
    height: "30px",
    borderRadius: "8px",
  },
  // Punto 108: el título va en dos copias encimadas en la misma celda de
  // una grilla: atrás el contorno (logoOutline) y adelante las letras con
  // el degradado (logoText). El contorno NO puede ir en las mismas letras:
  // un filter o un text-shadow sobre texto con background-clip: text hace
  // que el navegador pinte el degradado como un rectángulo. En los temas
  // sin contorno la copia de atrás es transparente.
  logoWrap: {
    display: "inline-grid",
  },
  logoOutline: {
    gridArea: "1 / 1",
    fontFamily: "var(--font-display)",
    fontSize: "17px",
    fontWeight: 700,
    whiteSpace: "nowrap",
    color: "var(--logo-outline-color)",
    WebkitTextStroke: "var(--logo-stroke)",
    textShadow: "var(--logo-shadow)",
  },
  logoText: {
    gridArea: "1 / 1",
    position: "relative",
    fontFamily: "var(--font-display)",
    fontSize: "17px",
    fontWeight: 700,
    whiteSpace: "nowrap",
    // Punto 108: igual a --gradient-text salvo en un tema que lo cambie
    // (el dorado de Navidad: arcoíris claro sobre la barra de bronce).
    background: "var(--logo-gradient)",
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    WebkitTextFillColor: "transparent",
    color: "transparent",
    // Profundidad del título (punto 85, Ángel); "none" en los otros temas.
    filter: "var(--logo-depth)",
  },
  // Letras-foquito (LogoTitle, temas con logoLights): color sólido, sin
  // background-clip, así el resplandor (text-shadow) sí funciona.
  logoLetters: {
    gridArea: "1 / 1",
    position: "relative",
    fontFamily: "var(--font-display)",
    fontSize: "17px",
    fontWeight: 700,
    whiteSpace: "nowrap",
  },
  logoBulb: (color, [duration, delay]) => ({
    color,
    "--pt-bulb": color,
    textShadow: `0 0 4px ${color}, 0 0 10px ${color}`,
    animation: `pt-logo-bulb ${duration}s ease-in-out ${delay}s infinite`,
  }),
};

const themeStyles = {
  wrapper: { position: "relative" },
  themeBtn: {
    position: "relative",
    background: "var(--theme-btn-bg)",
    border: "1.5px solid var(--theme-btn-border)",
    boxShadow: "0 2px 6px rgba(var(--shadow-rgb), 0.25)",
    borderRadius: "999px",
    width: "40px",
    height: "40px",
    fontSize: "16px",
    cursor: "pointer",
    color: "var(--text)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  panel: {
    position: "absolute",
    top: "48px",
    right: 0,
    width: "200px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "18px",
    padding: "8px",
    zIndex: 20,
    boxShadow: "0 10px 30px rgba(var(--shadow-rgb), 0.4)",
    // Punto 108: con la sección Special Pride el menú crece; en un
    // teléfono chico se desplaza por dentro en vez de salirse.
    maxHeight: "calc(100vh - 110px)",
    overflowY: "auto",
  },
  // Cada opción es un <button>: ancho completo, sin borde y con la
  // fuente de la app (los botones no la heredan solos).
  option: (active) => ({
    display: "flex",
    alignItems: "center",
    gap: "8px",
    width: "100%",
    border: "none",
    fontFamily: "inherit",
    textAlign: "left",
    padding: "10px 12px",
    borderRadius: "10px",
    background: active ? "var(--accent2-soft)" : "transparent",
    // Anillo de 3:1 en la elegida (punto 85, solo Ángel; ver themes.js).
    boxShadow: active ? "var(--control-ring)" : "none",
    color: active ? "var(--accent2)" : "var(--text)",
    fontSize: "13px",
    fontWeight: active ? 600 : 500,
    cursor: "pointer",
    marginBottom: "2px",
  }),
  animatedIcon: { display: "inline-block" },
  dropIcon: { display: "flex" },
};

// Interruptor "Efectos de fondo" al final del menú de temas (punto 112;
// antes "Nieve", debajo de "Special Pride", punto 108).
const specialMenuStyles = {
  bgFxRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    width: "100%",
    border: "none",
    background: "transparent",
    fontFamily: "inherit",
    textAlign: "left",
    padding: "8px 12px",
    borderRadius: "10px",
    color: "var(--text)",
    fontSize: "13px",
    fontWeight: 500,
    cursor: "pointer",
  },
  track: (on) => ({
    position: "relative",
    flexShrink: 0,
    width: "36px",
    height: "20px",
    borderRadius: "999px",
    background: on ? "var(--accent)" : "var(--surface-alt)",
    boxShadow: `inset 0 0 0 1px ${on ? "transparent" : "var(--text-muted)"}`,
    transition: "background 0.2s ease",
  }),
  knob: (on) => ({
    position: "absolute",
    top: "3px",
    left: on ? "19px" : "3px",
    width: "14px",
    height: "14px",
    borderRadius: "50%",
    background: on ? "var(--bg)" : "var(--text-muted)",
    transition: "left 0.2s ease",
  }),
  // Aviso debajo de "Movimiento con el teléfono" si Safari no dio permiso.
  hint: {
    margin: "0 12px 6px",
    fontSize: "11px",
    lineHeight: 1.4,
    color: "var(--text-muted)",
  },
};

// Íconos de los temas especiales en el menú (punto 108).
const SPECIAL_THEME_ICONS = {
  navidad2026: PrideSnowflakeIcon,
};

// Logo de la barra superior: el de siempre, o el propio de un tema
// especial (punto 108; logoSrc en themes.js, una imagen de public/). Hoy
// ninguno lo usa.
function ThemeLogo() {
  const { themeKey } = useTheme();
  const src = getThemeDef(resolveThemeKey(themeKey))?.logoSrc || "/logo-icon.webp";
  // alt vacío: el nombre ya está escrito al lado
  return <img src={src} alt="" width="30" height="30" style={navStyles.logoImg} />;
}

// Título "Pridethink" de la barra superior (punto 108). Dos copias
// encimadas (ver logoWrap en navStyles): atrás el contorno, adelante las
// letras. Con un tema con logoLights (la lista de colores, themes.js), las
// letras de adelante son foquitos: cada una de su color, con resplandor,
// baja un poco el brillo y vuelve a encenderse a su ritmo (pt-logo-bulb,
// index.css). Las dos copias se parten en letras iguales, así el contorno
// queda justo debajo; el nombre se lee una vez (aria-label).
const LOGO_TEXT = "Pridethink";
// [duración, retraso] de cada letra, en segundos: distintos y salteados,
// así no se encienden todas a la vez.
const LOGO_BULB_TIMING = [
  [2.6, 0],
  [3.4, 1.3],
  [2.1, 0.4],
  [3.9, 2.2],
  [2.9, 0.9],
  [3.1, 1.8],
  [2.4, 0.2],
  [3.7, 2.7],
  [2.2, 1.1],
  [3.3, 0.6],
];

function LogoTitle() {
  const { themeKey } = useTheme();
  const bulbColors = getThemeDef(resolveThemeKey(themeKey))?.logoLights;
  if (!bulbColors) {
    return (
      <span style={navStyles.logoWrap}>
        <span style={navStyles.logoOutline} aria-hidden="true">
          {LOGO_TEXT}
        </span>
        <span style={navStyles.logoText}>{LOGO_TEXT}</span>
      </span>
    );
  }
  const letters = LOGO_TEXT.split("");
  return (
    <span style={navStyles.logoWrap} role="img" aria-label={LOGO_TEXT}>
      <span style={navStyles.logoOutline} aria-hidden="true">
        {letters.map((ch, i) => (
          <span key={i}>{ch}</span>
        ))}
      </span>
      <span style={navStyles.logoLetters} aria-hidden="true">
        {letters.map((ch, i) => (
          <span key={i} className="pt-logo-bulb" style={navStyles.logoBulb(bulbColors[i % bulbColors.length], LOGO_BULB_TIMING[i])}>
            {ch}
          </span>
        ))}
      </span>
    </span>
  );
}

// Efectos de fondo animados, con el interruptor "Efectos de fondo"
// encendido: la nieve de los temas especiales con snow: true (punto 108) y,
// desde el punto 112, las estrellas de Violet Night y los pétalos de Pinky
// y, en la ronda 2, los de Rainbow, Ocean, Sunset, Classic y Angel (bgFx en
// themes.js). Con "Rotativo", los del tema del día. Classic (punto 146) es
// el único que se dibuja también con los efectos apagados: el traje es su
// fondo, quieto y sin humo. `calm`: pantalla con texto directo sobre el
// fondo, sin tarjeta; solo lo usa Classic, para oscurecer el traje.
function ThemeBackgroundFx({ calm }) {
  const { themeKey, bgFxEnabled } = useTheme();
  const def = getThemeDef(resolveThemeKey(themeKey));
  if (def?.bgFx === "suit") {
    return (
      <Suspense fallback={null}>
        <SuitLayer animated={bgFxEnabled} calm={calm} />
      </Suspense>
    );
  }
  if (!bgFxEnabled) return null;
  if (def?.snow) return <SnowLayer />;
  if (def?.bgFx === "stars") return <StarsLayer />;
  if (def?.bgFx === "petals") return <PetalsLayer />;
  // Ronda 2 del punto 112.
  if (def?.bgFx === "bubbles") return <BubblesLayer />;
  if (def?.bgFx === "ocean") return <OceanLayer />;
  if (def?.bgFx === "embers") return <EmbersLayer />;
  if (def?.bgFx === "feathers") return <FeathersLayer />;
  return null;
}

// Destello que cruza la pantalla de vez en cuando (punto 108): solo con un
// tema especial con sweep: true.
function ThemeSweep() {
  const { themeKey } = useTheme();
  return getThemeDef(resolveThemeKey(themeKey))?.sweep ? <FoilSweep /> : null;
}
const bannerStyles = {
  wrap: {
    padding: "0 20px",
    boxSizing: "border-box",
  },
  banner: {
    position: "relative",
    overflow: "hidden",
    display: "grid",
    // minmax(0, …): el texto del centro se achica con la pantalla en vez
    // de ensanchar el banner (punto 94).
    gridTemplateColumns: "26px minmax(0, 1fr) 26px",
    alignItems: "center",
    gap: "12px",
    maxWidth: "900px",
    margin: "16px auto 0",
    padding: "16px 18px",
    borderRadius: "18px",
    background: "var(--gradient-primary)",
    boxShadow: "0 8px 24px rgba(var(--shadow-rgb), 0.25), var(--button-shine)",
    boxSizing: "border-box",
  },
  // Overlay del shimmer: cubre toda la tarjeta (position absolute, no
  // participa del grid) por DEBAJO del texto/botón en el orden del DOM, así
  // el brillo pasa "detrás" del contenido sin taparlo. La animación en sí
  // (@keyframes pt-banner-shine) vive en index.css porque un keyframe no se
  // puede expresar como inline style.
  shine: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
  },
  spacer: {
    width: "26px",
    height: "1px",
  },
  text: {
    position: "relative",
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "15px",
    fontWeight: 700,
    color: "var(--on-primary)",
    lineHeight: 1.3,
    textAlign: "center",
  },
  closeBtn: {
    position: "relative",
    flexShrink: 0,
    width: "26px",
    height: "26px",
    borderRadius: "999px",
    border: "none",
    background: "rgba(0,0,0,0.15)",
    boxShadow: "var(--control-ring)",
    color: "var(--on-primary)",
    fontSize: "15px",
    lineHeight: 1,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
};

// Punto 96: barra inferior del celular con íconos al estilo Facebook (27px,
// texto 11px, botón de 56px). Suma abajo el espacio de la línea de inicio
// del iPhone, con su fondo hasta el borde; en Android y PC env() vale 0.
const NAV_ICON_SIZE = 27;
const BOTTOM_NAV_HEIGHT = 57; // 56 del botón + 1 del borde de arriba
const SAFE_BOTTOM = "env(safe-area-inset-bottom, 0px)";

// Aviso "Este momento ya no está disponible" (cuando el visor falla):
// flota abajo, por encima de la barra inferior en el celular.
const MOMENT_NOTICE_MS = 2500;
const momentNoticeStyle = (isMobile) => ({
  position: "fixed",
  left: "50%",
  bottom: isMobile ? `calc(${BOTTOM_NAV_HEIGHT + 22}px + ${SAFE_BOTTOM})` : "32px",
  transform: "translateX(-50%)",
  maxWidth: "calc(100vw - 32px)",
  boxSizing: "border-box",
  padding: "12px 18px",
  borderRadius: "14px",
  background: "var(--surface-sheen)",
  border: "1px solid var(--border)",
  boxShadow: "0 10px 30px rgba(var(--shadow-rgb), 0.4), var(--shine)",
  color: "var(--text)",
  fontFamily: "var(--font-body)",
  fontSize: "14px",
  textAlign: "center",
  zIndex: 60,
});

const bottomNavStyles = {
  bar: {
    position: "fixed",
    bottom: 0,
    left: 0,
    right: 0,
    display: "flex",
    paddingBottom: SAFE_BOTTOM,
    paddingLeft: "env(safe-area-inset-left, 0px)",
    paddingRight: "env(safe-area-inset-right, 0px)",
    background: "var(--bottom-bar-bg)",
    borderTop: "1px solid var(--border)",
    boxShadow: "var(--bottom-bar-shine)",
    zIndex: 30,
  },
  btn: (active) => ({
    position: "relative",
    flex: 1,
    background: "none",
    border: "none",
    minHeight: "56px",
    padding: "6px 0 8px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: "3px",
    cursor: "pointer",
    // Punto 108: --nav-inactive-color es --text-muted salvo en un tema
    // con la barra oscura y el fondo claro (el dorado de Navidad).
    color: active ? "var(--nav-active-color)" : "var(--nav-inactive-color)",
  }),
  // Marca de la pestaña activa (punto 85): una línea arcoíris abajo en
  // Ángel; en los otros temas --nav-active-mark es "none" y no se ve.
  activeMark: {
    position: "absolute",
    bottom: "3px",
    left: "50%",
    width: "28px",
    height: "3px",
    marginLeft: "-14px",
    borderRadius: "2px",
    background: "var(--nav-active-mark)",
    pointerEvents: "none",
  },
  // Punto 146 (navArch, solo Classic): en vez de la línea, un arco de
  // plata alrededor de la pestaña activa. Es un dibujo de fondo: el botón
  // mide y se toca igual.
  activeArch: {
    position: "absolute",
    top: "1px",
    bottom: 0,
    left: "50%",
    width: "54px",
    marginLeft: "-27px",
    background: "var(--nav-active-mark)",
    pointerEvents: "none",
  },
  // Caja fija y centrada: emojis y SVG quedan todos a la misma altura.
  iconWrap: {
    position: "relative",
    width: `${NAV_ICON_SIZE}px`,
    height: `${NAV_ICON_SIZE}px`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "24px",
    lineHeight: 1,
  },
  dot: {
    position: "absolute",
    top: "-2px",
    right: "-4px",
    width: "10px",
    height: "10px",
    borderRadius: "50%",
    background: "var(--accent2)",
    border: "2px solid var(--surface)",
  },
  label: { fontSize: "11px", fontWeight: 600, lineHeight: "14px" },
};

// Punto 92: globito y destello del botón Chat.
const chatAlertStyles = {
  // El globito y el destello van en este envoltorio, no dentro del botón:
  // .pt-relief le pone overflow: hidden y los recortaría.
  desktopWrap: { position: "relative", display: "inline-flex", borderRadius: "999px" },
  // Alrededor del ícono, sin tapar el texto de abajo.
  mobileEnergy: {
    position: "absolute",
    top: "50%",
    left: "50%",
    width: "32px",
    height: "32px",
    margin: "-16px 0 0 -16px",
  },
  badge: {
    position: "absolute",
    boxSizing: "border-box",
    background: "var(--accent2)",
    color: "var(--bg)",
    fontSize: "10px",
    fontWeight: 700,
    lineHeight: 1,
    borderRadius: "999px",
    minWidth: "16px",
    height: "16px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "0 3px",
    pointerEvents: "none",
  },
  desktopBadge: { top: "-6px", right: "-6px" },
  // Crece hacia la derecha: "99+" no tapa el ícono.
  mobileBadge: { top: "-6px", left: "calc(100% - 6px)" },
};

const formatChatUnread = (count) => (count > 99 ? "99+" : String(count));

function ChatUnreadBadge({ count, style }) {
  return (
    <span style={{ ...chatAlertStyles.badge, ...style }} aria-hidden="true">
      {formatChatUnread(count)}
    </span>
  );
}

// El destello de Momentos sin ver (Avatar.jsx) en un botón: las mismas
// variables del tema y la misma clase .pt-moment-glow. El aro de Ángel se
// recorta por dentro, porque acá no hay una foto que lo tape. Con "reducir
// movimiento" la capa que pulsa queda apagada y se ven solo las fijas.
function ChatEnergy({ radius }) {
  const layer = { position: "absolute", borderRadius: radius, pointerEvents: "none" };
  const mask = "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)";
  return (
    <>
      <span
        style={{
          ...layer,
          inset: "-4px",
          padding: "4px",
          background: "var(--moment-ring-image)",
          WebkitMask: mask,
          WebkitMaskComposite: "xor",
          maskComposite: "exclude",
        }}
        aria-hidden="true"
      />
      <span style={{ ...layer, inset: "-4px", boxShadow: "var(--moment-ring-halo)" }} aria-hidden="true" />
      <span style={{ ...layer, inset: 0, boxShadow: "var(--moment-unseen-shadow)" }} aria-hidden="true" />
      <span
        className="pt-moment-glow"
        style={{ ...layer, inset: 0, boxShadow: "var(--moment-glow-shadow)", opacity: 0 }}
        aria-hidden="true"
      />
    </>
  );
}

// Ícono del botón que abre el selector de temas: gota de acuarela con
// degradado arcoíris (punta roja → violeta abajo) y brillo blanco curvo,
// sobre una mancha de pintura de la que salen chorros que se afinan en
// curva y terminan en una bolita, más unos puntitos sueltos — redibujo
// simplificado de referencia-boton-temas.jpeg (2026-10-31). Los chorros
// son pocos y gruesos a propósito: a 28px tienen que leerse como
// "salpicó pintura", no como ruido. El amarillo queda solo dentro de la
// gota porque sobre el botón blanco de Pinky se pierde. Colores fijos a
// propósito (misma excepción que las banderas pride/el ícono de
// Arcoíris): no se pueden derivar de las 2 variables --accent/--accent2
// del tema activo. El SVG es estático: el rebote y la explosión al abrir el
// menú los pone ThemeMenu (BURST_PIECES).
const PAINT_DROP_PATH =
  "M16 6.4C19.1 10.8 22.9 14.7 22.9 19.8A6.9 6.9 0 1 1 9.1 19.8C9.1 14.7 12.9 10.8 16 6.4z";

function PaintDropIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="paint-drop-rainbow" x1="13" y1="7.5" x2="20" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff3d57" />
          <stop offset="22%" stopColor="#ff8a2a" />
          <stop offset="42%" stopColor="#ffd23a" />
          <stop offset="62%" stopColor="#36c96e" />
          <stop offset="80%" stopColor="#2f8bff" />
          <stop offset="100%" stopColor="#8a4dff" />
        </linearGradient>
        <radialGradient id="paint-drop-wash" cx="13.5" cy="14" r="8" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff" stopOpacity=".3" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="paint-drop-splash" x1="7" y1="0" x2="25" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#36c96e" />
          <stop offset="30%" stopColor="#ff8a2a" />
          <stop offset="70%" stopColor="#2f8bff" />
          <stop offset="100%" stopColor="#8a4dff" />
        </linearGradient>
      </defs>
      {/* Mancha de pintura detrás de la gota, de donde nacen los chorros */}
      <path d="M7.4 18.6C8.6 15.2 12 14.6 16 15.4C20.2 14.6 23.6 15.4 24.6 18.4C25.6 21.6 23 24.6 19.6 25.4C17.2 26.2 14.4 26.2 12 25.4C8.8 24.4 6.4 21.6 7.4 18.6z" fill="url(#paint-drop-splash)" opacity=".92" />
      {/* Chorros: cálidos a la izquierda, fríos a la derecha, goteos abajo */}
      <path d="M17 12.4Q12.3 6.9 7.1 3.4L6.5 3.8Q10.6 8.2 13 15.6z" fill="#ff3d57" />
      <circle cx="6.8" cy="3.6" r="1.2" fill="#ff3d57" />
      <path d="M14.6 14.9Q9 12.4 4 11.1L3.6 11.7Q8 14.1 12.2 19.1z" fill="#ff8a2a" />
      <circle cx="3.8" cy="11.4" r="1" fill="#ff8a2a" />
      <path d="M13.3 18.6Q7.4 18.7 2.4 19.4L2.4 20.2Q7.1 20.7 12.7 23.4z" fill="#36c96e" />
      <circle cx="2.4" cy="19.8" r="1.15" fill="#36c96e" />
      <path d="M18.9 15.8Q22.1 8.6 26.7 4.7L26.1 4.1Q20.5 7.1 15.1 12.2z" fill="#8a4dff" />
      <circle cx="26.4" cy="4.4" r="1.2" fill="#8a4dff" />
      <path d="M19.3 20.3Q24.6 16.3 29.5 14.9L29.3 14.3Q24 14.4 17.9 15.7z" fill="#2f8bff" />
      <circle cx="29.4" cy="14.6" r="1.05" fill="#2f8bff" />
      <path d="M12.1 23.3Q10.4 26.5 9.2 29.2L9.6 29.6Q11.5 27.4 14.9 25.7z" fill="#2f8bff" />
      <circle cx="9.4" cy="29.4" r="0.95" fill="#2f8bff" />
      <path d="M17.7 25.5Q20.8 27.3 22.4 29.4L22.8 29Q21.8 26.4 20.3 23.5z" fill="#8a4dff" />
      <circle cx="22.6" cy="29.2" r="0.85" fill="#8a4dff" />
      {/* Puntitos sueltos */}
      <circle cx="21.6" cy="3.4" r="0.95" fill="#1fb5ad" />
      <circle cx="10.8" cy="2.6" r="0.8" fill="#b37dff" />
      <circle cx="27.6" cy="22.6" r="1.1" fill="#ff7a5c" />
      <circle cx="4.2" cy="25" r="0.85" fill="#1fb5ad" />
      {/* Gota + velo de acuarela + borde apenas marcado */}
      <path d={PAINT_DROP_PATH} fill="url(#paint-drop-rainbow)" />
      <path d={PAINT_DROP_PATH} fill="url(#paint-drop-wash)" />
      <path d={PAINT_DROP_PATH} fill="none" stroke="#c4123f" strokeOpacity=".35" strokeWidth=".6" />
      {/* Brillo blanco curvo sobre el borde superior izquierdo */}
      <path d="M14.5 10.2C13 12.3 11.8 14.6 11.6 17.4" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" opacity=".92" />
      <circle cx="11.7" cy="20" r=".8" fill="#fff" opacity=".92" />
    </svg>
  );
}

// Explosión de pintura al abrir el menú de temas (2026-10-31, reemplaza a
// los 5 puntitos de 6px que casi no se notaban). Cada pieza sale disparada
// desde el centro del botón: "a" es el ángulo (0 = arriba, sentido
// horario), "d" la distancia en px, "w"/"h" el tamaño y "delay" un
// escalonado mínimo. "streak" son chorros alargados que se estiran en la
// dirección del disparo; "dot" son puntitos y manchas que se agrandan un
// poco. Todo se desvanece (ver @keyframes pt-paint-burst* en index.css).
// Ángulos y distancias irregulares a propósito (más masa hacia arriba y a
// los lados, como el abanico de la referencia): si son simétricos se lee
// como un sol o un fuego artificial, no como pintura.
// Mismos colores fijos que PaintDropIcon y la referencia (arcoíris +
// turquesa, lila y coral). El amarillo es un dorado más oscuro para que no
// se pierda sobre el rosa claro de Pinky.
const BURST_PIECES = [
  { kind: "streak", a: -30, d: 50, w: 5.5, h: 17, color: "#ff3d57", delay: 0 },
  { kind: "streak", a: -8, d: 42, w: 4, h: 11, color: "#f2b100", delay: 20 },
  { kind: "streak", a: 22, d: 52, w: 5.5, h: 17, color: "#8a4dff", delay: 0 },
  { kind: "streak", a: -70, d: 48, w: 5, h: 15, color: "#ff8a2a", delay: 10 },
  { kind: "streak", a: -104, d: 40, w: 4.5, h: 12, color: "#36c96e", delay: 30 },
  { kind: "streak", a: 76, d: 46, w: 5, h: 15, color: "#2f8bff", delay: 10 },
  { kind: "streak", a: 112, d: 38, w: 4, h: 11, color: "#b37dff", delay: 40 },
  { kind: "streak", a: -165, d: 32, w: 4, h: 10, color: "#2f8bff", delay: 50 },
  { kind: "dot", a: -50, d: 33, w: 12, h: 10, color: "#ff7a5c", delay: 0 },
  { kind: "dot", a: 48, d: 30, w: 11, h: 10, color: "#1fb5ad", delay: 10 },
  { kind: "dot", a: -132, d: 30, w: 9, h: 8, color: "#ff3d57", delay: 30 },
  { kind: "dot", a: 150, d: 30, w: 8, h: 7, color: "#8a4dff", delay: 40 },
  { kind: "dot", a: -18, d: 60, w: 6, h: 6, color: "#1fb5ad", delay: 20 },
  { kind: "dot", a: 8, d: 58, w: 4, h: 4, color: "#ff7a5c", delay: 30 },
  { kind: "dot", a: 40, d: 62, w: 5, h: 5, color: "#b37dff", delay: 20 },
  { kind: "dot", a: -88, d: 60, w: 5, h: 5, color: "#ff3d57", delay: 40 },
  { kind: "dot", a: 95, d: 58, w: 6, h: 6, color: "#ff8a2a", delay: 30 },
  { kind: "dot", a: -142, d: 52, w: 5, h: 5, color: "#ff8a2a", delay: 60 },
  { kind: "dot", a: 130, d: 54, w: 4, h: 4, color: "#36c96e", delay: 60 },
];
// La pieza más tardía termina en 60 + 760 ms; se desmonta un poco después.
const BURST_DURATION_MS = 880;

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// Clase de animación en reposo por cada ícono de tema dentro del menú
// (mientras el menú está abierto, no requiere hover) — ver los
// @keyframes correspondientes en index.css. Todas son MUY sutiles y en
// loop, usando filter/transform (no "color": los emojis a color ignoran
// esa propiedad, mismo aprendizaje que el fix del ícono de guardar en
// Feed.jsx). El brillo de Noche/Atardecer usa un color fijo propio de
// CADA tema (no el tema activo) — representan una opción concreta del
// menú, no el estado actual, misma excepción que PaintDropIcon.
const THEME_ICON_ANIM_CLASS = {
  noche: "pt-theme-icon-noche",
  arcoiris: "pt-theme-icon-arcoiris",
  oceano: "pt-theme-icon-oceano",
  atardecer: "pt-theme-icon-atardecer",
  elegante: "pt-theme-icon-elegante",
};

// Temas cuyo ícono es un SVG propio en vez del emoji (punto 73): 🩷 no
// existe en sistemas viejos. Pinky queda quieto en el menú (sin clase de
// animación): no se suman animaciones en bucle.
const THEME_SVG_ICONS = {
  pinky: PinkyHeartIcon,
  // Ángel (punto 85): dos alas con puntas arcoíris, también quieta.
  angel: AngelWingsIcon,
};

function ThemeMenu() {
  const { t } = useLanguage();
  const { themeKey: selected, setTheme, bgFxEnabled, setBgFxEnabled } = useTheme();
  const [open, setOpen] = useState(false);
  // Temas especiales disponibles hoy (se calcula al dibujar el menú) y si
  // el tema puesto tiene un efecto de fondo (para mostrar el interruptor
  // "Efectos de fondo", punto 112).
  const specialKeys = getActiveSpecialThemeKeys();
  const selectedDef = getThemeDef(resolveThemeKey(selected));
  const selectedHasBgFx = themeHasBgFx(selectedDef);
  // Parallax (puntos 112 y 113): todos los temas con efecto de fondo, con
  // los efectos encendidos y en un teléfono (deviceTilt.js).
  const tilt = useTiltPref();
  const showTiltRow = themeHasParallax(selectedDef) && bgFxEnabled && tiltSupported();
  // { id, x, y } de la explosión en curso (centro del botón en la
  // ventana), o null. El id cambia en cada apertura para reiniciar las
  // animaciones aunque se toque de nuevo antes de que terminen.
  const [burst, setBurst] = useState(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!burst) return undefined;
    const timer = setTimeout(() => setBurst(null), BURST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [burst]);

  useEffect(() => {
    function handleClickOutside(e) {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e) {
      if (e.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleSelect = (key) => {
    setTheme(key);
    // Suena UNA sola vez al confirmar (nunca en hover ni en loop) — si key
    // es ROTATIVO_KEY, playThemeSound reconoce el tick neutro por su
    // propia clave ("rotativo"), sin importar qué tema resuelva ese día.
    playThemeSound(key);
    setOpen(false);
  };

  return (
    <div style={themeStyles.wrapper} ref={panelRef}>
      <button
        style={themeStyles.themeBtn}
        aria-label={t("nav.theme")}
        aria-expanded={open}
        onClick={(e) => {
          const willOpen = !open;
          setOpen(willOpen);
          // La explosión solo se dispara al ABRIR (no al cerrar ni al
          // seleccionar un tema), una vez por toque — mismo patrón que
          // "likePop" en PostCard (Feed.jsx): un estado corto que se apaga
          // solo, sin dejar nada animando de fondo. Con "reducir
          // movimiento" no se monta nada.
          if (willOpen && !prefersReducedMotion()) {
            const r = e.currentTarget.getBoundingClientRect();
            setBurst({ id: Date.now(), x: r.left + r.width / 2, y: r.top + r.height / 2 });
          }
        }}
      >
        {/* El key reinicia el rebote en cada apertura */}
        <span
          key={burst ? burst.id : "idle"}
          className={burst ? "pt-paint-drop-bounce" : undefined}
          style={themeStyles.dropIcon}
        >
          <PaintDropIcon />
        </span>
      </button>
      {/* Capa fija (no suma scroll horizontal aunque las piezas salgan de
          la pantalla), sin clics y por debajo del panel del menú. */}
      {burst && (
        <div
          key={burst.id}
          className="pt-paint-burst"
          style={{ left: burst.x, top: burst.y }}
          aria-hidden="true"
        >
          {BURST_PIECES.map((p, i) => (
            <span
              key={i}
              className={p.kind === "streak" ? "pt-paint-burst-streak" : "pt-paint-burst-dot"}
              style={{
                width: p.w,
                height: p.h,
                marginLeft: -p.w / 2,
                marginTop: -p.h / 2,
                background: p.color,
                "--a": `${p.a}deg`,
                "--d": `${-p.d}px`,
                animationDelay: `${p.delay}ms`,
              }}
            />
          ))}
        </div>
      )}
      {open && (
        <div style={themeStyles.panel}>
          {Object.entries(THEMES).map(([key, theme]) => {
            const SvgIcon = THEME_SVG_ICONS[key];
            return (
              <button
                type="button"
                key={key}
                style={themeStyles.option(selected === key)}
                aria-pressed={selected === key}
                onClick={() => handleSelect(key)}
              >
                <span
                  className={THEME_ICON_ANIM_CLASS[key]}
                  style={themeStyles.animatedIcon}
                  aria-hidden="true"
                >
                  {SvgIcon ? <SvgIcon /> : theme.emoji}
                </span>
                <span>{t(theme.labelKey)}</span>
              </button>
            );
          })}
          {/* Punto 108: el tema especial disponible hoy, en la misma lista,
              debajo de Ángel; siempre se llama "Special Pride". Desaparece
              solo al vencer. */}
          {specialKeys.map((key) => {
            const SvgIcon = SPECIAL_THEME_ICONS[key];
            return (
              <button
                type="button"
                key={key}
                style={themeStyles.option(selected === key)}
                aria-pressed={selected === key}
                onClick={() => handleSelect(key)}
              >
                <span style={themeStyles.animatedIcon} aria-hidden="true">
                  {SvgIcon ? <SvgIcon /> : "✨"}
                </span>
                <span>{t(SPECIAL_THEMES[key].labelKey)}</span>
              </button>
            );
          })}
          <button
            type="button"
            style={themeStyles.option(selected === ROTATIVO_KEY)}
            aria-pressed={selected === ROTATIVO_KEY}
            onClick={() => handleSelect(ROTATIVO_KEY)}
          >
            <span
              className="pt-theme-icon-rotativo"
              style={themeStyles.animatedIcon}
              aria-hidden="true"
            >
              🔄
            </span>{" "}
            {t("nav.themeRotating")}
          </button>
          {/* Punto 112: un solo interruptor para la nieve, las estrellas y
              los pétalos, al final del menú, solo si el tema puesto (o el
              del día, con Rotativo) tiene un efecto de fondo. */}
          {selectedHasBgFx && (
            <button
              type="button"
              role="switch"
              aria-checked={bgFxEnabled}
              style={specialMenuStyles.bgFxRow}
              onClick={() => setBgFxEnabled(!bgFxEnabled)}
            >
              <span>
                <span aria-hidden="true">✨ </span>
                {t("nav.bgEffects")}
              </span>
              <span style={specialMenuStyles.track(bgFxEnabled)} aria-hidden="true">
                <span style={specialMenuStyles.knob(bgFxEnabled)} />
              </span>
            </button>
          )}
          {/* Punto 112, parallax: en el iPhone, encenderla pide el permiso
              del sensor a Safari (tiene que ser dentro de este toque). */}
          {showTiltRow && (
            <button
              type="button"
              role="switch"
              aria-checked={tilt.enabled}
              style={specialMenuStyles.bgFxRow}
              onClick={() => (tilt.enabled ? disableTilt() : enableTilt())}
            >
              <span>
                <span aria-hidden="true">📱 </span>
                {t("tilt.menu")}
              </span>
              <span style={specialMenuStyles.track(tilt.enabled)} aria-hidden="true">
                <span style={specialMenuStyles.knob(tilt.enabled)} />
              </span>
            </button>
          )}
          {showTiltRow && tilt.denied && tiltNeedsPermission() && (
            <p style={specialMenuStyles.hint}>{t("tilt.denied")}</p>
          )}
        </div>
      )}
    </div>
  );
}

function BottomNav({ active, unreadCount, chatUnread, chatEnergy, onNavigate, myIdentity, mySymbol }) {
  const { t } = useLanguage();
  const { themeKey } = useTheme();
  const themeDef = getThemeDef(resolveThemeKey(themeKey));
  const lineIcons = !!themeDef?.lineIcons;
  const activeMarkStyle = themeDef?.navArch ? bottomNavStyles.activeArch : bottomNavStyles.activeMark;
  return (
    <nav style={bottomNavStyles.bar} aria-label={t("nav.main")}>
      {getBottomTabs(t).map((tab) => {
        const isActive = active === tab.key;
        const hasUnread = tab.key === "notificaciones" && unreadCount > 0;
        const isChat = tab.key === "chat";
        const hasChatUnread = isChat && chatUnread > 0;
        return (
          <button
            key={tab.key}
            style={bottomNavStyles.btn(isActive)}
            aria-current={isActive ? "page" : undefined}
            aria-label={
              hasUnread
                ? t("nav.alertsUnread", { n: unreadCount })
                : hasChatUnread
                ? t("nav.chatUnread", { n: formatChatUnread(chatUnread) })
                : undefined
            }
            onClick={() => onNavigate(tab.key)}
          >
            <span style={bottomNavStyles.iconWrap} aria-hidden="true">
              {isChat && chatEnergy && (
                <span style={chatAlertStyles.mobileEnergy}>
                  <ChatEnergy radius="50%" />
                </span>
              )}
              {tab.key === "feed" ? (
                <HomeIcon identityText={myIdentity} symbol={mySymbol} active={isActive} size={NAV_ICON_SIZE} />
              ) : tab.key === "tienda" ? (
                <StoreIcon size={NAV_ICON_SIZE} />
              ) : lineIcons && LINE_ICON_PATHS[tab.key] ? (
                <LineNavIcon name={tab.key} size={NAV_ICON_SIZE} />
              ) : (
                tab.icon
              )}
              {hasUnread && <span style={bottomNavStyles.dot} />}
              {hasChatUnread && <ChatUnreadBadge count={chatUnread} style={chatAlertStyles.mobileBadge} />}
              {tab.key === "feed" && <VideoJobBadge style={chatAlertStyles.mobileBadge} />}
            </span>
            <span style={bottomNavStyles.label}>{tab.label}</span>
            {isActive && <span style={activeMarkStyle} aria-hidden="true" />}
          </button>
        );
      })}
    </nav>
  );
}

// Banner motivacional, compartido por TODAS las pantallas principales
// (Muro, Perfil, Chat, Buscar, y las vistas superpuestas) — antes vivía
// solo dentro de Feed.jsx (2026-07-28), se subió acá para que el estado
// de "cerrado" sea uno solo para toda la app, no repetido por pantalla:
// cerrarlo en cualquier lado lo cierra en todos lados durante la misma
// sesión (bannerDismissed, estado de React de App(), sin localStorage a
// propósito — al recargar o volver a entrar más tarde, vuelve a aparecer).
function MotivationalBanner({ onClose, t }) {
  return (
    <div style={bannerStyles.wrap}>
      <div style={bannerStyles.banner}>
        <span className="pt-banner-shine" style={bannerStyles.shine} aria-hidden="true" />
        <span aria-hidden="true" style={bannerStyles.spacer} />
        <p style={bannerStyles.text}>{t("nav.motivationalBanner")}</p>
        <button
          type="button"
          style={bannerStyles.closeBtn}
          onClick={onClose}
          aria-label={t("nav.closeBanner")}
        >
          ×
        </button>
      </div>
    </div>
  );
}

function App() {
  const isMobile = useIsMobile();
  const { t } = useLanguage();
  // Siempre empieza en el Muro (no se guarda la última pantalla): si una
  // pantalla falló, al volver a abrir la app no se vuelve a ella.
  const [view, setView] = useState("feed"); // "perfil" | "feed" | "chat" | "buscar" | "notificaciones"
  const [currentUid, setCurrentUid] = useState(null);
  const [viewingProfileUid, setViewingProfileUid] = useState(null);
  const [viewingSaved, setViewingSaved] = useState(false);
  const [viewingPostId, setViewingPostId] = useState(null);
  const [viewingGroupId, setViewingGroupId] = useState(null);
  const [viewingEventId, setViewingEventId] = useState(null);
  // Producto pendiente de abrir dentro de la Tienda al llegar desde un
  // regalo en el chat (GiftNotification.jsx -> onOpenProduct). La Tienda
  // no es un overlay de App.js (StoreScreen.jsx maneja su propia
  // navegación interna a ProductDetailScreen — ver su docstring), así
  // que cruzar de "chat" a "un producto puntual de la tienda" necesita
  // este puente: se cambia de pestaña Y se le pasa el id a StoreScreen,
  // que lo consume una vez (onConsumeStoreProduct) para no reabrir el
  // mismo producto si el usuario vuelve a la lista y sale de nuevo.
  const [storeProductId, setStoreProductId] = useState(null);
  // Momento propio a abrir al tocar una notificación "momentLike" (punto
  // 66, commit 6). El visor se abre encima de cualquier pantalla, sin
  // cambiar de pestaña. { id, starRain, openedAt }: starRain (punto 86) es
  // true la primera vez que se toca esa notificación (lluvia de estrellas
  // dentro del momento); openedAt hace que cada apertura monte el visor
  // de cero.
  const [momentToOpen, setMomentToOpen] = useState(null);
  // unlockMomentMusic: play() de la música en el mismo toque que abre el
  // momento, que es lo que el iPhone exige (punto 125).
  const openMoment = (id, { starRain = false } = {}) => {
    unlockMomentMusic();
    setMomentToOpen({ id, starRain, openedAt: Date.now() });
  };
  // Aviso corto "Este momento ya no está disponible" cuando el visor falla
  // (ver su LoadErrorBoundary abajo): se cierra el visor y se queda donde
  // estabas (Avisos), sin tumbar la app.
  const [momentNotice, setMomentNotice] = useState(false);
  useEffect(() => {
    if (!momentNotice) return undefined;
    const timer = setTimeout(() => setMomentNotice(false), MOMENT_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [momentNotice]);
  const handleMomentError = () => {
    setMomentToOpen(null);
    setMomentNotice(true);
  };
  const [bannerDismissed, setBannerDismissed] = useState(false);
  // Punto 87: filtro del muro ("todos" | "siguiendo" | "explorar" |
  // "grupos" | "eventos") y hashtag elegido. Viven acá y no en Feed.jsx
  // para que sigan iguales al ir a otra pestaña y volver al Muro. Solo en
  // memoria (como bannerDismissed): al recargar vuelven a "todos"/null.
  const [feedTab, setFeedTab] = useState("todos");
  const [activeHashtag, setActiveHashtag] = useState(null);
  // Sombra de la barra fija de escritorio solo cuando ya se bajó un poco.
  const [scrolled, setScrolled] = useState(false);
  const { unreadCount } = useNotifications(currentUid);

  useEffect(() => {
    if (isMobile) return undefined;
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [isMobile]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setCurrentUid(u ? u.uid : null));
    return unsub;
  }, []);

  // Marca "en línea" mientras haya sesión (con latido periódico para que
  // "lastSeen" no quede viejo) y, al mejor esfuerzo, "offline" al cerrar
  // la pestaña — ver presence.js. El cierre de sesión EXPLÍCITO (botón
  // "Cerrar sesión") se marca aparte en AuthProfile.jsx, antes de
  // signOut(auth) (una vez cerrada la sesión, la escritura ya no pasaría
  // las reglas de Firestore).
  useOnlinePresence(currentUid);

  // Punto 97: si las notificaciones están activas en este dispositivo,
  // confirma el token una vez por día (ver push.js).
  usePushRefresh(currentUid);

  // En vivo, para que el icono de Inicio cambie al instante si el usuario
  // edita su identidad (AuthProfile.jsx). Sale de AllUsersContext, sin un
  // listener propio sobre users/{uid} (punto 70, commit 9c).
  const myProfile = useUserProfile(currentUid);
  const myIdentity = myProfile?.identity || "";
  const mySymbol = myProfile?.symbol;

  // Fuga B (punto 82): una vez por sesión, repara tus filas de follows/ y
  // copia y borra el arreglo "following" viejo si quedó — ver follows.js.
  useFollowsMigration(currentUid, myProfile);

  // Punto 84, commit 2: una vez por sesión, completa el resumen de tus
  // conversaciones de antes en chats/{chatId} — ver chatMessages.js.
  useChatsMigration(currentUid);

  // Las cinco vistas superpuestas (perfil público, guardados, post
  // individual, grupo, evento) son mutuamente excluyentes: abrir cualquiera
  // cierra las otras cuatro.
  const openProfile = (uid) => {
    setViewingProfileUid(uid);
    setViewingSaved(false);
    setViewingPostId(null);
    setViewingGroupId(null);
    setViewingEventId(null);
  };
  const closeProfile = () => setViewingProfileUid(null);

  const openSaved = () => {
    setViewingSaved(true);
    setViewingProfileUid(null);
    setViewingPostId(null);
    setViewingGroupId(null);
    setViewingEventId(null);
  };
  const closeSaved = () => setViewingSaved(false);

  const openPost = (postId) => {
    setViewingPostId(postId);
    setViewingProfileUid(null);
    setViewingSaved(false);
    setViewingGroupId(null);
    setViewingEventId(null);
  };
  const closePost = () => setViewingPostId(null);

  const openGroup = (groupId) => {
    setViewingGroupId(groupId);
    setViewingProfileUid(null);
    setViewingSaved(false);
    setViewingPostId(null);
    setViewingEventId(null);
  };
  const closeGroup = () => setViewingGroupId(null);

  const openEvent = (eventId) => {
    setViewingEventId(eventId);
    setViewingProfileUid(null);
    setViewingSaved(false);
    setViewingPostId(null);
    setViewingGroupId(null);
  };
  const closeEvent = () => setViewingEventId(null);

  const navigate = (key) => {
    setView(key);
    closeProfile();
    setViewingSaved(false);
    setViewingPostId(null);
    setViewingGroupId(null);
    setViewingEventId(null);
    setStoreProductId(null);
  };

  // Para el resaltado de pestaña activa: ninguna pestaña se ve "activa"
  // mientras haya una vista superpuesta abierta (perfil público, guardados,
  // un post individual, un grupo o un evento). También lo usa
  // handleNavClick para saber si ya estás viendo el Muro.
  const anyOverlayOpen =
    !!viewingProfileUid || viewingSaved || !!viewingPostId || !!viewingGroupId || !!viewingEventId;

  // Punto 146: el Muro con publicaciones es la pantalla donde casi todo el
  // texto va en tarjetas; en las demás hay texto directo sobre el fondo.
  const onWallCards = view === "feed" && !anyOverlayOpen && (feedTab === "todos" || feedTab === "siguiendo");

  // Punto 92: un perfil o un post abierto desde el Chat ya es otra sección.
  const { unreadCount: chatUnread, showEnergy: chatEnergy } = useChatUnread(
    currentUid,
    view === "chat" && !anyOverlayOpen
  );

  // Punto 98: el mismo número sobre el ícono de la app instalada. Se vuelve
  // a poner al volver a primer plano, por si un push dejó otro número. Sin
  // sesión el conteo es 0 y se borra.
  useEffect(() => {
    setAppBadge(chatUnread);
    const onVisible = () => {
      if (document.visibilityState === "visible") setAppBadge(chatUnread);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [chatUnread]);

  // Punto 87: botón Muro como en Facebook (barra superior de escritorio y
  // barra inferior de celular). Si ya estás en el Muro, sin ninguna vista
  // superpuesta, sube suave hasta la publicación más reciente. Si venís de
  // otra pestaña o de una vista superpuesta, te lleva al Muro arriba del
  // todo (sin animación: es un cambio de pantalla). El filtro y el hashtag
  // no se tocan. Las otras pestañas siguen igual que antes.
  const handleNavClick = (key) => {
    if (key !== "feed") {
      navigate(key);
      return;
    }
    // Punto 101: con un video del próximo post en curso, el Muro abre en
    // una pestaña donde se ve el editor (en Explorar, Grupos y Eventos no
    // está).
    if (getVideoJobState(VIDEO_DEST_FEED).status !== "idle" && feedTab !== "todos" && feedTab !== "siguiendo") {
      setFeedTab("todos");
    }
    const alreadyOnWall = view === "feed" && !anyOverlayOpen;
    if (alreadyOnWall) {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
      return;
    }
    navigate("feed");
    window.scrollTo(0, 0);
  };

  // Desde un mensaje de regalo en el chat (GiftNotification.jsx): cambia
  // a la pestaña Tienda y le pide a StoreScreen que abra ESE producto
  // directamente, sin pasar por su lista principal.
  const openStoreProduct = (productId) => {
    setView("tienda");
    closeProfile();
    setViewingSaved(false);
    setViewingPostId(null);
    setViewingGroupId(null);
    setViewingEventId(null);
    setStoreProductId(productId);
  };

  // Punto 97: tocar una notificación push abre ese chat. El service worker
  // manda "pt-open-chat" si la app ya estaba abierta, o la abre en
  // /?chat=<uid> (se lee una vez al arrancar y se quita de la URL). Chat.jsx
  // consume el pedido con onOpenRequestDone.
  const [chatToOpen, setChatToOpen] = useState(null); // { uid, at } | null
  const openChatFromPushRef = useRef(null);
  openChatFromPushRef.current = (uid) => {
    navigate("chat");
    setMomentToOpen(null);
    setChatToOpen({ uid, at: Date.now() });
  };
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const uid = params.get("chat");
    if (uid) {
      params.delete("chat");
      const rest = params.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
      openChatFromPushRef.current(uid);
    }
    if (!("serviceWorker" in navigator)) return undefined;
    const onMessage = (event) => {
      const data = event.data || {};
      if (data.type === "pt-open-chat" && typeof data.uid === "string" && data.uid) {
        openChatFromPushRef.current(data.uid);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  let content;
  if (viewingPostId) {
    content = <PostView postId={viewingPostId} onBack={closePost} onOpenProfile={openProfile} />;
  } else if (viewingGroupId) {
    content = <GroupView groupId={viewingGroupId} onBack={closeGroup} onOpenProfile={openProfile} />;
  } else if (viewingEventId) {
    content = <EventView eventId={viewingEventId} onBack={closeEvent} onOpenProfile={openProfile} />;
  } else if (viewingSaved) {
    content = <SavedPosts onBack={closeSaved} onOpenProfile={openProfile} />;
  } else if (viewingProfileUid) {
    content = (
      <UserProfile uid={viewingProfileUid} onBack={closeProfile} onOpenProfile={openProfile} />
    );
  } else if (view === "feed") {
    content = (
      <Feed
        onOpenProfile={openProfile}
        onOpenGroup={openGroup}
        onOpenEvent={openEvent}
        feedTab={feedTab}
        setFeedTab={setFeedTab}
        activeHashtag={activeHashtag}
        setActiveHashtag={setActiveHashtag}
      />
    );
  } else if (view === "chat") {
    content = (
      <Chat
        onOpenProfile={openProfile}
        onOpenPost={openPost}
        onOpenProduct={openStoreProduct}
        openRequest={chatToOpen}
        onOpenRequestDone={() => setChatToOpen(null)}
      />
    );
  } else if (view === "buscar") {
    content = <Search onOpenProfile={openProfile} />;
  } else if (view === "tienda") {
    content = (
      <StoreScreen
        onOpenProfile={openProfile}
        initialProductId={storeProductId}
        onConsumeInitialProductId={() => setStoreProductId(null)}
        onGoToSearch={() => navigate("buscar")}
      />
    );
  } else if (view === "notificaciones") {
    content = (
      <NotificationsScreen
        onOpenProfile={openProfile}
        onOpenPost={openPost}
        onOpenProduct={openStoreProduct}
        onOpenMoment={openMoment}
      />
    );
  } else {
    content = <AuthProfile onOpenProfile={openProfile} onOpenSaved={openSaved} />;
  }

  return (
    <div style={{ paddingBottom: isMobile ? `calc(${BOTTOM_NAV_HEIGHT + 8}px + ${SAFE_BOTTOM})` : 0 }}>
      <ThemeBackgroundFx calm={!onWallCards} />
      <ThemeSweep />
      <TiltPrompt bottom={isMobile ? `calc(${BOTTOM_NAV_HEIGHT + 12}px + ${SAFE_BOTTOM})` : "20px"} />
      <header style={isMobile ? navStyles.bar : { ...navStyles.bar, ...navStyles.stickyBar(scrolled) }}>
        <div style={navStyles.logoSlot}>
          <ThemeLogo />
          <LogoTitle />
        </div>
        {!isMobile && (
          <nav style={navStyles.buttonsGroup} aria-label={t("nav.main")}>
            {getDesktopTabs(t).map((tab) => {
              const active = !anyOverlayOpen && view === tab.key;
              const isChat = tab.key === "chat";
              const isFeed = tab.key === "feed";
              const hasChatUnread = isChat && chatUnread > 0;
              const button = (
                <button
                  key={tab.key}
                  className="pt-relief"
                  style={navStyles.button(active)}
                  aria-current={active ? "page" : undefined}
                  aria-label={hasChatUnread ? t("nav.chatUnread", { n: formatChatUnread(chatUnread) }) : undefined}
                  onClick={() => handleNavClick(tab.key)}
                >
                  {tab.key === "feed" && (
                    <HomeIcon identityText={myIdentity} symbol={mySymbol} active={active} onPill size={17} />
                  )}
                  {tab.key === "tienda" && <StoreIcon size={17} />}
                  {tab.label}
                </button>
              );
              // Punto 101: globito del video en preparación sobre el Muro.
              if (isFeed) {
                return (
                  <span key={tab.key} style={chatAlertStyles.desktopWrap}>
                    {button}
                    <VideoJobBadge style={chatAlertStyles.desktopBadge} />
                  </span>
                );
              }
              if (!isChat) return button;
              return (
                <span key={tab.key} style={chatAlertStyles.desktopWrap}>
                  {chatEnergy && <ChatEnergy radius="999px" />}
                  {button}
                  {hasChatUnread && <ChatUnreadBadge count={chatUnread} style={chatAlertStyles.desktopBadge} />}
                </span>
              );
            })}
          </nav>
        )}
        <div style={navStyles.actionsSlot}>
          <ThemeMenu />
          {!isMobile && (
            <Notifications
              onOpenProfile={openProfile}
              onOpenPost={openPost}
              onOpenProduct={openStoreProduct}
              onOpenMoment={openMoment}
            />
          )}
        </div>
      </header>

      {currentUid && !bannerDismissed && (
        <MotivationalBanner onClose={() => setBannerDismissed(true)} t={t} />
      )}

      <main
        key={
          viewingPostId
            ? `post-${viewingPostId}`
            : viewingGroupId
            ? `group-${viewingGroupId}`
            : viewingEventId
            ? `event-${viewingEventId}`
            : viewingSaved
            ? "saved"
            : viewingProfileUid
            ? `profile-${viewingProfileUid}`
            : view
        }
        className="pt-view-fade"
      >
        {/* Dentro de <main> con su key: al cambiar de pantalla se vuelven a
            montar, así un error en una no deja trabadas las demás. */}
        <LoadErrorBoundary
          onHome={() => {
            navigate("feed");
            window.scrollTo(0, 0);
          }}
        >
          <Suspense fallback={<ScreenLoading />}>{content}</Suspense>
        </LoadErrorBoundary>
      </main>

      {/* El visor va fuera de <main>: con su propia protección, un error
          adentro lo cierra con un aviso en vez de tumbar toda la app. */}
      {currentUid && momentToOpen && (
        <LoadErrorBoundary key={momentToOpen.openedAt} onError={handleMomentError}>
          <MomentViewer
            authorUids={[currentUid]}
            startMomentId={momentToOpen.id}
            starRainOnOpen={momentToOpen.starRain}
            onClose={() => setMomentToOpen(null)}
            onUnavailable={handleMomentError}
          />
        </LoadErrorBoundary>
      )}

      {momentNotice && (
        <div role="status" style={momentNoticeStyle(isMobile)}>
          {t("moments.unavailable")}
        </div>
      )}

      {isMobile && (
        <BottomNav
          active={anyOverlayOpen ? null : view}
          unreadCount={unreadCount}
          chatUnread={chatUnread}
          chatEnergy={chatEnergy}
          onNavigate={handleNavClick}
          myIdentity={myIdentity}
          mySymbol={mySymbol}
        />
      )}

      {/* Punto 86: lluvia de estrellas (StarRain.jsx), una sola vez acá,
          por encima de todo; la dispara MomentViewer. */}
      <StarRainHost />
    </div>
  );
}

export default App;
