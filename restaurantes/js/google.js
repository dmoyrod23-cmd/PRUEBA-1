// Precios y horarios de Google mediante Places UI Kit: Google dibuja las fichas y aplica los filtros.
// No se usa la API de Places normal porque sus condiciones para el EEE prohíben mostrar sus datos junto a un mapa.
import { CLAVE_GOOGLE } from "../config.js";
import { SIN_COCINA, nombreCocina } from "./cocinas.js";
import { nombreProvincia } from "./zonas.js";

const ALMACEN = "clave-google";
export const claveGoogle = () => {
  try { return localStorage.getItem(ALMACEN) || CLAVE_GOOGLE; } catch { return CLAVE_GOOGLE; }
};
export const claveEsPropia = () => { try { return !!localStorage.getItem(ALMACEN); } catch { return false; } };
export function guardarClave(clave) {
  try { if (clave) localStorage.setItem(ALMACEN, clave); else localStorage.removeItem(ALMACEN); } catch { /* sin almacenamiento */ }
}
export const claveValida = (c) => /^[\w.-]{30,200}$/.test(c);

export const NIVELES = { 1: "INEXPENSIVE", 2: "MODERATE", 3: "EXPENSIVE", 4: "VERY_EXPENSIVE" };
export const NOMBRE_NIVEL = { 1: "barato", 2: "medio", 3: "caro", 4: "muy caro" };
export const MAXIMO = 20; // tope de Google por búsqueda
const EN_PLURAL = { restaurante: "restaurantes", rapida: "comida rápida", bar: "bares", cafe: "cafeterías", helado: "heladerías" };

/** Traduce la búsqueda de la página a la de Google. */
export function peticionGoogle({ modo, centro, zona, caja, filtros, orden }, radio) {
  const f = filtros, cocinas = f.cocinas.filter((c) => c !== SIN_COCINA);
  const locales = cocinas.length && f.locales.includes("restaurante") ? "restaurantes" : f.locales.map((l) => EN_PLURAL[l]).join(" o ");
  let texto = cocinas.length ? `${locales} de cocina ${cocinas.map((c) => nombreCocina(c).toLowerCase()).join(" o ")}` : locales;
  if (modo === "zona") texto += ` en ${zona.nombre}${zona.tipo === "municipio" ? `, ${nombreProvincia(zona.prov)}` : ""}`;
  let limites;
  if (modo === "cerca") {
    const dLat = radio / 111320, dLon = dLat / Math.cos((centro.lat * Math.PI) / 180);
    limites = [centro.lon - dLon, centro.lat - dLat, centro.lon + dLon, centro.lat + dLat];
  } else limites = modo === "zona" ? zona.caja : caja;
  const [west, south, east, north] = limites;
  return {
    textQuery: texto,
    locationRestriction: { west, south, east, north },
    maxResultCount: MAXIMO,
    rankPreference: modo === "cerca" && orden === "distancia" ? "DISTANCE" : "RELEVANCE",
    isOpenNow: f.estado === "abierto" ? true : null,
    priceLevels: f.precios.length ? f.precios.map((n) => NIVELES[n]) : null,
  };
}

let libreria = null, avisarRechazo = () => {};
/** Se llama si Google rechaza la clave (puede ocurrir después de cargar). */
export const alRechazar = (f) => { avisarRechazo = f; };

export function cargarGoogle() {
  return (libreria ??= new Promise((bien, mal) => {
    window.gm_authFailure = () => { mal(new Error("clave")); avisarRechazo(); };
    window.__googleListo = () => window.google.maps.importLibrary("places").then(bien, mal);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({
      key: claveGoogle(), v: "quarterly", loading: "async", libraries: "places", language: "es", region: "ES", callback: "__googleListo",
    })}`;
    s.onerror = () => { libreria = null; s.remove(); mal(new Error("red")); };
    document.head.append(s);
  }));
}

const crear = (nombre, props = {}, ...hijos) => {
  const el = document.createElement(nombre);
  for (const [k, v] of Object.entries(props)) if (v != null) el[k] = v;
  el.append(...hijos);
  return el;
};

/** Lista de resultados con foto, valoración, precio y si está abierto. */
export function listaGoogle(peticion, { alCargar, alFallar, alElegir }) {
  const contenido = crear("gmp-place-content-config", {}, ...["media", "rating", "price", "open-now-status", "address", "attribution"].map((x) => crear(`gmp-place-${x}`)));
  const lista = crear("gmp-place-search", { selectable: true }, contenido, crear("gmp-place-text-search-request", peticion));
  lista.addEventListener("gmp-load", () => alCargar(lista.places ?? []));
  lista.addEventListener("gmp-error", alFallar);
  lista.addEventListener("gmp-select", (e) => alElegir(e.place));
  return lista;
}

/** Ficha completa: rango de precio, horario de toda la semana, teléfono, web y opiniones. */
export function fichaGoogle(place, alFallar) {
  const ficha = crear("gmp-place-details", {}, crear("gmp-place-details-place-request", { place }), crear("gmp-place-all-content"));
  ficha.addEventListener("gmp-error", alFallar);
  return ficha;
}
