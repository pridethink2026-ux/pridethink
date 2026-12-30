import React from "react";

/*
  LineIcon (punto 150): íconos de línea de las publicaciones, en el color
  del texto que los rodea. `filled` rellena la forma (guardado).
*/

const PATHS = {
  comment: "M4 12a8 7.3 0 1 1 3.7 6.1L4 19.7l1.2-3.5A7 7 0 0 1 4 12z",
  share: "M4 11.5V19a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-7.5M12 15V3.5M7.5 7.5L12 3l4.5 4.5",
  save: "M18 20.5l-6-4.300-6 4.300V5a1.500 1.500 0 0 1 1.500-1.500h9A1.500 1.500 0 0 1 18 5z",
  soundOn: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11",
  soundOff: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5",
  play: "M8 5l11 7-11 7z",
  pause: "M8.5 5.5v13M15.5 5.5v13",
  close: "M6 6l12 12M18 6L6 18",
  hand: "M8 12.5V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v8c0 4-2 7-5.5 7S6.5 19 4.5 14.5a1.5 1.5 0 0 1 2.6-1.5L8 14.5",
  prev: "M14.5 5.5L8 12l6.5 6.5",
  tall: "M12 3.500v17M8 7.500l4-4 4 4M8 16.500l4 4 4-4",
  next: "M9.5 5.5L16 12l-6.5 6.5",
};

export default function LineIcon({ name, size = 24, filled = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: "block", flexShrink: 0 }}
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
