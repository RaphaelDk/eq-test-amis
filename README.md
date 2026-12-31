# Quotient Empathique (EQ) — Site multi-participants

Application web prête à être publiée en ligne pour faire passer le test **EQ-60** (Baron-Cohen & Wheelwright, 2004 ; adaptation française L. Weiner & J. Henry, 2007) entre amis depuis n'importe quel navigateur (téléphone ou ordinateur).

## Deux façons de la mettre en ligne

### Option 1 — Vrai classement partagé en direct (recommandé)
Déployez sur **Render**, **Railway** ou **Fly.io** : chaque ami ouvre le même lien, répond, et le classement se met à jour automatiquement pour tout le monde.
- Aucune dépendance npm à installer (`node server.js` fonctionne nativement avec Node 18+).
- Le serveur recalcule et vérifie les scores EQ sur `/api/participants`.
- Sur **Render** : créez un *Web Service* depuis ce dépôt GitHub (ou utilisez `render.yaml`), puis partagez le lien `https://...onrender.com`.

> Note : sur le plan gratuit Render, le système de fichiers est éphémère lors des redémarrages (utilisez le bouton *Exporter JSON* pour garder une sauvegarde si besoin).

### Option 2 — Hébergement statique gratuit (GitHub Pages / Netlify)
Servez simplement le dossier `public/` (ou copiez `public/index.html` à la racine). L'application détecte automatiquement l'absence de serveur et bascule en mode local avec partage par **codes `EQ1:...`** ou **liens d'import `?data=EQ1:...`**.

## Lancer en local

```bash
npm start
# Puis ouvrir http://localhost:3000
```

## Disclaimer
Ce questionnaire mesure l'empathie sur 0–80 à titre ludique et informatif. Il ne s'agit pas d'un diagnostic médical d'autisme. L'indice en `%` correspond à l'échelle inversée `(80 - EQ) / 80`.
