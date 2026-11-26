# Arena Brawl (prototype)

Jeu de combat 2D multijoueur, serveur autoritaire (Node + WebSocket), client navigateur.

## Lancer en local
```
npm install
npm start        # http://localhost:3000
```
Ouvre 2 onglets : un crée le salon, l'autre rejoint avec le code. Seul dans un salon = mode entraînement (pas de fin de partie).

## Contrôles (modifiables dans le menu « Touches »)
Clic droit : attaque • Clic gauche maintenu : protection • Q/D (ou flèches) : bouger • Z/Espace : sauter • 1/2/3 : capacités • R : ultime

## Ajouter un personnage
1. Copie `characters/barman.js` → `characters/monperso.js`, change `id`, stats et capacités.
2. Mets sprites et sons dans `public/assets/monperso/` (tous optionnels).
3. Redémarre : il apparaît dans le choix de personnage du salon.

## Parties custom
L'hôte choisit la map, le nombre max de joueurs, ou colle un JSON de map :
`{"w":1600,"h":900,"platforms":[{"x":0,"y":820,"w":1600,"h":80}]}`

## Héberger gratuitement
Le jeu a besoin de WebSocket et d'un processus Node qui reste actif : **pas** Vercel/Netlify/Cloudflare Pages.
Option simple : **Render** (web service gratuit) → connecte ton dépôt GitHub, Build `npm install`, Start `npm start`.
Limite : le service s'endort après ~15 min sans visite, réveil ~1 min.
