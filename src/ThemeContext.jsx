import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { auth, db } from "./firebase";
import {
  applyTheme,
  clearSpecialThemeChoice,
  clearThemePreference,
  DEFAULT_THEME_KEY,
  isSpecialThemeActive,
  isSpecialThemeKey,
  isThemeKey,
  loadBgFxEnabled,
  loadBootSpecialThemeKey,
  loadSpecialThemeChoice,
  loadThemePreference,
  msUntilSpecialThemeChange,
  saveBgFxEnabled,
  saveSpecialThemeChoice,
  saveThemePreference,
} from "./themes";

/*
  ThemeContext
  ------------
  Tema visual activo, disponible en toda la app con
  useTheme() -> { themeKey, setTheme, bgFxEnabled, setBgFxEnabled }.
  `themeKey` es la clave elegida que se ve ("noche", "oceano"…,
  "rotativo" o un tema especial disponible), no el tema resuelto del día.

  Primer pintado (punto 68): index.js llama a initTheme() (themes.js)
  ANTES de root.render, así la primera pantalla ya sale con los colores y
  las fuentes del tema. Antes se aplicaba en un useEffect de ThemeMenu
  (App.js), después del primer pintado: todo cambiaba de color y de
  fuente de golpe (CLS y decenas de transiciones al cargar).

  Tema por cuenta (punto 69): el que manda es el campo "theme" de
  users/{uid}/private/data, escuchado en tiempo real (mismo patrón que
  LanguageContext.jsx), así un cambio en otra pestaña o dispositivo llega
  solo. localStorage es solo la caché para el primer pintado:
    - con sesión, se pisa con el valor de la cuenta cada vez que llega;
    - una cuenta sin "theme" guardado usa "noche" y no escribe nada hasta
      que la persona elija uno (no hereda el tema de otra cuenta del mismo
      navegador). Solo se decide con la respuesta del servidor: un "no
      tiene tema" que sale de la caché de Firestore (sin red) se ignora;
    - sin sesión (al cerrarla, o si se vence), se borra y se vuelve a
      "noche", así la próxima cuenta no ve el tema de la anterior ni en la
      pantalla de carga. La entrada usa su paleta fija igual
      (ENTRY_THEME_VARS).

  Temas especiales (punto 108, "Special Pride"): se eligen igual, con
  setTheme, pero NO se escriben en Firestore (las reglas solo aceptan los
  temas fijos): la elección queda en el teléfono, por cuenta
  (saveSpecialThemeChoice). Mientras el tema está disponible se ve ese; el
  de la cuenta sigue guardado debajo. Al llegar la fecha de fin (un
  temporizador, y además se revisa al volver a la app, porque el teléfono
  congela los temporizadores en segundo plano) se vuelve solo al tema de
  la cuenta, con el fundido, y se borra la elección. Elegir un tema fijo
  también la borra. No se sincroniza entre dispositivos, a propósito.

  setTheme(key) lo aplica al instante con el fundido de tema (la clase
  .pt-theme-transition en <html>, solo mientras dura el cambio). Con un
  tema fijo, lo guarda en la caché y lo escribe en private/data con
  merge:true; si la escritura falla, el tema vale igual en este
  dispositivo.

  bgFxEnabled: el interruptor "Efectos de fondo" (punto 112; antes solo la
  nieve, punto 108): nieve de Navidad (SnowLayer.jsx), estrellas de Violet
  Night (StarsLayer.jsx) y pétalos de Pinky (PetalsLayer.jsx). Por
  teléfono, encendido si nunca se tocó.
*/

const ThemeContext = createContext({
  themeKey: DEFAULT_THEME_KEY,
  setTheme: () => {},
  bgFxEnabled: true,
  setBgFxEnabled: () => {},
});

// setTimeout no acepta más de ~24,8 días.
const MAX_TIMEOUT_MS = 2147483647;

export function ThemeProvider({ children }) {
  // Tema de la cuenta (o de la caché) y tema especial elegido en este
  // teléfono. Los mismos valores iniciales que usa initTheme().
  const [accountKey, setAccountKey] = useState(loadThemePreference);
  const [specialKey, setSpecialKey] = useState(loadBootSpecialThemeKey);
  const [uid, setUid] = useState(null);
  const [bgFxEnabled, setBgFxState] = useState(loadBgFxEnabled);
  // Subirlo vuelve a mirar las fechas (fin del tema especial, volver a la
  // app).
  const [clock, setClock] = useState(0);

  const specialShown = specialKey && isSpecialThemeActive(specialKey) ? specialKey : null;
  const themeKey = specialShown || accountKey;

  // El tema que está pintado (initTheme ya pintó el inicial) y si el
  // próximo cambio va con fundido: cada cambio de estado lo decide antes.
  const appliedRef = useRef(themeKey);
  const animateRef = useRef(false);
  const specialRef = useRef(specialKey);
  specialRef.current = specialKey;

  // Antes del pintado, para que no se vea un cuadro con el tema viejo.
  useLayoutEffect(() => {
    if (themeKey === appliedRef.current) return;
    appliedRef.current = themeKey;
    applyTheme(themeKey, { animate: animateRef.current });
  }, [themeKey]);

  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      setUid(user ? user.uid : null);
      animateRef.current = false;
      if (!user) {
        clearThemePreference();
        setAccountKey(DEFAULT_THEME_KEY);
        setSpecialKey(null);
      } else {
        // Solo el tema especial que eligió ESTA cuenta en este teléfono.
        setSpecialKey(loadSpecialThemeChoice(user.uid));
      }
    });
  }, []);

  useEffect(() => {
    if (!uid) return;
    // El primer valor de cada cuenta se aplica sin fundido (es la carga);
    // los siguientes (otra pestaña u otro dispositivo), con fundido.
    let first = true;
    return onSnapshot(
      doc(db, "users", uid, "private", "data"),
      (snap) => {
        const saved = snap.data()?.theme;
        let key;
        if (isThemeKey(saved)) key = saved;
        else if (!snap.metadata.fromCache) key = DEFAULT_THEME_KEY;
        else return;
        saveThemePreference(key);
        animateRef.current = !first;
        setAccountKey(key);
        first = false;
      },
      (err) => {
        console.error("ThemeContext: no se pudo leer el tema", err.code, err);
      }
    );
  }, [uid]);

  // Fecha del tema especial: un temporizador hasta su próximo cambio (fin,
  // o inicio si todavía no empezó). Si ya pasó, se borra la elección.
  useEffect(() => {
    if (!specialKey) return undefined;
    const ms = msUntilSpecialThemeChange(specialKey);
    if (ms === null) {
      clearSpecialThemeChoice();
      animateRef.current = true;
      setSpecialKey(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      animateRef.current = true;
      setClock((c) => c + 1);
    }, Math.min(ms + 50, MAX_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [specialKey, clock]);

  // Al volver a la app se revisan las fechas otra vez: con la app en
  // segundo plano el teléfono puede no haber disparado el temporizador.
  useEffect(() => {
    const recheck = () => {
      if (document.hidden || !specialRef.current) return;
      animateRef.current = true;
      setClock((c) => c + 1);
    };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("focus", recheck);
    return () => {
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("focus", recheck);
    };
  }, []);

  const setTheme = useCallback(
    (key) => {
      if (isSpecialThemeKey(key)) {
        if (!isSpecialThemeActive(key)) return;
        animateRef.current = true;
        setSpecialKey(key);
        if (uid) saveSpecialThemeChoice(uid, key);
        return;
      }
      if (!isThemeKey(key)) return;
      animateRef.current = true;
      setSpecialKey(null);
      clearSpecialThemeChoice();
      setAccountKey(key);
      saveThemePreference(key);
      if (uid) {
        setDoc(doc(db, "users", uid, "private", "data"), { theme: key }, { merge: true }).catch((err) => {
          console.error("ThemeContext: no se pudo guardar el tema", err.code, err);
        });
      }
    },
    [uid]
  );

  const setBgFxEnabled = useCallback((enabled) => {
    setBgFxState(enabled);
    saveBgFxEnabled(enabled);
  }, []);

  return (
    <ThemeContext.Provider value={{ themeKey, setTheme, bgFxEnabled, setBgFxEnabled }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
