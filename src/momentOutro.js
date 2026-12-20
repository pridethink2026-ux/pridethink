/*
  momentOutro.js — punto 143 (cierre de 2 segundos de los videos descargados)
  -------------------------------------------------------------------------
  Lo usa solo momentVideoExport.js, al final de los Momentos de foto y de
  video que se descargan. Diseño propio de Pridethink (elegido por Rorby el
  2026-12-20 en una vista previa):

  - Imagen, "Latido de luz": fondo oscuro con seis manchas suaves de los
    colores Pride que giran despacio; el logo crece un poco (con un rebote
    leve) y detrás se enciende un halo rosa Pride (fijo, igual en todos los
    videos) que late una vez; luego suben "Pridethink" (negrita, borde
    oscuro suave) y el nombre del autor (la app no tiene @usuario). Todo se
    dibuja en el canvas (nada de backdrop-filter), centrado en la zona
    segura.
  - Sonido de cierre OFICIAL de Pridethink: el "C, arpa en cascada" (siete
    notas de arpa en do mayor que suben rápido y brillitos que se apagan,
    1,3 s). Calculado aquí muestra por muestra: no es una grabación ni
    viene de otra app. Suena CHIME_AT s después de empezar el cierre, cuando
    aparece el logo, solo en los caminos que codifican AAC.
  - La música baja con outroGain durante el cierre hasta el silencio. En el
    camino del MP3 copiado (iPhone sin AAC) no se recodifica: se baja el
    "global_gain" de cada cuadro (como el programa mp3gain), en pasos de
    1,5 dB, con mp3PacketWithGain. Ahí no hay campanita (no se puede
    mezclar sin recodificar).
*/

export const OUTRO_SEC = 2;
export const CHIME_AT = 0.05;

const PRIDE = ["#e40303", "#ff8c00", "#ffed00", "#008026", "#004dff", "#750787"];
const HALO = "255,180,230"; // rosa Pride del halo
const LOGO_PX = 220;

const clamp = (x) => Math.max(0, Math.min(1, x));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const easeOut = (x) => 1 - (1 - x) ** 3;
const easeBack = (x) => {
  const c = 1.6;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};

// Volumen de la música en la fracción `x` (0..1) del cierre: baja suave
// hasta 0.
export function outroGain(x) {
  return (1 - clamp(x)) ** 2;
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// El nombre acortado con "…" si no entra en `maxWidth` (con la fuente que ya
// tenga ctx).
function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

// Texto blanco con borde oscuro suave y sombra (como la marca del video).
function outlined(ctx, text, x, y, lineWidth, fill) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.75)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 1;
  ctx.lineJoin = "round";
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.strokeText(text, x, y);
  ctx.restore();
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

// Prepara el cierre. `width`, `height`, `safe` y `font`: los del video;
// `logo`: la imagen del logo o null; `name`: el nombre del autor ("" = sin
// nombre). Devuelve draw(ctx, t), con t en segundos desde que empieza.
export function makeOutro({ width, height, safe, font, logo, name }) {
  const cx = width / 2;
  const cy = (safe.top + safe.bottom) / 2 - 60;
  const maxText = safe.right - safe.left;
  const measure = document.createElement("canvas").getContext("2d");
  measure.font = `600 36px ${font}`;
  const shownName = name ? fitText(measure, name.trim(), maxText) : "";

  const drawLogo = (ctx, scale, alpha) => {
    const size = LOGO_PX * scale;
    const x = cx - size / 2;
    const y = cy - size / 2;
    const r = size * 0.22;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 6;
    roundedRect(ctx, x, y, size, size, r);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.restore();
    if (!logo) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    roundedRect(ctx, x, y, size, size, r);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(logo, x, y, size, size);
    ctx.restore();
  };

  return function draw(ctx, t) {
    ctx.save();
    ctx.fillStyle = "#0d0b14";
    ctx.fillRect(0, 0, width, height);
    PRIDE.forEach((color, i) => {
      const a = (i / PRIDE.length) * Math.PI * 2 + t * 0.35;
      const x = cx + Math.cos(a) * 230;
      const y = cy + 80 + Math.sin(a) * 330;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 360);
      g.addColorStop(0, `${color}38`);
      g.addColorStop(1, `${color}00`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    });

    const k = seg(t, 0, 0.7);
    const pulse = Math.sin(Math.PI * seg(t, 0.45, 1.25));
    const halo = LOGO_PX * (0.75 + 0.25 * easeOut(k) + 0.18 * pulse);
    const g = ctx.createRadialGradient(cx, cy, LOGO_PX * 0.3, cx, cy, halo);
    g.addColorStop(0, `rgba(${HALO},${0.45 * easeOut(k) + 0.25 * pulse})`);
    g.addColorStop(1, `rgba(${HALO},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);

    drawLogo(ctx, 0.82 + 0.18 * easeBack(k), easeOut(seg(t, 0, 0.4)));

    const k1 = easeOut(seg(t, 0.45, 0.9));
    const k2 = easeOut(seg(t, 0.7, 1.15));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = k1;
    ctx.font = `700 64px ${font}`;
    outlined(ctx, "Pridethink", cx, cy + LOGO_PX / 2 + 80 + (1 - k1) * 24, 5, "#fff");
    if (shownName) {
      ctx.globalAlpha = k2;
      ctx.font = `600 36px ${font}`;
      outlined(ctx, shownName, cx, cy + LOGO_PX / 2 + 148 + (1 - k2) * 20, 4, "rgba(255,255,255,0.9)");
    }
    ctx.restore();
  };
}

/* ---------------- Sonido C, "arpa en cascada" ---------------- */

// Generador con semilla: los brillitos salen siempre iguales.
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Una nota: parciales [múltiplo, volumen, duración relativa] que se apagan.
function note(out, rate, at, freq, amp, decay, partials) {
  const start = Math.round(at * rate);
  const len = Math.min(out.length - start, Math.round(decay * 6 * rate));
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    const attack = Math.min(1, t / 0.004);
    let v = 0;
    for (const [m, a, d] of partials) {
      if (freq * m < rate / 2) v += a * Math.exp(-t / (decay * d)) * Math.sin(2 * Math.PI * freq * m * t);
    }
    out[start + i] += amp * attack * v;
  }
}

// Cuerda de arpa: los armónicos altos se apagan antes.
const HARP = [1, 2, 3, 4, 5, 6, 7].map((n) => [n, 1 / n ** 1.4, 1 / n ** 0.8]);

// Brillitos: notas muy agudas, cortas y bajitas, cada vez más suaves.
function sparkles(out, rate, from, to, count, seed, amp) {
  const r = rng(seed);
  for (let n = 0; n < count; n++) {
    const k = n / count;
    const at = from + (to - from) * k + r() * 0.03;
    note(out, rate, at, 3200 + r() * 3600, amp * (1 - 0.7 * k) * (0.6 + 0.4 * r()), 0.04 + r() * 0.03, [
      [1, 1, 1],
      [2.4, 0.3, 0.5],
    ]);
  }
}

// El sonido C, mono, a `rate` muestras por segundo, con pico 0,5.
export function outroChime(rate) {
  const out = new Float32Array(Math.round(1.3 * rate));
  // do, mi, sol, do, mi, sol, do (de C5 a C7).
  [523.25, 659.26, 783.99, 1046.5, 1318.51, 1567.98, 2093].forEach((f, i) =>
    note(out, rate, i * 0.055, f, 0.42 + i * 0.02, 0.45, HARP)
  );
  sparkles(out, rate, 0.42, 0.95, 10, 11, 0.11);
  // Aire: dos ecos cortos.
  for (const [ms, g] of [
    [83, 0.22],
    [131, 0.14],
  ]) {
    const d = Math.round((ms / 1000) * rate);
    for (let i = d; i < out.length; i++) out[i] += out[i - d] * g;
  }
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  const k = peak ? 0.5 / peak : 0;
  const fade = Math.min(out.length, Math.round(0.06 * rate));
  for (let i = 0; i < out.length; i++) out[i] *= k;
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return out;
}

// Suma la campanita a `buffer` (AudioBuffer) desde `atSec`, en todos los
// canales, sin pasarse de ±1.
export function addOutroChime(buffer, atSec) {
  const chime = outroChime(buffer.sampleRate);
  const from = Math.round(atSec * buffer.sampleRate);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const dst = buffer.getChannelData(ch);
    for (let i = 0; i < chime.length && from + i < dst.length; i++) {
      const v = dst[from + i] + chime[i];
      dst[from + i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
  }
}

/* ---------------- Volumen de un cuadro MP3 sin recodificar ---------------- */

// CRC-16 del MP3 (polinomio 0x8005, empieza en 0xFFFF).
function crc16(bytes, from, to, crc = 0xffff) {
  for (let i = from; i < to; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

// Una copia del cuadro MP3 `data` (cabecera incluida) con el volumen
// multiplicado por `gain` (0..1): baja el global_gain de cada gránulo y
// canal en pasos de 1,5 dB; con `gain` casi 0, lo deja en 0 (silencio). Si
// el cuadro no es MPEG Layer III como se espera, lo devuelve igual.
export function mp3PacketWithGain(data, gain) {
  if (gain >= 1 || !data || data.length < 4) return data;
  if (data[0] !== 0xff || (data[1] & 0xe0) !== 0xe0) return data;
  const version = (data[1] >> 3) & 3; // 3: MPEG-1; 2: MPEG-2; 0: MPEG-2.5
  const layer = (data[1] >> 1) & 3; // 1: Layer III
  if (version === 1 || layer !== 1) return data;
  const hasCrc = (data[1] & 1) === 0;
  const mono = ((data[3] >> 6) & 3) === 3;
  const channels = mono ? 1 : 2;
  const mpeg1 = version === 3;
  const sideStart = 4 + (hasCrc ? 2 : 0);
  const sideBytes = mpeg1 ? (mono ? 17 : 32) : mono ? 9 : 17;
  if (data.length < sideStart + sideBytes) return data;
  const granules = mpeg1 ? 2 : 1;
  const firstBits = mpeg1 ? 9 + (mono ? 5 : 3) + 4 * channels : 8 + (mono ? 1 : 2);
  const entryBits = mpeg1 ? 59 : 63;
  const silent = gain <= 0.001;
  const steps = silent ? 255 : Math.round((-20 * Math.log10(gain)) / 1.5);
  if (steps <= 0) return data;

  const out = new Uint8Array(data);
  const readBits = (pos, n) => {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const p = pos + i;
      v = (v << 1) | ((out[sideStart + (p >> 3)] >> (7 - (p & 7))) & 1);
    }
    return v;
  };
  const writeBits = (pos, n, v) => {
    for (let i = 0; i < n; i++) {
      const p = pos + i;
      const byte = sideStart + (p >> 3);
      const bit = 7 - (p & 7);
      const val = (v >> (n - 1 - i)) & 1;
      out[byte] = (out[byte] & ~(1 << bit)) | (val << bit);
    }
  };
  for (let gr = 0; gr < granules; gr++) {
    for (let ch = 0; ch < channels; ch++) {
      const pos = firstBits + (gr * channels + ch) * entryBits + 21; // 12 + 9 bits antes
      const current = readBits(pos, 8);
      writeBits(pos, 8, Math.max(0, current - steps));
    }
  }
  if (hasCrc) {
    // El CRC cubre los dos últimos bytes de la cabecera y la side info.
    let crc = crc16(out, 2, 4);
    crc = crc16(out, sideStart, sideStart + sideBytes, crc);
    out[4] = crc >> 8;
    out[5] = crc & 0xff;
  }
  return out;
}
