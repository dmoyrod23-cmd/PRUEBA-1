# ¿Dónde comemos?

Buscador de restaurantes en España. Es una página web estática: no necesita servidor propio, claves ni instalación.

## Qué hace

- **Dónde:** cerca de ti (GPS), de una calle, barrio o punto del mapa, con un radio de 250 m a 50 km; en una provincia o municipio (52 y 8.131); o en la zona del mapa que estés viendo.
- **Abiertos / cerrados:** ahora o a otra hora y día. Entiende horarios partidos, madrugadas, festivos nacionales y autonómicos y la hora canaria.
- **Precio, tipo de comida y tipo de local**, además de terraza, vegetariano, vegano, sin gluten, para llevar, a domicilio y accesible.
- La búsqueda queda en la dirección de la página: copia el enlace para compartirla.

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
| `js/horarios.js` | Abierto/cerrado, próxima apertura y festivos |
| `js/cocinas.js` | Tipos de cocina y precios |
| `js/zonas.js` | Provincias, municipios y distancias |
| `datos/zonas.json` | Límites del IGN, vía [es-atlas](https://github.com/martgnz/es-atlas) |
| `lib/`, `fuentes/` | Leaflet, Leaflet.markercluster, opening_hours.js (LGPL-3.0; solo cambia la ruta de `suncalc`), Bricolage Grotesque y Figtree, con sus licencias |

Pruebas (Node 20 o posterior): `npm test`.
