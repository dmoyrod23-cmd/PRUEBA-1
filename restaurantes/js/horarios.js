// Interpreta los horarios de OpenStreetMap ("Mo-Fr 13:00-16:00; PH off") con festivos autonómicos.
import OpeningHours from "../lib/horarios/opening_hours.js";
import { comunidadDe } from "./zonas.js";

// En todo el módulo, `momento` es un Date cuyos campos locales (getHours, getDate…) son la hora
// *del restaurante*, aunque el dispositivo esté en otra zona horaria.

/** Hora de reloj actual en una zona horaria. */
export function ahoraEn(zonaHoraria, instante = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: zonaHoraria, hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
  }).formatToParts(instante).map((x) => [x.type, +x.value]));
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute);
}

const DIAS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const LISTA_DIAS = /^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*[-,]\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))*)(?=\s|$)/;
function expandirDias(lista) {
  return new Set(lista.split(",").flatMap((x) => {
    const [a, b = a] = x.split("-").map((d) => DIAS.indexOf(d.trim()));
    return Array.from({ length: ((b - a + 7) % 7) + 1 }, (_, i) => (a + i) % 7);
  }));
}

/**
 * "Sa 13:00-02:00; Su off": en sentido estricto, el "Su off" corta también la madrugada del sábado,
 * pero quien lo escribe quiere decir que cierra a las 2:00. Si ninguna otra regla abre ese día,
 * el "off" sobra y se quita.
 */
export function quitarCierresRedundantes(texto) {
  if (/"/.test(texto)) return texto;
  const reglas = texto.split(";").map((r) => r.trim()).filter(Boolean).map((r) => ({
    r, dias: LISTA_DIAS.test(r) ? expandirDias(r.match(LISTA_DIAS)[1]) : null,
    off: /^[A-Za-z,\s-]+\s(off|closed)$/.test(r), fiesta: /^(PH|SH)(\s*,\s*(PH|SH))*\s/.test(r),
  }));
  if (reglas.some((x) => !x.dias && !x.fiesta)) return texto;
  const util = reglas.filter((x) => !(x.dias && x.off && !/PH|SH/.test(x.r) &&
    reglas.every((y) => y.off || y.fiesta || [...x.dias].every((d) => !y.dias.has(d)))));
  return util.some((x) => x.dias) ? util.map((x) => x.r).join("; ") : texto;
}

/**
 * "13:30-16:30; 20:30-1:00": en sentido estricto la segunda regla anula la primera, pero quien lo
 * escribe quiere decir los dos turnos. Se unen las reglas seguidas con los mismos días.
 */
export function unirTurnos(texto) {
  if (/"/.test(texto)) return texto;
  const salida = [];
  for (const r of texto.split(";").map((x) => x.trim()).filter(Boolean)) {
    const [, dias, horas] = r.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)[\s,-]*)*)(\d{1,2}:\d\d\s*-\s*\d{1,2}:\d\d(?:\s*,\s*\d{1,2}:\d\d\s*-\s*\d{1,2}:\d\d)*)$/) ?? [];
    const clave = horas ? dias.replace(/\s/g, "") : null, previa = salida.at(-1);
    if (clave != null && previa?.clave === clave) previa.r += `,${horas}`;
    else salida.push({ r, clave });
  }
  return salida.map((x) => x.r).join("; ");
}

const cache = new Map();
function interpretar(texto, prov) {
  const clave = `${prov}|${texto}`;
  if (!cache.has(clave)) {
    let oh = null;
    try {
      // "PH off" a secas no dice nada de los días normales.
      if (!/^\s*(PH|SH)[\s,PSH]*(off|closed)\s*;?\s*$/.test(texto)) oh = new OpeningHours(quitarCierresRedundantes(unirTurnos(texto)), { lat: 40.4, lon: -3.7, address: { country_code: "es", state: comunidadDe(prov) ?? "" } });
    } catch { /* horario mal escrito en el mapa: se trata como desconocido */ }
    cache.set(clave, oh);
  }
  return cache.get(clave);
}

// La búsqueda del próximo cambio lleva tope: con un horario que nunca abre no terminaría.
/** → { tipo: "abierto" | "cerrado" | "desconocido", cambio: Date | null, nota } */
export function estadoEn(texto, prov, momento) {
  const oh = texto ? interpretar(texto, prov) : null;
  if (!oh) return { tipo: "desconocido", cambio: null, nota: "" };
  try {
    const nota = oh.getComment(momento) ?? "";
    if (oh.getUnknown(momento)) return { tipo: "desconocido", cambio: null, nota };
    return { tipo: oh.getState(momento) ? "abierto" : "cerrado", cambio: oh.getNextChange(momento, dia(momento, 366)) ?? null, nota };
  } catch {
    return { tipo: "desconocido", cambio: null, nota: "" };
  }
}

const hhmm = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
const dia = (d, n = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const diasEntre = (a, b) => Math.round((dia(b) - dia(a)) / 864e5);
const SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** Frase corta: "cierra a las 23:30", "abre mañana a las 13:00"… */
export function fraseCambio({ tipo, cambio }, momento) {
  if (tipo === "desconocido") return "";
  if (!cambio) return tipo === "abierto" ? "24 horas" : "";
  const n = diasEntre(momento, cambio);
  const hora = `a la${cambio.getHours() === 1 ? "" : "s"} ${hhmm(cambio)}`;
  if (tipo === "abierto") {
    // De madrugada (0:00–6:00 del día siguiente) se entiende sin decir "mañana".
    return n === 0 || (n === 1 && cambio.getHours() < 6) ? `cierra ${hora}` : n === 1 ? `cierra mañana ${hora}` : `cierra el ${SEMANA[cambio.getDay()]} ${hora}`;
  }
  if (n === 0) return `abre ${hora}`;
  if (n === 1) return `abre mañana ${hora}`;
  if (n < 7) return `abre el ${SEMANA[cambio.getDay()]} ${hora}`;
  return `abre el ${cambio.toLocaleDateString("es-ES", { day: "numeric", month: "long" })}`;
}

/** Los próximos 7 días → [{ dia: "sábado", fecha, tramos: ["13:00–16:00"] }] o null si no se entiende el horario. */
export function semana(texto, prov, momento) {
  const oh = texto ? interpretar(texto, prov) : null;
  if (!oh) return null;
  const inicio = dia(momento);
  const dias = Array.from({ length: 7 }, (_, i) => ({ fecha: dia(inicio, i), dia: SEMANA[dia(inicio, i).getDay()], tramos: [] }));
  try {
    // Se empieza un día antes para no confundir el final de anoche (…–2:00) con una apertura de hoy.
    for (const [desde, hasta, incierto] of oh.getOpenIntervals(dia(inicio, -1), dia(inicio, 8))) {
      if (hasta - desde >= 24 * 36e5) {
        for (const d of dias) if (desde < dia(d.fecha, 1) && hasta > d.fecha) d.tramos.push("24 horas");
        continue;
      }
      dias[diasEntre(inicio, desde)]?.tramos.push(`${hhmm(desde)}–${hhmm(hasta)}${incierto ? " (a confirmar)" : ""}`);
    }
  } catch { return null; }
  return dias;
}

/** Nombre del festivo de ese día en la provincia, o null. */
export function festivo(prov, momento) {
  if (!prov) return null;
  try {
    const oh = interpretar("PH open", prov);
    return oh.getState(momento) ? oh.getComment(momento) || "festivo" : null;
  } catch { return null; }
}
