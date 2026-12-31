import { doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "./firebase";

/*
  Límite de reportes (revisión de seguridad, 2026-12-31)
  -----------------------------------------------------
  Todo reporte va en el MISMO batch que su contador de la última hora. Dos
  contadores aparte (Ernesto, 2026-12-31):
  - "shop": tiendas y productos, reportLimits/{uid}, hasta 5 (1F-2).
  - "social": personas, posts y Momentos, socialReportLimits/{uid}, hasta
    20 (quien sufre acoso tiene que poder reportar a varias personas).
  firestore.rules revisa la cuenta de los dos.

  sendCountedReport(uid, reportId, data, kind):
  - lanza ReportLimitError si ya llegó al tope en la hora (sin intentar);
  - lanza AlreadyReportedError si las reglas lo rechazan dos veces (lo más
    probable: ya existía ese reporte, que no se puede reescribir);
  - cualquier otro error, tal cual.
*/

// Iguales que reportLimits y socialReportLimits en firestore.rules.
export const REPORTS_PER_HOUR = 5;
export const SOCIAL_REPORTS_PER_HOUR = 20;
const HOUR_MS = 60 * 60 * 1000;
const COUNTERS = {
  shop: { collection: "reportLimits", max: REPORTS_PER_HOUR },
  social: { collection: "socialReportLimits", max: SOCIAL_REPORTS_PER_HOUR },
};

export class ReportLimitError extends Error {
  constructor() {
    super("report-limit");
    this.name = "ReportLimitError";
  }
}
export class AlreadyReportedError extends Error {
  constructor() {
    super("already-reported");
    this.name = "AlreadyReportedError";
  }
}

export async function sendCountedReport(uid, reportId, data, kind) {
  const counter = COUNTERS[kind];
  if (!counter) throw new Error(`sendCountedReport: tipo desconocido ${kind}`);
  const limitRef = doc(db, counter.collection, uid);
  const limitSnap = await getDoc(limitRef);
  const current = limitSnap.exists() ? limitSnap.data() : null;
  const windowOpen = current && current.windowStart && current.windowStart.toMillis() + HOUR_MS > Date.now();
  if (windowOpen && current.count >= counter.max) throw new ReportLimitError();

  const send = (sameWindow) => {
    const batch = writeBatch(db);
    batch.set(doc(db, "reports", reportId), data);
    batch.set(
      limitRef,
      sameWindow
        ? { windowStart: current.windowStart, count: current.count + 1, lastAt: serverTimestamp() }
        : { windowStart: serverTimestamp(), count: 1, lastAt: serverTimestamp() }
    );
    return batch.commit();
  };
  try {
    await send(windowOpen);
  } catch (err) {
    if (err.code !== "permission-denied") throw err;
    // Si el reloj del teléfono no coincide con el del servidor, la hora
    // pudo calcularse al revés: se prueba una vez con la otra.
    const canFlip = current && current.windowStart && (windowOpen || current.count < counter.max);
    if (canFlip) {
      try {
        await send(!windowOpen);
        return;
      } catch (err2) {
        if (err2.code !== "permission-denied") throw err2;
      }
    }
    throw new AlreadyReportedError();
  }
}
