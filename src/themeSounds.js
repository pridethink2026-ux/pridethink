/*
  themeSounds.js
  --------------
  Un sonido corto (< 0,5s) y distinto por cada tema visual, sintetizado con
  Web Audio API. La infraestructura compartida (AudioContext único,
  playTone, y el interruptor general de "Silenciar sonidos") vive en
  sound.js — ver ese archivo para el detalle completo y para las
  funciones de sonido de reacciones/comentarios, que reusan lo mismo.

  playThemeSound(themeKey) suena UNA sola vez al confirmar el cambio de
  tema (ThemeMenu, App.js), nunca en hover ni en loop.
*/

import { getAudioContext, playTone, isSoundMuted } from "./sound";

// Campana lejana, grave y suave: fundamental grave (220Hz, A3) + un
// parcial más agudo e inarmónico (528Hz, típico de un timbre de campana)
// que se apaga antes que el fundamental — así decae una campana real.
function playNocheSound(ctx) {
  playTone(ctx, { freq: 220, type: "sine", duration: 0.42, peakGain: 0.09, attack: 0.008, filterFreq: 1200 });
  playTone(ctx, { freq: 528, type: "sine", duration: 0.3, peakGain: 0.035, attack: 0.006, filterFreq: 1500 });
}

// Arpegio alegre y ascendente (Do-Mi-Sol-Do agudo), cada nota disparada en
// cascada con un breve solape.
function playArcoirisSound(ctx) {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, i) => {
    playTone(ctx, { freq, type: "triangle", start: i * 0.07, duration: 0.09, peakGain: 0.07, attack: 0.005 });
  });
}

// Gota/burbuja: un solo tono que se desliza rápido de agudo a grave
// (exponentialRampToValueAtTime), como el "plic" de una gota cayendo.
function playOceanoSound(ctx) {
  playTone(ctx, { freq: 900, type: "sine", duration: 0.22, peakGain: 0.08, attack: 0.005, freqRampTo: 260 });
}

// Tono medio cálido (392Hz, G4) con un sub-armónico una octava abajo más
// bajito, para dar cuerpo sin sonar como una campana (nada de filtro ni
// segundo parcial agudo, a diferencia de Noche).
function playAtardecerSound(ctx) {
  playTone(ctx, { freq: 392, type: "triangle", duration: 0.4, peakGain: 0.08, attack: 0.015 });
  playTone(ctx, { freq: 196, type: "triangle", duration: 0.4, peakGain: 0.03, attack: 0.015 });
}

// Tick neutro y simple: un solo tono agudo (1047Hz, C6) con ataque y
// decaimiento muy rápidos, sin capas ni deslizamiento.
function playRotativoSound(ctx) {
  playTone(ctx, { freq: 1046.5, type: "sine", duration: 0.11, peakGain: 0.07, attack: 0.003 });
}

// Copa de cristal brindando: un tono agudo (1568Hz, G6) con ataque casi
// instantáneo + un armónico una octava arriba (3136Hz) más bajito que se
// apaga antes — mismo patrón de capas que Noche Violeta, pero sin fundamental
// grave ni campana, para sonar cristalino en vez de a campana.
function playEleganteSound(ctx) {
  playTone(ctx, { freq: 1568, type: "sine", duration: 0.35, peakGain: 0.07, attack: 0.004, filterFreq: 6000 });
  playTone(ctx, { freq: 3136, type: "sine", duration: 0.18, peakGain: 0.025, attack: 0.003, filterFreq: 7000 });
}

// Burbujas de chicle: dos "pop" cortos que suben (al revés que la gota de
// Océano, que baja), el segundo más agudo y más bajito.
function playPinkySound(ctx) {
  playTone(ctx, { freq: 520, type: "sine", duration: 0.1, peakGain: 0.08, attack: 0.004, freqRampTo: 1040 });
  playTone(ctx, { freq: 780, type: "sine", start: 0.09, duration: 0.1, peakGain: 0.05, attack: 0.004, freqRampTo: 1560 });
}

// Campanilleo (punto 85, Ángel): tres campanitas agudas y suaves que suben
// (Mi, Sol#, Si de la sexta octava, un acorde de Mi mayor) en cascada, cada
// una con un brillo bajito una octava arriba. Menos de 0,5 s en total.
function playAngelSound(ctx) {
  [1318.5, 1661.2, 1975.5].forEach((freq, i) => {
    const start = i * 0.07;
    playTone(ctx, { freq, type: "sine", start, duration: 0.3, peakGain: 0.045, attack: 0.004, filterFreq: 7000 });
    playTone(ctx, { freq: freq * 2, type: "sine", start, duration: 0.14, peakGain: 0.012, attack: 0.003, filterFreq: 8000 });
  });
}

// Cascabeles (punto 108, Special Pride de Navidad): dos pares de tintineos agudos y
// muy cortos, como cascabeles al sacudirlos, con un brillo arriba.
// Menos de 0,5 s en total.
function playNavidad2026Sound(ctx) {
  [
    [2093, 0],
    [2637, 0.05],
    [2093, 0.16],
    [3136, 0.21],
  ].forEach(([freq, start]) => {
    playTone(ctx, { freq, type: "sine", start, duration: 0.16, peakGain: 0.04, attack: 0.002, filterFreq: 8000 });
    playTone(ctx, { freq: freq * 1.5, type: "sine", start, duration: 0.08, peakGain: 0.012, attack: 0.002, filterFreq: 9000 });
  });
}

const SOUND_BUILDERS = {
  navidad2026: playNavidad2026Sound,
  angel: playAngelSound,
  noche: playNocheSound,
  arcoiris: playArcoirisSound,
  oceano: playOceanoSound,
  atardecer: playAtardecerSound,
  rotativo: playRotativoSound,
  elegante: playEleganteSound,
  pinky: playPinkySound,
};

export function playThemeSound(themeKey) {
  if (isSoundMuted()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const builder = SOUND_BUILDERS[themeKey] || SOUND_BUILDERS.noche;
    builder(ctx);
  } catch (err) {
    // Web Audio no disponible o bloqueado por el navegador: fallar en
    // silencio, nunca romper el cambio de tema por esto.
  }
}
