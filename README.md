# Vinárstvo BOČKO

Web www.bockovino.sk. Statické súbory v priečinku `web/`, bez buildu a bez závislostí.

Lokálne spustenie:

```sh
python3 -m http.server 8000 --directory web
```

## Čo kde upraviť

- **Texty a vína:** `web/index.html`. Každé víno je tlačidlo `.vzorka` a hneď za ním popis `.popis`.
- **Farby vín:** `web/css/style.css`, pravidlá `#muller` až `#ruby-cabernet` (`--w` farba, `--d` hlbší tón, `--h` linka hladiny).
  Pri novom víne treba pridať jeho `id` aj sem. Na širokej obrazovke je miesto pre 7 bielych, 3 ružové a 2 červené;
  pri inom počte upravte rozloženie v `@media (min-width: 70rem)`.
- **Počet fliaš:** `VSETKY` a `ISTE` v `web/js/flase.js`, popis pod obrázkom a `aria-label` v `index.html`.
- **Formulár:** `web/js/formular.js`, odosiela na Formspree. Je oddelený od ostatných skriptov, aby ho ich chyba nezastavila.
- Po zmene CSS alebo JS zvýšte číslo `?v=` v `index.html`.

## Mapy

`python3 tools/mapa.py` stiahne údaje z OpenStreetMap a prekreslí `web/assets/mapa-vinice.svg` a `web/assets/mapa-obec.svg`.
Údaje © prispievatelia OpenStreetMap (ODbL), uvedenie zdroja pri mapách musí zostať.

## Podklady

`docs/podklady/` obsahuje pôvodné logo, monogram a portrét. `web/assets/logo.svg` je prekreslené podľa pôvodného PNG.
Fakty o vinárstve sú v `docs/knowledge_base.md`. Písmo Grenze má licenciu SIL OFL (`web/assets/fonts/OFL.txt`).
