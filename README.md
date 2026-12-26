# Vinárstvo BOČKO

Web www.bockovino.sk. Statické súbory v priečinku `web/`, bez buildu a bez závislostí.
Web aj kontaktný formulár obsluhuje jeden Cloudflare Worker (`worker/`), rovnako ako na grapestack.sk.

Lokálne spustenie bez formulára:

```sh
python3 -m http.server 8000 --directory web
```

Push do `main` spustí `.github/workflows/deploy.yml`: testy, migrácie databázy a nasadenie workera.

## Čo kde upraviť

- **Texty a vína:** `web/index.html`. Každé víno je tlačidlo `.vzorka` a hneď za ním popis `.popis`.
- **Farby vín:** `web/css/style.css`, pravidlá `#muller` až `#ruby-cabernet` (`--w` farba, `--d` hlbší tón, `--h` linka hladiny).
  Pri novom víne treba pridať jeho `id` aj sem. Na širokej obrazovke je miesto pre 7 bielych, 3 ružové a 2 červené;
  pri inom počte upravte rozloženie v `@media (min-width: 70rem)`.
- **Formulár:** `web/js/formular.js`, odosiela na `/api/contact`. Je oddelený od ostatných skriptov, aby ho ich chyba nezastavila.
- Po zmene textov alebo vín upravte aj `worker/src/site-content.js`, z neho AI čerpá fakty do návrhov odpovedí.
- Po zmene CSS alebo JS zvýšte číslo `?v=` v `index.html`.

## Kontaktný formulár

1. Správa prejde overením Cloudflare Turnstile a uloží sa do D1 (`bockovino-contacts-db`).
2. Vinárstvu prídu dva maily: samotná správa a návrh odpovede od AI.
3. Na mail stačí odpovedať. „ok“ alebo „odošli“ pošle návrh zákazníkovi, iný text návrh upraví a príde nový.
4. Keď zákazník odpovie, konverzácia pokračuje rovnako. Bez schválenia zákazníkovi nič neodíde.

Maily chodia z `vino+<kód>@grapestack.sk`. Adresa `contact@grapestack.sk` patrí workeru GrapeStacku, preto má vinárstvo
v Cloudflare Email Routing vlastné pravidlo `vino@grapestack.sk` → worker `bockovino2026`.
Schvaľovať môžu len adresy z `CONTACT_EMAIL_TO` a `ADMIN_REPLY_EMAILS`.

Testy: `npm test` v priečinku `worker/`. Poštu ani AI naozaj nevolajú.

Tajné nastavenia workera (`wrangler secret put <NÁZOV>`): `CONTACT_EMAIL_TO`, `ADMIN_REPLY_EMAILS` (čiarkou oddelené),
`SMTP2GO_API_KEY`, `OPENROUTER_API_KEY`, `TURNSTILE_SECRET_KEY`. Repozitár je verejný, súkromné adresy doň nepatria.
Tajné nastavenia GitHubu: `CLOUDFLARE_ACCOUNT_ID` a `CLOUDFLARE_API_TOKEN` s právami na Workers, Workers Routes a D1.

Turnstile má vinárstvo vlastný widget s doménou `www.bockovino.sk`. Jeho sitekey je vo `worker/wrangler.toml`.

## Mapy

`python3 tools/mapa.py` stiahne údaje z OpenStreetMap a prekreslí `web/assets/mapa-vinice.svg` a `web/assets/mapa-obec.svg`.
Údaje © prispievatelia OpenStreetMap (ODbL), uvedenie zdroja pri mapách musí zostať.

## Podklady

`docs/podklady/` obsahuje pôvodné logo, monogram a portrét. `web/assets/logo.svg` je prekreslené podľa pôvodného PNG.
Fakty o vinárstve sú v `docs/knowledge_base.md`. Písmo Grenze má licenciu SIL OFL (`web/assets/fonts/OFL.txt`).
