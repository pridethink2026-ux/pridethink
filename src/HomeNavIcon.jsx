import React, { useId } from "react";
import { getHomeIcon } from "./homeIcon";
import { getThemeDef, resolveThemeKey } from "./themes";
import { useTheme } from "./ThemeContext";

/*
  HomeIcon
  --------
  Icono de "Inicio" (pestana Muro) de la navegacion, personalizado segun la
  identidad libre del usuario logueado. La logica de que forma y que
  colores usar vive en homeIcon.js (getHomeIcon); este componente solo se
  encarga de dibujar el SVG correspondiente.

  Formas (trazo solamente, sin relleno, estilo minimalista):
  - "house": casita simple (por defecto, cuando no se detecta nada).
  - "doghouse": casa con entrada en arco redondeado (identidad con perro).
  - "scratchTower": torre rascadora (gato). Reemplaza al arenero, que en
    Estados Unidos se puede tomar como burla (Rorby, punto 150).
  - "birdhouse": casita de pajaro con agujero redondo y palito (ave).
  - "castle": castillo con torres y almenas (identidad de realeza).
  - Las demas (punto 150), una por figura: ver SHAPE_BY_FIGURE en homeIcon.js.

  Colores: si homeIcon.js detecto una bandera pride en la identidad, el
  trazo usa un degradado con esos colores (fijos, son los colores oficiales
  de cada bandera, no colores de tema). Si no detecto nada, el degradado
  usa las variables de tema activo (--accent / --accent2 de themes.js), asi
  que sigue respetando el tema visual elegido.

  onPill (pestanas de la barra superior de escritorio): el fondo de la
  pestana ACTIVA es claro en los 6 temas y casi del mismo tono que
  --accent/--accent2 (en Noche Violeta la casita desaparecia). Por eso,
  activa y sobre la pastilla, la casita sin bandera usa currentColor (el
  --tab-active-text oscuro que ya pinta el texto, mismo truco que StoreIcon
  en App.js); con bandera conserva sus colores y suma un contorno
  currentColor por debajo para que se recorte del fondo.

  Ícono metálico (punto 108): un tema puede traer homeIconMetal (themes.js;
  hoy navidad2026, plata brillante) para la barra inferior del celular
  (no en la pastilla de escritorio): la casita sin bandera usa esos
  colores; con o sin bandera, lleva un borde claro por debajo (edge), una
  sombra suave (shadow) y, sin seleccionar, una opacidad más alta
  (inactiveOpacity) para que se lea sobre una barra oscura. En el resto de
  los temas no cambia nada.

  Cada instancia genera su propio id de gradiente (useId) para poder
  mostrarse a la vez en la nav de escritorio y en la barra inferior movil
  sin que los ids de <linearGradient> choquen entre si.
*/

const SHAPES = {
  house: (
    <path d="M4 12 L12 4 L20 12 L20 20 L4 20 Z" />
  ),
  doghouse: (
    <>
      <path d="M3 12 L12 4 L21 12 L21 20 L3 20 Z" />
      <path d="M9 20 V14 A3 3 0 0 1 15 14 V20" />
    </>
  ),
  scratchTower: (
    <>
      <path d="M3 21H21M7 21V10M3.5 10H11M5.7 14l2.6-1M5.7 17.5l2.6-1M16 13V5M11.5 5H20.5M19 5V7.3" />
      <circle cx="19" cy="8.6" r="1.2" />
      <path d="M11.5 21V14.5A1.5 1.5 0 0 1 13 13H19A1.5 1.5 0 0 1 20.5 14.5V21" />
      <circle cx="16" cy="17.2" r="1.9" />
    </>
  ),
  burrow: (
    <>
      <path d="M2 20.5C3.5 12 7.5 8 12 8S20.5 12 22 20.5Z" />
      <path d="M7.5 20.5C7.5 16 9 13.5 12 13.5S16.5 16 16.5 20.5M12 8V4.5M12 7L9.5 4.8M12 7L14.5 4.8M10.6 18v.01M13.4 18v.01" />
    </>
  ),
  treeHollow: (
    <>
      <path d="M8 21V13.3C4.8 13.8 2.5 11.7 3 9C2.8 6.3 5.3 4.5 7.7 5.2C9 2.2 15 2.2 16.3 5.2C18.7 4.5 21.2 6.3 21 9C21.5 11.7 19.2 13.8 16 13.3V21M4.5 21H19.5" />
      <circle cx="12" cy="13.5" r="2.3" />
      <path d="M10.5 18.5h.01M13.5 19h.01" />
    </>
  ),
  cave: (
    <>
      <path d="M2 20.5L5.5 12.5L8.5 10.5L11 5.5L14.5 7L18 11.5L19.5 14.5L22 20.5Z" />
      <path d="M8 20.5V17A4 4 0 0 1 16 17V20.5M11 5.5L12.5 9.5" />
    </>
  ),
  riverbank: (
    <>
      <path d="M2 16.5Q4 14.5 6 16.5T10 16.5T14 16.5T18 16.5T22 16.5M2 20.5Q4 18.5 6 20.5T10 20.5T14 20.5T18 20.5T22 20.5M2 12.5C6 12.5 6.5 9.5 9.5 9.5C12 9.5 12.5 12.5 15.5 12.5M17 12.5V9.5M20.5 12.5V7" />
      <rect x="16" y="4.5" width="2" height="5" rx="1" />
      <rect x="19.5" y="2.5" width="2" height="4.5" rx="1" />
    </>
  ),
  carrotBurrow: (
    <path d="M1.5 20.5C2.3 13.5 4.5 10.5 7.7 10.5S13.1 13.5 13.9 20.5ZM5 20.5C5 17 5.9 15.3 7.7 15.3S10.4 17 10.4 20.5M16 11.5H22L19 20.5ZM19 11.5V6.5M19 9L16.7 6M19 9L21.3 6M17 14.5H18.5" />
  ),
  moonMountain: (
    <>
      <path d="M2 20.5L8.5 9.5L12.5 15.5L15 12.5L22 20.5ZM6.7 12.5L8.5 13.8L10.5 12.5" />
      <path d="M18 2.5A4 4 0 1 0 21.5 8.3A3.9 3.9 0 0 1 18 2.5Z" />
    </>
  ),
  rock: (
    <path d="M2 21L4.5 15.5L8 13.5L9.5 10.5H16L18 14L20.5 16L22 21ZM9.5 10.5L11.5 15L9.5 17.5M16 10.5L15 14M9.3 7.5A3.5 3.5 0 0 1 16.2 7.5M12.75 1.5V2M7 3.5L7.5 4M18.5 3.5L18 4" />
  ),
  bamboo: (
    <path d="M7 21.5V3M10.5 21.5V3M7 3H10.5M7 9H10.5M7 15H10.5M15 21.5V8M18 21.5V8M15 8H18M15 12.5H18M15 17.5H18M4.5 21.5H20.5M10.5 7.5C11.5 4.5 14 3 17.5 3.5C17 6.5 14 8.3 10.5 7.5ZM7 13.5C3.8 13.5 2.3 11.5 2.5 8.8C5.3 9 7 10.8 7 13.5Z" />
  ),
  log: (
    <>
      <ellipse cx="7" cy="14.5" rx="4.3" ry="5.5" />
      <ellipse cx="7" cy="14.5" rx="1.9" ry="2.7" />
      <path d="M7 9H18C20.2 9 21.5 11.5 21.5 14.5S20.2 20 18 20H7M13 9V6L16 4M14.5 12.8H18M13.5 16.3H16.5" />
    </>
  ),
  flower: (
    <>
      <path d="M13.94 5.33A2.3 2.3 0 1 1 15.14 9.02A2.3 2.3 0 1 1 12 11.3A2.3 2.3 0 1 1 8.86 9.02A2.3 2.3 0 1 1 10.06 5.33A2.3 2.3 0 1 1 13.94 5.33Z" />
      <circle cx="12" cy="8" r="1.3" />
      <path d="M12 13.5V21.5M12 20.5C8.5 20.7 6.3 19 6 16C9.3 16 11.5 17.5 12 20.5ZM12 18.5C12.3 15.7 14.5 14.2 18 14.7C17.6 17.5 15.3 19 12 18.5" />
    </>
  ),
  rainbow: (
    <path d="M4 15.5V14A8 8 0 0 1 20 14V15.5M7 15.5V14A5 5 0 0 1 17 14V15.5M10 15.5V14A2 2 0 0 1 14 14V15.5M3.5 20.5A2.3 2.3 0 0 1 3.7 16A2.5 2.5 0 0 1 8.3 16.2A2.2 2.2 0 0 1 8.3 20.5ZM15.7 20.5A2.2 2.2 0 0 1 15.7 16.2A2.5 2.5 0 0 1 20.3 16A2.3 2.3 0 0 1 20.5 20.5Z" />
  ),
  tower: (
    <path d="M7.5 21V10L5.5 8.5V4H8.5V6H10.5V4H13.5V6H15.5V4H18.5V8.5L16.5 10V21M4 21H20M7.5 10H16.5M10.5 16V14A1.5 1.5 0 0 1 13.5 14V16ZM12 4V1.5L15 2.3" />
  ),
  shell: (
    <path d="M10 19.5C5.5 17.5 2.5 14 3 10C4 5.5 7.5 3.5 12 3.5S20 5.5 21 10C21.5 14 18.5 17.5 14 19.5M12 18.5V3.5M11 18.5L6.5 5.3M13 18.5L17.5 5.3M10 19L3 10M14 19L21 10M9 21H15L14 18.5H10Z" />
  ),
  fireNest: (
    <>
      <path d="M3 14.5H21C20.5 18.7 17 21 12 21S3.5 18.7 3 14.5Z" />
      <path d="M6.5 18.5L9.5 14.5M11 21L15.5 14.5M16 19.7L18.5 14.5M9 14.5C7.5 13 7 11.5 7.5 9.5C8.2 10.3 9 10.7 9.8 10.7C9.5 7.5 11 4.5 13 2.5C13 5.5 16.5 7.5 16.5 11C16.5 12.5 16 13.7 15 14.5" />
    </>
  ),
  openDoor: (
    <path d="M4.5 21V4.5A1.5 1.5 0 0 1 6 3H14.5V21M14.5 3L20 5.5V22.5L14.5 21M2.5 21H14.5M17 13.5v.01M7 14H11.3A1.6 1.6 0 0 0 11.3 10.8A2.4 2.4 0 0 0 6.9 10.9A1.56 1.56 0 0 0 7 14ZM7.8 7l1.2 1 1.2-1" />
  ),
  workshop: (
    <path d="M3 21V9.5L13.5 4V9.5H21V21ZM13.5 9.5V21M6 13.5H11V17.5H6ZM8.5 13.5V12M6.8 21L7.8 17.5M10.2 21L9.2 17.5M16 21V15M18.5 21V15M15.5 15H19M16 15V13M18.5 15V12.5" />
  ),
  // Tocador: espejo con focos.
  vanity: (
    <>
      <path d="M2.5 17H21.5M4.5 17V21.5M19.5 17V21.5M7 17V8A5 5 0 0 1 17 8V17M10.3 10.5L12.8 8" />
      <path d="M4 13v.01M4 9v.01M5.5 5v.01M12 1.2v.01M18.5 5v.01M20 9v.01M20 13v.01" strokeWidth="2.4" />
    </>
  ),
  // Nube con aureola.
  cloud: (
    <>
      <path d="M7 20.5A4.2 4.2 0 0 1 6.7 12.1A5.6 5.6 0 0 1 17.4 12.4A4.1 4.1 0 0 1 17.2 20.5Z" />
      <ellipse cx="12" cy="4.2" rx="4.6" ry="1.7" />
    </>
  ),
  cauldron: (
    <>
      <path d="M3.5 10.5H20.5M5 10.5C3.3 15.5 5.7 20 12 20S20.7 15.5 19 10.5M7.5 19L6.3 21.7M16.5 19L17.7 21.7" />
      <circle cx="9.5" cy="6.7" r="1.3" />
      <circle cx="14" cy="4.2" r="1.8" />
    </>
  ),
  // Mansion con un murcielago.
  mansion: (
    <>
      <path d="M3 21V13L7 7L11 13V21M11 14.5H19.5V21M2 21H21.5M7 7V4.5M5.8 21V17.7A1.2 1.2 0 0 1 8.2 17.7V21M15.2 21V18H17V21" />
      <path d="M12.5 5.7C14 4.8 15.3 5.2 16 6.3L16.8 5.2L17.6 6.3C18.3 5.2 19.6 4.8 21.2 5.7C20 6.4 19.8 7.4 19.6 8.4C18.4 7.9 17.4 8.4 16.8 9.7C16.2 8.4 15.2 7.9 14 8.4C13.9 7.4 13.6 6.4 12.5 5.7Z" />
    </>
  ),
  // Estanque con un nenufar.
  pond: (
    <>
      <path d="M2 17Q4 15 6 17T10 17T14 17T18 17T22 17M4 21Q6 19 8 21T12 21T16 21T20 21" />
      <path d="M12 13.5C9.3 11.5 9.3 7 12 4C14.7 7 14.7 11.5 12 13.5ZM12 13.5C8.5 14 5.5 12 5 8C7 7.8 8.8 8.4 10 9.6M12 13.5C15.5 14 18.5 12 19 8C17 7.8 15.2 8.4 14 9.6" />
    </>
  ),
  observatory: (
    <path d="M4 21V15A7 7 0 0 1 18 15V21M2.5 21H19.5M4 15H18M9.5 21V18H12.5V21M12.8 8.6L16.5 5L18.6 7.1L16.2 9.8M20.5 1.5V4.5M19 3H22M4 4v.01M8 2.5v.01" />
  ),
  birdhouse: (
    <>
      <path d="M6 14 L12 7 L18 14 Z" />
      <path d="M7 14 H17 V22 H7 Z" />
      <circle cx="12" cy="17.2" r="1.5" />
      <line x1="13.4" y1="18.4" x2="16" y2="19" />
    </>
  ),
  castle: (
    <>
      <path d="M3 20 H21" />
      <path d="M3 20 V8 H7 V20" />
      <path d="M17 20 V8 H21 V20" />
      <path d="M7 20 V11 H17 V20" />
      <path d="M3 8 V6 H4.3 V8" />
      <path d="M5.7 8 V6 H7 V8" />
      <path d="M17 8 V6 H18.3 V8" />
      <path d="M19.7 8 V6 H21 V8" />
      <path d="M7 11 V9 H9.3 V11" />
      <path d="M10.65 11 V9 H12.95 V11" />
      <path d="M14.3 11 V9 H16.6 V11" />
      <path d="M10.5 20 V16 A1.75 1.75 0 0 1 14 16 V20" />
    </>
  ),
};

export default function HomeIcon({ identityText, symbol, active, onPill = false, size = 20 }) {
  const { shape, colors } = getHomeIcon(identityText, symbol);
  const { themeKey } = useTheme();
  const gradId = `home-icon-grad-${useId()}`;
  const hasFlag = colors && colors.length > 0;
  // Punto 108: solo en la barra inferior (no en la pastilla de escritorio).
  const metal = onPill ? null : getThemeDef(resolveThemeKey(themeKey))?.homeIconMetal;
  const stops = hasFlag ? colors : metal ? metal.stops : ["var(--accent)", "var(--accent2)"];
  const solid = onPill && active && !hasFlag;
  const outlined = onPill && active && hasFlag;
  const drawing = SHAPES[shape] || SHAPES.house;
  const inactiveOpacity = metal ? metal.inactiveOpacity : 0.55;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={solid ? "currentColor" : `url(#${gradId})`}
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ opacity: active ? 1 : inactiveOpacity, flexShrink: 0, filter: metal ? metal.shadow : undefined }}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          {stops.map((color, i) => (
            <stop
              key={i}
              offset={`${(i / Math.max(stops.length - 1, 1)) * 100}%`}
              stopColor={color}
            />
          ))}
        </linearGradient>
      </defs>
      {outlined && (
        <g stroke="currentColor" strokeWidth="3.4">
          {drawing}
        </g>
      )}
      {/* Punto 150: contorno suave para que una bandera con blanco o negro
          no se pierda en la barra (clara u oscura). */}
      {hasFlag && !outlined && !metal && (
        <g stroke="var(--text-muted)" strokeWidth="2.5">
          {drawing}
        </g>
      )}
      {/* Borde claro del ícono metálico (punto 108), por debajo */}
      {metal && (
        <g stroke={metal.edge} strokeWidth="3.2">
          {drawing}
        </g>
      )}
      {drawing}
    </svg>
  );
}
