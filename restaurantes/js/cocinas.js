// Traducción de las etiquetas de OpenStreetMap: tipos de cocina, de local y nivel de precio.

export const LOCALES = {
  restaurante: { nombre: "Restaurante", amenity: ["restaurant"] },
  rapida: { nombre: "Comida rápida", amenity: ["fast_food", "food_court"] },
  bar: { nombre: "Bar", amenity: ["bar", "pub"] },
  cafe: { nombre: "Cafetería", amenity: ["cafe"] },
  helado: { nombre: "Heladería", amenity: ["ice_cream"] },
};
export const localDe = (amenity) => Object.keys(LOCALES).find((k) => LOCALES[k].amenity.includes(amenity));

// clave propia → [nombre, valores de `cuisine` en OSM]
const GRUPOS = {
  espanola: ["Española", "spanish regional traditional local andalusian asturian galician basque catalan castilian aragonese canarian valencian extremaduran rice paella cocido spanish_regional española espanola madrileña gallega vasca andaluza castellana arroces home_cooking menu_del_dia"],
  tapas: ["Tapas", "tapas pintxos pinchos montaditos raciones"],
  mediterranea: ["Mediterránea", "mediterranean"],
  italiana: ["Italiana", "italian pasta italian_pizza sicilian focaccia"],
  pizza: ["Pizza", "pizza italian_pizza"],
  hamburguesa: ["Hamburguesas", "burger hamburger smash_burger"],
  carne: ["Carne y parrilla", "steak_house grill barbecue bbq meat steak asador ribs brazilian_bbq churrasco"],
  pescado: ["Pescado y marisco", "fish seafood fish_and_chips marisco pescado marisqueria"],
  pollo: ["Pollo", "chicken fried_chicken wings"],
  japonesa: ["Japonesa", "japanese sushi ramen udon teppanyaki yakitori izakaya"],
  china: ["China", "chinese dim_sum dumpling dumplings cantonese hotpot"],
  asiatica: ["Asiática", "asian noodle noodles wok pan_asian poke hawaiian malaysian indonesian oriental filipino taiwanese"],
  india: ["India", "indian curry pakistani nepalese bangladeshi tandoori"],
  tailandesa: ["Tailandesa", "thai"],
  vietnamita: ["Vietnamita", "vietnamese pho"],
  coreana: ["Coreana", "korean korean_bbq"],
  mexicana: ["Mexicana", "mexican tex-mex tex_mex tacos burrito"],
  peruana: ["Peruana", "peruvian ceviche"],
  argentina: ["Argentina", "argentinian argentine empanada empanadas argentine_grill"],
  latina: ["Latinoamericana", "latin_american south_american colombian venezuelan cuban ecuadorian brazilian bolivian dominican caribbean arepas arepa cachapa chilean uruguayan"],
  americana: ["Americana", "american diner hot_dog"],
  kebab: ["Kebab", "kebab doner shawarma"],
  arabe: ["Árabe y de Oriente Medio", "arab arabic lebanese moroccan syrian middle_eastern falafel persian hummus egyptian israeli couscous"],
  turca: ["Turca", "turkish"],
  griega: ["Griega", "greek gyros"],
  francesa: ["Francesa", "french crepe creperie breton savory_pancakes"],
  europea: ["Otras europeas", "german portuguese british irish european belgian swiss austrian polish russian ukrainian romanian georgian balkan bavarian danish hungarian"],
  africana: ["Africana", "african ethiopian senegalese"],
  fusion: ["Fusión e internacional", "fusion international"],
  autor: ["De autor", "fine_dining gourmet haute_cuisine signature creative"],
  vegetariana: ["Vegetariana", "vegetarian"],
  vegana: ["Vegana", "vegan"],
  saludable: ["Ensaladas y saludable", "salad healthy juice smoothie acai organic bowl bowls"],
  bocadillos: ["Bocadillos", "sandwich bagel bocadillo bocadillos wrap deli"],
  cafe: ["Café y desayunos", "coffee_shop coffee breakfast brunch tea teahouse churro churros bakery"],
  dulce: ["Postres y helados", "ice_cream dessert cake pastry donut waffle chocolate frozen_yogurt crepes pancake bubble_tea"],
};
const DE_OSM = new Map();
for (const [clave, [, valores]] of Object.entries(GRUPOS)) {
  for (const v of valores.split(" ")) DE_OSM.set(v, [...(DE_OSM.get(v) ?? []), clave]);
}

export const SIN_COCINA = "?";
export const nombreCocina = (c) =>
  c === SIN_COCINA ? "Sin indicar" : GRUPOS[c]?.[0] ?? c.charAt(0).toUpperCase() + c.slice(1).replace(/_/g, " ");

/** "pizza;italian" → ["pizza", "italiana"] */
export function cocinasDe(tags) {
  const valores = String(tags.cuisine ?? "").toLowerCase().split(/[;,]/).map((v) => v.trim().replace(/\s+/g, "_")).filter(Boolean);
  const claves = valores.flatMap((v) => DE_OSM.get(v) ?? [v]);
  if (tags["diet:vegan"] === "only") claves.push("vegana");
  if (tags["diet:vegetarian"] === "only") claves.push("vegetariana");
  return [...new Set(claves)];
}

export const PRECIOS = {
  1: { signo: "€", texto: "hasta 15 €" },
  2: { signo: "€€", texto: "15–30 €" },
  3: { signo: "€€€", texto: "30–50 €" },
  4: { signo: "€€€€", texto: "más de 50 €" },
};

const deEuros = (n) => (n <= 15 ? 1 : n <= 30 ? 2 : n <= 50 ? 3 : 4);
const PALABRAS = { cheap: 1, low: 1, inexpensive: 1, barato: 1, moderate: 2, medium: 2, medio: 2, expensive: 3, high: 3, caro: 3, very_expensive: 4, luxury: 4 };

/** Precio publicado en el mapa, o null. */
export function precioPublicado(tags) {
  for (const k of ["price_range", "price:range", "price_level", "price", "charge", "menu:price"]) {
    const v = String(tags[k] ?? "").trim().toLowerCase();
    if (!v) continue;
    if (/^[€$]{1,4}$/.test(v)) return v.length;
    if (PALABRAS[v]) return PALABRAS[v];
    if (k === "price_level" || k.endsWith("range")) { if (/^[1-4]$/.test(v)) return +v; }
    const cifras = (v.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => parseFloat(x.replace(",", "."))).filter((x) => x >= 5 && x <= 500);
    if (cifras.length) return deEuros(cifras.slice(0, 2).reduce((a, b) => a + b) / Math.min(2, cifras.length));
  }
  return null;
}

const CARAS = new Set(["autor"]), MEDIAS_ALTAS = new Set(["carne", "pescado"]);
const BARATAS = new Set(["kebab", "bocadillos", "cafe", "dulce", "pollo"]);

/** Estimación orientativa a partir del tipo de local y de cocina. Siempre se muestra como "≈". */
export function precioEstimado(tags, local, cocinas) {
  if (tags["stars:michelin"] || tags["award:michelin"] || cocinas.some((c) => CARAS.has(c))) return 4;
  if (local !== "restaurante") return 1;
  if (cocinas.length && cocinas.every((c) => BARATAS.has(c))) return 1;
  if (cocinas.some((c) => MEDIAS_ALTAS.has(c))) return 3;
  return 2;
}
