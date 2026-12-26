import { Atlas, distancia, nombreProvincia, zonaHorariaDe } from "./zonas.js";
import { ahoraEn, estadoEn, festivo, fraseCambio, semana } from "./horarios.js";
import { LOCALES, PRECIOS, nombreCocina } from "./cocinas.js";
import {
  EXTRAS, ErrorBusqueda, FILTROS_VACIOS, buscarLocales, contarCocinas, filtrar, geocodificar, ordenar, sugerirLugares,
} from "./buscador.js";
import {
  MAXIMO, NOMBRE_NIVEL, alRechazar, cargarGoogle, claveEsPropia, claveGoogle, claveValida, fichaGoogle, guardarClave, listaGoogle, peticionGoogle,
} from "./google.js";

const $ = (id) => document.getElementById(id);
const L = window.L;
const RADIOS = [250, 500, 750, 1000, 2000, 5000, 10000, 25000, 50000];
const POR_PAGINA = 40;
const INICIO = "Usa tu ubicación, escribe un sitio o elige una provincia. Verás los locales aquí y en el mapa.";

/** Crea un elemento; el texto siempre entra como texto, nunca como HTML. */
function h(etiqueta, props = {}, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k in el && typeof v === "boolean") el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...hijos.flat().filter((x) => x != null && x !== false && x !== ""));
  return el;
}

const metros = (m) => m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toLocaleString("es-ES", { maximumFractionDigits: m < 9500 ? 1 : 0 })} km`;
const numero = (n) => n.toLocaleString("es-ES");
const plural = (n, uno, varios) => `${numero(n)} ${n === 1 ? uno : varios}`;

// ───────── Estado ─────────
const estado = {
  fuente: claveGoogle() ? "google" : "mapa", // de dónde salen los locales
  modo: "cerca",
  centro: null,       // { lat, lon, nombre }
  zona: null,         // zona del atlas
  caja: null,         // [o, s, e, n] cuando se busca en lo que se ve del mapa
  yo: null,           // última ubicación del dispositivo
  filtros: FILTROS_VACIOS(),
  hora: "",           // "" = ahora; si no, "2026-12-26T21:30"
  orden: "distancia",
  todos: [],          // resultados de la última búsqueda
  buscado: false,
  visibles: POR_PAGINA,
  todasCocinas: false,
};
const radio = () => RADIOS[+$("radio").value];

// ───────── Mapa ─────────
const mapa = L.map("mapa", { zoomControl: false }).setView([40.2, -3.6], 6);
L.control.zoom({ position: "bottomright", zoomInTitle: "Acercar", zoomOutTitle: "Alejar" }).addTo(mapa);
mapa.attributionControl.setPrefix(false);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
}).addTo(mapa);
const contorno = L.layerGroup().addTo(mapa);
const grupo = L.markerClusterGroup({
  showCoverageOnHover: false, maxClusterRadius: 46, disableClusteringAtZoom: 18, spiderfyOnMaxZoom: false, chunkedLoading: true,
  iconCreateFunction: (c) => {
    const n = c.getChildCount(), t = n < 10 ? 32 : n < 100 ? 38 : n < 1000 ? 46 : 54;
    return L.divIcon({ html: numero(n), className: "grupo", iconSize: [t, t] });
  },
}).addTo(mapa);
const marcadores = new Map();
let moviendoPorCodigo = false;

function encuadrar(limites) {
  moviendoPorCodigo = true;
  mapa.invalidateSize();
  mapa.fitBounds(limites, { padding: [24, 24], animate: false });
  moviendoPorCodigo = false;
  $("buscar-aqui").hidden = true;
}

function dibujarAmbito() {
  contorno.clearLayers();
  const estilo = { color: matchMedia("(prefers-color-scheme: dark)").matches ? "#4fc79f" : "#0f5c46", weight: 2.5, fillOpacity: .05, interactive: false };
  if (estado.modo === "cerca" && estado.centro) {
    const p = [estado.centro.lat, estado.centro.lon];
    L.circle(p, { ...estilo, radius: radio() }).addTo(contorno);
    const m = L.marker(p, {
      draggable: true, zIndexOffset: 5000, title: "Centro de la búsqueda. Arrástralo para moverlo.",
      icon: L.divIcon({ className: "origen", iconSize: [20, 20] }),
    }).addTo(contorno);
    m.on("dragend", () => { const { lat, lng } = m.getLatLng(); fijarCentro({ lat, lon: lng }); });
    encuadrar(L.latLng(p).toBounds(radio() * 2));
  } else if (estado.modo === "zona" && estado.zona) {
    L.polygon(estado.zona.poligonos.map((p) => p.map((a) => a.map(([x, y]) => [y, x]))), estilo).addTo(contorno);
    const [o, s, e, n] = estado.zona.caja;
    encuadrar([[s, o], [n, e]]);
  } else if (estado.modo === "mapa" && estado.caja) {
    const [o, s, e, n] = estado.caja;
    L.rectangle([[s, o], [n, e]], { ...estilo, fill: false, dashArray: "6 6" }).addTo(contorno);
  }
}

mapa.on("moveend", () => {
  if (moviendoPorCodigo || eligiendo) return;
  const v = mapa.getBounds(), grande = v.getNorth() - v.getSouth() > 1 || v.getEast() - v.getWest() > 1.6;
  const b = $("buscar-aqui");
  b.hidden = false;
  b.disabled = grande;
  b.textContent = grande ? "Acércate más para buscar aquí" : "Buscar en esta zona";
});
$("buscar-aqui").onclick = () => {
  const v = mapa.getBounds();
  estado.modo = "mapa";
  estado.caja = [v.getWest(), v.getSouth(), v.getEast(), v.getNorth()];
  $("buscar-aqui").hidden = true;
  buscar();
};

let eligiendo = false;
function elegirEnMapa(activar) {
  eligiendo = activar;
  $("elegir").setAttribute("aria-pressed", activar);
  $("elegir").textContent = activar ? "Cancelar" : "Elegir un punto en el mapa";
  $("pista").hidden = !activar;
  if (activar) $("buscar-aqui").hidden = true;
  document.body.classList.toggle("eligiendo", activar);
}
$("elegir").onclick = () => { elegirEnMapa(!eligiendo); if (eligiendo) verVista("mapa"); };
mapa.on("click", (e) => { if (eligiendo) { elegirEnMapa(false); fijarCentro({ lat: e.latlng.lat, lon: e.latlng.lng }); } });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && eligiendo) elegirEnMapa(false); });

function verVista(v) {
  document.body.dataset.vista = v;
  $("vista").textContent = v === "mapa" ? "Ver lista" : "Ver mapa";
  if (v === "mapa") {
    mapa.invalidateSize();
    // Con el mapa oculto el encuadre no pudo calcularse.
    if (estado.buscado && matchMedia("(max-width: 760px)").matches && !eligiendo) dibujarAmbito();
  }
}
$("vista").onclick = () => { if (eligiendo) elegirEnMapa(false); verVista(document.body.dataset.vista === "mapa" ? "lista" : "mapa"); };

// ───────── Provincias y municipios ─────────
let atlasPromesa;
const cargarAtlas = () => (atlasPromesa ??= fetch("datos/zonas.json")
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((j) => new Atlas(j))
  .catch((e) => { atlasPromesa = null; throw e; }));

// ───────── Búsqueda ─────────
let abortar = null;
let ultima = null; // { clave, locales } de lo ya descargado

async function buscar() {
  const ambito = { cerca: estado.centro, zona: estado.zona, mapa: estado.caja }[estado.modo];
  if (!ambito) return;
  clearTimeout(relojGoogle);
  abortar?.abort();
  const { signal } = (abortar = new AbortController());
  sincronizarFormulario();
  guardarEnUrl();
  dibujarAmbito();
  if (estado.fuente === "google") return buscarEnGoogle(signal);
  const locales = [...estado.filtros.locales];
  ultima = { locales };
  estado.todos = []; estado.buscado = false; estado.visibles = POR_PAGINA;
  pintar();
  mensaje(estado.modo === "zona" && estado.zona.tipo === "provincia"
    ? `Buscando en toda la provincia de ${estado.zona.nombre}. Puede tardar medio minuto.` : "Buscando locales…", [], true);
  try {
    const peticion = estado.modo === "cerca" ? { tipo: "radio", ...estado.centro, radio: radio() }
      : { tipo: "caja", caja: estado.modo === "zona" ? ampliar(estado.zona.caja) : estado.caja };
    let [lista, atlas] = await Promise.all([buscarLocales(peticion, locales, {
      señal: signal,
      alEsperar: () => mensaje("El servidor de mapas está ocupado. Reintentando…", [], true),
    }), cargarAtlas()]);
    if (signal.aborted) return;
    if (estado.modo === "zona") lista = lista.filter((r) => atlas.pertenece(estado.zona, r));
    for (const r of lista) r.prov = estado.modo === "zona" ? estado.zona.prov : atlas.provinciaDe(r);
    estado.todos = lista;
    estado.buscado = true;
    mensaje();
    recalcular();
  } catch (e) {
    if (signal.aborted) return;
    ultima = null;
    console.error(e);
    pintar();
    mensaje(e instanceof ErrorBusqueda ? e.message : "No se han podido cargar los datos. Comprueba tu conexión y vuelve a intentarlo.",
      [["Reintentar", buscar]]);
  }
}
// ───────── Precios y horarios de Google ─────────
let pinesGoogle = new Map();

function mostrarFuente() {
  const google = estado.fuente === "google", falta = google && !claveGoogle();
  document.body.dataset.fuente = estado.fuente;
  document.querySelector(`[name=fuente][value=${estado.fuente}]`).checked = true;
  $("conectar").hidden = !falta;
  $("google").hidden = !google || falta;
  $("olvidar").hidden = !claveEsPropia();
}

async function buscarEnGoogle(signal) {
  estado.todos = []; estado.buscado = false; ultima = null;
  pinesGoogle.clear();
  $("google").replaceChildren();
  pintar();
  if (!claveGoogle()) { $("titulo").textContent = "Falta conectar Google"; return mensaje(); }
  $("titulo").textContent = `Buscando ${donde()}`;
  mensaje("Buscando precios y horarios en Google…", [], true);
  const fallo = (texto) => {
    if (signal.aborted) return;
    $("google").replaceChildren();
    $("titulo").textContent = "No se ha podido buscar en Google";
    mensaje(texto, [["Reintentar", buscar], ...(claveEsPropia() ? [["Cambiar la clave", () => $("olvidar").click()]] : []), ["Ver todos los locales", () => cambiarFuente("mapa")]]);
  };
  try { await cargarGoogle(); } catch (e) {
    return e.message === "clave" ? claveRechazada() : fallo("No se ha podido cargar Google. Comprueba tu conexión o si un bloqueador lo impide.");
  }
  if (signal.aborted) return;
  const lista = listaGoogle(peticionGoogle(estado, radio()), {
    alCargar: (sitios) => {
      if (signal.aborted) return;
      const n = sitios.length, f = estado.filtros;
      $("titulo").textContent = `${plural(n, "local", "locales")}${f.estado ? (n === 1 ? " abierto ahora" : " abiertos ahora") : ""} ${donde()}`;
      if (n) mensaje(); else mensaje("Google no encuentra locales con estos filtros.", [["Quitar filtros", limpiar]]);
      if (n >= MAXIMO) { $("aviso").hidden = false; $("aviso").textContent = `Google enseña como máximo ${MAXIMO} por búsqueda. Para ver otros, acerca el mapa y pulsa «Buscar en esta zona».`; }
      grupo.clearLayers(); pinesGoogle = new Map();
      sitios.forEach((s, i) => {
        if (!s.location) return;
        const m = L.marker([s.location.lat(), s.location.lng()], {
          title: `Resultado ${i + 1} de la lista`, icon: L.divIcon({ className: "pin google", html: String(i + 1), iconSize: [28, 28] }),
        }).on("click", () => { if (matchMedia("(max-width: 760px)").matches) verVista("lista"); verFicha(s); });
        pinesGoogle.set(s.id, m); grupo.addLayer(m);
      });
    },
    alFallar: () => fallo("Google no ha respondido bien. Puede que la clave no tenga activado «Places UI Kit» o que se haya alcanzado su límite diario."),
    alElegir: verFicha,
  });
  $("google").replaceChildren(lista);
}

function verFicha(sitio) {
  const caja = $("google"), lista = caja.querySelector("gmp-place-search");
  caja.querySelectorAll(":scope > :not(gmp-place-search)").forEach((x) => x.remove());
  lista.hidden = true;
  const volver = h("button", { type: "button", class: "enlace", onclick: () => {
    caja.querySelectorAll(":scope > :not(gmp-place-search)").forEach((x) => x.remove());
    lista.hidden = false;
    document.querySelectorAll(".pin.activa").forEach((x) => x.classList.remove("activa"));
  } }, "← Volver a la lista");
  caja.append(volver, fichaGoogle(sitio, (e) => e.target.replaceWith(h("p", {}, "No se ha podido abrir la ficha. Vuelve a la lista e inténtalo otra vez."))));
  volver.focus({ preventScroll: true });
  $("resultados").scrollTop = 0;
  document.querySelectorAll(".pin.activa").forEach((x) => x.classList.remove("activa"));
  const m = pinesGoogle.get(sitio.id);
  if (m) grupo.zoomToShowLayer(m, () => m.getElement()?.classList.add("activa"));
}

function claveRechazada() {
  abortar?.abort();
  $("google").replaceChildren();
  if (!claveEsPropia()) { // la clave de la web, no la del visitante: no hay nada que pueda arreglar
    $("titulo").textContent = "Google no está disponible ahora";
    return mensaje("Puedes seguir buscando con los datos de OpenStreetMap.", [["Ver todos los locales", () => cambiarFuente("mapa")]]);
  }
  guardarClave("");
  mensaje();
  $("titulo").textContent = "Google ha rechazado la clave";
  document.body.dataset.fuente = "google";
  $("google").hidden = true; $("conectar").hidden = false;
  $("clave-error").hidden = false;
  $("clave-error").textContent = "Comprueba que está bien copiada, que permite esta web y que tiene activados «Maps JavaScript API» y «Places UI Kit».";
}
alRechazar(claveRechazada);

function cambiarFuente(fuente) {
  estado.fuente = fuente;
  const f = estado.filtros;
  if (fuente === "google") {
    // Google solo sabe filtrar por «abierto ahora»: se quita lo que no puede cumplir.
    if (f.estado === "cerrado") f.estado = "";
    if (estado.orden !== "nombre") estado.orden = "distancia";
    f.extras = []; f.soloPublicados = f.sinHorario = false; f.nombre = "";
    estado.hora = ""; $("cuando").value = "ahora"; $("hora").hidden = true;
    f.cocinas = f.cocinas.filter((c) => COCINAS_GOOGLE.includes(c));
  }
  mostrarFuente();
  if (estado.centro || estado.zona || estado.caja) buscar();
  else { guardarEnUrl(); pintar(); if (fuente === "google" && !claveGoogle()) mensaje(); else mensaje(INICIO); }
}
for (const r of document.querySelectorAll("[name=fuente]")) r.onchange = () => cambiarFuente(r.value);
$("conectar").onsubmit = (e) => {
  e.preventDefault();
  const clave = $("clave").value.trim();
  $("clave-error").hidden = claveValida(clave);
  if (!claveValida(clave)) { $("clave-error").textContent = "Eso no parece una clave de Google Maps. Cópiala entera, sin espacios."; return; }
  guardarClave(clave); $("clave").value = "";
  if (window.google?.maps) return location.reload(); // Google solo admite una clave por carga de página
  cambiarFuente("google");
};
$("olvidar").onclick = () => { guardarClave(""); location.reload(); };

const ampliar = ([o, s, e, n], g = 0.01) => [o - g, s - g, e + g, n + g];

function fijarCentro(centro) {
  estado.modo = "cerca";
  estado.centro = centro;
  buscar();
}

/** Recalcula abierto/cerrado y distancias, y vuelve a pintar. */
let calculadoEn = 0;
function recalcular() {
  const ahora = new Map();
  const origen = estado.modo === "cerca" ? estado.centro : estado.yo;
  for (const r of estado.todos) {
    const tz = zonaHorariaDe(r.prov);
    if (!ahora.has(tz)) ahora.set(tz, estado.hora ? new Date(estado.hora) : ahoraEn(tz));
    r.momento = ahora.get(tz);
    r.estado = estadoEn(r.horario, r.prov, r.momento);
    r.distancia = origen ? distancia(origen, r) : null;
  }
  calculadoEn = Date.now();
  pintar();
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && estado.buscado && !estado.hora && Date.now() - calculadoEn > 3e5) recalcular();
});

// ───────── Pintado ─────────
function mensaje(texto = "", botones = [], cargando = false) {
  const m = $("mensaje");
  m.className = `mensaje${cargando ? " cargando" : ""}`;
  m.replaceChildren(...(texto ? [h("p", {}, texto), ...botones.map(([t, f]) => h("button", { type: "button", class: "secundario", onclick: f }, t))] : []));
}

const donde = () => estado.modo === "cerca" && estado.fuente === "google"
  ? `cerca ${estado.centro.nombre ? `de ${estado.centro.nombre}` : "del punto elegido"} (${metros(radio())} aprox.)` // Google busca en un cuadrado
  : estado.modo === "cerca" ? `a menos de ${metros(radio())} ${estado.centro.nombre ? `de ${estado.centro.nombre}` : "del punto elegido"}`
  : estado.modo === "zona" ? `en ${estado.zona.tipo === "provincia" ? "la provincia de " : ""}${estado.zona.nombre}` : "en la zona del mapa";

function tarjeta(r) {
  const p = PRECIOS[r.precio], cambio = fraseCambio(r.estado, r.momento);
  const texto = { abierto: "Abierto", cerrado: "Cerrado", desconocido: r.estado.nota ? "Horario a confirmar" : "Sin horario publicado" }[r.estado.tipo];
  const q = encodeURIComponent(`${r.nombre} ${r.direccion.replace(" · ", " ") || nombreProvincia(r.prov)}`);
  const andando = r.distancia != null && r.distancia < 2500 ? ` (${Math.max(1, Math.round(r.distancia * 1.3 / 80))} min a pie)` : "";
  const extras = Object.keys(EXTRAS).filter((x) => r.extras[x] && !(x === "vegetariano" && r.extras.vegano));
  const dias = h("details", { class: "semana", ontoggle: (e) => {
    if (!e.target.open || e.target.querySelector("table")) return;
    const s = semana(r.horario, r.prov, r.momento);
    e.target.append(h("table", {}, h("tbody", {}, s.map((d) => h("tr", {}, h("th", { scope: "row" }, d.dia), h("td", {}, d.tramos.join(", ") || "Cerrado"))))));
  } }, h("summary", {}, "Horario de la semana"));
  const enlace = (t, href) => h("a", { href, target: href.startsWith("http") ? "_blank" : null, rel: "noopener noreferrer" }, t);
  return h("article", { class: "tarjeta", "data-id": r.id },
    h("div", { class: "carta" },
      h("h3", {}, h("button", { type: "button", onclick: () => abrirEnMapa(r) }, r.nombre)),
      h("span", {
        class: `precio${r.precioEstimado ? " estimado" : ""}`, title: `${p.texto} por persona${r.precioEstimado ? " (estimación)" : ""}`,
        role: "img", "aria-label": `Precio ${r.precioEstimado ? "estimado" : "publicado"}: ${p.texto} por persona`,
      }, `${r.precioEstimado ? "≈ " : ""}${p.signo}`)),
    h("p", { class: "que" }, [LOCALES[r.local].nombre, r.cocinas.map(nombreCocina).join(", ")].filter(Boolean).join(" · ")),
    h("p", { class: `estado ${r.estado.tipo}` }, texto, (cambio || r.estado.nota) && h("span", {}, ` · ${[cambio, r.estado.nota].filter(Boolean).join(" · ")}`)),
    (r.distancia != null || r.direccion) && h("p", { class: "donde" }, [r.distancia != null && metros(r.distancia) + andando, r.direccion].filter(Boolean).join(" · ")),
    extras.length > 0 && h("p", { class: "donde" }, extras.map((x) => EXTRAS[x]).join(" · ")),
    h("div", { class: "acciones" },
      enlace("Cómo llegar", `https://www.google.com/maps/dir/?api=1&destination=${r.lat.toFixed(6)},${r.lon.toFixed(6)}`),
      r.telefono && enlace("Llamar", `tel:${r.telefono.replace(/[^\d+]/g, "")}`),
      r.web && enlace("Web", r.web),
      enlace("Precios y opiniones (Google)", `https://www.google.com/maps/search/?api=1&query=${q}`)),
    r.horario && semana(r.horario, r.prov, r.momento) && dias);
}

let filtrados = [];
function pintar() {
  const f = estado.filtros, hay = estado.buscado;
  filtrados = hay ? ordenar(filtrar(estado.todos, f), estado.orden) : [];
  $("controles").hidden = !hay || !estado.todos.length;
  const cuando = estado.hora ? " a esa hora" : " ahora";
  const uno = f.estado ? `local ${f.estado}${cuando}` : "local", varios = f.estado ? `locales ${f.estado}s${cuando}` : "locales";
  $("titulo").textContent = hay ? `${plural(filtrados.length, uno, varios)} ${donde()}`
    : ultima ? `Buscando ${donde()}` : estado.centro || estado.zona || estado.caja ? "No se ha podido buscar" : "Busca dónde comer";

  // Avisos: festivos y locales ocultos por no publicar horario
  const avisos = [];
  if (hay && estado.todos.length) {
    const fiesta = festivo(estado.todos[0].prov, estado.todos[0].momento);
    if (fiesta) avisos.push(`${estado.hora ? "Ese día" : "Hoy"} es festivo (${fiesta}). Muchos locales cambian de horario: llama antes de ir.`);
    if (f.estado && !f.sinHorario) {
      const ocultos = filtrar(estado.todos, { ...f, sinHorario: true }).length - filtrados.length;
      if (ocultos) avisos.push(`${plural(ocultos, "local más no publica su horario y puede estar", "locales más no publican su horario y pueden estar")} ${f.estado}${ocultos > 1 ? "s" : ""}.`);
    }
  }
  $("aviso").hidden = !avisos.length;
  $("aviso").textContent = avisos.join(" ");

  pintarTarjetas();
  pintarFiltros();

  if (hay && !filtrados.length) {
    const i = +$("radio").value, botones = [];
    if (estado.todos.length) botones.push(["Quitar filtros", limpiar]);
    if (estado.modo === "cerca" && i < RADIOS.length - 1) botones.push([`Ampliar a ${metros(RADIOS[i + 1])}`, () => { $("radio").value = i + 1; mostrarRadio(); buscar(); }]);
    mensaje(estado.todos.length ? `Hay ${plural(estado.todos.length, "local", "locales")} en la zona, pero ninguno cumple todos los filtros.` : "No hay locales de este tipo en el mapa de esta zona.", botones);
  } else if (hay) mensaje();

  grupo.clearLayers(); marcadores.clear();
  for (const r of filtrados) {
    const m = L.marker([r.lat, r.lon], {
      title: r.nombre, alt: `${r.nombre}, ${r.estado.tipo}`,
      icon: L.divIcon({ className: `pin ${r.estado.tipo}`, iconSize: [20, 20] }),
    });
    m.bindPopup(() => tarjeta(r), { minWidth: 250, maxWidth: 310 });
    m.on("popupopen", () => { document.querySelectorAll(".pin.activa").forEach((x) => x.classList.remove("activa")); m.getElement()?.classList.add("activa"); resaltar(r, true); });
    m.on("popupclose", () => m.getElement()?.classList.remove("activa"));
    marcadores.set(r.id, m);
  }
  grupo.addLayers([...marcadores.values()]);
}

function pintarTarjetas() {
  $("tarjetas").replaceChildren(...filtrados.slice(0, estado.visibles).map((r) => h("li", {}, tarjeta(r))));
  const quedan = filtrados.length - estado.visibles;
  $("mas").hidden = quedan <= 0;
  $("mas").textContent = `Mostrar ${Math.min(POR_PAGINA, quedan)} más de ${numero(quedan)}`;
}
$("mas").onclick = () => {
  const n = estado.visibles;
  const nuevas = filtrados.slice(n, n + POR_PAGINA).map((r) => h("li", {}, tarjeta(r)));
  estado.visibles += POR_PAGINA;
  $("tarjetas").append(...nuevas);
  nuevas[0]?.querySelector("button").focus({ preventScroll: true });
  const quedan = filtrados.length - estado.visibles;
  $("mas").hidden = quedan <= 0;
  $("mas").textContent = `Mostrar ${Math.min(POR_PAGINA, quedan)} más de ${numero(quedan)}`;
};

function resaltar(r, desplazar) {
  if (desplazar && document.body.dataset.vista === "mapa" && matchMedia("(max-width: 760px)").matches) return;
  const i = filtrados.indexOf(r);
  if (i >= estado.visibles) { estado.visibles = i + 1; pintarTarjetas(); }
  document.querySelectorAll(".tarjetas .activa").forEach((x) => x.classList.remove("activa"));
  const t = document.querySelector(`.tarjetas [data-id="${r.id}"]`);
  t?.classList.add("activa");
  if (desplazar) t?.scrollIntoView({ block: "center" });
}

function abrirEnMapa(r) {
  if (matchMedia("(max-width: 760px)").matches) verVista("mapa");
  const m = marcadores.get(r.id);
  moviendoPorCodigo = true;
  grupo.zoomToShowLayer(m, () => { m.openPopup(); moviendoPorCodigo = false; });
}

// ───────── Filtros ─────────
function chip(valor, contenido, marcado, alCambiar) {
  return h("label", {}, h("input", { type: "checkbox", value: valor, checked: marcado, onchange: alCambiar }), h("span", {}, contenido));
}
const alternar = (lista, v) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

/** Repinta un grupo de chips sin perder el foco del teclado. */
function chips(id, hijos) {
  const caja = $(id), foco = caja.contains(document.activeElement) ? document.activeElement.value : null;
  caja.replaceChildren(...hijos);
  if (foco != null) [...caja.querySelectorAll("input")].find((x) => x.value === foco)?.focus({ preventScroll: true });
}

// Cada búsqueda en Google cuenta para el límite de la clave: se espera a que se terminen de marcar filtros.
let relojGoogle;
const programarGoogle = () => { clearTimeout(relojGoogle); relojGoogle = setTimeout(buscar, 700); };

function cambiar(clave, valor) {
  estado.filtros[clave] = valor;
  estado.visibles = POR_PAGINA;
  guardarEnUrl();
  if (estado.fuente === "google") { pintarFiltros(); programarGoogle(); } else pintar();
}

function pintarFiltros() {
  const f = estado.filtros;
  chips("f-precios", Object.entries(PRECIOS).map(([n, p]) =>
    chip(n, [p.signo, h("small", {}, estado.fuente === "google" ? NOMBRE_NIVEL[n] : p.texto)], f.precios.includes(+n), () => cambiar("precios", alternar(f.precios, +n)))));
  chips("f-extras", Object.entries(EXTRAS).map(([k, t]) => chip(k, [t], f.extras.includes(k), () => cambiar("extras", alternar(f.extras, k)))));
  chips("f-locales", Object.entries(LOCALES).map(([k, l]) => chip(k, [l.nombre], f.locales.includes(k), (e) => {
    const nuevos = alternar(f.locales, k);
    if (!nuevos.length) { e.target.checked = true; return; } // siempre queda al menos uno
    cambiar("locales", nuevos);
    // Solo hay que volver a descargar si se pide un tipo que aún no se había traído.
    if (ultima && nuevos.some((x) => !ultima.locales.includes(x))) buscar();
  })));

  if (estado.fuente === "google") {
    $("precio-ayuda").textContent = "Al filtrar por precio, Google solo enseña locales de los que conoce el precio.";
    chips("f-cocinas", COCINAS_GOOGLE.map((c) => chip(c, [nombreCocina(c)], f.cocinas.includes(c), () => cambiar("cocinas", alternar(f.cocinas, c)))));
    $("mas-cocinas").hidden = true;
  } else if (estado.buscado) {
    const publicados = estado.todos.filter((r) => !r.precioEstimado).length;
    $("publicados-texto").textContent = `Solo precios publicados (${numero(publicados)})`;
    $("solo-publicados").disabled = !publicados && !f.soloPublicados;
    $("precio-ayuda").textContent = publicados || !estado.todos.length
      ? "El signo ≈ marca una estimación según el tipo de local y de cocina."
      : "Ningún local de esta búsqueda publica su precio: todos son estimaciones (≈) según el tipo de local y de cocina. Consulta el real en el enlace a Google de cada ficha.";
    const cuentas = contarCocinas(estado.todos, f);
    const visibles = estado.todasCocinas ? cuentas : cuentas.filter(([c], i) => i < 12 || f.cocinas.includes(c));
    chips("f-cocinas", visibles.map(([c, n]) => chip(c, [nombreCocina(c), h("i", {}, numero(n))], f.cocinas.includes(c), () => cambiar("cocinas", alternar(f.cocinas, c)))));
    $("mas-cocinas").hidden = cuentas.length <= 12;
    $("mas-cocinas").textContent = estado.todasCocinas ? "Ver menos" : `Ver los ${cuentas.length} tipos`;
  }

  document.querySelector(`[name=estado][value="${f.estado}"]`).checked = true;
  $("sin-horario-caja").hidden = !f.estado;
  $("sin-horario").checked = f.sinHorario;
  $("solo-publicados").checked = f.soloPublicados;
  if ($("nombre").value !== f.nombre) $("nombre").value = f.nombre;
  const base = FILTROS_VACIOS().locales;
  const activos = f.cocinas.length + f.precios.length + f.extras.length + !!f.estado + f.soloPublicados + !!f.nombre +
    (f.locales.length !== base.length || !base.every((x) => f.locales.includes(x)));
  $("filtros-n").hidden = $("limpiar").hidden = !activos;
  $("filtros-n").textContent = activos;
}
$("mas-cocinas").onclick = () => { estado.todasCocinas = !estado.todasCocinas; pintarFiltros(); };
for (const r of document.querySelectorAll("[name=estado]")) r.onchange = () => cambiar("estado", r.value);
$("sin-horario").onchange = (e) => cambiar("sinHorario", e.target.checked);
$("solo-publicados").onchange = (e) => cambiar("soloPublicados", e.target.checked);
$("nombre").oninput = (e) => cambiar("nombre", e.target.value);
$("orden").onchange = (e) => {
  estado.orden = e.target.value;
  if (estado.orden === "distancia" && estado.modo !== "cerca" && !estado.yo) return localizar().then(recalcular, () => { $("orden").value = estado.orden = "nombre"; pintar(); });
  estado.visibles = POR_PAGINA; guardarEnUrl(); pintar();
};
const COCINAS_GOOGLE = ["espanola", "tapas", "mediterranea", "italiana", "pizza", "hamburguesa", "carne", "pescado", "japonesa", "china", "asiatica", "india", "mexicana", "peruana", "kebab", "vegetariana", "vegana", "cafe"];
function limpiar() {
  estado.filtros = FILTROS_VACIOS();
  guardarEnUrl();
  if (estado.fuente === "google") { pintarFiltros(); buscar(); }
  else if (ultima && estado.filtros.locales.some((x) => !ultima.locales.includes(x))) buscar(); else pintar();
}
$("limpiar").onclick = limpiar;

$("cuando").onchange = (e) => {
  const otra = e.target.value === "otra";
  $("hora").hidden = !otra;
  if (otra) {
    const d = ahoraEn("Europe/Madrid"), dd = (n) => String(n).padStart(2, "0");
    $("hora").value ||= `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}T21:00`;
    $("hora").focus();
  }
  estado.hora = otra ? $("hora").value : "";
  guardarEnUrl(); recalcular();
};
$("hora").onchange = (e) => { if (!e.target.value) return; estado.hora = e.target.value; guardarEnUrl(); recalcular(); };

// ───────── Formulario de búsqueda ─────────
const mostrarRadio = () => { $("radio-valor").textContent = metros(radio()); $("radio").setAttribute("aria-valuetext", metros(radio())); };
$("radio").oninput = mostrarRadio;
$("radio").onchange = () => { if (estado.modo === "cerca") buscar(); };
$("busqueda").onsubmit = (e) => e.preventDefault();

function mostrarModo(modo) {
  $("modo-cerca").hidden = modo !== "cerca";
  $("modo-zona").hidden = modo !== "zona";
}
for (const r of document.querySelectorAll("[name=modo]")) r.onchange = () => {
  elegirEnMapa(false);
  mostrarModo(r.value);
  // Al volver a un modo ya usado se repite su última búsqueda.
  if (r.value === "cerca" ? estado.centro : estado.zona) { estado.modo = r.value; buscar(); }
};

function sincronizarFormulario() {
  const { modo } = estado;
  for (const r of document.querySelectorAll("[name=modo]")) r.checked = r.value === modo;
  if (modo !== "mapa") mostrarModo(modo);
  $("lugar").value = modo === "cerca" && estado.centro.escrito ? estado.centro.nombre : "";
  $("zona").value = modo === "zona" ? estado.zona.nombre : "";
  if (modo !== "cerca" && estado.orden === "distancia" && !estado.yo) estado.orden = "nombre";
  else if (modo === "cerca" && estado.orden === "nombre") estado.orden = "distancia";
  $("orden").value = estado.orden;
}

function localizar() {
  return new Promise((bien, mal) => {
    if (!navigator.geolocation) return mal(new Error("Este navegador no permite conocer tu ubicación. Escribe una calle o un barrio."));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => bien((estado.yo = { lat: coords.latitude, lon: coords.longitude })),
      (e) => mal(new Error(e.code === 1
        ? "No hay permiso para usar tu ubicación. Actívalo en los ajustes del navegador, o escribe una calle o un barrio."
        : "No se ha podido obtener tu ubicación. Prueba otra vez, o escribe una calle o un barrio.")),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });
}
$("ubicacion").onclick = async () => {
  const b = $("ubicacion"), t = b.querySelector("span");
  b.disabled = true; t.textContent = "Buscando tu ubicación…";
  try { fijarCentro({ ...(await localizar()), nombre: "tu ubicación" }); }
  catch (e) { if (!estado.buscado) mensaje(e.message); else { $("aviso").hidden = false; $("aviso").textContent = e.message; } }
  finally { b.disabled = false; t.textContent = "Usar mi ubicación"; }
};

/** Campo con sugerencias manejable con teclado. */
function combo(id, { sugerir, elegir, sinResultados, espera = 0, alAbrir = false }) {
  const campo = $(id), lista = $(`${id}-lista`);
  let opciones = [], activo = -1, reloj, turno = 0;
  const cerrar = () => { turno++; clearTimeout(reloj); lista.hidden = true; campo.setAttribute("aria-expanded", "false"); campo.removeAttribute("aria-activedescendant"); activo = -1; };
  const marcar = (i) => {
    activo = i;
    [...lista.children].forEach((li, k) => li.setAttribute("aria-selected", k === i));
    if (i >= 0) { campo.setAttribute("aria-activedescendant", lista.children[i].id); lista.children[i].scrollIntoView({ block: "nearest" }); }
  };
  const mostrar = (hijos) => { lista.replaceChildren(...hijos); lista.hidden = !hijos.length; campo.setAttribute("aria-expanded", String(!!hijos.length)); };
  const escoger = (o) => { cerrar(); opciones = []; campo.value = o.nombre; campo.blur(); elegir(o); };
  const actualizar = () => {
    clearTimeout(reloj);
    const mio = ++turno, texto = campo.value.trim();
    opciones = [];
    reloj = setTimeout(async () => {
      let r;
      try { r = await sugerir(texto); } catch { r = []; }
      if (mio !== turno) return;
      opciones = r; activo = -1;
      mostrar(r.map((o, i) => h("li", { role: "option", id: `${id}-${i}`, "aria-selected": "false", onmousedown: (e) => e.preventDefault(), onclick: () => escoger(o) }, o.nombre, h("small", {}, o.detalle))));
    }, espera);
  };
  campo.addEventListener("input", actualizar);
  campo.addEventListener("focus", () => { campo.select(); if (alAbrir) { campo.value = ""; actualizar(); } });
  campo.addEventListener("blur", cerrar);
  campo.addEventListener("keydown", async (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!opciones.length) return;
      e.preventDefault();
      marcar((activo + (e.key === "ArrowDown" ? 1 : activo < 0 ? 0 : -1) + opciones.length) % opciones.length);
    } else if (e.key === "Escape") cerrar();
    else if (e.key === "Enter") {
      e.preventDefault();
      const texto = campo.value.trim();
      if (opciones.length) return escoger(opciones[Math.max(0, activo)]);
      if (!texto) return;
      clearTimeout(reloj);
      const mio = ++turno;
      mostrar([h("li", { class: "nada" }, "Buscando…")]);
      const r = await sinResultados(texto).catch(() => null);
      if (mio !== turno) return;
      if (r) escoger(r); else mostrar([h("li", { class: "nada" }, `No se encuentra «${texto}». Revisa cómo está escrito.`)]);
    }
  });
}
let abortarSugerencias;
combo("lugar", {
  espera: 300,
  sugerir: (t) => {
    abortarSugerencias?.abort();
    if (t.length < 3) return [];
    const c = mapa.getCenter();
    return sugerirLugares(t, mapa.getZoom() > 8 ? { lat: c.lat, lon: c.lng } : null, (abortarSugerencias = new AbortController()).signal);
  },
  sinResultados: (t) => geocodificar(t),
  elegir: (o) => fijarCentro({ lat: o.lat, lon: o.lon, nombre: o.nombre, escrito: true }),
});
const opcionZona = (z) => ({ nombre: z.nombre, detalle: z.tipo === "provincia" ? "Toda la provincia" : `Municipio · ${nombreProvincia(z.prov)}`, zona: z });
const sugerirZona = async (t) => (await cargarAtlas()).buscar(t, 10).map(opcionZona);
combo("zona", {
  alAbrir: true, sugerir: sugerirZona,
  sinResultados: async (t) => (await sugerirZona(t))[0],
  elegir: (o) => { estado.modo = "zona"; estado.zona = o.zona; buscar(); },
});
$("zona").addEventListener("blur", () => { $("zona").value = estado.zona?.nombre ?? ""; });

// ───────── Enlace compartible ─────────
function guardarEnUrl() {
  const p = new URLSearchParams(), f = estado.filtros, base = FILTROS_VACIOS();
  if (estado.fuente === "mapa" && claveGoogle()) p.set("fuente", "mapa");
  if (estado.modo === "cerca" && estado.centro) {
    p.set("lat", estado.centro.lat.toFixed(5)); p.set("lon", estado.centro.lon.toFixed(5)); p.set("radio", radio());
    if (estado.centro.escrito) p.set("lugar", estado.centro.nombre);
  } else if (estado.modo === "zona" && estado.zona) p.set("zona", estado.zona.id);
  else if (estado.modo === "mapa" && estado.caja) p.set("caja", estado.caja.map((n) => n.toFixed(4)).join(","));
  if (f.locales.join() !== base.locales.join()) p.set("local", f.locales.join());
  for (const k of ["cocinas", "precios", "extras"]) if (f[k].length) p.set(k, f[k].join());
  if (f.nombre) p.set("nombre", f.nombre);
  if (f.estado) p.set("estado", f.estado);
  if (f.sinHorario) p.set("sinhorario", 1);
  if (f.soloPublicados) p.set("publicados", 1);
  if (estado.hora) p.set("hora", estado.hora);
  if (estado.orden === "barato" || estado.orden === "caro") p.set("orden", estado.orden);
  history.replaceState(null, "", p.size ? `#${p}` : location.pathname + location.search);
}

async function leerUrl() {
  const p = new URLSearchParams(location.hash.slice(1)), f = estado.filtros;
  const lista = (k) => (p.get(k) ?? "").split(",").filter(Boolean);
  const locales = lista("local").filter((x) => Object.hasOwn(LOCALES, x));
  if (locales.length) f.locales = locales;
  f.cocinas = lista("cocinas");
  f.precios = lista("precios").map(Number).filter((n) => PRECIOS[n]);
  f.extras = lista("extras").filter((x) => Object.hasOwn(EXTRAS, x));
  f.nombre = p.get("nombre") ?? "";
  if (["abierto", "cerrado"].includes(p.get("estado"))) f.estado = p.get("estado");
  f.sinHorario = p.has("sinhorario");
  f.soloPublicados = p.has("publicados");
  if (["barato", "caro"].includes(p.get("orden"))) estado.orden = p.get("orden");
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(p.get("hora") ?? "") && !isNaN(new Date(p.get("hora")))) {
    estado.hora = $("hora").value = p.get("hora"); $("cuando").value = "otra"; $("hora").hidden = false;
  }
  // Los filtros que Google no admite solo tienen sentido con los datos del mapa.
  if (p.get("fuente") === "mapa" || f.estado === "cerrado" || f.extras.length || f.nombre || f.soloPublicados || estado.hora) estado.fuente = "mapa";
  mostrarFuente();
  const i = RADIOS.indexOf(+p.get("radio"));
  if (i >= 0) $("radio").value = i;
  mostrarRadio();
  pintarFiltros();

  const lat = parseFloat(p.get("lat")), lon = parseFloat(p.get("lon")), caja = lista("caja").map(Number);
  if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    fijarCentro({ lat, lon, ...(p.get("lugar") ? { nombre: p.get("lugar"), escrito: true } : {}) });
  } else if (p.has("zona")) {
    const z = await cargarAtlas().then((a) => a.porId.get(p.get("zona")), () => null);
    if (z) { estado.modo = "zona"; estado.zona = z; buscar(); }
  } else if (caja.length === 4 && caja.every(Number.isFinite) && caja[2] - caja[0] < 2 && caja[3] - caja[1] < 2) {
    estado.modo = "mapa"; estado.caja = caja; encuadrar([[caja[1], caja[0]], [caja[3], caja[2]]]); buscar();
  }
}

if (matchMedia("(max-width: 1180px)").matches) $("filtros").open = false;
mensaje(INICIO);
cargarAtlas().catch(() => {}); // se adelanta la descarga
leerUrl();
