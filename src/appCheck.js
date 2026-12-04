import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";

/*
  App Check (punto 107, parte 4)
  ------------------------------
  Demuestra a Firebase que las peticiones salen de esta app (reCAPTCHA
  Enterprise, invisible). Por ahora SOLO MIDE: en la consola no se exige en
  ningún producto, así que sin token la app funciona igual.

  En localhost no se usa reCAPTCHA sino un token de prueba: sale en la
  consola del navegador ("App Check debug token") y se registra en Firebase
  -> App Check -> Apps -> Administrar tokens de depuración.
*/

// Clave del sitio: pública por diseño (solo sirve en sus dominios).
const RECAPTCHA_SITE_KEY = "6LfQ0z4uAAAAAMR9jrPQt8S7AH5ExYfUVdD9EHrM";
const RECAPTCHA_SCRIPT = "https://www.google.com/recaptcha/enterprise.js";
const MAX_WAIT_MS = 5000;

// Si reCAPTCHA no carga (bloqueador de anuncios, red), el SDK espera el
// token para siempre, y con él Firestore y el inicio de sesión. Acá se
// corta la espera: el SDK sigue sin token válido. Si la respuesta llega
// tarde, se guarda en "pending" y la usa el pedido siguiente.
class SafeRecaptchaProvider extends ReCaptchaEnterpriseProvider {
  initialize(app) {
    this.scriptFailed = new Promise((_, reject) => {
      window.addEventListener(
        "error",
        (e) => {
          if (e.target?.src?.startsWith?.(RECAPTCHA_SCRIPT)) reject(new Error("reCAPTCHA bloqueado"));
        },
        true
      );
    });
    this.scriptFailed.catch(() => {});
    super.initialize(app);
  }

  async getToken() {
    if (!this.pending) {
      this.pending = super.getToken();
      this.pending.catch(() => {
        this.pending = null;
      });
    }
    // Ya se esperó una vez y reCAPTCHA sigue sin cargar: no volver a esperar.
    const wait = this.timedOut && !window.grecaptcha?.enterprise?.execute ? 0 : MAX_WAIT_MS;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        this.timedOut = true;
        reject(new Error("reCAPTCHA no respondió a tiempo"));
      }, wait);
    });
    try {
      const token = await Promise.race([this.pending, this.scriptFailed, timeout]);
      this.pending = null;
      return token;
    } finally {
      clearTimeout(timer);
    }
  }
}

// Llamar antes de crear auth y db (firebase.js).
export function startAppCheck(app) {
  try {
    if (window.location.hostname === "localhost") window.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    const appCheck = initializeAppCheck(app, {
      provider: new SafeRecaptchaProvider(RECAPTCHA_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
    // Pedirlo ya, para que esté listo al iniciar sesión.
    getToken(appCheck).catch(() => {});
  } catch (err) {
    console.warn("App Check no se pudo iniciar:", err);
  }
}
