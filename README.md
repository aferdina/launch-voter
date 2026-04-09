# adago Lunch Voter 🍽️

Ein tägliches Abstimmungstool für das adago Team in Mannheim/Ingelheim.

## Features
- **Tägliche Abstimmung** — jeder kann einmal pro Tag voten
- **KI-Rotation** — Algorithmus priorisiert Restaurants die lange nicht besucht wurden
- **Google Maps Integration** — direkter Link für jedes Restaurant
- **Verlauf & Statistiken** — wer war wie oft wo?
- **Persistenz** — localStorage speichert Verlauf und Votes

## Lokale Entwicklung

```bash
npm install
npm run dev
```

## Deployment via AWS Amplify

1. GitHub Repo erstellen und Code pushen
2. In AWS Amplify: "New App" → "Host web app"
3. GitHub verbinden → Repository auswählen
4. Branch: `main`
5. Build-Einstellungen: `amplify.yml` wird automatisch erkannt
6. Deploy!

Die App wird bei jedem Push auf `main` automatisch neu gebaut.

## Restaurants anpassen

In `src/App.jsx` → `DEFAULT_RESTAURANTS` Array anpassen:

```js
{ id: 7, name: 'Neues Restaurant', cuisine: 'Deutsch', mapsQuery: 'Restaurant+Mannheim' }
```

## Scoring-Algorithmus

```
score = daysAgo × 10 - visitCount × 5 + random(8)
```

Restaurants die lange nicht besucht wurden bekommen einen höheren Score → höhere Wahrscheinlichkeit empfohlen zu werden.
