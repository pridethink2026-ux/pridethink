import React, { useEffect, useState } from "react";
import { useLanguage } from "./LanguageContext";
import { useTheme } from "./ThemeContext";
import { getThemeDef, resolveThemeKey, themeHasParallax } from "./themes";
import { enableTilt, markTiltAsked, tiltAsked, tiltNeedsPermission, useTiltPref } from "./deviceTilt";
import useAmbientMotion from "./useAmbientMotion";

/*
  TiltPrompt (punto 112, parallax; desde el punto 113 en todos los temas)
  ----------------------------------------------------------------------
  Aviso pequeño, UNA sola vez por teléfono (en total, no por tema): "✨
  ¿Activar el efecto 3D?", con "Activar" (pide el permiso del sensor de
  Safari, que solo se puede pedir dentro de un toque) y "Ahora no". Solo
  en el iPhone/iPad (tiltNeedsPermission), con un tema con parallax puesto
  (themeHasParallax; o el del día con Rotativo), los efectos de fondo
  encendidos y sin "reducir movimiento".
  Con cualquiera de los dos botones (o al tocar la opción del menú) queda
  marcado y no vuelve a salir. Sale un momento después de poner el tema,
  para no aparecer de golpe.
*/

const SHOW_DELAY_MS = 900;

export default function TiltPrompt({ bottom }) {
  const { t } = useLanguage();
  const { themeKey, bgFxEnabled } = useTheme();
  const { enabled } = useTiltPref();
  const { reduced } = useAmbientMotion();
  const [dismissed, setDismissed] = useState(tiltAsked);
  const [ready, setReady] = useState(false);

  const hasParallax = themeHasParallax(getThemeDef(resolveThemeKey(themeKey)));
  const eligible = hasParallax && bgFxEnabled && !reduced && !enabled && !dismissed && tiltNeedsPermission();

  useEffect(() => {
    if (!eligible) {
      setReady(false);
      return undefined;
    }
    const timer = setTimeout(() => setReady(true), SHOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [eligible]);

  if (!eligible || !ready) return null;

  const close = () => {
    markTiltAsked();
    setDismissed(true);
  };

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label={t("tilt.promptTitle")}
      style={{
        position: "fixed",
        left: "50%",
        bottom,
        transform: "translateX(-50%)",
        width: "calc(100% - 32px)",
        maxWidth: "340px",
        boxSizing: "border-box",
        zIndex: 900,
        padding: "14px 16px",
        borderRadius: "16px",
        background: "var(--surface-sheen, var(--surface))",
        boxShadow: "var(--shine)",
        border: "1px solid var(--border)",
        color: "var(--text)",
        fontFamily: "var(--font-body)",
      }}
    >
      <p style={{ margin: 0, fontFamily: "var(--font-display)", fontSize: "15px", fontWeight: 700 }}>
        {t("tilt.promptTitle")}
      </p>
      <p style={{ margin: "4px 0 12px", fontSize: "13px", color: "var(--text-muted)", lineHeight: 1.4 }}>
        {t("tilt.promptText")}
      </p>
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "8px" }}>
        <button
          type="button"
          onClick={close}
          style={{
            border: "none",
            background: "none",
            color: "var(--text-muted)",
            fontFamily: "var(--font-body)",
            fontSize: "13px",
            padding: "8px 10px",
            cursor: "pointer",
          }}
        >
          {t("tilt.notNow")}
        </button>
        <button
          type="button"
          className="pt-relief"
          onClick={() => {
            // Directo en el toque: Safari no acepta el pedido de otro modo.
            enableTilt();
            close();
          }}
          style={{
            border: "none",
            borderRadius: "999px",
            padding: "8px 18px",
            background: "var(--gradient-primary)",
            boxShadow: "var(--button-shine, none)",
            color: "var(--on-primary, #ffffff)",
            fontFamily: "var(--font-body)",
            fontSize: "13px",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {t("tilt.activate")}
        </button>
      </div>
    </div>
  );
}
