import React, { useState } from "react";
import useAmbientMotion, { ambientLayerStyle, between, pick, useEndCounter, useSurprise } from "./useAmbientMotion";

/*
  BubblesLayer (punto 112, ronda 2)
  ---------------------------------
  Fondo animado de Rainbow (clave "arcoiris", bgFx: "bubbles" en
  themes.js). La monta App.js (ThemeBackgroundFx).

  - 14 burbujas de jabón de 8 a 40 px (más chicas que grandes) que suben
    despacio desde abajo (pt-bubble-rise, 16-28 s, con su deriva
    --pt-drift) meciéndose y estirándose un poco (pt-bubble-wobble). Casi
    transparentes: un aro con los colores del arcoíris (--bubble-1 a
    --bubble-4, conic-gradient recortado en aro con una máscara) que gira
    lento (pt-snow-spin), así el reflejo va cambiando de color, y un
    brillito blanco arriba a la izquierda que no gira.
  - Sorpresa cada 15-30 s (useSurprise): sube una burbuja grande (70-100
    px) con halo (--bubble-glow) que late. 4 de cada 10 veces, a media
    subida, revienta (pt-bubble-pop) en 8 chispitas de colores
    (pt-pop-spark).

  Lo mismo que los demás efectos (useAmbientMotion.js): detrás del
  contenido, sin toques, en pausa con la app oculta (también el reloj de la
  sorpresa) y sin montar con "reducir movimiento". Solo transform y opacity.
*/

const COUNT = 14;
const COLORS = ["var(--bubble-1)", "var(--bubble-2)", "var(--bubble-3)", "var(--bubble-4)"];
const RING =
  "conic-gradient(var(--bubble-1), var(--bubble-2), var(--bubble-3), var(--bubble-4), var(--bubble-1))";
const RING_MASK =
  "radial-gradient(circle closest-side, transparent 68%, rgba(0, 0, 0, 0.45) 84%, #000 95%, transparent 100%)";
const SHINE =
  "radial-gradient(circle at 32% 28%, rgba(255, 255, 255, 0.9) 0 7%, rgba(255, 255, 255, 0) 17%), " +
  "radial-gradient(circle, rgba(255, 255, 255, 0.03) 55%, rgba(255, 255, 255, 0.1) 100%)";

const fill = { position: "absolute", inset: 0, borderRadius: "50%" };

function makeBubbles() {
  return Array.from({ length: COUNT }, (_, i) => {
    const size = 8 + 32 * Math.random() ** 1.7;
    const duration = between(16, 28);
    const wobble = between(2.5, 4.5);
    const spin = between(8, 16);
    return {
      id: i,
      left: between(2, 95),
      size,
      opacity: between(0.55, 0.85),
      duration,
      delay: -between(0, duration),
      drift: between(10, 40) * (Math.random() < 0.5 ? 1 : -1),
      amp: between(4, 12),
      wobble,
      wobbleDelay: -between(0, wobble),
      spin,
      spinDelay: -between(0, spin),
    };
  });
}

// La burbuja grande: tamaño, lugar, velocidad y si revienta, al azar.
function makeBigBubble() {
  const size = between(70, 100);
  const pop = Math.random() < 0.4;
  return {
    id: Date.now(),
    left: between(8, 80),
    size,
    pop,
    duration: pop ? between(6, 8.5) : between(10, 13),
    rise: pop ? `${(-between(45, 78)).toFixed(0)}vh` : `calc(-100vh - ${(size + 40).toFixed(0)}px)`,
    drift: between(10, 40) * (Math.random() < 0.5 ? 1 : -1),
    sparks: Array.from({ length: 8 }, (_, i) => {
      const angle = ((i + between(-0.3, 0.3)) / 8) * Math.PI * 2;
      const dist = size * between(0.55, 0.85) + 10;
      return {
        id: i,
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
        size: between(4, 7),
        color: pick(COLORS),
      };
    }),
  };
}

// Aro de colores que gira y brillito fijo encima.
function BubbleBody({ spin, spinDelay, glow, playState }) {
  return (
    <>
      <span
        style={{
          ...fill,
          background: RING,
          WebkitMask: RING_MASK,
          mask: RING_MASK,
          willChange: "transform",
          animation: `pt-snow-spin ${spin.toFixed(1)}s linear ${spinDelay.toFixed(1)}s infinite`,
          animationPlayState: playState,
        }}
      />
      <span style={{ ...fill, background: SHINE, boxShadow: glow ? "0 0 22px 3px var(--bubble-glow)" : undefined }} />
    </>
  );
}

function BigBubble({ b, playState, onDone }) {
  const onEnd = useEndCounter(b.pop ? 10 : 1, onDone);
  return (
    <span
      onAnimationEnd={onEnd}
      style={{
        position: "absolute",
        left: `${b.left.toFixed(1)}%`,
        top: "100%",
        width: `${b.size.toFixed(0)}px`,
        height: `${b.size.toFixed(0)}px`,
        "--pt-drift": `${b.drift.toFixed(0)}px`,
        "--pt-rise": b.rise,
        willChange: "transform",
        animation: `pt-bubble-rise ${b.duration.toFixed(1)}s ease-out both`,
        animationPlayState: playState,
      }}
    >
      <span
        style={{
          ...fill,
          willChange: "transform, opacity",
          animation: b.pop ? `pt-bubble-pop 0.28s ease-out ${b.duration.toFixed(1)}s forwards` : undefined,
          animationPlayState: playState,
        }}
      >
        <span
          style={{
            ...fill,
            "--pt-wobble": "6px",
            willChange: "transform",
            animation: "pt-bubble-wobble 3.2s ease-in-out infinite alternate",
            animationPlayState: playState,
          }}
        >
          {/* Halo que late. */}
          <span
            style={{
              position: "absolute",
              inset: "-18%",
              borderRadius: "50%",
              background: "radial-gradient(circle closest-side, var(--bubble-glow) 55%, transparent 100%)",
              "--pt-star-max": "1",
              willChange: "transform, opacity",
              animation: "pt-star-twinkle 2.4s ease-in-out infinite",
              animationPlayState: playState,
            }}
          />
          <BubbleBody spin={9} spinDelay={0} glow playState={playState} />
        </span>
      </span>
      {b.pop &&
        b.sparks.map((s) => (
          <span
            key={s.id}
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: `${s.size.toFixed(1)}px`,
              height: `${s.size.toFixed(1)}px`,
              marginLeft: `${(-s.size / 2).toFixed(1)}px`,
              marginTop: `${(-s.size / 2).toFixed(1)}px`,
              borderRadius: "50%",
              background: `radial-gradient(circle, #ffffff 0 25%, ${s.color} 45%, transparent 72%)`,
              "--pt-spark-x": `${s.x.toFixed(0)}px`,
              "--pt-spark-y": `${s.y.toFixed(0)}px`,
              willChange: "transform, opacity",
              animation: `pt-pop-spark 0.75s ease-out ${b.duration.toFixed(1)}s both`,
              animationPlayState: playState,
            }}
          />
        ))}
    </span>
  );
}

export default function BubblesLayer() {
  const { reduced, paused } = useAmbientMotion();
  const [bubbles] = useState(makeBubbles);
  const [big, clearBig] = useSurprise(makeBigBubble, 15, 30, !reduced && !paused);
  const playState = paused ? "paused" : "running";

  if (reduced) return null;
  return (
    <div style={ambientLayerStyle} aria-hidden="true">
      {bubbles.map((b) => (
        <span
          key={b.id}
          style={{
            position: "absolute",
            left: `${b.left.toFixed(1)}%`,
            top: "100%",
            width: `${b.size.toFixed(1)}px`,
            height: `${b.size.toFixed(1)}px`,
            opacity: b.opacity,
            "--pt-drift": `${b.drift.toFixed(0)}px`,
            "--pt-rise": `calc(-100vh - ${(b.size + 20).toFixed(0)}px)`,
            willChange: "transform",
            animation: `pt-bubble-rise ${b.duration.toFixed(1)}s linear ${b.delay.toFixed(1)}s infinite`,
            animationPlayState: playState,
          }}
        >
          <span
            style={{
              ...fill,
              "--pt-wobble": `${b.amp.toFixed(0)}px`,
              willChange: "transform",
              animation: `pt-bubble-wobble ${b.wobble.toFixed(1)}s ease-in-out ${b.wobbleDelay.toFixed(1)}s infinite alternate`,
              animationPlayState: playState,
            }}
          >
            <BubbleBody spin={b.spin} spinDelay={b.spinDelay} playState={playState} />
          </span>
        </span>
      ))}
      {big && <BigBubble key={big.id} b={big} playState={playState} onDone={clearBig} />}
    </div>
  );
}
