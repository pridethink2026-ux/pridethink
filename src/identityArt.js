/*
  identityArt.js (punto 150)
  --------------------------
  Dibujos propios de las publicaciones: el símbolo de like de cada
  identidad, el detalle que asoma en la foto del autor y las reacciones.
  Qué figura y qué bandera le tocan a cada quien lo dice readIdentity()
  (identityStyles.js).

  Cada función devuelve un `url("data:image/svg+xml,…")` para usar como
  background-image, y lo recuerda: el mismo dibujo se arma una sola vez y el
  navegador lo pinta como una imagen, sin sumar elementos SVG a la página.

  - symbolImage(figure, flag): símbolo de like. Sin figura, el corazón
    Pride. Con bandera, toma sus colores.
  - reactionImage(type): ficha redonda de una reacción que no es "like".
  - avatarDetail(figure, flag, behind): { back, front, pin, fit }. `back` va
    detrás de la foto y `front` encima (lienzo DETAIL_BOX); `pin`, un adorno
    chico con su lugar. Con `behind`, todo va detrás (ver BEHIND_FIT).

  EXCEPCIÓN INTENCIONAL a "solo colores del tema" (como las banderas de
  identityStyles.js): son dibujos con colores propios y contorno oscuro,
  iguales en todos los temas.
*/

import { getFlagStripes } from "./identityStyles";

const INK = "#24123a";
const RAINBOW = ["#e8383f", "#f28a1e", "#f5cf2b", "#2fa35a", "#2f6fe0", "#8a45c9"];

const line = (d, width = 1.1, color = INK, extra = "") =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const mirror = (shape, width) => `${shape}<g transform="translate(${width} 0) scale(-1 1)">${shape}</g>`;

// ---- Símbolos (lienzo de 24) ----
// [colores propios, formas que llevan ese color, detalles encima]
const HEART =
  "M12 21C2.5 14.5 2 9.8 2.6 7.6C4 2.9 9.6 2.9 12 7.2C14.4 2.9 20 2.9 21.4 7.6C22 9.8 21.5 14.5 12 21Z";

const SYMBOLS = {
  pride: [
    null,
    `<path d="${HEART}"/>`,
    line("M5.3 8.7C5.6 6.7 7 6 8.3 6.2", 1.5, "#fff"),
  ],
  reina: [
    ["#ffd85c", "#e79a16"],
    '<path d="M4 19L2.5 8L7.8 12L12 4.5L16.2 12L21.5 8L20 19Z"/><circle cx="2.7" cy="7.3" r="1.7"/><circle cx="12" cy="3.7" r="1.9"/><circle cx="21.3" cy="7.3" r="1.7"/>',
    `${line("M4.3 16.5h15.4", 1, INK, 'opacity=".45"')}<circle cx="12" cy="13.2" r="1.7" fill="#e8387f"/><circle cx="7.6" cy="14.2" r="1" fill="#2f6fe0"/><circle cx="16.4" cy="14.2" r="1" fill="#2f6fe0"/>`,
  ],
  rey: [
    ["#ffd85c", "#dc8d12"],
    '<path d="M3.5 16C1.5 9 6 6.5 9 8.5C9.6 6.5 10.7 5.3 12 5.3S14.4 6.5 15 8.5C18 6.5 22.5 9 20.5 16Z"/><circle cx="12" cy="3.7" r="1.9"/>',
    `${line("M12 6V16M7.5 8.5C7 11 7.3 13.5 8 16M16.5 8.5C17 11 16.7 13.5 16 16", 1, INK, 'opacity=".4"')}<rect x="2.8" y="15.5" width="18.4" height="5" rx="2.5" fill="#fff" stroke="${INK}"/><g fill="${INK}"><circle cx="7" cy="18" r=".9"/><circle cx="12" cy="18" r=".9"/><circle cx="17" cy="18" r=".9"/></g>`,
  ],
  princesa: [
    ["#ffd3e6", "#f07ab4"],
    '<path d="M2.5 18.5C3 14 4.5 11.5 6.5 11.5C7.5 11.5 8 12.5 8.3 13.3C8.5 9 9.8 6 12 3.5C14.2 6 15.5 9 15.7 13.3C16 12.5 16.5 11.5 17.5 11.5C19.5 11.5 21 14 21.5 18.5Q12 15.5 2.5 18.5Z"/><circle cx="6.5" cy="9.8" r="1.4"/><circle cx="17.5" cy="9.8" r="1.4"/>',
    `<path d="M12 14C9.5 12.3 9.6 9.8 10.8 9.5C11.4 9.4 11.8 9.7 12 10.2C12.2 9.7 12.6 9.4 13.2 9.5C14.4 9.8 14.5 12.3 12 14Z" fill="#d6246e"/>${line("M2.5 18.5Q12 15.5 21.5 18.5", 2, "#ffd85c")}`,
  ],
  principe: [
    ["#9fd0ff", "#4a7fe0"],
    '<path d="M4 18.5L3 9.5C5.5 9.5 7 11 7.7 13C8.5 9.5 10 7.5 12 6C14 7.5 15.5 9.5 16.3 13C17 11 18.5 9.5 21 9.5L20 18.5Z"/><circle cx="12" cy="4.6" r="1.9"/><circle cx="3.2" cy="8.3" r="1.5"/><circle cx="20.8" cy="8.3" r="1.5"/>',
    `<rect x="3.5" y="16.3" width="17" height="3.8" rx="1.9" fill="#ffd85c" stroke="${INK}"/><path d="M12 10.3L13.7 12.6L12 15L10.3 12.6Z" fill="#fff" stroke="${INK}" stroke-width=".7"/>`,
  ],
  gato: [
    ["#ffb0c4", "#f0648c"],
    '<path d="M12 11.5C15 11.5 18.5 15 18.5 18C18.5 20.7 15.5 21 12 20.2C8.5 21 5.5 20.7 5.5 18C5.5 15 9 11.5 12 11.5Z"/><ellipse cx="4.3" cy="11" rx="2.2" ry="2.9" transform="rotate(-24 4.3 11)"/><ellipse cx="9" cy="6.2" rx="2.3" ry="3.2" transform="rotate(-8 9 6.2)"/><ellipse cx="15" cy="6.2" rx="2.3" ry="3.2" transform="rotate(8 15 6.2)"/><ellipse cx="19.7" cy="11" rx="2.2" ry="2.9" transform="rotate(24 19.7 11)"/>',
    "",
  ],
  perro: [
    ["#fffaf0", "#ecd9b8"],
    '<g transform="rotate(-38 12 12)"><rect x="5" y="9.3" width="14" height="5.4" rx="1.5"/><circle cx="4.7" cy="8.9" r="3"/><circle cx="4.7" cy="15.1" r="3"/><circle cx="19.3" cy="8.9" r="3"/><circle cx="19.3" cy="15.1" r="3"/></g>',
    "",
  ],
  ave: [
    ["#7fd6f5", "#2f7fd6"],
    '<path d="M20.5 2.5C10.5 3 4 9.5 6 18C14.5 19 21 12.5 20.5 2.5Z"/>',
    line("M3 21.5L15.5 7.5M8.5 15.5l5.5 .3M11 12.5l6-.2M8.3 15.2l-.6-5M11.2 12l-.2-4.8", 1.2),
  ],
  zorro: [
    ["#ff9a45", "#d9541e"],
    '<path d="M4.5 21C1.5 12 8 3.5 19.5 2.5C18 5 21.5 6.5 21.5 11C21.5 17.5 14 21.5 4.5 21Z"/>',
    `<path d="M19.5 2.5C15.8 2.8 12.7 3.9 10.2 5.7C12.7 5.9 12.4 8.3 14.3 9.1C16.3 9.9 17.5 7.8 21 8.6C20.3 6.4 18.3 5 19.5 2.5Z" fill="#fff8ec"/>${line("M7.5 18C7 13.5 9 10.5 11.5 9M11 18.3C11.5 15.3 13.5 13.5 16 12.5", 1.1, INK, 'opacity=".4"')}`,
  ],
  ardilla: [
    ["#e0a05a", "#a85e25"],
    '<path d="M5.5 11H18.5C18.5 16 15.5 19.5 12 22C8.5 19.5 5.5 16 5.5 11Z"/>',
    `<path d="M3.8 11.5C3.3 6.5 7.5 4.5 12 4.5S20.7 6.5 20.2 11.5Q12 13.3 3.8 11.5Z" fill="#7a4120" stroke="${INK}"/>${line("M12 4.5Q11.8 2.5 13.5 1.5", 2.2)}${line("M7 9.5l2-3M11 10l2.2-4M15.5 9.5l1.5-2.5", 1, "#d99a5e")}`,
  ],
  oso: [
    ["#b5793f", "#75431c"],
    '<path d="M5 15C5 12 8 11 12 11S19 12 19 15C19 18.5 16 21 12 21S5 18.5 5 15Z"/><ellipse cx="3.7" cy="10.8" rx="1.9" ry="2.2"/><ellipse cx="7.6" cy="7.6" rx="2" ry="2.3"/><ellipse cx="12" cy="6.6" rx="2" ry="2.3"/><ellipse cx="16.4" cy="7.6" rx="2" ry="2.3"/><ellipse cx="20.3" cy="10.8" rx="1.9" ry="2.2"/>',
    line("M2.8 7.3l-.7-2M7 4.2l-.4-2.2M12 3.2V1M17 4.2l.4-2.2M21.2 7.3l.7-2", 1.5, "#e9c79a") +
      line("M8 15.5Q12 13 16 15.5", 1.2, "#e9c79a"),
  ],
  nutria: [
    ["#8fe0ea", "#2d9cb5"],
    '<path d="M2 12C5 6.5 11 5.5 16 9.5L22 5.5Q20 12 22 18.5L16 14.5C11 18.5 5 17.5 2 12Z"/>',
    `<circle cx="6.5" cy="11" r="1.1" fill="${INK}"/>${line("M9.5 8.5Q11.5 12 9.5 15.5M13 9.8Q14 12 13 14.2", 1.1, INK, 'opacity=".5"')}`,
  ],
  conejo: [
    ["#ffb057", "#ee6a1f"],
    '<path d="M3 21.5C4 15 7 10 11 7.5C14.5 7 17 9.5 16.5 13C14 17 9 20.5 3 21.5Z"/>',
    `<path d="M12 8C11 5 12.5 2.5 14.5 1.5C15.5 3 15.5 4.5 15 6C17 4 19.5 3.5 22 4.5C21.5 7 19.5 8.5 17.5 9C19 9 20.5 9.5 21.5 11C19.5 12.5 17 12.5 15.5 11.5Z" fill="#52b05a" stroke="${INK}" stroke-linejoin="round"/>${line("M9.5 11l2 1.8M7 15l2 1.5M12 14.5l1.3 1", 1.2, INK, 'opacity=".55"')}`,
  ],
  lobo: [
    ["#fdf3c8", "#c9cfe8"],
    '<path d="M15.5 2.5A10 10 0 1 0 21.5 16.5A8.3 8.3 0 0 1 15.5 2.5Z"/>',
    `<g fill="#a9b0d0"><circle cx="8" cy="10" r="1.3"/><circle cx="9.5" cy="16" r="1.7"/><circle cx="5.5" cy="14" r=".8"/></g><path d="M19.5 5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" fill="#fff" stroke="${INK}" stroke-width=".7"/>`,
  ],
  leon: [
    ["#f5a63a", "#c9601a"],
    `${Array.from({ length: 10 }, (_, i) => `<ellipse cx="12" cy="4.2" rx="3.2" ry="3.7" transform="rotate(${i * 36} 12 12)"/>`).join("")}<circle cx="12" cy="12" r="7"/>`,
    `<circle cx="12" cy="12" r="6" fill="#ffdf9a" stroke="${INK}" stroke-width=".9"/><g fill="${INK}"><circle cx="9.6" cy="11" r=".9"/><circle cx="14.4" cy="11" r=".9"/><path d="M10.8 13h2.4L12 14.3z"/></g>${line("M12 14.3v.8M9.9 15.2q1.1 1 2.1-.1q1 1.1 2.1.1", 0.9)}`,
  ],
  panda: [
    ["#a8e06a", "#3f9a4e"],
    '<path d="M10 22L10.5 2.5H14.5L15 22Z"/><path d="M10 11C5.5 11.5 2.5 9 1.5 5.5C6 5 9.5 7 10 11Z"/><path d="M14.8 15.5C15 11.5 18.5 9.5 22.5 10.5C21.5 14 18.5 16 14.8 15.5Z"/>',
    line("M10.3 8.5H14.7M10.2 15.3H14.8", 1.5) + line("M4 7Q7.5 8 10 11M20 11.8Q17 12.8 14.8 15.5", 0.9, INK, 'opacity=".5"'),
  ],
  mapache: [
    ["#c9ced9", "#8d93a5"],
    '<path d="M3 21.5C1.5 15 5 11 9 8C12 5.5 15 2.5 20 2C22.5 6 21.5 11 18 14.5C14 18.5 8.5 21.5 3 21.5Z"/>',
    '<path d="M15.2 4C18 5.5 20 8 20.7 9.8C21.7 6.8 21.3 4.2 20 2C18.2 2.2 16.6 3 15.2 4ZM9 8C12 9 15.5 12 16.7 15.7L14 18C13 14 10 11 6.5 10ZM4.2 12.5C7 13.5 9 16 9.8 20.2L6.7 21.2C6.3 18.5 5 16.5 2.9 15.5Z" fill="#3a3346"/>',
  ],
  mariposa: [
    ["#ffb23e", "#e8457f"],
    '<path d="M12 8.5C9 1.5 1.5 2.5 2.3 8.3C2.8 11.5 6 12.7 9 12.7C5.5 13.3 4 16 5.5 18.7C7.5 21.5 11 18.5 12 14.5C13 18.5 16.5 21.5 18.5 18.7C20 16 18.5 13.3 15 12.7C18 12.7 21.2 11.5 21.7 8.3C22.5 2.5 15 1.5 12 8.5Z"/>',
    `${line("M12 8.5V17M12 8.5Q11 5.5 9.5 4.5M12 8.5Q13 5.5 14.5 4.5", 1.5)}<g fill="#fff"><circle cx="6.3" cy="7.8" r="1.5"/><circle cx="17.7" cy="7.8" r="1.5"/><circle cx="8" cy="16.3" r="1"/><circle cx="16" cy="16.3" r="1"/></g>`,
  ],
  unicornio: [
    ["#ffc4e1", "#8fd0ff"],
    '<path d="M20.5 2L13.5 20.5C11 22 7 20 7 17Z"/>',
    `${line("M16 6.3L18.6 8.3M13.2 9.7L17 12.3M10.5 13L15.3 16.6M8 16.3L13.5 20", 1.2)}<g fill="#ffd85c" stroke="${INK}" stroke-width=".8"><path d="M5.5 3.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z"/><circle cx="20" cy="17.5" r="1.3"/></g>`,
  ],
  dragon: [
    ["#4fd8a8", "#14808a"],
    '<path d="M2.5 21.5C3 12 8 4 21.5 2C19.5 4.5 19 7 19.8 9.5C17.5 9.5 16 10.8 15.5 13.3C13.3 12.8 11.3 13.8 10.5 16.5C8 16.3 5 18 2.5 21.5Z"/>',
    `${line("M21.5 2C13 5.5 7 11.5 2.5 21.5M19.8 9.5Q14 9 9.5 10.5M15.5 13.3Q10.5 13 6.8 14.5", 1.2, INK, 'opacity=".55"')}<path d="M21.5 2l1.3 2.6-2.6-.4z" fill="#fff3c0"/>`,
  ],
  sirena: [
    ["#5fe0c8", "#7a5fe0"],
    '<path d="M8 22C7 16 8 12 11 9C8 9.5 4.5 8 3 3.5C7 2.5 10.5 3.5 12 6.5C13.5 3.5 17 2.5 21 3.5C19.5 8 16.5 9.5 14 9.3C17.5 13 17 18 13.5 22Z"/>',
    line("M9 13.5q1.8 1.8 3.5 0q1.7 1.8 3.2.2M8.3 17q1.9 1.9 3.8 0q1.8 1.8 3.5.1", 1.1, "#fff", 'opacity=".85"') +
      line("M5.5 5Q9 5.5 11.5 8M18.5 5Q15 5.5 12.8 8", 1, INK, 'opacity=".45"'),
  ],
  fenix: [
    ["#ffcf3d", "#e63a2e"],
    '<path d="M12 22.5C11 19 9.5 17.5 7.5 16.5C3 14.5 1 9 2 3.5C4 6.5 6.5 8.5 9.3 9.3C9.5 6.5 10.5 4 12 2.5C13.5 4 14.5 6.5 14.7 9.3C17.5 8.5 20 6.5 22 3.5C23 9 21 14.5 16.5 16.5C14.5 17.5 13 19 12 22.5Z"/>',
    `${line("M5 9.5c1.5 2.5 3 3.5 5 4M19 9.5c-1.5 2.5-3 3.5-5 4", 1.3, "#fff3c0")}<circle cx="12" cy="7" r="1" fill="${INK}"/>`,
  ],
  // Una cometa.
  libre: [
    ["#7fd6f5", "#7a6bea"],
    '<path d="M14.5 1.5L21.5 8.5L11.5 15.5L7.5 11.5Z"/>',
    `<path d="M14.5 1.5L11.5 15.5L7.5 11.5Z" fill="#ffd85c"/>${line("M14.5 1.5L11.5 15.5M7.5 11.5L21.5 8.5", 1)}${line("M11.5 15.5C11 19 8 17 6.5 19S3.5 21 2 22.5", 1.5, "#e8457f")}<path d="M8 16l2.6 1.5-1 2.3-2.6-1.5zM3.3 18.5l2.7.7-.4 2.4-2.7-.7z" fill="#ff9a45" stroke="${INK}" stroke-width=".7"/>`,
  ],
  creador: [
    ["#ff8ac0", "#d63aa0"],
    '<path d="M9.8 13C6.5 12.7 5.5 15 5.5 17C5.5 19 4.3 20.3 2.5 21C7 22.5 12.3 21.3 12.3 16Z"/>',
    `<path d="M21.5 2.5C17 4.5 12 9 9.8 13L12.3 15.5C16.3 13 20.5 8 21.5 2.5Z" fill="#4fd0b0" stroke="${INK}"/><path d="M9.3 12.4l3.6 3.6 1.6-1.6-3.6-3.6z" fill="#f4f4f8" stroke="${INK}" stroke-width=".8"/>`,
  ],
  // Un tacón.
  drag: [
    ["#ff7ac6", "#c81e8c"],
    '<path d="M1.8 17.2C5.5 16.3 9 12.5 11.3 8.3C13 9.8 15.5 9.6 17.5 7.8L20.7 4C22.6 7.5 22.6 11 21.2 14L20.6 21.5H18.6L18 14.5C14.5 14.8 12.5 17 10.5 19C8.3 21 2.2 21.3 1.8 17.2Z"/>',
    `${line("M11.3 8.3C12.5 10.8 15.5 11.6 18.2 10.3", 1.1, INK, 'opacity=".45"')}<path d="M7.3 13.3l.7 1.6 1.7.6-1.7.7-.7 1.6-.7-1.6-1.6-.7 1.6-.6z" fill="#fff3b0" stroke="${INK}" stroke-width=".6"/><path d="M4.3 3l1 2.3 2.3 1-2.3 1-1 2.3-1-2.3-2.300-1 2.300-1z" fill="#ffd85c" stroke="${INK}" stroke-width=".8"/>`,
  ],
  // Unas alas.
  angel: [
    ["#ffffff", "#c9d6fb"],
    mirror('<path d="M11 20.5C9 20.8 7.500 20 6.800 18.600C4.800 18.400 3.700 17 3.600 15.300C1.900 14.400 1.200 12.700 1.700 10.900C.8 9 .9 6.800 2 5C4.500 8 9 8 11 13Z"/>', 24),
    mirror(line("M3.600 15.300C6 15 7.800 14.200 9 12.800M1.700 10.900C4 11.300 6 11 7.300 10M6.800 18.600C8.300 18 9.500 17 10 15.700", 1, INK, 'opacity=".4"'), 24) +
      `<ellipse cx="12" cy="4.500" rx="4.300" ry="1.700" fill="none" stroke="${INK}" stroke-width="2.800"/><ellipse cx="12" cy="4.500" rx="4.300" ry="1.700" fill="none" stroke="#ffd85c" stroke-width="1.500"/>`,
  ],
  // Una poción.
  bruja: [
    ["#c99bff", "#6a35c9"],
    '<path d="M9.3 4.500H14.700V9.500L20.200 18C21.500 20.200 20.200 22 18 22H6C3.800 22 2.500 20.200 3.800 18L9.300 9.500Z"/>',
    `<rect x="8.300" y="1.500" width="7.400" height="3.600" rx="1.300" fill="#c98f55" stroke="${INK}"/>${line("M6.800 14.500Q9.500 12.800 12 14.500T17.200 14.500", 1.200, "#fff", 'opacity=".9"')}<g fill="#b8f56a" stroke="${INK}" stroke-width=".6"><circle cx="9" cy="18.300" r="1.500"/><circle cx="14" cy="17.500" r="1.100"/><circle cx="12.300" cy="11.300" r=".9"/></g>`,
  ],
  // Un murciélago.
  vampiro: [
    ["#a274e8", "#55309a"],
    '<path d="M12 9L10.300 5.500L9.500 9C7 5.500 4 5 .8 6.500C3 8.500 3.700 11 3.700 14C5.300 13 7 13.300 8 15C9.700 14.500 11.200 16 12 19C12.800 16 14.300 14.500 16 15C17 13.300 18.700 13 20.300 14C20.300 11 21 8.500 23.200 6.500C20 5 17 5.500 14.500 9L13.700 5.500Z"/>',
    `<g fill="#fff"><circle cx="10.700" cy="10.500" r="1"/><circle cx="13.300" cy="10.500" r="1"/><path d="M10.900 12.700h1l-.5 1.500zM12.100 12.700h1l-.5 1.500z"/></g>`,
  ],
  // Una hoja de nenúfar con su flor.
  rana: [
    ["#8fe06a", "#2f9150"],
    '<path d="M11.500 13L18.500 6.300C20.700 8 22 10.300 22 13C22 17.700 17.500 21 12 21S2 17.700 2 13S6.500 5 12 5C12.900 5 13.700 5.100 14.500 5.300Z"/>',
    `${line("M11.500 13L4.500 10M11.500 13L5 17.300M11.500 13V20M11.500 13L18.500 17M11.500 13L21 12.300", 1, INK, 'opacity=".4"')}<g fill="#ffb3d1" stroke="${INK}" stroke-width=".8" stroke-linejoin="round"><path d="M17 8.500C13.500 8.500 11.800 6.500 12 3.500C14 3.500 16 5 17 8.500ZM17 8.500C20.500 8.500 22.200 6.500 22 3.500C20 3.500 18 5 17 8.500Z"/><path d="M17 8.700C14.800 6.500 14.800 3.300 17 1C19.200 3.300 19.200 6.500 17 8.700Z"/></g>`,
  ],
  estrella: [
    ["#ffe27a", "#f0a51c"],
    '<path d="M12 1.800L15.100 8.300L22.300 9.200L17 14.100L18.400 21.200L12 17.700L5.600 21.200L7 14.100L1.700 9.200L8.900 8.300Z"/>',
    line("M8 10.800L10.300 10.400L11.300 8.200", 1.300, "#fff"),
  ],
};

const svgUrl = (viewBox, body) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`)}")`;

const gradient = (stops) => `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs>`;
const stop = (offset, color) => `<stop offset="${offset}" stop-color="${color}"/>`;
const stripes = (colors) =>
  gradient(
    colors.map((c, i) => stop(i / colors.length, c) + stop((i + 1) / colors.length, c)).join("")
  );
const blend = (colors) => gradient(colors.map((c, i) => stop(i / (colors.length - 1), c)).join(""));

function drawSymbol(figure, flag) {
  const key = SYMBOLS[figure] ? figure : "pride";
  const [own, shape, details] = SYMBOLS[key];
  // La bandera intersexual es amarilla con un aro morado: en el corazón se
  // dibuja tal cual; en las demás formas, en franjas.
  const ring = key === "pride" && flag === "intersex";
  const flagColors = getFlagStripes(flag);
  let fill = own ? blend(own) : stripes(RAINBOW);
  if (ring) fill = blend([flagColors[0], flagColors[0]]);
  else if (flagColors) fill = stripes(flagColors);
  const extra = ring
    ? `<circle cx="12" cy="11.500" r="3.600" fill="none" stroke="${flagColors[1]}" stroke-width="1.900"/>`
    : details;
  return `${fill}<g fill="${INK}" stroke="${INK}" stroke-width="2.200" stroke-linejoin="round">${shape}</g><g fill="url(#g)">${shape}</g>${extra}`;
}

const SYMBOL_VIEW = "-1 -1 26 26";
const symbolCache = new Map();
export function symbolImage(figure, flag) {
  const key = `${figure}|${flag}`;
  if (!symbolCache.has(key)) symbolCache.set(key, svgUrl(SYMBOL_VIEW, drawSymbol(figure, flag)));
  return symbolCache.get(key);
}

// ---- Reacciones (las que ya existen; "like" es el símbolo de cada quien) ----
const token = (color, body) =>
  svgUrl(
    "-5 -5 34 34",
    `<circle cx="12" cy="12" r="16.300" fill="${color}" stroke="${INK}"/><g fill="#fff" stroke="${INK}" stroke-width="1.700" stroke-linejoin="round" stroke-linecap="round">${body}</g>`
  );

const REACTIONS = {
  fire: token(
    "#f28a1e",
    '<path d="M12.500 1.800C14 6 19.500 8.500 19.500 14.500A7.500 7.500 0 0 1 4.500 14.500C4.500 11.500 6 10 6.700 7.500C8.300 8.300 9.200 9.500 9.500 11C11.800 9 13.300 5.500 12.500 1.800Z"/><path d="M12 21.800C9.700 21.500 8.700 19.800 8.900 18C9.100 16.200 11 15.500 11.700 13.500C14 15 15.300 16.700 15.100 18.500C14.900 20.500 13.700 21.700 12 21.800Z" fill="#ffd23a"/>'
  ),
  funny: token(
    "#f5cf2b",
    `<circle cx="12" cy="12" r="9.700"/><path d="M6 13.500H18C18 17.500 15.300 19.500 12 19.500S6 17.500 6 13.500Z" fill="${INK}"/><path d="M9 18.300Q12 15.800 15 18.300Q12 20 9 18.300Z" fill="#ff7a86" stroke="none"/><path d="M6 9.700L9.300 8L6.300 6.500M18 9.700L14.700 8L17.700 6.500" fill="none"/>`
  ),
  pride: token(
    "#8a45c9",
    `<path d="M5 2.500V22" stroke-width="2.600"/><path d="M5 3.500C9 1.300 12.500 6 20.500 3.500V14.500C12.500 17 9 12.300 5 14.500Z"/>${RAINBOW.map(
      (c, i) =>
        `<path d="M6 ${5 + i * 1.75}C9.500 ${3.3 + i * 1.75} 12.500 ${7 + i * 1.75} 19.600 ${5.1 + i * 1.75}" stroke="${c}" stroke-width="1.750" fill="none"/>`
    ).join("")}`
  ),
  applause: token(
    "#2aa79b",
    '<path d="M9 21.500C5.500 20.500 3.500 17.500 4 14L5.500 6.500C5.800 5 8 5.200 8 6.800V4.300C8 2.500 10.600 2.500 10.600 4.300V5.500C10.800 4 13.100 4.200 13.100 5.800V8"/><path d="M12.500 22C9 21 8 17.500 9.300 14.300L12.300 7.500C13 6 15 6.800 14.600 8.400L13.600 11.500L17 8.300C18.300 7 20 8.700 18.900 10L20 9.800C21.400 10 21.500 11.700 20.500 12.500C21.300 13.300 21 14.600 20 15.300C19 19.500 16.500 23 12.500 22Z"/><path d="M17 3.800L17.700 1.500M20 5.300L22 3.800" fill="none"/>'
  ),
};
export function reactionImage(type) {
  return REACTIONS[type] || null;
}

// ---- Detalle en la foto ----
// `back` y `front`: lienzo donde la foto es un círculo de 64 con centro en
// (32, 43). DETAIL_BOX dice dónde va ese lienzo, en em (1em = la foto).
const DETAIL_VIEW = "-18 -18 108 108";
export const DETAIL_BOX = { left: "-0.281em", top: "-0.453em", size: "1.6875em" };

const canvas = (body) => svgUrl(DETAIL_VIEW, `<g stroke="${INK}" stroke-width="2" stroke-linejoin="round">${body}</g>`);
const pair = (shape) => canvas(mirror(shape, 64));
const roundEar = (x, y, r, outer, inner) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${outer}"/><circle cx="${x + 1.5}" cy="${y + 2}" r="${r * 0.52}" fill="${inner}" stroke="none"/>`;

const BACK = {
  gato: pair('<path d="M6 30L8 2L30 14Z" fill="#f0a04a"/><path d="M12 20L12 9L21 14Z" fill="#ffc1c9" stroke="none"/>'),
  zorro: pair(
    `<path d="M4 32L4 1L30 14Z" fill="#ea6a2a"/><path d="M10 21L9 9L20 15Z" fill="#fff4e4" stroke="none"/><path d="M4 9V1L11 4.500Z" fill="${INK}"/>`
  ),
  ardilla: pair(
    '<path d="M10 24C6 12 10 4 14-1C17 4 26 8 26 16Z" fill="#b0672d"/><path d="M14 17C13 11 14 8 15 6C17 9 20 11 20 14Z" fill="#ffd9b0" stroke="none"/>'
  ),
  oso: pair(roundEar(11, 14, 11, "#8a5427", "#d9a874")),
  panda: pair('<circle cx="9" cy="12" r="11.500" fill="#2b2733" stroke="#f4f5f9"/>'),
  nutria: pair(roundEar(6, 18, 9, "#a8744a", "#e6c09a")),
  conejo: pair(
    '<path d="M14 26C6 14 6-2 12-6C20-6 25 6 25 20Z" fill="#fffaf5"/><path d="M15 18C11 10 11 1 13-1C17 1 20 9 20.500 16Z" fill="#ffb3c8" stroke="none"/>'
  ),
  lobo: pair('<path d="M3 30L7-1L28 14Z" fill="#7f8798"/><path d="M10 20L11 7.500L20 14Z" fill="#e3e7f0" stroke="none"/>'),
  mapache: pair(
    '<path d="M4 28C2 14 5 3 10 1C17 2 25 8 28 15Z" fill="#6f7587"/><path d="M9 21C8 13 9 8 11 6C15 7 19 11 21 15Z" fill="#f4f5f9" stroke="none"/>'
  ),
  leon: canvas(
    Array.from(
      { length: 16 },
      (_, i) => `<circle cx="32" cy="7" r="8" fill="${i % 2 ? "#e88a2a" : "#c9601a"}" transform="rotate(${i * 22.5} 32 43)"/>`
    ).join("")
  ),
  unicornio: canvas(
    `${mirror('<path d="M6 25L10 3L25 16Z" fill="#fffaf5"/><path d="M12 17L13 9L19 14Z" fill="#ffc4e1" stroke="none"/>', 64)}<path d="M24 14L32-15L40 14Z" fill="#ffd85c"/><path d="M29.500-5l5 2.500M27.500 2l8.500 3.500" fill="none"/>`
  ),
  dragon: pair(
    '<path d="M8 24C2 14 3 4 8-5C10 3 17 8 26 13Z" fill="#2fb594"/><path d="M8 11l8-2M10 16.500l10-3.500" fill="none" stroke="#fff3c0"/>'
  ),
  // Peluca con volumen.
  drag: canvas(
    [-100, -78, -56, 56, 78, 100, -34, 34, -12, 12]
      .map((deg, i) => `<circle cx="32" cy="7" r="11.500" fill="${i % 2 ? "#ff8fd0" : "#ff5fb4"}" transform="rotate(${deg} 32 43)"/>`)
      .join("")
  ),
  // Cuello alto de capa.
  vampiro: pair(
    '<path d="M-9 26C-9 52 4 74 24 82L34 72L6 40Z" fill="#3a2350"/><path d="M-5 34C-3 54 8 70 24 77L30 70L6 42Z" fill="#d42a48" stroke="none"/>'
  ),
  rana: pair(
    `<circle cx="13" cy="13" r="11.500" fill="#62c14e"/><circle cx="13" cy="12" r="6.500" fill="#fff" stroke-width="1.500"/><circle cx="14" cy="12.500" r="3.200" fill="${INK}" stroke="none"/>`
  ),
};

const FRONT = {
  perro: pair('<path d="M16 8C2 4-2 20 2 38C8 42 13 32 15 22Z" fill="#9a6238"/>'),
  nutria: canvas(mirror(line("M12 53L-3 50M12 57L-3 59", 2.2) + line("M12 53L-3 50M12 57L-3 59", 1.1, "#fff"), 64)),
  // Aureola.
  angel: canvas(
    `<ellipse cx="32" cy="3" rx="19" ry="6" fill="none" stroke-width="6.500"/><ellipse cx="32" cy="3" rx="19" ry="6" fill="none" stroke="#ffd85c" stroke-width="3.500"/>`
  ),
  // Sombrero, un poco ladeado.
  bruja: canvas(
    '<g transform="rotate(-14 32 14)"><path d="M17 13C21 2 25-6 36-15C35-9 40-6 47 13Z" fill="#5a2f9e"/><path d="M17.500 11C27 15 37 15 46.500 11L47.500 15C37 19 27 19 16.500 15Z" fill="#b8f56a"/><path d="M4 16C15 11 49 11 60 16C49 23 15 23 4 16Z" fill="#6f3cc0"/></g>'
  ),
};

// Adornos chicos: el mismo símbolo (o uno propio), con su lugar en em.
const CORNER_LEFT = { left: "-0.09em", top: "-0.23em", size: "0.5em", turn: -20 };
const CORNER_RIGHT = { left: "0.62em", top: "-0.16em", size: "0.5em", turn: 8 };
const PINS = {
  reina: CORNER_LEFT,
  rey: CORNER_LEFT,
  princesa: CORNER_LEFT,
  principe: CORNER_LEFT,
  sirena: CORNER_LEFT,
  ave: CORNER_RIGHT,
  creador: CORNER_RIGHT,
  mariposa: CORNER_RIGHT,
  estrella: CORNER_RIGHT,
  libre: { ...CORNER_RIGHT, left: "0.6em", turn: 18 },
  fenix: { left: "0.25em", top: "-0.36em", size: "0.5em", turn: 0 },
  pride: { left: "0.66em", top: "0.62em", size: "0.4em", turn: 8 },
};
// La sirena lleva una concha en el pelo.
const SHELL = svgUrl(
  SYMBOL_VIEW,
  `<path d="M12 21.500C6 20.500 1.500 15.500 2 9.500C3.500 5 7.500 3 12 3S20.500 5 22 9.500C22.500 15.500 18 20.500 12 21.500Z" fill="#ffb7c9" stroke="${INK}" stroke-width="1.800"/>${line("M12 21V3.500M12 21L7 4.500M12 21L17 4.500M12 21L3 9M12 21L21 9", 1.2)}`
);

// El detalle detrás de la foto (tira de Momentos y foto grande del perfil):
// nada tapa el aro, el resplandor, el nombre ni el punto de "en línea". Lo
// que iba encima se corre hacia afuera para que asome, y lo que bajaba
// hasta el nombre sube un poco. `fit` se aplica desde el centro de la foto.
export const DETAIL_ORIGIN = "46.3% 56.5%";
const BEHIND_FIT = {
  perro: "scaleX(1.3)",
  angel: "translateY(-5.6%)",
  bruja: "translateY(-11%) scale(0.8)",
  leon: "translateY(-3.7%) scale(0.9)",
  drag: "translateY(-3.7%) scale(0.86)",
  vampiro: "translateY(-15%)",
};
const behindPin = (place) => {
  if (place === PINS.fenix) return { ...place, top: "-0.38em" };
  if (place === CORNER_LEFT) return { ...place, left: "-0.1em", top: "-0.31em" };
  return { left: "0.72em", top: "-0.21em", size: "0.44em", turn: 12 };
};

export function avatarDetail(figure, flag, behind = false) {
  const key = SYMBOLS[figure] ? figure : "pride";
  const place = PINS[key];
  return {
    back: BACK[key] || null,
    // Los bigotes de la nutria van sobre la cara: detrás no se verían.
    front: behind && key === "nutria" ? null : FRONT[key] || null,
    fit: behind ? BEHIND_FIT[key] : undefined,
    pin: place
      ? { ...(behind ? behindPin(place) : place), image: key === "sirena" ? SHELL : symbolImage(key, flag) }
      : null,
  };
}
