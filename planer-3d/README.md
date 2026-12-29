# Widok 3D obozu (dodatek do Planera terenu)

Moduł pokazuje plan z Planera terenu w 3D: zdjęcie satelitarne na rzeźbie terenu, granice obozów i terenu,
drogi i ścieżki, strefy odciągów, namioty jako modele 3D w wymiarach z planu, bramy (wejścia) i punkty terenu.
Tryby: **Plan 2D**, **3D** (obracanie, przybliżanie) i **Spacer** (pierwsza osoba, WASD / strzałki).
Klik w namiot pokazuje jego dane; dwuklik w teren zaczyna spacer w tym miejscu.

- Bez parametrów strona pokazuje przykładowy plan (`demo.json`, dane testowe).
- W Planerze terenu otwiera się z przycisku „Widok 3D” w oknie mapy. Dane przychodzą z okna mapy przez
  `postMessage` (typ `w3d-dane`) i nie są nigdzie wysyłane. Instrukcja instalacji: `apps-script/Widok3D.gs`.

## Źródła
- Zdjęcie: Esri World Imagery (kafelki pobierane na żywo).
- Wysokości kamieniołomu: `teren-dem.json`, Copernicus GLO-30 DSM (© DLR/Airbus, ESA), przeskalowane
  do siatki 161×161 i wygładzone. To model powierzchni (z koronami drzew), rozdzielczość ok. 30 m:
  szacunek z dokładnością kilku metrów. Poza tym obszarem moduł próbuje kafelków Terrarium (AWS Open Data).
- Modele namiotów (`modele/*.glb`): z Lagerplanera, udostępnione przez autora do swobodnego użytku.
- three.js (MIT) z cdn.jsdelivr.net.
