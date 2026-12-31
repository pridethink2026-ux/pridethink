import { doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "./firebase";

/*
  Límite de reportes (revisión de seguridad, 2026-12-31)
  -----------------------------------------------------
  Todo reporte (de tienda, de producto, de post, de persona o de Momento)
  va en el MISMO batch que reportLimits/{uid}: cuántos reportes mandé en la
  última hora, hasta 5 en total. firestore.rules revisa la cuenta (antes,
  solo para tiendas y productos, 1F-2; ahora la app también la manda en los
  demás, y una regla posterior la exigirá).

  sendCountedReport(uid, reportId, data):
  - lanza ReportLimitError si ya hay 5 en la hora (sin intentar);
  - lanza AlreadyReportedError si las reglas lo rechazan dos veces (lo más
    probable: ya existía ese reporte, que no se puede reescribir);
  - cualquier otro error, tal cual.
*/

export const REPORTS_PER_HOUR = 5; // igual que reportLimits en firestore.rules
const HOUR_MS = 60 * 60 * 1000;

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

export async function sendCountedReport(uid, reportId, data) {
  const limitRef = doc(db, "reportLimits", uid);
  const limitSnap = await getDoc(limitRef);
  const current = limitSnap.exists() ? limitSnap.data() : null;
  const windowOpen = current && current.windowStart && current.windowStart.toMillis() + HOUR_MS > Date.now();
  if (windowOpen && current.count >= REPORTS_PER_HOUR) throw new ReportLimitError();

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
    const canFlip = current && current.windowStart && (windowOpen || current.count < REPORTS_PER_HOUR);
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
