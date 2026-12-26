// Ejecutar con: npm test   (Node 20 o posterior, sin instalar nada)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Atlas, PROVINCIAS, distancia, zonaHorariaDe } from "../js/zonas.js";
import { ahoraEn, estadoEn, festivo, fraseCambio, quitarCierresRedundantes, semana, unirTurnos } from "../js/horarios.js";
import { cocinasDe, nombreCocina, precioEstimado, precioPublicado } from "../js/cocinas.js";
import { claveValida, peticionGoogle } from "../js/google.js";
import { FILTROS_VACIOS, buscarLocales, consulta, contarCocinas, filtrar, normalizarElemento, ordenar, quitarDuplicados } from "../js/buscador.js";

const atlas = new Atlas(JSON.parse(readFileSync(new URL("../datos/zonas.json", import.meta.url))));
const buscar = (t) => atlas.buscar(t).map((z) => `${z.tipo[0]}:${z.nombre}`);
const zona = (tipo, nombre) => atlas[tipo].find((z) => z.nombre === nombre);

test("el atlas tiene las 52 provincias y los 8131 municipios", () => {
  assert.equal(atlas.provincias.length, 52);
  assert.equal(atlas.municipios.length, 8131);
  assert.ok(atlas.provincias.every((z) => PROVINCIAS[z.prov]));
});

test("sitios conocidos caen en su provincia y municipio", () => {
  for (const [lat, lon, prov, mun] of [
    [40.4168, -3.7038, "28", "Madrid"], [41.3874, 2.1686, "08", "Barcelona"], [37.3891, -5.9845, "41", "Sevilla"],
    [28.4682, -16.2546, "38", "Santa Cruz de Tenerife"], [39.5696, 2.6502, "07", "Palma"], [35.8894, -5.3198, "51", "Ceuta"],
    [43.263, -2.935, "48", "Bilbao"], [40.3057, -3.7329, "28", "Getafe"],
  ]) {
    assert.equal(atlas.provinciaDe({ lat, lon }), prov, mun);
    assert.equal(atlas.municipioDe({ lat, lon })?.nombre, mun);
  }
  assert.equal(atlas.provinciaDe({ lat: 48.85, lon: 2.35 }), null, "París no es España");
  assert.equal(atlas.provinciaDe({ lat: 38.7223, lon: -9.1393 }), null, "Lisboa no es España");
});

test("los enclaves se respetan: Treviño es Burgos aunque lo rodee Álava", () => {
  assert.equal(atlas.provinciaDe({ lat: 42.7337, lon: -2.7475 }), "09");
});

test("la costa simplificada no descarta locales a pie de playa, pero sí los del vecino", () => {
  const barna = zona("municipios", "Barcelona");
  assert.ok(atlas.pertenece(barna, { lat: 41.3768, lon: 2.1925 }), "Barceloneta");
  assert.ok(!atlas.pertenece(barna, { lat: 41.3596, lon: 2.1003 }), "L'Hospitalet");
  assert.ok(!atlas.pertenece(barna, { lat: 41.30, lon: 2.35 }), "mar adentro");
});

test("búsqueda de zonas sin tildes, con nombres bilingües y por alias", () => {
  assert.deepEqual(buscar("malaga").slice(0, 2), ["p:Málaga", "m:Málaga"]);
  assert.equal(buscar("alacant")[0], "p:Alicante");
  assert.equal(buscar("vizcaya")[0], "p:Bizkaia");
  assert.equal(buscar("getafe")[0], "m:Getafe");
  assert.ok(buscar("tenerife").includes("p:Santa Cruz de Tenerife"));
  assert.ok(buscar("la coruña").includes("p:A Coruña"));
  assert.equal(atlas.buscar("").length, 52);
  assert.deepEqual(buscar("xxxyyy"), []);
});

test("distancia Madrid–Barcelona ≈ 505 km", () => {
  assert.ok(Math.abs(distancia({ lat: 40.4168, lon: -3.7038 }, { lat: 41.3874, lon: 2.1686 }) - 505000) < 3000);
});

test("horario partido: abierto, cerrado y próxima apertura", () => {
  const H = "Mo-Fr 13:00-16:00,20:00-23:30; Sa 13:00-02:00; Su off";
  const en = (f) => { const m = new Date(f), e = estadoEn(H, "28", m); return [e.tipo, fraseCambio(e, m)]; };
  assert.deepEqual(en("2026-11-18T14:00"), ["abierto", "cierra a las 16:00"]);
  assert.deepEqual(en("2026-11-18T17:00"), ["cerrado", "abre a las 20:00"]);
  assert.deepEqual(en("2026-11-18T23:45"), ["cerrado", "abre mañana a las 13:00"]);
  assert.deepEqual(en("2026-11-21T22:00"), ["abierto", "cierra a las 2:00"]);
  assert.deepEqual(en("2026-11-22T01:30"), ["abierto", "cierra a las 2:00"]);
  assert.deepEqual(en("2026-11-22T12:00"), ["cerrado", "abre mañana a las 13:00"]);
});

test("solo se quitan los «off» que no contradicen otra regla", () => {
  const q = quitarCierresRedundantes;
  assert.equal(q("Sa 13:00-02:00; Su off"), "Sa 13:00-02:00");
  assert.equal(q("Mo off; Tu-Su 13:00-16:00; PH off"), "Tu-Su 13:00-16:00; PH off");
  for (const igual of ["Mo-Su 13:00-16:00; Tu off", "Fr-Mo 20:00-24:00; Su off", "13:00-16:00; Mo off", "Jan-Mar off; Mo-Fr 10:00-12:00", "Mo-Fr 10:00-12:00; Su,PH off", "24/7", "off"]) assert.equal(q(igual), igual);
});

test("turnos separados con punto y coma", () => {
  assert.equal(unirTurnos("13:30-16:30;20:30-01:00"), "13:30-16:30,20:30-01:00");
  assert.equal(unirTurnos("Mo-Fr 13:00-16:00; Mo-Fr 20:00-23:00; Sa 13:00-16:00"), "Mo-Fr 13:00-16:00,20:00-23:00; Sa 13:00-16:00");
  for (const igual of ["Mo-Su 13:00-16:00; Tu 20:00-23:00", "Mo-Fr 13:00-16:00; PH off", "24/7", "Mo off; Mo 10:00-12:00"]) assert.equal(unirTurnos(igual), igual);
  assert.equal(estadoEn("13:30-16:30;20:30-01:00", "28", new Date("2026-11-18T14:00")).tipo, "abierto");
});

test("un horario que nunca abre no cuelga la página", { timeout: 3000 }, () => {
  const m = new Date("2026-11-18T14:00");
  assert.equal(estadoEn("PH off", "28", m).tipo, "desconocido");
  assert.deepEqual([estadoEn("Mo-Su off", "28", m).tipo, estadoEn("Mo off; PH off", "28", m).tipo], ["cerrado", "cerrado"]);
});

test("festivos autonómicos: el 11 de septiembre cierra en Barcelona y no en Madrid", () => {
  const m = new Date("2026-09-11T14:00"), H = "Mo-Su 13:00-16:00; PH off";
  assert.equal(estadoEn(H, "08", m).tipo, "cerrado");
  assert.equal(estadoEn(H, "28", m).tipo, "abierto");
  assert.match(festivo("08", m), /Catal/i);
  assert.equal(festivo("28", m), null);
  assert.match(festivo("28", new Date("2026-12-25T10:00")), /Navidad/);
  for (const p of Object.keys(PROVINCIAS)) assert.ok(festivo(p, new Date("2026-12-25T10:00")), p);
});

test("horarios ausentes, rotos o con condiciones no se dan por abiertos ni cerrados", () => {
  const m = new Date("2026-11-18T14:00");
  assert.equal(estadoEn("", "28", m).tipo, "desconocido");
  assert.equal(estadoEn("de lunes a viernes", "28", m).tipo, "desconocido");
  const reserva = estadoEn('Mo-Su 13:00-16:00 "previa reserva"', "28", m);
  assert.equal(reserva.tipo, "desconocido");
  assert.equal(reserva.nota, "previa reserva");
  const siempre = estadoEn("24/7", "28", m);
  assert.deepEqual([siempre.tipo, fraseCambio(siempre, m)], ["abierto", "24 horas"]);
});

test("Canarias va una hora por detrás", () => {
  const t = new Date("2026-07-01T12:30:00Z");
  assert.equal(ahoraEn(zonaHorariaDe("28"), t).getHours(), 14);
  assert.equal(ahoraEn(zonaHorariaDe("35"), t).getHours(), 13);
  assert.equal(ahoraEn("Europe/Madrid", new Date("2026-07-01T22:05:00Z")).getHours(), 0);
});

test("tabla semanal: la madrugada pertenece al día anterior", () => {
  const s = semana("Mo-Fr 13:00-16:00,20:00-24:00; Sa 13:00-02:00; Su off", "28", new Date("2026-11-22T12:00"));
  assert.equal(s.length, 7);
  assert.deepEqual([s[0].dia, s[0].tramos], ["domingo", []]);
  assert.deepEqual([s[1].dia, s[1].tramos], ["lunes", ["13:00–16:00", "20:00–0:00"]]);
  assert.deepEqual([s[6].dia, s[6].tramos], ["sábado", ["13:00–2:00"]]);
  assert.ok(semana("24/7", "28", new Date("2026-11-22T12:00")).every((d) => d.tramos.join() === "24 horas"));
  assert.equal(semana("basura", "28", new Date()), null);
});

test("tipos de cocina", () => {
  assert.deepEqual(cocinasDe({ cuisine: "pizza;italian" }), ["pizza", "italiana"]);
  assert.deepEqual(cocinasDe({ cuisine: "Sushi, ramen" }), ["japonesa"]);
  assert.deepEqual(cocinasDe({ "diet:vegan": "only" }), ["vegana"]);
  assert.equal(nombreCocina("cosa_rara"), "Cosa rara");
  assert.deepEqual(cocinasDe({}), []);
});

test("precios: publicados y estimados", () => {
  const casos = [["price_range", "€€", 2], ["price:range", "3", 3], ["price", "12 EUR", 1], ["price", "20-40 €", 2], ["charge", "14,50 €", 1], ["price", "expensive", 3], ["price", "", null], ["price", "sí", null]];
  for (const [k, v, n] of casos) assert.equal(precioPublicado({ [k]: v }), n, `${k}=${v}`);
  assert.equal(precioEstimado({}, "rapida", ["hamburguesa"]), 1);
  assert.equal(precioEstimado({}, "restaurante", ["pescado"]), 3);
  assert.equal(precioEstimado({ "stars:michelin": "1" }, "restaurante", []), 4);
  assert.equal(precioEstimado({}, "restaurante", []), 2);
});

const nodo = (id, tags, lat = 40.4, lon = -3.7) => ({ type: "node", id, lat, lon, tags: { amenity: "restaurant", name: `Local ${id}`, ...tags } });

test("elementos del mapa: edificios, enlaces peligrosos y datos incompletos", () => {
  assert.equal(normalizarElemento({ type: "way", id: 1, center: { lat: 1, lon: 2 }, tags: { amenity: "restaurant", name: "A" } }).lat, 1);
  assert.equal(normalizarElemento(nodo(1, { name: undefined })), null);
  assert.equal(normalizarElemento(nodo(1, { amenity: "bank" })), null);
  assert.equal(normalizarElemento(nodo(1, { website: "javascript:alert(1)" })).web, null);
  assert.equal(normalizarElemento(nodo(1, { website: "casapepe.es" })).web, "https://casapepe.es/");
});

test("duplicados: mismo nombre a pocos metros se queda el más completo", () => {
  const l = [nodo(1, { name: "Casa Pepe" }), nodo(2, { name: "CASA PEPE", phone: "1", opening_hours: "24/7" }, 40.4001), nodo(3, { name: "Casa Pepe" }, 40.41)].map(normalizarElemento);
  assert.deepEqual(quitarDuplicados(l).map((r) => r.id), ["node/2", "node/3"]);
});

test("filtros combinados, recuento de cocinas y orden", () => {
  const m = new Date("2026-11-18T14:00");
  const l = [
    nodo(1, { cuisine: "pizza", opening_hours: "Mo-Su 13:00-16:00", price_range: "€" }), nodo(2, { cuisine: "sushi", opening_hours: "Mo-Su 20:00-23:00" }),
    nodo(3, { outdoor_seating: "yes" }), nodo(4, { amenity: "bar", opening_hours: "Mo-Su 10:00-20:00" }),
  ].map(normalizarElemento).map((r, i) => ({ ...r, distancia: 100 - i, estado: estadoEn(r.horario, "28", m) }));
  const ids = (cambios) => filtrar(l, { ...FILTROS_VACIOS(), ...cambios }).map((r) => +r.id.slice(5));
  assert.deepEqual(ids({}), [1, 2, 3]);
  assert.deepEqual(ids({ locales: ["bar"] }), [4]);
  assert.deepEqual(ids({ estado: "abierto" }), [1]);
  assert.deepEqual(ids({ estado: "cerrado" }), [2]);
  assert.deepEqual(ids({ estado: "abierto", sinHorario: true }), [1, 3]);
  assert.deepEqual(ids({ cocinas: ["pizza", "japonesa"] }), [1, 2]);
  assert.deepEqual(ids({ cocinas: ["?"] }), [3]);
  assert.deepEqual(ids({ precios: [2] }), [2, 3]);
  assert.deepEqual(ids({ soloPublicados: true }), [1]);
  assert.deepEqual(ids({ extras: ["terraza"] }), [3]);
  assert.deepEqual(ids({ nombre: "LOCAL 2" }), [2]);
  assert.deepEqual(contarCocinas(l, { ...FILTROS_VACIOS(), cocinas: ["pizza"] }), [["japonesa", 1], ["pizza", 1], ["?", 1]]);
  assert.deepEqual(ordenar(l, "distancia").map((r) => r.id), ["node/4", "node/3", "node/2", "node/1"]);
});

test("consulta a Overpass", () => {
  assert.equal(consulta({ tipo: "radio", lat: 40.4, lon: -3.7, radio: 500 }, ["restaurante", "bar"]),
    '[out:json][timeout:60];nwr["amenity"~"^(restaurant|bar|pub)$"]["name"](around:500,40.40000,-3.70000);out center qt;');
  assert.match(consulta({ tipo: "caja", caja: [-4, 40, -3, 41] }, ["cafe"]), /\(40\.00000,-4\.00000,41\.00000,-3\.00000\)/);
});

test("si un servidor falla o responde a medias se usa el siguiente; si fallan todos, se avisa", async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const responder = (...r) => { globalThis.fetch = async () => r.shift(); };
  let n = 0;
  const pedirLocales = (o) => buscarLocales({ tipo: "radio", lat: 40, lon: -3, radio: 100 + n++ }, ["restaurante"], { esperas: [0, 1], ...o });
  const bien = () => Response.json({ elements: [nodo(1, {})] }), mal = (status) => new Response("", { status });
  responder(mal(429), bien());
  assert.equal((await pedirLocales()).length, 1);
  responder(Response.json({ elements: [], remark: "runtime error: Query timed out" }), bien());
  assert.equal((await pedirLocales()).length, 1);
  let avisos = 0;
  responder(mal(504), mal(504), bien());
  assert.equal((await pedirLocales({ alEsperar: () => avisos++ })).length, 1);
  assert.equal(avisos, 1);
  responder(mal(504), mal(504), mal(504), mal(504));
  await assert.rejects(pedirLocales(), /saturados/);
  globalThis.fetch = async () => { throw new TypeError("sin red"); };
  await assert.rejects(pedirLocales(), /conexión/);
  n = 0; // ya descargado: no vuelve a pedirlo aunque no haya red
  assert.equal((await pedirLocales()).length, 1);
});

test("petición a Google", () => {
  const f = FILTROS_VACIOS(), centro = { lat: 40.4168, lon: -3.7038 };
  const base = { modo: "cerca", centro, filtros: f, orden: "distancia" };
  const p = peticionGoogle(base, 1000);
  assert.deepEqual([p.textQuery, p.rankPreference, p.isOpenNow, p.priceLevels, p.maxResultCount], ["restaurantes o comida rápida", "DISTANCE", null, null, 20]);
  const { south, north, west, east } = p.locationRestriction;
  assert.ok(Math.abs(distancia({ lat: south, lon: centro.lon }, { lat: north, lon: centro.lon }) - 2000) < 10);
  assert.ok(Math.abs(distancia({ lat: centro.lat, lon: west }, { lat: centro.lat, lon: east }) - 2000) < 10);
  const z = peticionGoogle({ ...base, modo: "zona", zona: zona("municipios", "Getafe"), filtros: { ...f, locales: ["restaurante"], cocinas: ["italiana", "pizza", "?"], precios: [1, 2], estado: "abierto" } });
  assert.deepEqual([z.textQuery, z.rankPreference, z.isOpenNow, z.priceLevels], ["restaurantes de cocina italiana o pizza en Getafe, Madrid", "RELEVANCE", true, ["INEXPENSIVE", "MODERATE"]]);
  assert.ok(claveValida("AIza" + "x".repeat(35)));
  assert.ok(!claveValida("hola"));
});
