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
  - "litterbox": caja de arena cubierta con entrada redonda (gato).
  - "birdhouse": casita de pajaro con agujero redondo y palito (ave).
  - "castle": castillo con torres y almenas (identidad de realeza).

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
  litterbox: (
    <>
      <path d="M3 19 V13 Q3 8 8 8 H16 Q21 8 21 13 V19 Z" />
      <circle cx="9" cy="14.5" r="2.4" />
    </>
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

export default function HomeIcon({ identityText, active, onPill = false, size = 20 }) {
  const { shape, colors } = getHomeIcon(identityText);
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
