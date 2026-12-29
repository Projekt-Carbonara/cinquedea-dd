# Planer obozu 3D

Samodzielny planer obozu na zdjęciu satelitarnym z widokiem 3D i spacerem.

**Plan (edycja)** – mapa Leaflet (zdjęcie Esri lub OpenStreetMap), wyszukiwanie miejsca (nazwa lub współrzędne):
- obozy: nazwa, kolor, granice rysowane na mapie, powierzchnia i zajętość,
- namioty z katalogu (pawilon, pawilon dwumasztowy, stożek, saxon, buda, soldier, kwadrat, wiata, inny):
  przeciąganie, obrót (czerwony uchwyt lub suwak), wymiary, odciągi z odległością, przedsionek,
  duplikowanie i usuwanie; ostrzeżenie, gdy namiot wchodzi w odciągi innego,
- bramy obozów, ścieżki z szerokością, strefy (parking, organizatorzy, granica terenu), punkty (ToiToi,
  prysznic, woda, niebezpieczne miejsce),
- Cofnij (Ctrl+Z), automatyczny zapis w przeglądarce, Zapisz plik / Wczytaj plik (.json), Nowy plan.

**3D**, **Z góry**, **Spacer** – zdjęcie na rzeźbie terenu, namioty jako modele 3D w wymiarach z planu.
Widok 3D otwiera się na tym fragmencie, który był widoczny na planie. Klik w namiot pokazuje jego dane
(„Edytuj” wraca do planu), dwuklik w teren zaczyna spacer.

Na start jest pusty plan. W przeglądarce można trzymać wiele planów (lista „Plan”: nowy, zmiana nazwy, usuwanie); przykład z danych testowych (`demo.json`) otwiera się przyciskiem.

**Drzewa**: „Wykryj drzewa ze zdjęcia” szuka koron na widocznym fragmencie zdjęcia (ciemniejsze i bardziej zielone od otoczenia piksele, jedno drzewo na pole ok. 4×4 m). To szacunek, więc są gumka i „+ Drzewo” do poprawek. Namioty pod drzewami (razem z odciągami) mają pomarańczowy obrys. W 3D drzewa stoją jako proste modele, wysokość szacowana z szerokości korony.

Format pliku jest ten sam co dane z Planera terenu w Arkuszach. W Arkuszach strona otwiera się też jako sam
podgląd 3D z przycisku „Widok 3D” w oknie mapy (`?osadzony=1`, dane przez `postMessage`, typ `w3d-dane`);
instrukcja instalacji: `apps-script/Widok3D.gs`.

## Źródła
- Zdjęcie: Esri World Imagery (kafelki pobierane na żywo).
- Wysokości kamieniołomu: `teren-dem.json`, Copernicus GLO-30 DSM (© DLR/Airbus, ESA), przeskalowane
  do siatki 161×161 i wygładzone. To model powierzchni (z koronami drzew), rozdzielczość ok. 30 m:
  szacunek z dokładnością kilku metrów. Poza tym obszarem moduł próbuje kafelków Terrarium (AWS Open Data).
- Modele namiotów (`modele/*.glb`): z Lagerplanera, udostępnione przez autora do swobodnego użytku.
- three.js (MIT) i Leaflet (BSD-2) z cdn.jsdelivr.net. Wyszukiwanie miejsc: Nominatim (OpenStreetMap).
