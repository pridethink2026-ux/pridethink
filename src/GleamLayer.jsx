import React, { useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between, useEndCounter, useRespawn, useSurprise } from "./useAmbientMotion";

/*
  GleamLayer (punto 112, ronda 2)
  -------------------------------
  Fondo animado de Classic (clave "elegante", bgFx: "gleam" en themes.js):
  para quien ama el negro, lo elegante y lo gótico. La monta App.js
  (ThemeBackgroundFx). Nada de murciélagos, calaveras, telarañas ni
  calabazas (eso queda para un tema de Halloween).

  Ajuste del 2026-12-10 (Rorby: casi no se veía nada):
  - Bruma: 3 bancos de humo gris oscuro (--mist), grandes y difusos (varios
    radial-gradient), que se deslizan muy lento de lado a lado y respiran
    (pt-mist-drift, 40-70 s), como neblina de noche.
  - 16 partículas plateadas (--ash) que flotan despacio en cualquier
    dirección (pt-ash-float, 16-28 s, recorrido al azar) y de vez en cuando
    destellan, como ceniza brillante (pt-ash-glint). Al terminar su
    recorrido, useRespawn las cambia por otras.
  - Sorpresa cada 8-15 s (useSurprise): un reflejo diagonal que cruza el
    fondo como el brillo de una tela de satén negro (pt-gleam-pass, con
    --gleam): una franja ancha y suave con el centro más claro. Cambian el
    ángulo, el sentido, el ancho, la velocidad y la fuerza (0,12-0,2).

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también el reloj de la
  sorpresa) y sin montar con "reducir movimiento". Solo transform y opacity.
*/

const ASH = 16;

const MISTS = [
  {
    top: "-5%",
    height: "55%",
    background:
      "radial-gradient(40% 45% at 30% 50%, var(--mist), transparent 70%), radial-gradient(35% 40% at 70% 40%, var(--mist), transparent 70%)",
    duration: 58,
    shift: "22vw",
  },
  {
    top: "30%",
    height: "50%",
    background:
      "radial-gradient(45% 40% at 60% 50%, var(--mist), transparent 70%), radial-gradient(30% 35% at 20% 60%, var(--mist), transparent 70%)",
    duration: 70,
    shift: "-26vw",
  },
  {
    top: "60%",
    height: "50%",
    background:
      "radial-gradient(50% 45% at 45% 55%, var(--mist), transparent 70%), radial-gradient(30% 35% at 85% 45%, var(--mist), transparent 70%)",
    duration: 44,
    shift: "18vw",
  },
];

// Una partícula de ceniza: lugar, recorrido y destello al azar.
function makeAsh(first) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const duration = between(16, 28);
  const glint = between(4, 9);
  const angle = between(0, Math.PI * 2);
  const dist = between(0.08, 0.2) * h;
  return {
    left: between(0.03, 0.97) * w,
    top: between(0.05, 0.95) * h,
    size: between(1.5, 3.2) * 2.6,
    // Media vuelta de recorrido: sale, va y se desvanece.
    dx: Math.cos(angle) * dist,
    dy: Math.sin(angle) * dist + between(4, 20),
    duration,
    delay: first ? -between(0, duration * 0.85) : between(0, 3),
    glint,
    glintDelay: -between(0, glint),
    max: between(0.55, 0.85),
  };
}

function makePass() {
  const width = between(180, 320);
  const screen = Math.max(window.innerWidth, window.innerHeight);
  return {
    id: Date.now(),
    angle: between(12, 40) * (Math.random() < 0.5 ? 1 : -1),
    flip: Math.random() < 0.5,
    width,
    // La franja cruza toda la capa girada (el doble de la pantalla).
    to: 2 * screen + width,
    duration: between(3, 4.8),
    max: between(0.12, 0.2),
  };
}

function Pass({ p, playState, onDone }) {
  const onEnd = useEndCounter(1, onDone);
  const screen = Math.max(window.innerWidth, window.innerHeight);
  return (
    <div
      onAnimationEnd={onEnd}
      style={{
        position: "absolute",
        left: "50%",
        top: "50%",
        width: `${2 * screen}px`,
        height: `${2 * screen}px`,
        marginLeft: `${-screen}px`,
        marginTop: `${-screen}px`,
        transform: `rotate(${p.angle.toFixed(1)}deg)${p.flip ? " scaleX(-1)" : ""}`,
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: `${-p.width.toFixed(0)}px`,
          width: `${p.width.toFixed(0)}px`,
          // Satén: luz ancha y suave con un centro más claro.
          background:
            "linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0) 10%, var(--gleam-soft) 35%, var(--gleam) 50%, var(--gleam-soft) 65%, rgba(255, 255, 255, 0) 90%, transparent 100%)",
          opacity: 0,
          "--pt-gleam-max": p.max.toFixed(3),
          "--pt-gleam-to": `${p.to.toFixed(0)}px`,
          willChange: "transform, opacity",
          animation: `pt-gleam-pass ${p.duration.toFixed(1)}s ease-in-out both`,
          animationPlayState: playState,
        }}
      />
    </div>
  );
}

export default function GleamLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [mistDelays] = useState(() => MISTS.map((m) => -between(0, m.duration)));
  const [ash, respawnAsh] = useRespawn(makeAsh, ASH);
  const [pass, clearPass] = useSurprise(makePass, 8, 15, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {MISTS.map((m, i) => (
        <div
          key={`m${i}`}
          style={{
            position: "absolute",
            left: "-30%",
            width: "160%",
            top: m.top,
            height: m.height,
            background: m.background,
            "--pt-mist-shift": m.shift,
            willChange: "transform, opacity",
            animation: `pt-mist-drift ${m.duration}s ease-in-out ${mistDelays[i].toFixed(1)}s infinite alternate`,
            animationPlayState: playState,
          }}
        />
      ))}
      {ash.map((a, i) => (
        <span
          key={a.key}
          onAnimationEnd={(e) => e.animationName === "pt-ash-float" && respawnAsh(i)}
          style={{
            position: "absolute",
            left: `${a.left.toFixed(0)}px`,
            top: `${a.top.toFixed(0)}px`,
            width: `${a.size.toFixed(1)}px`,
            height: `${a.size.toFixed(1)}px`,
            opacity: 0,
            "--pt-ash-x": `${a.dx.toFixed(0)}px`,
            "--pt-ash-y": `${a.dy.toFixed(0)}px`,
            "--pt-star-max": a.max.toFixed(2),
            willChange: "transform, opacity",
            animation: `pt-ash-float ${a.duration.toFixed(1)}s ease-in-out ${a.delay.toFixed(1)}s both`,
            animationPlayState: playState,
          }}
        >
          <span
            style={{
              position: "absolute",
              inset: 0,
              background: "radial-gradient(circle, #ffffff 0 12%, var(--ash) 30%, transparent 70%)",
              willChange: "transform, opacity",
              animation: `pt-ash-glint ${a.glint.toFixed(1)}s ease-in-out ${a.glintDelay.toFixed(1)}s infinite`,
              animationPlayState: playState,
            }}
          />
        </span>
      ))}
      {pass && <Pass key={pass.id} p={pass} playState={playState} onDone={clearPass} />}
    </div>
  );
}
