// Consultas a OpenStreetMap (Overpass y Photon/Nominatim) y filtrado de resultados. Sin interfaz.
import { LOCALES, SIN_COCINA, cocinasDe, localDe, precioEstimado, precioPublicado } from "./cocinas.js";
import { distancia, normalizar } from "./zonas.js";

const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"];

export class ErrorBusqueda extends Error {}

/**
 * ambito: { tipo: "radio", lat, lon, radio } | { tipo: "caja", caja: [oeste, sur, este, norte] }
 */
export function consulta(ambito, locales) {
  const amenity = locales.flatMap((l) => LOCALES[l].amenity).join("|");
  const f = (n) => n.toFixed(5);
  const donde = ambito.tipo === "radio"
    ? `(around:${Math.round(ambito.radio)},${f(ambito.lat)},${f(ambito.lon)})`
    : `(${[ambito.caja[1], ambito.caja[0], ambito.caja[3], ambito.caja[2]].map(f).join(",")})`;
  return `[out:json][timeout:60];nwr["amenity"~"^(${amenity})$"]["name"]${donde};out center qt;`;
}

const urlSegura = (u) => {
  if (!u) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(u.trim()) ? u.trim() : `https://${u.trim()}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch { return null; }
};
const si = (v) => v === "yes" || v === "only" || v === "designated";

/** Elemento de Overpass → restaurante, o null si no sirve. */
export function normalizarElemento(el) {
  const t = el.tags ?? {}, lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  const local = localDe(t.amenity);
  if (!t.name || !local || lat == null || lon == null) return null;
  const cocinas = cocinasDe(t);
  const publicado = precioPublicado(t);
  const calle = [t["addr:street"] ?? t["addr:place"], t["addr:housenumber"]].filter(Boolean).join(", ");
  return {
    id: `${el.type}/${el.id}`, nombre: t.name, lat, lon, local, cocinas,
    precio: publicado ?? precioEstimado(t, local, cocinas), precioEstimado: publicado == null,
    horario: t.opening_hours ?? "",
    direccion: [calle, t["addr:city"]].filter(Boolean).join(" · "),
    telefono: (t.phone ?? t["contact:phone"] ?? t["contact:mobile"] ?? "").split(";")[0].trim(),
    web: urlSegura((t.website ?? t["contact:website"] ?? t.url ?? "").split(";")[0]),
    extras: {
      terraza: Boolean(t.outdoor_seating) && t.outdoor_seating !== "no",
      llevar: si(t.takeaway), domicilio: si(t.delivery), accesible: si(t.wheelchair),
      vegetariano: si(t["diet:vegetarian"]) || si(t["diet:vegan"]) || cocinas.includes("vegetariana") || cocinas.includes("vegana"),
      vegano: si(t["diet:vegan"]) || cocinas.includes("vegana"),
      singluten: si(t["diet:gluten_free"]),
    },
  };
}

/** Un mismo local puede estar dibujado como punto y como edificio: se queda el que tiene más datos. */
export function quitarDuplicados(lista) {
  const vistos = new Map(), salida = [];
  const datos = (r) => [r.horario, r.telefono, r.web, r.direccion, r.cocinas.length].filter(Boolean).length;
  for (const r of lista) {
    const clave = normalizar(r.nombre);
    const grupo = vistos.get(clave) ?? [];
    const i = grupo.findIndex((k) => distancia(salida[k], r) < 40);
    if (i < 0) { grupo.push(salida.length); vistos.set(clave, grupo); salida.push(r); }
    else if (datos(r) > datos(salida[grupo[i]])) salida[grupo[i]] = r;
  }
  return salida;
}

async function pedir(url, opciones, señal, ms) {
  const limite = AbortSignal.timeout(ms);
  const r = await fetch(url, { ...opciones, signal: señal ? AbortSignal.any([señal, limite]) : limite });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r.json();
}

const pausa = (ms, señal) => new Promise((bien, mal) => {
  const t = setTimeout(bien, ms);
  señal?.addEventListener("abort", () => { clearTimeout(t); mal(señal.reason); }, { once: true });
});

const ESPERAS = [0, 3000, 8000]; // los servidores públicos se saturan a ratos: tres rondas
const descargado = new Map();    // consulta → locales, para no repetir descargas en la misma visita

/** Descarga los locales de un ámbito. `alEsperar` se llama si hay que reintentar. */
export async function buscarLocales(ambito, locales, { señal, alEsperar, esperas = ESPERAS } = {}) {
  const data = consulta(ambito, locales);
  if (descargado.has(data)) return descargado.get(data).map((r) => ({ ...r }));
  let saturado = false, pesada = false;
  for (const ms of esperas) {
    if (ms) { alEsperar?.(); await pausa(ms, señal); }
    saturado = false;
    for (const url of [...OVERPASS]) {
      try {
        const json = await pedir(url, { method: "POST", body: new URLSearchParams({ data }) }, señal, 65000);
        // Overpass responde 200 aunque se quede a medias; lo avisa en `remark`.
        if (/error|timed out|out of memory/i.test(json.remark ?? "")) { saturado = pesada = true; continue; }
        // El que responde pasa a ser el primero para las siguientes búsquedas.
        OVERPASS.splice(OVERPASS.indexOf(url), 1);
        OVERPASS.unshift(url);
        const lista = quitarDuplicados(json.elements.map(normalizarElemento).filter(Boolean));
        if (descargado.size >= 12) descargado.delete(descargado.keys().next().value);
        descargado.set(data, lista);
        return lista.map((r) => ({ ...r }));
      } catch (e) {
        if (señal?.aborted) throw e;
        if (e.name === "TimeoutError") saturado = pesada = true;
        else if (e.status === 429 || e.status >= 500) saturado = true;
      }
    }
    if (!saturado || pesada) break; // sin conexión, o consulta demasiado grande: repetir no ayuda
  }
  throw new ErrorBusqueda(saturado
    ? "Los servidores de OpenStreetMap están saturados ahora mismo. Reintenta en un minuto, o busca en una zona más pequeña."
    : "No se ha podido conectar con OpenStreetMap. Comprueba tu conexión y vuelve a intentarlo.");
}

const CAJA_ESPANA = "-18.3,27.5,4.5,43.9";

/** Sugerencias de calles, barrios y pueblos mientras se escribe. */
export async function sugerirLugares(texto, cerca, señal) {
  const p = new URLSearchParams({ q: texto, limit: "10", bbox: CAJA_ESPANA });
  if (cerca) { p.set("lat", cerca.lat.toFixed(2)); p.set("lon", cerca.lon.toFixed(2)); }
  const json = await pedir(`https://photon.komoot.io/api/?${p}`, {}, señal, 8000);
  const vistos = new Set();
  return json.features.filter((f) => f.properties.countrycode === "ES").map((f) => {
    const a = f.properties, calle = a.street && a.street !== a.name ? a.street : null;
    const nombre = a.name ?? [a.street, a.housenumber].filter(Boolean).join(", ");
    const detalle = [...new Set([a.name && calle ? [calle, a.housenumber].filter(Boolean).join(", ") : null, a.district, a.city, a.county ?? a.state])]
      .filter((x) => x && x !== nombre).join(", ");
    return { nombre, detalle, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
  }).filter((l) => l.nombre && !vistos.has(l.nombre + l.detalle) && vistos.add(l.nombre + l.detalle)).slice(0, 6);
}

/** Búsqueda completa al pulsar Intro, por si las sugerencias no responden. */
export async function geocodificar(texto, señal) {
  const p = new URLSearchParams({ q: texto, format: "jsonv2", limit: "1", countrycodes: "es", "accept-language": "es" });
  const [r] = await pedir(`https://nominatim.openstreetmap.org/search?${p}`, {}, señal, 10000);
  return r ? { nombre: r.name || r.display_name.split(",")[0], detalle: r.display_name, lat: +r.lat, lon: +r.lon } : null;
}

export const EXTRAS = {
  terraza: "Terraza", vegetariano: "Opciones vegetarianas", vegano: "Opciones veganas", singluten: "Sin gluten",
  llevar: "Para llevar", domicilio: "A domicilio", accesible: "Accesible en silla de ruedas",
};

export const FILTROS_VACIOS = () => ({
  nombre: "", locales: ["restaurante", "rapida"], cocinas: [], precios: [], soloPublicados: false,
  estado: "", sinHorario: false, extras: [],
});

const PRUEBAS = {
  nombre: (r, f) => !f.nombre || normalizar(r.nombre).includes(normalizar(f.nombre)),
  locales: (r, f) => f.locales.includes(r.local),
  cocinas: (r, f) => !f.cocinas.length || (r.cocinas.length ? r.cocinas.some((c) => f.cocinas.includes(c)) : f.cocinas.includes(SIN_COCINA)),
  precios: (r, f) => (!f.precios.length || f.precios.includes(r.precio)) && (!f.soloPublicados || !r.precioEstimado),
  estado: (r, f) => !f.estado || r.estado.tipo === f.estado || (f.sinHorario && r.estado.tipo === "desconocido"),
  extras: (r, f) => f.extras.every((x) => r.extras[x]),
};

/** Aplica los filtros; `salvo` deja uno fuera (sirve para contar opciones). Requiere r.estado calculado. */
export function filtrar(lista, filtros, salvo) {
  const pruebas = Object.entries(PRUEBAS).filter(([k]) => k !== salvo).map(([, p]) => p);
  return lista.filter((r) => pruebas.every((p) => p(r, filtros)));
}

/** [["italiana", 12], …] de más a menos frecuente, con "Sin indicar" al final. */
export function contarCocinas(lista, filtros) {
  const n = new Map(filtros.cocinas.map((c) => [c, 0]));
  for (const r of filtrar(lista, filtros, "cocinas")) for (const c of r.cocinas.length ? r.cocinas : [SIN_COCINA]) n.set(c, (n.get(c) ?? 0) + 1);
  return [...n].sort((a, b) => (a[0] === SIN_COCINA) - (b[0] === SIN_COCINA) || b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function ordenar(lista, orden) {
  const nombre = (a, b) => a.nombre.localeCompare(b.nombre, "es");
  const cerca = (a, b) => (a.distancia ?? 0) - (b.distancia ?? 0) || nombre(a, b);
  const reglas = {
    distancia: cerca, nombre,
    barato: (a, b) => a.precio - b.precio || cerca(a, b),
    caro: (a, b) => b.precio - a.precio || cerca(a, b),
  };
  return [...lista].sort(reglas[orden] ?? cerca);
}
