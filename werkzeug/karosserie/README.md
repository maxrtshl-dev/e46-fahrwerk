# Karosserie-Generator

Baut die 3D-Karosserie des E46 Coupé für die drehbare Bühne. Grundlage sind Linien, die in vier Fotos
des Wagens nachgezogen und mit den zugehörigen Kameras zu Raumkurven gerechnet wurden. Die Flächen
sind eigene, an diese Kurven angepasste Flächen – kein fremdes Modell.

| Ordner | Inhalt |
|---|---|
| `mess/` | Messdaten: Kameras (`kam.json`), Bildlinien (`linien*.json`), Raumkurven (`*3d.json`), Anpassungen (`dach`, `nase`, `spiegel`) |
| `bau/` | Python: Flächen (`seite`, `dach`, `nase`, `rahmen`, `reihen`), Netze (`netzbau`), Zusammenbau (`wagen1` … `wagen5`) |
| `klein.mjs` | vereinfacht, quantisiert und packt das Netz nach `public/modell/e46.bin` |

```bash
python3 -m venv .venv && .venv/bin/pip install numpy scipy shapely triangle mapbox_earcut trimesh embreex
.venv/bin/python bau/wagen5.py roh.bin     # Netz, rund 530 000 Dreiecke
.venv/bin/python bau/verdeckung.py roh.bin # Nahverdeckung je Punkt (Fugen, Lampen, Gitter)
node klein.mjs roh.bin ../../public/modell/e46.bin
```

Achsen wie in der App: x nach vorn (0 = Vorderachse), y nach links, z nach oben, Millimeter.

**Grenzen.** Von hinten gibt es kein Foto. Heckleuchten innen, Kennzeichenmulde, Diffusor und Endrohre
sind deshalb nach Vorbild gebaut, nicht gemessen; Vorderteil, Seite, Dach und Silhouette sind gemessen.
Fotos und Kennzeichen gehören nicht in diesen Ordner; das Schild am Modell bleibt leer.
