import React, { useEffect, useState } from "react";
import { useLanguage } from "./LanguageContext";
import { buttonStyle } from "./ImageEditor";
import { ADJUSTMENT_IDS, EFFECT_IDS, FILTER_IDS, LIP_COLORS, applyLook } from "./photoFilters";

/*
  LookControls — punto 105, parte 2: los controles de filtros y ajustes.
  Los usa ImageEditor.jsx (y en la parte 4, VideoTrimmer.jsx). Solo
  cambian el `look` (ver photoFilters.js); quien los usa dibuja la vista
  previa y aplica el look al final.

  - <LookTabs tabs active onChange />: las pestañas de arriba
    (Recortar · Filtros · Ajustes).
  - <LookControls mode="filters" | "adjust" look onChange thumbs />:
    · "filters": tira de miniaturas (una por filtro). Tocar el filtro ya
      elegido muestra la barrita de intensidad (0-100 %), como Instagram.
      Elegir otro filtro vuelve la intensidad a 100 %.
    · "adjust": brillo, contraste, saturación y calidez; se elige uno y
      se mueve su barrita (-100..100). Cerca de 0 se pega al 0, para poder
      volver al centro con el dedo. Además "Belleza" (punto 106), de 0
      (apagada) a 100. Si los 5 botones no entran, la fila se desliza.
    · "effects" (punto 109, solo el editor de fotos): igual que
      "filters", pero con los efectos Pride (EFFECT_IDS) y su propia
      intensidad (`effectIntensity`); se suman encima del filtro.
    · Labios (punto 110, solo si se pasa `lipsTool`, o sea solo el editor
      de fotos): un botón más en Ajustes, después de Belleza. Al tocarlo
      llama a `lipsTool.onOpen()` (quien lo usa carga el detector y busca
      la cara) y muestra `lipsTool.status`: "loading" (Buscando la
      cara…), "noface", "error" o "ready" (fila de tonos + barrita de
      intensidad del tono elegido).
  - buildFilterThumbs(canvas): las miniaturas (dataURL por filtro) a
    partir de un canvas chico de la foto o del cuadro del video.
  - buildEffectThumbs(canvas): lo mismo, una por efecto Pride.

  Colores fijos (blanco sobre el velo negro) igual que ImageEditor y
  VideoTrimmer: van encima de una imagen cualquiera. Los botones usan
  buttonStyle (variables del tema).
*/

// ¿Hay un mouse de verdad? (en iPhone y Android, no).
const CAN_HOVER = (() => {
  try {
    return window.matchMedia("(hover: hover)").matches;
  } catch {
    return false;
  }
})();

// Botones de la pestaña Ajustes: los 4 de color y "Belleza" (punto 106).
const ADJUST_TOOLS = [...ADJUSTMENT_IDS, "beauty"];

const THUMB_PX = 64;
const SNAP_TO_ZERO = 4;

export function buildFilterThumbs(source) {
  const thumbs = {};
  FILTER_IDS.forEach((id) => {
    const canvas = applyLook(source, { filter: id });
    thumbs[id] = canvas ? canvas.toDataURL("image/jpeg", 0.8) : null;
  });
  return thumbs;
}

export function buildEffectThumbs(source) {
  const thumbs = {};
  EFFECT_IDS.forEach((id) => {
    const canvas = applyLook(source, { effect: id });
    thumbs[id] = canvas ? canvas.toDataURL("image/jpeg", 0.8) : null;
  });
  return thumbs;
}

// Tiras de miniaturas: los filtros y los efectos Pride (punto 109).
const STRIPS = {
  filters: { ids: FILTER_IDS, key: "filter", amountKey: "intensity", prefix: "filters", none: "original" },
  effects: { ids: EFFECT_IDS, key: "effect", amountKey: "effectIntensity", prefix: "effects", none: "none" },
};

// Un canvas chico y cuadrado (centro de la imagen) para las miniaturas.
export function thumbSource(source, width, height) {
  const side = Math.min(width, height);
  if (!side) return null;
  const px = THUMB_PX * 2; // nítido en pantallas de alta densidad
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, px, px);
  return canvas;
}

const styles = {
  tabs: { display: "flex", gap: "22px", justifyContent: "center", flexShrink: 0 },
  tab: (active) => ({
    border: "none",
    background: "transparent",
    padding: "6px 2px",
    color: active ? "#fff" : "rgba(255,255,255,0.6)",
    borderBottom: active ? "2px solid #fff" : "2px solid transparent",
    fontFamily: "var(--font-body)",
    fontSize: "14px",
    fontWeight: active ? 700 : 600,
    cursor: "pointer",
  }),
  panel: {
    width: "100%",
    maxWidth: "480px",
    height: "112px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    gap: "8px",
    flexShrink: 0,
    boxSizing: "border-box",
  },
  strip: {
    display: "flex",
    gap: "10px",
    overflowX: "auto",
    padding: "2px 4px 4px",
    WebkitOverflowScrolling: "touch",
    scrollbarWidth: "none",
  },
  thumbBtn: {
    flex: "0 0 auto",
    border: "none",
    background: "transparent",
    padding: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
    cursor: "pointer",
  },
  thumbImg: (selected) => ({
    width: `${THUMB_PX}px`,
    height: `${THUMB_PX}px`,
    borderRadius: "8px",
    objectFit: "cover",
    display: "block",
    boxSizing: "border-box",
    border: selected ? "2px solid #fff" : "2px solid transparent",
    background: "#2a2a2a",
  }),
  thumbLabel: (selected) => ({
    color: selected ? "#fff" : "rgba(255,255,255,0.75)",
    fontFamily: "var(--font-body)",
    fontSize: "11px",
    fontWeight: selected ? 700 : 500,
    whiteSpace: "nowrap",
  }),
  hint: {
    margin: 0,
    color: "rgba(255,255,255,0.65)",
    fontFamily: "var(--font-body)",
    fontSize: "11px",
    textAlign: "center",
  },
  sliderRow: { display: "flex", alignItems: "center", gap: "10px", padding: "0 4px" },
  sliderLabel: {
    color: "#fff",
    fontFamily: "var(--font-body)",
    fontSize: "13px",
    fontWeight: 600,
    minWidth: "76px",
  },
  slider: { flex: "1 1 auto", minWidth: 0, accentColor: "var(--accent)", height: "28px" },
  value: {
    color: "#fff",
    fontFamily: "var(--font-body)",
    fontSize: "13px",
    fontVariantNumeric: "tabular-nums",
    minWidth: "36px",
    textAlign: "right",
  },
  chips: { display: "flex", gap: "6px", justifyContent: "center", flexWrap: "wrap" },
  // Labios (punto 110): círculos de color; se desliza si no entran.
  swatchRow: {
    display: "flex",
    gap: "8px",
    overflowX: "auto",
    padding: "3px 6px",
    WebkitOverflowScrolling: "touch",
    scrollbarWidth: "none",
  },
  swatch: (background, selected) => ({
    flex: "0 0 auto",
    width: "26px",
    height: "26px",
    borderRadius: "50%",
    padding: 0,
    cursor: "pointer",
    background,
    border: "1px solid rgba(255,255,255,0.55)",
    boxShadow: selected ? "0 0 0 2px #000, 0 0 0 4px #fff" : "none",
    margin: selected ? "0 3px" : 0,
  }),
  chipScroll: {
    display: "flex",
    gap: "5px",
    overflowX: "auto",
    padding: "2px 4px",
    WebkitOverflowScrolling: "touch",
    scrollbarWidth: "none",
  },
};

export function LookTabs({ tabs, active, onChange }) {
  return (
    <div style={styles.tabs} role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          style={styles.tab(active === tab.id)}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

function Slider({ label, value, min, max, onChange }) {
  const handle = (e) => {
    let v = Number(e.target.value);
    if (min < 0 && Math.abs(v) <= SNAP_TO_ZERO) v = 0;
    onChange(v);
  };
  return (
    <div style={styles.sliderRow}>
      <span style={styles.sliderLabel}>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={handle}
        aria-label={label}
        style={styles.slider}
      />
      <span style={styles.value}>{min < 0 && value > 0 ? `+${value}` : value}</span>
    </div>
  );
}

const RAINBOW_SWATCH =
  "linear-gradient(90deg, #E40303 0 17%, #FF8C00 17% 33%, #FFED00 33% 50%, #008026 50% 67%, #004DFF 67% 83%, #750787 83%)";
const NO_LIP_SWATCH = "linear-gradient(135deg, #2a2a2a 44%, #fff 44% 56%, #2a2a2a 56%)";

export default function LookControls({ mode, look, onChange, thumbs, lipsTool }) {
  const { t } = useLanguage();
  const [intensityOpen, setIntensityOpen] = useState(false);
  const [adjustment, setAdjustment] = useState(ADJUSTMENT_IDS[0]);
  const [hovered, setHovered] = useState(null);

  // Punto 109: al pasar de Filtros a Pride (o al revés) se vuelve a la
  // tira, no a la barrita de intensidad de la otra pestaña.
  useEffect(() => {
    setIntensityOpen(false);
  }, [mode]);

  // Punto 106: en pantallas táctiles el "pasar el mouse" se queda pegado
  // en el último botón tocado y se ve igual que el activo; ahí no se usa.
  const hoverProps = (key) =>
    CAN_HOVER
      ? {
          onMouseEnter: () => setHovered(key),
          onMouseLeave: () => setHovered(null),
        }
      : {};

  const strip = STRIPS[mode];
  if (strip) {
    const current = look[strip.key] || strip.none;
    const amount = look[strip.amountKey] ?? 100;
    if (intensityOpen && current !== strip.none) {
      return (
        <div style={styles.panel}>
          <Slider
            label={`${t(`${strip.prefix}.${current}`)} · ${t("filters.intensity")}`}
            value={amount}
            min={0}
            max={100}
            onChange={(v) => onChange({ ...look, [strip.amountKey]: v })}
          />
          <div style={styles.chips}>
            <button
              type="button"
              style={buttonStyle({ hovered: hovered === "done" })}
              onClick={() => setIntensityOpen(false)}
              {...hoverProps("done")}
            >
              {t("filters.done")}
            </button>
          </div>
        </div>
      );
    }
    const pick = (id) => {
      if (id === current) {
        if (id !== strip.none) setIntensityOpen(true);
        return;
      }
      onChange({ ...look, [strip.key]: id, [strip.amountKey]: 100 });
    };
    return (
      <div style={styles.panel}>
        <div style={styles.strip}>
          {strip.ids.map((id) => {
            const selected = current === id;
            return (
              <button
                key={id}
                type="button"
                style={styles.thumbBtn}
                aria-pressed={selected}
                onClick={() => pick(id)}
              >
                {thumbs && thumbs[id] ? (
                  <img src={thumbs[id]} alt="" style={styles.thumbImg(selected)} draggable={false} />
                ) : (
                  <span style={styles.thumbImg(selected)} />
                )}
                <span style={styles.thumbLabel(selected)}>{t(`${strip.prefix}.${id}`)}</span>
              </button>
            );
          })}
        </div>
        {current !== strip.none && <p style={styles.hint}>{t(`${strip.prefix}.intensityHint`)}</p>}
      </div>
    );
  }

  // mode === "adjust"
  // Punto 110: "Labios" solo en el editor de fotos (con lipsTool).
  const tools = lipsTool ? [...ADJUST_TOOLS, "lips"] : ADJUST_TOOLS;
  const lipColor = look.lipColor || "none";
  const lipsChanged = !!lipsTool && lipColor !== "none";
  const isChanged = (id) => (id === "lips" ? lipsChanged : (look[id] || 0) !== 0);
  const anyChanged = tools.some(isChanged);
  const isBeauty = adjustment === "beauty";
  const isLips = adjustment === "lips" && !!lipsTool;
  const pickTool = (id) => {
    setAdjustment(id);
    if (id === "lips" && lipsTool) lipsTool.onOpen();
  };

  let lipsPanel = null;
  if (isLips) {
    const status = lipsTool.status;
    if (status !== "ready") {
      const key = status === "noface" ? "lips.noFace" : status === "error" ? "lips.unavailable" : "lips.searching";
      lipsPanel = (
        <p style={styles.hint} role="status">
          {t(key)}
        </p>
      );
    } else {
      const swatches = [{ id: "none", background: NO_LIP_SWATCH }].concat(
        LIP_COLORS.map((c) => ({ id: c.id, background: c.hex || RAINBOW_SWATCH }))
      );
      lipsPanel = (
        <>
          <div style={styles.swatchRow}>
            {/* Los márgenes "auto" de los extremos la centran cuando entra. */}
            <span style={{ flex: "0 0 0px", marginLeft: "auto" }} />
            {swatches.map((s) => (
              <button
                key={s.id}
                type="button"
                style={styles.swatch(s.background, lipColor === s.id)}
                aria-label={t(`lips.${s.id}`)}
                title={t(`lips.${s.id}`)}
                aria-pressed={lipColor === s.id}
                onClick={() => onChange({ ...look, lipColor: s.id })}
              />
            ))}
            <span style={{ flex: "0 0 1px", marginRight: "auto" }} />
          </div>
          {lipColor !== "none" ? (
            <Slider
              label={t(`lips.${lipColor}`)}
              value={look.lipIntensity ?? 60}
              min={0}
              max={100}
              onChange={(v) => onChange({ ...look, lipIntensity: v })}
            />
          ) : (
            <p style={styles.hint}>{t("lips.pickHint")}</p>
          )}
        </>
      );
    }
  }

  return (
    <div style={styles.panel}>
      <div style={styles.chipScroll}>
        {tools.map((id, i) => (
          <button
            key={id}
            type="button"
            // Más chicos que los botones de siempre, para que entren en una
            // fila; si no entran (teléfono angosto), la fila se desliza. Los
            // márgenes "auto" de la primera y la última la centran cuando
            // sí entra.
            style={{
              // El ajuste que se está editando va relleno con el color de
              // acento, distinto del resaltado de pasar el mouse.
              ...buttonStyle({ hovered: hovered === id, primary: adjustment === id }),
              padding: "6px 8px",
              fontSize: "12px",
              flex: "0 0 auto",
              whiteSpace: "nowrap",
              marginLeft: i === 0 ? "auto" : 0,
              marginRight: i === tools.length - 1 ? "auto" : 0,
            }}
            aria-pressed={adjustment === id}
            onClick={() => pickTool(id)}
            {...hoverProps(id)}
          >
            {t(`filters.${id}`)}
            {isChanged(id) ? " •" : ""}
          </button>
        ))}
      </div>
      {isLips ? (
        lipsPanel
      ) : (
        <Slider
          label={t(`filters.${adjustment}`)}
          value={look[adjustment] || 0}
          // Belleza va de 0 (apagada) a 100; los demás, de -100 a 100.
          min={isBeauty ? 0 : -100}
          max={100}
          onChange={(v) => onChange({ ...look, [adjustment]: v })}
        />
      )}
      {/* En Labios no entra: ahí se quita con el círculo tachado. */}
      {anyChanged && !isLips && (
        <div style={styles.chips}>
          <button
            type="button"
            style={{ ...buttonStyle({ hovered: hovered === "reset" }), padding: "5px 12px", fontSize: "12px" }}
            onClick={() => {
              const next = { ...look };
              ADJUST_TOOLS.forEach((id) => {
                next[id] = 0;
              });
              if (lipsTool) next.lipColor = "none";
              onChange(next);
            }}
            {...hoverProps("reset")}
          >
            {t("filters.reset")}
          </button>
        </div>
      )}
    </div>
  );
}
