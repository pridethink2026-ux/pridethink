/*
  homeIcon.js
  -----------
  Logica pura (sin JSX) para decidir que forma debe tener el icono de
  "Inicio" (Muro) de la navegacion, segun la identidad libre que el usuario
  escribio en su perfil (`users/{uid}.identity`). Las palabras que
  reconocen la figura y la bandera viven en identityStyles.js (punto 150:
  las mismas para el simbolo de like y el detalle en la foto); este archivo
  solo dice que lugar le toca a cada figura.

  getHomeIcon(identityText) devuelve { shape, colors }:
  - shape: nombre de una de las formas dibujadas por HomeNavIcon.jsx. Por
    defecto "house".
  - colors: arreglo de colores hex de una bandera pride (para un
    degradado), o null si no se detecto ninguna identidad con bandera
    conocida -- en ese caso HomeNavIcon.jsx usa el color de acento del tema
    activo (var(--accent) / var(--accent2) de themes.js) en vez de esto.
*/

import { readSymbol, getIdentityColors } from "./identityStyles";

const SHAPE_BY_FIGURE = {
  reina: "castle",
  rey: "castle",
  princesa: "castle",
  principe: "castle",
  gato: "scratchTower",
  perro: "doghouse",
  ave: "birdhouse",
  zorro: "burrow",
  ardilla: "treeHollow",
  oso: "cave",
  nutria: "riverbank",
  conejo: "carrotBurrow",
  lobo: "moonMountain",
  leon: "rock",
  panda: "bamboo",
  mapache: "log",
  mariposa: "flower",
  unicornio: "rainbow",
  dragon: "tower",
  sirena: "shell",
  fenix: "fireNest",
  libre: "openDoor",
  creador: "workshop",
  drag: "vanity",
  angel: "cloud",
  bruja: "cauldron",
  vampiro: "mansion",
  rana: "pond",
  estrella: "observatory",
};

// symbol: el que la persona escogio en "Mi simbolo" (fase 4), si escogio.
export function getHomeIcon(identityText, symbol) {
  const { figure } = readSymbol(identityText, symbol);
  return { shape: SHAPE_BY_FIGURE[figure] || "house", colors: getIdentityColors(identityText) };
}
