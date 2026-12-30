/*
  identityStyles.js
  ------------------
  Deteccion de "paleta pride" a partir del texto libre de identidad de un
  usuario (`users/{uid}.identity`). Vive en su propio archivo porque la
  comparten dos componentes: HomeNavIcon.jsx (icono de Inicio de la nav) y
  Avatar.jsx (anillo alrededor del avatar circular) -- ambos necesitan la
  misma deteccion de palabras clave, solo cambia como dibujan el resultado
  (un SVG con stops uno, un anillo con linear-gradient el otro).

  getIdentityColors(identityText) devuelve un arreglo de colores hex
  (pensados para un degradado) de la bandera pride detectada, o null
  si no se detecto ninguna -- en ese caso quien llama debe usar el color de
  acento del tema activo en su lugar (var(--accent) / var(--accent2) de
  themes.js), nunca un color fijo.

  readIdentity(identityText) (punto 150) devuelve { figure, flag }:
  - figure: la figura que la persona escribio ("gato", "reina"...; ver
    FIGURES) o null. Si nombra dos, gana la primera que escribio.
  - flag: nombre de la bandera (ver FLAGS) o null.
  Reglas de Rorby: solo por lo escrito, nunca se adivina; español e
  ingles, masculino, femenino, neutro y plural; palabras completas
  ("hermoso" no es "oso"). La usan homeIcon.js (icono del Muro) e
  identityArt.js (simbolo de like y detalle en la foto).

  Para agregar una bandera o una figura nueva: sumar una entrada a FLAGS o
  a FIGURES (y, si es figura, su dibujo en identityArt.js y HomeNavIcon.jsx).
*/

// Quita acentos (por ejemplo "a" con tilde -> "a") y pasa a minusculas para
// que la deteccion de palabras clave no dependa de como el usuario haya
// escrito su identidad. Se separan primero las letras de sus marcas de
// acento (normalize("NFD")) y luego se descartan los codigos de esas
// marcas (U+0300 a U+036F, el bloque Unicode "combining diacritical
// marks") comparando puntos de codigo, sin usar un caracter con tilde
// escrito directamente en este archivo.
const COMBINING_MARKS_START = 0x0300;
const COMBINING_MARKS_END = 0x036f;

function stripDiacritics(text) {
  let result = "";
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code < COMBINING_MARKS_START || code > COMBINING_MARKS_END) {
      result += ch;
    }
  }
  return result;
}

export function normalizeIdentityText(text) {
  return stripDiacritics((text || "").toString().normalize("NFD"))
    .toLowerCase()
    .trim();
}

// Banderas, en orden de evaluacion: si nombra varias, gana la primera de
// esta lista. `words` son palabras completas, ya sin acentos. `stripes`
// (opcional): las franjas reales para los simbolos, cuando no son las
// mismas que las del degradado del anillo.
const FLAGS = [
  {
    name: "trans",
    words:
      "trans transgenero transgeneros transgender transexual transexuales transsexual transsexuals transfem transfems transmasc transmascs transfemenina transfemenino transfemenine transmasculino transmasculina transmasculine",
    colors: ["#5BCEFA", "#F5A9B8", "#FFFFFF"],
    stripes: ["#5BCEFA", "#F5A9B8", "#FFFFFF", "#F5A9B8", "#5BCEFA"],
  },
  {
    name: "nonbinary",
    words: "nb enby enbies nobinario nobinaria nobinarie nonbinary",
    colors: ["#FCF434", "#FFFFFF", "#9C59D1", "#2C2C2C"],
  },
  {
    name: "bi",
    words: "bi bisexual bisexuales bisexuals",
    colors: ["#D60270", "#9B4F96", "#0038A8"],
  },
  {
    name: "pan",
    words: "pan pansexual pansexuales pansexuals",
    colors: ["#FF218C", "#FFD800", "#21B1FF"],
  },
  {
    name: "lesbian",
    words: "lesbiana lesbianas lesbiane lesbianes lesbian lesbians",
    colors: ["#D62900", "#FF9B55", "#FFFFFF", "#D462A6", "#A50062"],
  },
  {
    name: "gay",
    words: "gay gays homosexual homosexuales homosexuals",
    colors: ["#078D70", "#98E8C1", "#7BADE2", "#3D1A78"],
  },
  {
    name: "asexual",
    words: "asexual asexuales asexuals ace aces aroace",
    colors: ["#2C2C2C", "#A3A3A3", "#FFFFFF", "#800080"],
  },
  {
    name: "aromantic",
    words: "aro arromantico arromantica arromantique arromanticos arromanticas aromantico aromantica aromantic aromantics",
    colors: ["#3DA542", "#A7D379", "#FFFFFF", "#A9A9A9", "#2C2C2C"],
  },
  {
    name: "genderfluid",
    words: "genderfluid",
    colors: ["#FF75A2", "#FFFFFF", "#BE18D6", "#2C2C2C", "#333EBD"],
  },
  {
    name: "agender",
    words: "agender agenero ageneros genderless",
    colors: ["#2C2C2C", "#BCC4C7", "#FFFFFF", "#B7F684", "#FFFFFF", "#BCC4C7", "#2C2C2C"],
  },
  {
    name: "intersex",
    words: "intersex intersexual intersexuales intersexuals",
    colors: ["#FFD800", "#7902AA", "#FFD800"],
  },
  {
    name: "queer",
    words: "queer queers cuir",
    colors: ["#2C2C2C", "#99D9EA", "#00A2E8", "#B5E61D", "#FFFFFF", "#FFC90E", "#FC6667", "#FEAEC9", "#2C2C2C"],
  },
];

// Las banderas que se escriben en dos palabras, como una sola.
const PHRASES = [
  [/\bno[\s-]+binari[a-z@]*/g, "nobinario"],
  [/\bnon[\s-]+binary\b/g, "nonbinary"],
  [/\bgenero[\s-]+fluid[a-z@]*/g, "genderfluid"],
  [/\bgender[\s-]+fluid\b/g, "genderfluid"],
  [/\bsin[\s-]+genero\b/g, "agenero"],
];

// "gat" -> gato, gata, gate, gatx, gat@ y gatito, gatita, gatite, en
// singular y plural.
const forms = (stem) =>
  [stem, `${stem}it`]
    .flatMap((base) => ["o", "a", "e", "x", "@"].flatMap((end) => [`${base}${end}`, `${base}${end}s`]))
    .join(" ");

const FIGURES = {
  // "realeza" no dice cual: una corona.
  reina: "reina reinas reine reines queen queens realeza royalty",
  rey: "rey reyes king kings",
  princesa: "princesa princesas princese princeses princess princesses",
  principe: "principe principes prince princes",
  gato: `${forms("gat")} felino felina feline felinos felinas felines cat cats kitty kitties kitten kittens`,
  // Sin "can": en ingles es una palabra muy comun.
  perro: `${forms("perr")} dog dogs doggo doggos puppy puppies pup pups`,
  ave: `ave aves ${forms("pajar")} bird birds birdie`,
  zorro: `${forms("zorr")} fox foxes vixen`,
  ardilla: "ardilla ardillas ardillo ardillos ardille ardilles ardillita ardillitas squirrel squirrels",
  oso: `${forms("os")} bear bears`,
  nutria: "nutria nutrias nutrio nutrios nutrie nutries otter otters",
  conejo: `${forms("conej")} bunny bunnies rabbit rabbits`,
  lobo: `${forms("lob")} wolf wolves werewolf`,
  leon: "leon leona leone leones leonas leoncito leoncita leoncite lion lions lioness lionesses",
  panda: "panda pandas pandita panditas pandito panditos",
  mapache: "mapache mapaches mapacha mapachas mapachito mapachita mapachite raccoon raccoons racoon racoons",
  mariposa: "mariposa mariposas mariposo mariposos maripose mariposes mariposita butterfly butterflies",
  unicornio: "unicornio unicornia unicornie unicornios unicornias unicornies unicorn unicorns",
  dragon: "dragon dragona dragone dragones dragonas dragoncito dragoncita dragoncite dragons dragoness",
  sirena: "sirena sirenas sireno sirenos sirene sirenes sirenita mermaid mermaids merman mermen merfolk merperson",
  fenix: "fenix fenixes phoenix phoenixes",
  libre: "libre libres free",
  creador: "creador creadora creadore creadorx creador@ creadores creadoras creator creators",
  drag: "drag drags dragqueen dragqueens dragking dragkings",
  angel: "angel angeles angelito angelita angelite angelitos angelitas angelites angels",
  bruja: `${forms("bruj")} witch witches witchy`,
  vampiro: "vampiro vampira vampire vampirx vampiros vampiras vampires vampirito vampirita vampirite",
  rana: "rana ranas ranita ranitas frog frogs froggy froggies",
  estrella: "estrella estrellas estrellita estrellitas star stars",
};

const wordMap = (entries) => {
  const map = new Map();
  entries.forEach(([key, words]) => words.split(" ").forEach((word) => map.set(word, key)));
  return map;
};
const FIGURE_BY_WORD = wordMap(Object.entries(FIGURES));
const FLAG_BY_WORD = wordMap(FLAGS.map((flag) => [flag.name, flag.words]));
const FLAG_BY_NAME = new Map(FLAGS.map((flag) => [flag.name, flag]));

// Se pregunta por cada foto de perfil en cada dibujado: lo ya leido se
// recuerda (el texto de la identidad se repite muchisimo).
const CACHE_MAX = 500;
const cache = new Map();

export function readIdentity(identityText) {
  const key = identityText || "";
  const known = cache.get(key);
  if (known) return known;

  let text = normalizeIdentityText(key);
  PHRASES.forEach(([pattern, word]) => {
    text = text.replace(pattern, word);
  });
  const words = text.match(/[a-z0-9@]+/g) || [];
  const first = words.findIndex((word) => FIGURE_BY_WORD.has(word));
  let figure = first < 0 ? null : FIGURE_BY_WORD.get(words[first]);
  // "Oso panda" es un panda.
  if (figure === "oso" && FIGURE_BY_WORD.get(words[first + 1]) === "panda") figure = "panda";
  const named = new Set(words.map((word) => FLAG_BY_WORD.get(word)));
  const flag = FLAGS.find((f) => named.has(f.name))?.name || null;

  if (cache.size >= CACHE_MAX) cache.clear();
  const result = { figure, flag };
  cache.set(key, result);
  return result;
}

// "Mi símbolo" (punto 150, fase 4): lo que la persona escogió a mano, en
// `users/{uid}.symbol`. Una figura de SYMBOLS, NO_SYMBOL (corazón y casa
// normal) o vacío (automático: sale de la identidad).
export const SYMBOLS = Object.keys(FIGURES);
export const NO_SYMBOL = "none";

// Las reglas no limitan este campo: aquí se acepta solo lo de la lista, y
// cualquier otra cosa cuenta como automático.
export function cleanSymbol(symbol) {
  return symbol === NO_SYMBOL || SYMBOLS.includes(symbol) ? symbol : "";
}

// Como readIdentity, pero respeta el símbolo escogido. La bandera sale
// siempre de la identidad.
export function readSymbol(identityText, symbol) {
  const read = readIdentity(identityText);
  const chosen = cleanSymbol(symbol);
  if (!chosen) return read;
  return { figure: chosen === NO_SYMBOL ? null : chosen, flag: read.flag };
}

export function getIdentityColors(identityText) {
  return FLAG_BY_NAME.get(readIdentity(identityText).flag)?.colors || null;
}

// Franjas de una bandera para dibujarla (identityArt.js).
export function getFlagStripes(flagName) {
  const flag = FLAG_BY_NAME.get(flagName);
  return flag ? flag.stripes || flag.colors : null;
}
