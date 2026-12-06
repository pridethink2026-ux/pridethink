import React, { useId } from "react";

/*
  PrideSnowflakeIcon (punto 108)
  ------------------------------
  Ícono de "Special Pride" de Navidad en el menú de temas (App.js,
  SPECIAL_THEME_ICONS): un copo de nieve de 6 brazos con ramitas, cada
  brazo de un color de la bandera arcoíris (rojo arriba y en el sentido
  del reloj), con centro blanco brillante y un destello de 4 puntas arriba
  a la derecha.

  Para que se vea a ~16 px y sobre cualquier fondo del menú (claro u
  oscuro), cada brazo lleva por debajo un trazo oscuro más grueso que hace
  de contorno, y el centro un halo blanco. Colores fijos, no del tema
  activo (misma excepción que PinkyHeartIcon y AngelWingsIcon). Va quieto:
  el menú no suma animaciones en bucle.

  Lleva role="img" y aria-label para cuando se usa solo; en el menú va
  dentro de un contenedor aria-hidden, porque el nombre ya está escrito al
  lado. Cada instancia genera su propio id de degradado (useId).
*/

const ARM = "M0 0V-9.6M0-4.6L-2.7-7.3M0-4.6L2.7-7.3";
const COLORS = ["#ff3d57", "#ff9f1c", "#ffd60a", "#2fbf63", "#2f7bff", "#8a4dff"];
const OUTLINE = "#2a1a3a";

// Destello de 4 puntas centrado en (x, y), de radio r.
const sparkle = (x, y, r) =>
  `M${x} ${y - r}L${x + r * 0.22} ${y - r * 0.22}L${x + r} ${y}L${x + r * 0.22} ${y + r * 0.22}` +
  `L${x} ${y + r}L${x - r * 0.22} ${y + r * 0.22}L${x - r} ${y}L${x - r * 0.22} ${y - r * 0.22}Z`;

export default function PrideSnowflakeIcon({ size = "1.15em", label = "Special Pride" }) {
  const haloId = `pride-flake-halo-${useId().replace(/:/g, "")}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="-12 -12 24 24"
      role="img"
      aria-label={label}
      focusable="false"
      style={{ display: "inline-block", verticalAlign: "-0.2em" }}
    >
      <defs>
        <radialGradient id={haloId}>
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.7" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Contorno oscuro de los 6 brazos */}
      <g fill="none" stroke={OUTLINE} strokeOpacity="0.7" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
        {COLORS.map((color, i) => (
          <path key={color} d={ARM} transform={`rotate(${i * 60})`} />
        ))}
      </g>
      {/* Brazos de colores */}
      <g fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {COLORS.map((color, i) => (
          <path key={color} d={ARM} transform={`rotate(${i * 60})`} stroke={color} />
        ))}
      </g>
      {/* Centro brillante */}
      <circle r="3.2" fill={`url(#${haloId})`} />
      <circle r="1.5" fill="#ffffff" stroke={OUTLINE} strokeOpacity="0.5" strokeWidth="0.5" />
      {/* Destello */}
      <path d={sparkle(7.6, -8.2, 3.6)} fill="#ffffff" stroke={OUTLINE} strokeOpacity="0.6" strokeWidth="0.5" strokeLinejoin="round" />
    </svg>
  );
}
