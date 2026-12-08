# Volley Club

[![CI](https://github.com/Tonoplas909/volley-club/actions/workflows/ci.yml/badge.svg)](https://github.com/Tonoplas909/volley-club/actions/workflows/ci.yml)

Jouer en ligne : https://tonoplas909.github.io/volley-club/ (mis à jour à chaque push sur `main`)

Jeu de volley-ball 3D dans le navigateur. Tu contrôles un personnage en 2 contre 2 ou en 3 contre 3 et tu dois te placer au bon endroit, puis réceptionner, passer et attaquer au bon moment.

**Statut :** V1 jouable (match complet contre l'IA, 3 niveaux de difficulté), mode 3 contre 3, sons synthétisés (touche M pour couper le son), réglages enregistrés d'une visite à l'autre.

## Démarrer

Prérequis : Node.js `≥ 22.12` (la version 22 convient ; voir `.nvmrc`).

```bash
npm install
npm run dev         # puis ouvrir http://localhost:5173
```

Contrôles (clavier et souris · manette) :

| Geste | Touches |
|---|---|
| Déplacement | ZQSD ou flèches · stick gauche |
| Action (servir, passer, attaquer, contrer) | clic gauche · Espace · A ; pendant une attaque, maintenir pour charger le saut, relâcher pour sauter |
| Feinte | clic droit · X |
| Frappe au sol | C · Y |
| Plongeon | Maj · bouton B |
| Visée | attaque : la vue (viseur) · autres gestes : direction tenue |
| Caméra | souris · stick droit · A / E |
| Son (couper / rétablir) | M |
| Pause | Échap · Start |
| Debug et ralenti | F1 |

Les clics ne comptent comme commandes qu'une fois la souris capturée (un premier clic sur le jeu la capture).

Le menu « Équipes » permet de choisir 2 contre 2 ou 3 contre 3, et le volume. Les réglages sont enregistrés dans le navigateur.

Pour tester la version de production et mettre le jeu en ligne gratuitement, voir [docs/tester-et-heberger.md](docs/tester-et-heberger.md).

## Documentation

- Documentation technique : [docs/documentation-technique.md](docs/documentation-technique.md)
- Spécification V1 : [docs/superpowers/specs/2026-10-19-volley-club-design.md](docs/superpowers/specs/2026-10-19-volley-club-design.md)
- Plan d'implémentation : [docs/superpowers/plans/2026-10-19-volley-club-v1.md](docs/superpowers/plans/2026-10-19-volley-club-v1.md)
- Journal d'avancement : [docs/superpowers/progress/2026-10-19-volley-club-v1-ledger.md](docs/superpowers/progress/2026-10-19-volley-club-v1-ledger.md)
- Stack : TypeScript, Vite, Three.js, Vitest
