# ¿Dónde comemos?

Buscador de restaurantes en España. Es una página web estática, sin servidor propio ni instalación. Funciona sin claves; con una de Google Maps muestra además precios y horarios de Google.

Publicada en <https://dmoyrod23-cmd.github.io/PRUEBA-1/restaurantes/>.

## Qué hace

- **Dónde:** cerca de ti (GPS), de una calle, barrio o punto del mapa, con un radio de 250 m a 50 km; en una provincia o municipio (52 y 8.131); o en la zona del mapa que estés viendo.
- **Abiertos / cerrados:** ahora o a otra hora y día. Entiende horarios partidos, madrugadas, festivos nacionales y autonómicos y la hora canaria.
- **Precio, tipo de comida y tipo de local**, además de terraza, vegetariano, vegano, sin gluten, para llevar, a domicilio y accesible.
- La búsqueda queda en la dirección de la página: copia el enlace para compartirla.

## Precios y horarios de Google

La vista «Precios y horarios» usa [Places UI Kit](https://developers.google.com/maps/documentation/javascript/places-ui-kit/overview): fichas que dibuja Google con precio, si está abierto, horario de la semana, valoración y opiniones. Filtra por precio, abierto ahora y tipo de comida. Hace falta una clave:

1. Entra en <https://console.cloud.google.com>, crea un proyecto y activa la facturación (pide una tarjeta).
2. En **APIs y servicios → Biblioteca**, activa **Maps JavaScript API** y **Places UI Kit**.
3. En **APIs y servicios → Credenciales**, crea una **clave de API** y edítala:
   - Restricción de aplicaciones: **Sitios web**, y añade `https://dmoyrod23-cmd.github.io/*` (y `http://localhost:8000/*` si la pruebas en tu ordenador).
   - Restricciones de API: solo las dos del paso 2.
4. En las **cuotas** de Places UI Kit, pon un máximo diario (por ejemplo, 300 peticiones) para que no pueda haber sorpresas en la factura.
5. Pruébala pegándola en la propia página: se guarda solo en tu navegador.
6. Para que todos los visitantes vean precios y horarios, escríbela en `config.js`. Quedará a la vista, como en cualquier web con Google Maps; por eso son imprescindibles los pasos 3 y 4.

Cada búsqueda y cada ficha abierta es una petición. Mira el precio y el cupo gratuito actuales de «Places UI Kit Query» en la [lista de precios de Google](https://developers.google.com/maps/billing-and-pricing/pricing).

Google enseña 20 locales por búsqueda y no permite filtrar por «cerrado» ni por otra hora; para eso está la vista «Todos los locales».

No se usa la API de Places normal porque sus [condiciones para el Espacio Económico Europeo](https://cloud.google.com/terms/maps-platform/eea/maps-service-terms) prohíben mostrar sus datos junto a un mapa.

## Abrirla en tu ordenador

```bash
cd restaurantes
python3 -m http.server 8000
```

y entra en <http://localhost:8000>. No funciona abriendo `index.html` con doble clic: el navegador bloquea los módulos y la carga de datos.

## Límites que conviene conocer

- Los datos son de [OpenStreetMap](https://www.openstreetmap.org), hechos por voluntarios. Faltan locales y muchos no indican horario; la aplicación los marca como «Sin horario publicado» y no los da por abiertos ni cerrados.
- **Casi ningún local publica su precio.** Cuando falta, se estima según el tipo de local y de cocina y se marca con `≈`. «Solo precios publicados» oculta las estimaciones, y cada ficha enlaza a Google para ver el precio y las opiniones.
- No se incluyen los festivos locales de cada municipio.
- Usa servidores públicos y gratuitos (Overpass, Photon, Nominatim y las teselas de OpenStreetMap), pensados para un uso moderado y que a ratos se saturan. Para un sitio con muchas visitas habría que contratar o montar unos propios.

## Código

| Archivo | Contenido |
| --- | --- |
| `js/app.js` | Interfaz: mapa, lista, filtros y enlace compartible |
| `js/buscador.js` | Consultas a OpenStreetMap, filtrado y orden |
| `js/google.js` | Fichas de Google con precios y horarios |
| `config.js` | Clave de Google para todos los visitantes |
| `js/horarios.js` | Abierto/cerrado, próxima apertura y festivos |
| `js/cocinas.js` | Tipos de cocina y precios |
| `js/zonas.js` | Provincias, municipios y distancias |
| `datos/zonas.json` | Límites del IGN, vía [es-atlas](https://github.com/martgnz/es-atlas) |
| `lib/`, `fuentes/` | Leaflet, Leaflet.markercluster, opening_hours.js (LGPL-3.0; solo cambia la ruta de `suncalc`), Bricolage Grotesque y Figtree, con sus licencias |

Pruebas (Node 20 o posterior): `npm test`.
