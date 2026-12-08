# Volley Club — documentation technique (V1, V1.1 et 3 contre 3 avec finitions)

## Vue d'ensemble
Beach-volley 3D dans le navigateur (TypeScript strict, Vite 8, Three.js, Vitest 5). 778 tests (32 fichiers), typecheck et build passent en local ; la CI lance typecheck, tests et build à chaque push et pull request. Node `≥ 22.12` (`engines` dans `package.json`, `.nvmrc` à 22).
La simulation est pure et déterministe ; le rendu, l'interface, les effets d'impact et les sons la consomment.

## Architecture
| Dossier | Rôle |
|---|---|
| `src/sim/` | Simulation pure à 60 Hz : balle (`ball.ts`), joueurs (`player.ts`), règles (`rules.ts`), gestes et qualité (`touch.ts`), phases du match (`phases.ts`), boucle `step()` (`simulation.ts`), `tuning.ts` (tous les réglages), `rng.ts` (seul aléatoire). Ni `three`, ni DOM, ni `Math.random`. |
| `src/sim/ai/` | IA par rôles, 3 niveaux (facile / normal / difficile), à 2 ou 3 joueurs par équipe. |
| `src/audio/` | Sons, sans aucun fichier audio. `sounds.ts` : traduction pure des événements en indications de son (`SoundCue`). `synth.ts` : moteur Web Audio (oscillateurs, bruit filtré, enveloppes), créé à la première interaction, qui ne lève jamais. |
| `src/fx/` | Moteur d'impact pur : arrêts sur image, ralentis, vibration de caméra, bruit seedé, mode « mouvement réduit ». Produit un `FxFrame { timeScale, shake }`. |
| `src/input/` | Clavier et manette, périphérique actif. |
| `src/render/` | Scène Three.js cartoon (matériaux toon + contours, `toon.ts`), caméra avec vibration, marqueurs, textes flottants (police Fredoka). Les animations avancent au temps de jeu (`dt × timeScale`). |
| `src/ui/` | ATH DOM : bandeau du geste attendu, carte du dernier geste (`pressCard.ts`), mini-carte portrait, menu (équipes, volume, aimantation), aimantation (`assist.ts`), textes. `settings.ts` : réglages et leur stockage. |
| `src/frame.ts` | Logique d'une frame, pure et testée : pause, fx, aimantation, verrou d'appui, carte du geste. `main.ts` ne fait que le câblage (DOM, son, touche M). |
| `tests/scenarios/` | Matchs IA contre IA (séquences complètes, difficile vs facile, déterminisme, 3 contre 3) et golden 2 contre 2 (non-régression). |

## Ce qui a été fait
- **V1** (tâches 1 à 11 + revue finale) : simulation, règles, gestes contextuels, IA, rendu, menu/HUD, réglage par scénarios, corrections de la revue finale (diagonale clavier, anneau de timing, contre IA imparfait).
- **V1.1** « Lisibilité et impact » :
  - impact : `src/fx/`, rendu au temps de jeu, vibration de caméra ;
  - lisibilité : geste attendu, carte « pourquoi raté », mini-carte, périphérique actif ;
  - confort : aimantation de `move` (jamais `aim`), fenêtres élargies (timing parfait 5 ticks / max 18 ; portée parfaite 0,45 m / max 1,5 m) ;
  - IA recalée : 64 % de séquences complètes, qualité moyenne 0,70 / 0,84 / 0,94 (facile / normal / difficile), difficile bat facile 5/5 ;
  - style : cartoon, police Fredoka (OFL) dans `public/fonts/`.
- **3 contre 3 et finitions** (`docs/superpowers/specs/2026-12-07-volley-club-3v3-finitions-design.md`) :
  - **mode 3 contre 3** : `RallyState.firstToucherId` (premier toucheur de l'équipe : il sert aux rôles à trois, à la cible de la passe et au choix de l'attaquant adverse, pas à la règle des trois touches) ; rôles d'équipe à N joueurs dans `src/sim/ai/decisions.ts` ; postes de défense `TUNING.ai.defenseSlots` (réglages des postes en situation de défense, sans effet en 2 contre 2) ; l'humain receveur garde sa charge d'attaque pendant toute la troisième touche ;
  - **carte du geste calculée par la simulation** : la simulation émet un événement `press` (type `GameEvent`) au tick de l'appui, avec son détail `PressBreakdown` (placement, timing, distance, écart en ticks). La carte est construite à partir de cet événement : elle n'estime plus la position après coup, et `explainPress` a disparu. Un `whiff` porte une cause (`WhiffCause` : `ballChanged` ou `blockMissed`) ; une touche notée sous 0,3 affiche toujours un indice. L'horloge de la carte est le temps de jeu (`Session.gameTime`), qui n'avance pas en pause ;
  - **sons synthétisés** : `src/audio/` (voir l'architecture). Le son est coupé ou rétabli avec la touche M à tout moment (menu, match, pause, fin de match) ; `preventDefault` empêche une liste du menu qui a le focus de changer de sélection ;
  - **réglages enregistrés** : `src/ui/settings.ts`, clé `volley-club:settings:v1` dans `localStorage`. Les réglages sont lus au démarrage. Les options du menu sont enregistrées au clic sur « Jouer » ; seuls le volume et la coupure du son le sont immédiatement, à chaque changement. Un JSON corrompu ou un champ invalide reprend la valeur par défaut de ce champ ; un stockage absent ou qui lève (navigation privée, quota plein) laisse le jeu démarrer avec les défauts, sans exception ;
  - **build et CI** : `base: './'` (hébergement dans un sous-dossier) ; `three` dans son propre chunk via `build.rolldownOptions.output.codeSplitting` (option non dépréciée de Vite 8, qui utilise Rolldown) ; `chunkSizeWarningLimit` à 600 ko, car le chunk `three` mesure environ 545 ko minifiés ; le build ne produit aucun avertissement. `.github/workflows/ci.yml` lance `npm ci`, `npm run typecheck`, `npm test` et `npm run build` sur chaque push et pull request, avec Node 22.
- Le journal `docs/superpowers/progress/` détaille décisions (Ruling) et mineures.

## Limites connues
- Le bundle de jeu reste lourd à cause de Three.js (environ 545 ko minifiés dans un chunk séparé, 135 ko gzip).
- `HINT_THRESHOLD` (`src/ui/texts.ts`) hors `TUNING` ; aimantation du contre qui colle au filet ; une touche maintenue bloque la bascule vers la manette.
- Non vérifié à la main : pause sur blur/visibilitychange, manette, bandeau « à portée » en capture, mise en page ≤ 760 px, ressenti réel des fenêtres et du contre.
- Non vérifié à la main (3 contre 3 et sons) : le ressenti des postes de défense et des rôles à trois, la qualité des sons à l'écoute (volume, longueur, pas d'effet désagréable), et la touche M quand une liste du menu a le focus.

## Suggestions pour la suite
1. **Playtest humain** : régler `TUNING.touch`, `assist`, `fx`, `ai.defenseSlots` et le volume par défaut au ressenti ; ajuster `block.halfWidth` (~0,4) si le contre domine.
2. Gameplay : service varié, difficulté adaptative.
3. Multijoueur local (2 manettes) : la simulation est déjà paramétrée par `playersPerTeam` et ids.
4. Qualité : tests DOM du HUD/menu, e2e Playwright, couverture de la carte du geste sur tous les gestes.
5. Déploiement : hébergement statique (voir `docs/tester-et-heberger.md`), PWA.
6. Accessibilité : `aria-live`, options daltonisme.
