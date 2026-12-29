/*
  suitArt (punto 146)
  -------------------
  Los dibujos del smoking gótico de Classic (SuitLayer.jsx), en SVG en
  línea (data:, estáticos: el navegador los pinta una sola vez). Colores
  fijos a propósito: un SVG dentro de url() no puede leer las variables del
  tema, igual que las gemas de Angel (themes.js).

  El traje se dibuja sobre un lienzo de W x H que se estira al tamaño de la
  pantalla. Los adornos que no se pueden deformar (rosa y broche) van en su
  propia caja. Sin pañuelo ni botones a la izquierda: se probaron y no
  quedaban naturales, o las tarjetas los cortaban.

  Qué NO poner nunca (acordado con Rorby): cruces, calaveras, murciélagos,
  telarañas, velas, ataúdes, capas, sangre ni puntas de lanza.
*/

export const W = 388;
export const H = 740;

const n1 = (x) => +x.toFixed(1);
const PRIDE = ["#d8485a", "#dd8743", "#d9bd55", "#4fa873", "#4f82cf", "#9164c4"];

const svg = (w, h, body, { box = `0 0 ${w} ${h}`, stretch = false } = {}) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box}"${
      stretch ? ' preserveAspectRatio="none"' : ""
    }>${body}</svg>`
  )}")`;
const stops = (list) =>
  list.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("");
const linear = (id, list) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops(list)}</linearGradient>`;
const radial = (id, list, attrs = "") => `<radialGradient id="${id}" ${attrs}>${stops(list)}</radialGradient>`;
const blur = (id, s) =>
  `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${s}"/></filter>`;

// Solapa izquierda (la derecha es su espejo): cuello y solapa en pico.
const INNER = "C104 170 122 470 192 742";
const LAPEL = `M78 -6${INNER}L172 742C112 620 40 480 12 330C-3 250 0 186 23 126C28 168 40 196 62 210C46 170 42 80 50 -6Z`;
const OUTER = "M172 742C112 620 40 480 12 330C-3 250 0 186 23 126C28 168 40 196 62 210";
const COLLAR = "M62 210C46 170 42 80 50 -6";
const ROLL = `M78 -6${INNER}`;
const HALF = `M0 0H194V${H}H0Z`;
// El hueco entre las solapas, donde va la reja.
const VEE = "M88 -6C114 170 132 470 194 716C256 470 274 170 300 -6Z";
const mirror = (body) => `<g transform="translate(${W} 0) scale(-1 1)">${body}</g>`;
const both = (body) => body + mirror(body);

const twill = (id, o) =>
  `<pattern id="${id}" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M-1 6L6 -1M-1 1L1 -1M4 6L6 4" stroke="#fff" stroke-opacity="${o}" stroke-width=".9"/></pattern>`;

// Satén de las solapas. Encima se desliza el brillo (GLEAM) y encima de
// todo va el paño (CLOTH), que tiene el hueco de las solapas: así el
// brillo se ve solo sobre el satén, sin máscaras en vivo.
export const SATIN = svg(
  W,
  H,
  `<defs><linearGradient id="s" gradientUnits="userSpaceOnUse" x1="-10" y1="60" x2="172" y2="34">${stops([
    [0, "#0d0d0f"],
    [0.16, "#383a40"],
    [0.3, "#141416"],
    [0.46, "#5c5e66"],
    [0.55, "#26272b"],
    [0.72, "#0e0e10"],
    [0.86, "#303136"],
    [1, "#0a0a0b"],
  ])}</linearGradient>${linear("d", [
    [0, "#000", 0.1],
    [0.4, "#000", 0],
    [1, "#000", 0.55],
  ])}</defs><rect width="${W}" height="${H}" fill="#0c0c0e"/>${both(
    `<rect width="194" height="${H}" fill="url(#s)"/>`
  )}<rect width="${W}" height="${H}" fill="url(#d)"/>`,
  { stretch: true }
);

export const GLEAM = svg(
  194,
  440,
  `<defs>${blur("b", 13)}${linear("g", [
    [0, "#e9ebf2", 0],
    [0.5, "#e9ebf2", 0.8],
    [1, "#e9ebf2", 0],
  ])}</defs><g filter="url(#b)"><path d="M-10 60C40 40 90 60 130 20L180 300C130 360 70 340 20 400Z" fill="url(#g)"/><path d="M50 90C66 170 86 250 116 340" stroke="#fff" stroke-opacity=".6" stroke-width="13" fill="none"/></g>`,
  { stretch: true }
);

// Brocado de las solapas: volutas y rosas en negro, que solo se notan
// cuando les pasa la luz por detrás.
const SCROLL = "M0 0C-2-16 14-22 22-13C28-5 20 5 12 0C8-4 12-10 16-7M0 0C2 16-14 22-22 13C-28 5-20-5-12 0C-8 4-12 10-16 7";
const ROSE_LINE =
  "M0-9C6-10 10-4 8 1C6 8-2 10-6 5C-10 0-7-6-2-6C3-6 5-1 2 2C0 4-3 2-2 0M8 1C14 2 13 10 7 10C3 13-4 13-6 5M-6 5C-13 4-13-5-7-7C-6-13 2-14 5-9";
const BROCADE = `<pattern id="bq" width="56" height="92" patternUnits="userSpaceOnUse"><g fill="none" stroke="#000" stroke-opacity=".46" stroke-width="2.4" stroke-linecap="round">${[
  [28, 22, SCROLL],
  [0, 68, SCROLL],
  [56, 68, SCROLL],
  [28, 68, ROSE_LINE],
  [0, 22, ROSE_LINE],
  [56, 22, ROSE_LINE],
]
  .map(([x, y, d]) => `<path transform="translate(${x} ${y})" d="${d}"/>`)
  .join("")}<path d="M28 36V54M0 36V54M56 36V54M28 84V92M28 0V8M0 84V92M0 0V8M56 84V92M56 0V8"/></g></pattern>`;

// Paño negro con el hueco de las solapas, el fondo oscuro de la V, el
// pespunte y el forro Pride: una línea fina en el borde de la solapa.
export const CLOTH = svg(
  W,
  H,
  `<defs>${BROCADE}${twill("t", 0.05)}${blur("b", 9)}${blur("c", 5)}${radial(
    "l",
    [
      [0, "#26272b"],
      [0.6, "#111113"],
      [1, "#070708"],
    ],
    'gradientUnits="userSpaceOnUse" cx="60" cy="470" r="420"'
  )}${radial(
    "v",
    [
      [0, "#1d1e21"],
      [0.6, "#0f0f11"],
      [1, "#060607"],
    ],
    'gradientUnits="userSpaceOnUse" cx="194" cy="300" r="260"'
  )}<linearGradient id="pr" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="690">${PRIDE.map(
    (c, i) =>
      `<stop offset="${(i / 6 + 0.02).toFixed(2)}" stop-color="${c}"/><stop offset="${((i + 1) / 6 - 0.02).toFixed(
        2
      )}" stop-color="${c}"/>`
  ).join(
    ""
  )}</linearGradient><clipPath id="k"><path clip-rule="evenodd" d="M0 0H${W}V${H}H0Z${LAPEL}"/></clipPath><clipPath id="kl"><path d="${LAPEL}"/></clipPath><clipPath id="kv"><path d="M78 -6${INNER}H${W}V-6Z"/></clipPath></defs>${both(
    `<path fill-rule="evenodd" d="${HALF}${LAPEL}" fill="url(#l)"/>`
  )}<path d="M78 -6C104 170 122 470 194 746C266 470 284 170 310 -6Z" fill="url(#v)"/>${both(
    `<path fill-rule="evenodd" d="${HALF}${LAPEL}" fill="url(#t)"/><g clip-path="url(#k)"><path d="${OUTER}" fill="none" stroke="#000" stroke-width="20" stroke-opacity=".9" filter="url(#b)"/></g><g clip-path="url(#kv)"><path d="${ROLL}" fill="none" stroke="#000" stroke-width="26" stroke-opacity=".9" filter="url(#b)"/></g><g clip-path="url(#kl)"><rect width="194" height="${H}" fill="url(#bq)"/><path d="${ROLL}" fill="none" stroke="#000" stroke-width="10" stroke-opacity=".55" filter="url(#c)"/><path d="${OUTER}" fill="none" stroke="#eceef4" stroke-opacity=".5" stroke-width="2.4"/><path d="${OUTER}" fill="none" stroke="#f0f1f5" stroke-opacity=".2" stroke-width=".8" stroke-dasharray="3.500 3" transform="translate(4.500 3)"/><path d="M61 209L95 190" stroke="#000" stroke-opacity=".8" stroke-width="3"/><path d="M61 211L95 192" stroke="#fff" stroke-opacity=".28"/><path d="${COLLAR}" fill="none" stroke="#eceef4" stroke-opacity=".3" stroke-width="1.6"/></g><path d="${ROLL}" fill="none" stroke="#000" stroke-width="5"/><path d="${ROLL}" fill="none" stroke="url(#pr)" stroke-width="2.200" transform="translate(1.600 0)"/>`
  )}`,
  { stretch: true }
);

// Reja: barrotes que terminan en dos rizos y una bolita (nada de puntas de
// lanza), con volutas entre medio. Solo se dibuja la caja que
// ocupa la V, para que la capa sea chica.
export const GATE_BOX = { x: 84, y: 262, w: 220, h: 478 };
const gateTop = (x) => 352 - 62 * Math.cos(((x - 194) / W) * Math.PI);
const ironHeart = (x, y) =>
  `<path stroke-width="1.8" d="M${x} ${n1(y)}c-10-8-12-24-5-26c5-1 6 7 1 8M${x} ${n1(
    y
  )}c10-8 12-24 5-26c-5-1-6 7-1 8"/>`;
const ironBars = () => {
  let d = "";
  for (let i = 3; i <= 13; i += 1) {
    const x = 6 + i * 23.5;
    const y = n1(gateTop(x));
    d += `<path d="M${x} 740V${y}"/>`;
    // Remate: dos rizos que se abren hacia los lados, como un tallo, y una
    // bolita en el medio.
    d += `<path stroke-width="2.2" d="M${x} ${y}c0-9-4-14-8-13c-4 1-3 7 0 6M${x} ${y}c0-9 4-14 8-13c4 1 3 7 0 6"/>`;
    d += `<circle cx="${x}" cy="${n1(y - 6)}" r="1.6" stroke-width="1.6"/>`;
    const m = x + 11.75;
    const z = n1(gateTop(m) + 44);
    // Voluta en forma de corazón: dos ramas que suben y se enroscan hacia
    // adentro. (Nunca óvalos apilados: se leían como "88".)
    d += ironHeart(m, z + 13) + ironHeart(m, z + 213);
  }
  return d;
};
const gateRail = (o) => {
  let d = `M80 ${n1(gateTop(80) + o)}`;
  for (let x = 95; x <= 308; x += 15) d += `L${x} ${n1(gateTop(x) + o)}`;
  return `<path stroke-width="4" d="${d}"/>`;
};
const IRON = ironBars() + gateRail(20) + gateRail(68);
export const GATE = svg(
  GATE_BOX.w,
  GATE_BOX.h,
  `<defs>${blur(
    "mb",
    5
  )}<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><path d="${VEE}" fill="#fff" filter="url(#mb)"/></mask></defs><g mask="url(#m)" stroke-linecap="round"><g fill="none" stroke="#b9bbc2" stroke-opacity=".17" stroke-width="4.800" transform="translate(-1 -1)">${IRON}</g><g fill="none" stroke="#070708" stroke-width="3.800">${IRON}</g></g>`,
  { box: `${GATE_BOX.x} ${GATE_BOX.y} ${GATE_BOX.w} ${GATE_BOX.h}`, stretch: true }
);

// Rosa del ojal: pétalos negros con filo de plata.
const petal = (a, r0, r1, d) => {
  const p = (r, t) => `${n1(50 + r * Math.cos(t))} ${n1(50 + r * Math.sin(t))}`;
  return `<path d="M${p(r0, a - d * 0.5)}C${p(r1 * 0.8, a - d * 1.15)} ${p(r1 * 1.1, a - d * 0.75)} ${p(
    r1,
    a - d * 0.1
  )}C${p(r1 * 1.1, a + d * 0.5)} ${p(r1 * 0.92, a + d * 1.1)} ${p(
    r0,
    a + d * 0.5
  )}Z" fill="url(#p)" stroke="#e4e6ec" stroke-opacity=".82" stroke-width=".9" stroke-linejoin="round"/>`;
};
const PETALS = [
  [5, 14, 41, 0.72, 0.3],
  [5, 10, 32, 0.74, 0.95],
  [4, 6, 23.5, 0.85, 0.2],
  [3, 2, 15, 1.05, 0.9],
]
  .map(([count, r0, r1, d, turn]) =>
    Array.from({ length: count }, (_, i) => petal(turn + (i * 2 * Math.PI) / count, r0, r1, d)).join("")
  )
  .join("");
const LEAVES = [
  [60, 92, 18],
  [44, 88, 162],
]
  .map(
    ([x, y, a]) =>
      `<path transform="translate(${x} ${y}) rotate(${a})" d="M-6 0C4-13 20-14 32 0C20 10 4 9-6 0ZM-6 0H30M6 0L12-7M14 0L20-6" fill="#0e0e10" stroke="#b9bbc2" stroke-opacity=".6" stroke-width=".9"/>`
  )
  .join("");
export const ROSE = svg(
  100,
  130,
  `<defs>${radial(
    "p",
    [
      [0, "#000"],
      [0.55, "#17171a"],
      [1, "#3a3b41"],
    ],
    'gradientUnits="userSpaceOnUse" cx="50" cy="50" r="44"'
  )}${blur(
    "b",
    5
  )}</defs><circle cx="52" cy="58" r="40" fill="#000" fill-opacity=".75" filter="url(#b)"/><path d="M50 60Q58 98 48 126" stroke="#0a0a0b" stroke-width="5" fill="none"/><path d="M48 60Q56 98 46 126" stroke="#b9bbc2" stroke-opacity=".6" fill="none"/>${LEAVES}${PETALS}<circle cx="50" cy="50" r="7.500" fill="#060607" stroke="#e4e6ec" stroke-opacity=".8" stroke-width=".9"/><path d="M46 51q1-5 5-4t2 6q-3 3-6 1M50 43q8 1 7 8" fill="none" stroke="#eef0f4" stroke-opacity=".75" stroke-width=".9"/>`
);

// Gota de rocío de la rosa: una de plata, siempre, y las seis de los
// colores Pride, que se van relevando encima.
const dew = (c) =>
  svg(
    20,
    24,
    `<defs><radialGradient id="a" cx=".6" cy=".72" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".35" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity=".55"/></radialGradient></defs><path d="M10 2C13 8 17 11 17 15.500A7 7 0 0 1 3 15.500C3 11 7 8 10 2Z" fill="url(#a)" stroke="#fff" stroke-opacity=".7" stroke-width=".7"/><ellipse cx="7.300" cy="12.500" rx="1.500" ry="2.600" fill="#fff"/>`
  );
export const DEW_SILVER = dew("#c9ccd4");
export const DEW_PRIDE = PRIDE.map(dew);

// Broche de plata con ónix y su cadena doble.
const SILVER =
  '<linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#8d9097"/><stop offset="1" stop-color="#e3e4e8"/></linearGradient>';
const ONYX = radial(
  "ox",
  [
    [0, "#5a5d66"],
    [0.5, "#101012"],
    [1, "#000"],
  ],
  'cx=".38" cy=".3" r=".8"'
);
const chain = (d) =>
  `<path d="${d}" fill="none" stroke="#000" stroke-opacity=".6" stroke-width="3" transform="translate(0 2)"/><path d="${d}" fill="none" stroke="#f1f2f6" stroke-width="1.900" stroke-dasharray="2.600 1.500" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#7d8088" stroke-width=".6"/>`;
export const JEWEL = svg(
  150,
  84,
  `<defs>${SILVER}${ONYX}</defs>${chain("M108 24C92 62 46 60 24 26")}${chain(
    "M108 24C84 42 50 42 24 26"
  )}<circle cx="24" cy="24" r="5.500" fill="url(#rg)"/><circle cx="24" cy="24" r="3.600" fill="url(#ox)"/><g transform="translate(108 24)"><g fill="none" stroke="url(#rg)" stroke-width="2" stroke-linecap="round"><path d="M0-19C7-12 13-6 13 1C13 10 6 15 0 21C-6 15-13 10-13 1C-13-6-7-12 0-19Z"/><path d="M13 1C20-6 26 0 22 5C19 8 15 5 17 2M-13 1C-20-6-26 0-22 5C-19 8-15 5-17 2M7 13C12 14 13 19 9 20M-7 13C-12 14-13 19-9 20"/></g><path d="M0-9C4-5 7-3 7 1C7 6 3 8 0 11C-3 8-7 6-7 1C-7-3-4-5 0-9Z" fill="url(#ox)" stroke="#e3e4e8" stroke-width=".9"/><path d="M-3.500-1Q-2.500-4.500 0-5.500" stroke="#fff" stroke-opacity=".9" stroke-width="1" fill="none"/></g>`
);
