# Geländeplaner

Web-App zur Planung eines Festivalgeländes auf dem Luftbild. Konzept und Etappenplan: [docs/PLAN.md](docs/PLAN.md).

## Entwicklung

```bash
npm install
npm run dev        # Dev-Server auf http://localhost:5173/
npm run test       # Unit-Tests (Vitest)
npm run test:e2e   # Ablauf-Tests (Playwright; einmalig: npx playwright install chromium)
npm run lint
npm run build      # Produktions-Build nach dist/
```

## Veröffentlichung

Jeder Push auf `main` baut, testet und veröffentlicht die App über GitHub Actions auf GitHub Pages.
Einmalig im Repository unter *Settings → Pages → Build and deployment → Source* „GitHub Actions“ wählen.
Für die Cloud die Repository-Variablen `SUPABASE_URL` und `SUPABASE_KEY` setzen (siehe [docs/SUPABASE.md](docs/SUPABASE.md)).

## Daten und Lizenzen

- Luftbild: © LGL-BW, [Datenlizenz Deutschland – Namensnennung – Version 2.0](https://www.govdata.de/dl-de/by-2-0), www.lgl-bw.de
- Ersatzkarte: © OpenStreetMap-Mitwirkende
- Projekte liegen im Browser (IndexedDB) oder, nach Anmeldung, in Supabase (Einrichtung: [docs/SUPABASE.md](docs/SUPABASE.md)). Sicherung über „Als Datei sichern“ (`.festplan.json`).
