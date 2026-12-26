// Provincias y municipios de España (límites del IGN), sin depender de ningún servicio externo.

// Código INE → [nombre, comunidad tal y como la espera opening_hours para los festivos]
const AND = "Andalucía", CYL = "Castilla y León", CLM = "Castilla-La Mancha", CAT = "Cataluña",
  VAL = "Comunitat Valenciana", GAL = "Galicia", PV = "País Vasco", ARA = "Aragón", EXT = "Extremadura", CAN = "Islas Canarias";
export const PROVINCIAS = {
  "01": ["Álava", PV], "02": ["Albacete", CLM], "03": ["Alicante", VAL], "04": ["Almería", AND], "05": ["Ávila", CYL],
  "06": ["Badajoz", EXT], "07": ["Islas Baleares", "Illes Balears"], "08": ["Barcelona", CAT], "09": ["Burgos", CYL],
  "10": ["Cáceres", EXT], "11": ["Cádiz", AND], "12": ["Castellón", VAL], "13": ["Ciudad Real", CLM], "14": ["Córdoba", AND],
  "15": ["A Coruña", GAL], "16": ["Cuenca", CLM], "17": ["Girona", CAT], "18": ["Granada", AND], "19": ["Guadalajara", CLM],
  "20": ["Gipuzkoa", PV], "21": ["Huelva", AND], "22": ["Huesca", ARA], "23": ["Jaén", AND], "24": ["León", CYL],
  "25": ["Lleida", CAT], "26": ["La Rioja", "La Rioja"], "27": ["Lugo", GAL], "28": ["Madrid", "Comunidad de Madrid"],
  "29": ["Málaga", AND], "30": ["Murcia", "Región de Murcia"], "31": ["Navarra", "Comunidad Foral de Navarra"],
  "32": ["Ourense", GAL], "33": ["Asturias", "Asturias"], "34": ["Palencia", CYL], "35": ["Las Palmas", CAN],
  "36": ["Pontevedra", GAL], "37": ["Salamanca", CYL], "38": ["Santa Cruz de Tenerife", CAN], "39": ["Cantabria", "Cantabria"],
  "40": ["Segovia", CYL], "41": ["Sevilla", AND], "42": ["Soria", CYL], "43": ["Tarragona", CAT], "44": ["Teruel", ARA],
  "45": ["Toledo", CLM], "46": ["Valencia", VAL], "47": ["Valladolid", CYL], "48": ["Bizkaia", PV], "49": ["Zamora", CYL],
  "50": ["Zaragoza", ARA], "51": ["Ceuta", "Ceuta"], "52": ["Melilla", "Melilla"],
};

// Otros nombres con los que se busca cada provincia.
const ALIAS = {
  "01": "araba", "03": "alacant", "07": "illes balears mallorca menorca ibiza eivissa formentera", "12": "castello",
  "15": "la coruna", "17": "gerona", "20": "guipuzcoa", "25": "lerida", "26": "logrono", "32": "orense",
  "35": "gran canaria lanzarote fuerteventura", "38": "tenerife la palma gomera hierro", "48": "vizcaya",
};

export const comunidadDe = (prov) => PROVINCIAS[prov]?.[1] ?? null;
export const nombreProvincia = (prov) => PROVINCIAS[prov]?.[0] ?? "";
export const zonaHorariaDe = (prov) =>
  prov === "35" || prov === "38" ? "Atlantic/Canary"
    : prov ? "Europe/Madrid"
      : Intl.DateTimeFormat().resolvedOptions().timeZone;

export const normalizar = (s) =>
  String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const KM_GRADO = 111.32;
const rad = Math.PI / 180;

/** Distancia en metros entre dos puntos {lat, lon}. */
export function distancia(a, b) {
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function enAnillo(x, y, anillo) {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

const enCaja = ([o, s, e, n], x, y, margen = 0) => x >= o - margen && x <= e + margen && y >= s - margen && y <= n + margen;

/** ¿Está el punto dentro de la zona? (los anillos interiores son huecos) */
export function contiene(zona, { lat, lon }) {
  return enCaja(zona.caja, lon, lat) &&
    zona.poligonos.some((p) => enAnillo(lon, lat, p[0]) && !p.slice(1).some((hueco) => enAnillo(lon, lat, hueco)));
}

function kmAlBorde(zona, { lat, lon }) {
  const kx = KM_GRADO * Math.cos(lat * rad), ky = KM_GRADO;
  let min = Infinity;
  for (const poligono of zona.poligonos) for (const anillo of poligono) for (let i = 1; i < anillo.length; i++) {
    const ax = (anillo[i - 1][0] - lon) * kx, ay = (anillo[i - 1][1] - lat) * ky;
    const dx = (anillo[i][0] - lon) * kx - ax, dy = (anillo[i][1] - lat) * ky - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return min;
}

export class Atlas {
  constructor({ transform, municipios, provincias, arcs }) {
    const { scale: [sx, sy], translate: [tx, ty] } = transform;
    this.arcos = arcs.map((arco) => {
      let x = 0, y = 0;
      return arco.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]);
    });
    this.provincias = provincias.map((g) => this.#zona(g, "provincia"));
    this.municipios = municipios.map((g) => this.#zona(g, "municipio"));
    this.porId = new Map([...this.provincias, ...this.municipios].map((z) => [z.id, z]));
  }

  #zona(g, tipo) {
    const anillo = (indices) => {
      const puntos = [];
      for (const i of indices) {
        const arco = i < 0 ? [...this.arcos[~i]].reverse() : this.arcos[i];
        for (let k = puntos.length ? 1 : 0; k < arco.length; k++) puntos.push(arco[k]);
      }
      return puntos;
    };
    const poligonos = (g.type === "Polygon" ? [g.arcs] : g.arcs).map((p) => p.map(anillo));
    const caja = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [exterior] of poligonos) for (const [x, y] of exterior) {
      caja[0] = Math.min(caja[0], x); caja[1] = Math.min(caja[1], y);
      caja[2] = Math.max(caja[2], x); caja[3] = Math.max(caja[3], y);
    }
    const prov = g.id.slice(0, 2);
    const nombre = tipo === "provincia" ? nombreProvincia(prov) : g.n;
    const claves = [...g.n.split("/"), nombre].map(normalizar);
    if (tipo === "provincia" && ALIAS[prov]) claves.push(ALIAS[prov]);
    // "Ejido, El" también debe aparecer al escribir "El Ejido".
    for (const c of [...claves]) { const m = c.match(/^(.+), (.+)$/); if (m) claves.push(`${m[2]} ${m[1]}`); }
    return { id: g.id, tipo, prov, nombre, claves: [...new Set(claves)], poligonos, caja };
  }

  /** Busca provincias y municipios por nombre, ignorando tildes. Sin texto devuelve las provincias. */
  buscar(texto, max = 8) {
    const q = normalizar(texto);
    if (!q) return [...this.provincias].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    const puntuar = (z) => {
      let mejor = Infinity;
      for (const c of z.claves) {
        const p = c === q ? 0 : c.startsWith(q) ? 1 : c.includes(" " + q) || c.includes("-" + q) ? 2 : c.includes(q) && q.length > 3 ? 3 : Infinity;
        mejor = Math.min(mejor, p);
      }
      return mejor;
    };
    const lista = [];
    for (const z of this.porId.values()) { const p = puntuar(z); if (p < Infinity) lista.push([p, z]); }
    return lista
      .sort(([p, a], [q2, b]) => p - q2 || (a.tipo === "provincia" ? 0 : 1) - (b.tipo === "provincia" ? 0 : 1) ||
        a.nombre.length - b.nombre.length || a.nombre.localeCompare(b.nombre, "es"))
      .slice(0, max).map(([, z]) => z);
  }

  /** Código de la provincia en la que cae el punto, o null fuera de España. */
  provinciaDe(punto) {
    const dentro = this.provincias.find((z) => contiene(z, punto));
    if (dentro) return dentro.prov;
    // La costa está simplificada: un chiringuito puede quedar "en el agua".
    const cerca = this.provincias.filter((z) => enCaja(z.caja, punto.lon, punto.lat, 0.02))
      .map((z) => [kmAlBorde(z, punto), z]).sort((a, b) => a[0] - b[0])[0];
    return cerca && cerca[0] < 1.5 ? cerca[1].prov : null;
  }

  municipioDe(punto) {
    return this.municipios.find((z) => contiene(z, punto)) ?? null;
  }

  /** Como `contiene`, pero acepta puntos de costa que no caen en ninguna otra zona del mismo tipo. */
  pertenece(zona, punto) {
    if (contiene(zona, punto)) return true;
    if (!enCaja(zona.caja, punto.lon, punto.lat, 0.012) || kmAlBorde(zona, punto) > 1) return false;
    const otras = zona.tipo === "provincia" ? this.provincias : this.municipios;
    return !otras.some((z) => z !== zona && contiene(z, punto));
  }
}
