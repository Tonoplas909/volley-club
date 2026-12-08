# Volley Club « 3 contre 3 et finitions » — Plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requis : `subagent-driven-development` (copie du projet, `.claude/skills/`), tâche par tâche. Les étapes utilisent des cases à cocher (`- [ ]`).

**Objectif :** ajouter le mode 3 contre 3, des sons synthétisés, une carte du geste calculée par la simulation, des réglages enregistrés, un build sans avertissement et une CI.

**Architecture :**
- **Rôles à N joueurs :** les fonctions existantes de `src/sim/ai/decisions.ts` et la cible de passe de `src/sim/touch.ts` sont généralisées. Elles s'appuient sur un nouveau champ `RallyState.firstToucherId`. Tout ce qui change de comportement est gardé par `playersPerTeam ≥ 3`, sauf ce qui donne par construction le même résultat en 2v2.
- **Événement `press` :** la simulation émet un `press` (avec le détail de l'évaluation) au tick de l'appui. La frame construit la carte à partir de cet événement, et `explainPress` disparaît.
- **Sons :** une traduction pure, événements → indications de son (`src/audio/sounds.ts`), puis un moteur Web Audio protégé (`src/audio/synth.ts`), branché dans `main.ts`.
- **Réglages :** des fonctions pures (`src/ui/settings.ts`) avec un stockage injecté.

**Stack :** TypeScript strict, Vite 8, Vitest 5, Three.js. Aucune nouvelle dépendance.

**Spec :** `docs/superpowers/specs/2026-12-07-volley-club-3v3-finitions-design.md`. C'est l'autorité, et chaque agent la lit en entier. Les décisions « Ruling » ci-dessous la précisent.

## Contraintes globales

- `src/sim/**` n'importe ni `three` ni le DOM, et n'utilise pas `Math.random`. `step()` ne mute pas l'état reçu. `src/audio/sounds.ts` et `src/ui/settings.ts` sont purs (pas de DOM, pas de Web Audio).
- **Contrat `src/sim/types.ts` :** uniquement des **ajouts** (`RallyState.firstToucherId`, `PressBreakdown`, `WhiffCause`, l'événement `press`, `whiff.cause?`). On ne renomme rien.
- **Non-régression 2v2 :** `tests/scenarios/golden.test.ts` passe **sans aucune modification** à chaque commit. Aucun tirage `rng` ajouté, aucune décision changée en 2v2. Un test existant ne change d'attendu que si le plan le dit (forme du retour de `evaluatePress`, suppression de `explainPress`).
- Aucun « 2 » en dur pour le nombre de joueurs : on utilise `config.playersPerTeam`.
- Les réglages de ressenti vont dans `src/sim/tuning.ts` (`TUNING.ai.defenseSlots`).
- **Textes exacts :**
  - menu : « Équipes », « 2 contre 2 », « 3 contre 3 », « Niveau du coéquipier » (2v2), « Niveau des coéquipiers » (3v3), « Volume », « Coupé » ;
  - ligne de contrôles : `['Son (couper / rétablir)', 'M']` ;
  - causes : « Ballon injouable », « Trop loin », « Trop tôt », « Trop tard », « Ballon déjà joué », « Contre manqué ».
- **Commandes de vérification :** `npm test`, `npm run typecheck` et `npm run build`.
- **Vérification visuelle sans écran** (si disponible sur la machine) : vite en arrière-plan, puis le Playwright global avec le Chromium préinstallé, via `NODE_PATH=$(npm root -g) node script.cjs` et `chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })`. Ne jamais lancer `playwright install`. Si Playwright n'est pas disponible, le dire dans le rapport : le contrôleur fera vérifier à la main.
- **Commits :**
  - branche `feat/3v3-finitions` ;
  - chaque tâche committe uniquement ses fichiers (`git add <fichiers>`) ;
  - restaurer `package-lock.json` si `npm install` l'a modifié, sauf à la tâche 6 ;
  - le message se termine par la ligne `Co-Authored-By` du modèle de l'agent.

## Décisions (Ruling) qui précisent la spec

1. **Un seul `opposingAttacker` :** la fonction de `src/sim/touch.ts` est exportée et `decisions.ts` la réexporte (`export { opposingAttacker } from '../touch'`) au lieu de garder sa copie. Les deux copies donnent aujourd'hui le même résultat (premier minimum strict, même filtre).
   - L'ordre devient : attaque en attente, puis la règle 3v3 du § 3.3 de la spec, puis la règle actuelle.
   - La règle 3v3 : `playersPerTeam ≥ 3`, adversaire avec `touches === 2`, `firstToucherId` adversaire, différent du dernier toucheur et à moins de 4 m du filet.
2. **Postes de défense : seulement quand `playersPerTeam ≥ 3`, en situation `defending` ou `covering`, et avec un attaquant adverse identifié.**
   - En 3v3, un `defender` d'une situation `setting` ou `attacking` (couvreur dans sa propre possession) vise `(laneX, s · RECEIVE_DEPTH)`, sans tenir compte de l'attaquant adverse. La spec suppose que c'est déjà le cas, mais `rolePosition` le placerait aujourd'hui en diagonale dès qu'un adversaire est à moins de 4 m du filet.
   - En 2v2, `rolePosition` reste strictement identique.
3. **`firstToucherId` dans `registerTouch` :** `sameTeam ? rally.firstToucherId : playerId`. Le service (`hitServe`) garde `{ ...newRally(), touchingTeam, touches: 0 }`, donc `firstToucherId: null`.
4. **Résultat d'`evaluatePress` :** `{ quality: number | null; breakdown: PressBreakdown }` (type `PressEvaluation`, redéfini).
   - Joueur inconnu ou instant idéal `null` : les quatre champs valent `null`.
   - Service et contre : `placement: 1`, `distance: 0`, `timing` (synchronisation pour le contre), `deltaTicks`, et `quality = timing`.
   - Autres gestes : `distance = pressDistance(...)`, `placement = distance === null ? null : placementScore(distance)`, `timing = timingScore(delta)`, `quality = placement * timing` si les deux sont non nuls, sinon `null`.
   - Les nombres sont **exactement** ceux d'aujourd'hui.
5. **Cause portée par le `whiff` :** `type WhiffCause = 'ballChanged' | 'blockMissed'`, et le `whiff` gagne un champ `cause?: WhiffCause`.
   - `resolvePendingAttacks` met `cause: 'ballChanged'` seulement quand `pending.quality !== null && !sameBall`. Si la qualité est nulle, le détail du `press` suffit.
   - `actPlayer`, en effaçant un contre arrivé à `resolveTick`, émet `{ type: 'whiff', playerId, gesture: 'block', cause: 'blockMissed' }`.
   - `src/render/players.ts` ne relance **pas** d'animation pour un `whiff` dont la cause est `blockMissed`, sinon la pose de contre se rejouerait à l'atterrissage.
6. **Carte du geste.**
   - `LastPressView` devient `{ tier; breakdown: PressBreakdown; whiff: boolean; whiffCause: WhiffCause | null; dive: boolean; at: number }`.
   - Le texte de la cause dépend du **résultat**, pas du palier :
     - un `whiff` affiche `missReasonText(breakdown, whiffCause)`, qui renvoie toujours une chaîne : les causes du § 5.2 dans l'ordre, puis « Ballon manqué » en dernier recours défensif, normalement inatteignable ;
     - une touche (palier `miss` compris) affiche `hintText(breakdown)`. Une touche notée sous 0,3 affiche donc toujours un indice, alors qu'aujourd'hui elle affiche « RATÉ » sans cause.
7. **Horloge de la carte :** `Session.gameTime` (secondes) n'avance que hors pause, de `min(frameDt, MAX_FRAME_DT)`. `LastPressView.at` et `HudView.now` sont en `gameTime`. `HudView.now` ne sert qu'à la carte (`src/ui/hud.ts:171`).
8. **`SoundCue = { kind: SoundKind; intensity: number }`.** La variation (`variant`) est un compteur interne du moteur : c'est le même comportement que la spec, sans champ inutile dans la fonction pure. En IA contre IA (`humanTeam === null`), `matchEnd` donne `matchLost`, comme le point perdu.
9. **Touche M :** écoutée sur `window` (`keydown`, `code === 'KeyM'`, `!event.repeat`) à tout moment. Elle appelle `preventDefault()` pour qu'une liste déroulante du menu qui a le focus ne saute pas sur l'option « Match … ».

## Points de vigilance (Review Focus)

Cas plausibles que la spec n'énumère pas. Chacun a son test (ou sa vérification) dans la tâche indiquée.

1. **Humain receveur en 3v3 :** pendant toute la 3e touche, `whoTakesBall` le désigne à chaque tick, même si un coéquipier IA est plus près du point de frappe. Sinon sa charge d'attaque serait annulée. Tâche 1.
2. **Contre de l'humain dont l'échange finit avant la fin du saut :** le `press` en attente est oublié au changement de phase, et la carte du point suivant ne le reprend jamais. Tâche 3.
3. **Stockage qui lève** (`getItem` ou `setItem` qui jette, navigation privée, quota plein) : le jeu démarre et joue avec les défauts, sans exception. Tâche 5.
4. **Web Audio absent ou création du contexte qui lève :** toutes les méthodes du moteur ne font rien, sans exception. Tâche 4.
5. **Touche M avec le focus sur une liste du menu :** le son bascule et la sélection ne change pas (Ruling 9). C'est une vérification manuelle dans le rapport de la tâche 5 (pas de DOM dans les tests).

## Tâches et modèles

Les implémenteurs passent un par un. Chaque tâche est relue par un agent sonnet. La revue finale est faite par un agent opus.

| # | Tâche | Modèle implémenteur |
|---|---|---|
| 1 | Simulation et IA 3v3 : `firstToucherId`, rôles, passe, attaquant adverse, postes de défense, scénarios 3v3 | **opus** |
| 2 | Simulation : détail d'`evaluatePress`, événement `press`, contre manqué | sonnet |
| 3 | Frame et carte du geste : appariement `press` / résultat, causes, horloge de jeu | sonnet |
| 4 | Sons : `soundsFor` et moteur Web Audio | sonnet |
| 5 | Réglages enregistrés, menu (Équipes, volume, M) et branchement dans `main.ts` | sonnet |
| 6 | Build sans avertissement, Node, CI et documentation | haiku |
| — | Revue finale | **opus** |

---

### Tâche 1 : simulation et IA 3v3

**Fichiers :**
- modifier `src/sim/types.ts`, `src/sim/rules.ts`, `src/sim/touch.ts`, `src/sim/ai/decisions.ts` et `src/sim/tuning.ts` (ajout de `ai.defenseSlots` seulement) ;
- modifier les littéraux de `RallyState` signalés par `npm run typecheck` (dans `src/` et `tests/`) ;
- modifier `tests/scenarios/harness.ts` (rappel optionnel par tick) ;
- tests : `tests/sim/rules.test.ts`, `tests/sim/ai.test.ts`, `tests/sim/touch.test.ts` ; créer `tests/scenarios/matches3v3.test.ts`.

Spec : § 3. Rulings 1 à 3.

**Interfaces :**
- Produit :
  - `RallyState.firstToucherId: number | null` ;
  - `TUNING.ai.defenseSlots = { lineFactor: 0.8, lineDepth: 5, lineMaxX: 3.2, shortDepth: 3, shiftX: 2, minGap: 1.5 }` ;
  - `src/sim/touch.ts` : `export function opposingAttacker(state: GameState, team: TeamId): PlayerState | null` (Ruling 1) ;
  - `src/sim/ai/decisions.ts` :
    - `export function teamSituation(state: GameState, team: TeamId): Situation` (l'actuel `situationOf`, exporté avec son type `Situation`) ;
    - `export function defenseSlots(ax: number, team: TeamId, k: number): Vec2[]`, qui renvoie les `k` premiers postes du § 3.4, décalage du poste n° 2 compris ;
    - `export function assignSlots(players: readonly PlayerState[], slots: readonly Vec2[]): Map<number, Vec2>`. Elle minimise la somme des distances xz sur toutes les permutations ; les permutations sont énumérées dans l'ordre lexicographique des indices de `players` (triés par id), et la première de coût minimal l'emporte.
- `targetPosition`, `whoTakesBall` et `assignRoles` gardent leur signature.

- [ ] **Étape 1 : relever l'état du golden.** `npm test -- golden` doit passer avant toute modification.
- [ ] **Étape 2 : écrire les tests qui échouent.**
  - `registerTouch` :
    - nouvelle possession → `firstToucherId` = le toucheur ;
    - 2e touche de la même équipe → conservé ;
    - touche adverse → remplacé ;
    - `newRally().firstToucherId === null` ;
    - un contre (touche de l'équipe qui contre) fait du contreur le `firstToucherId`.
  - `awardPoint` en 3v3 : sur une suite de points alternés, `serverIndex` de chaque équipe passe par 0, 1, 2, 0.
  - Rôles en 3v3 (`assignRoles`, état construit à la main) :
    - `setting` : un `setter` (le non-toucheur le plus proche de `(0, s·1)`), le dernier toucheur `attacker`, le troisième `defender` ;
    - `attacking` : `attacker` = `firstToucherId` même s'il est plus loin du point de frappe que le troisième joueur ; avec `firstToucherId: null` (état construit à la main), la règle actuelle.
  - `whoTakesBall` en 3v3 (vigilance 1) : l'humain (id 0) a réceptionné, l'IA 1 a fait la passe. À chaque tick jusqu'au tick de frappe idéal, `whoTakesBall(state, 0) === 0`, alors que l'IA 2 est placée plus près du point de frappe.
  - `idealTarget(state, setterId, 'set', aim0)` en 3v3 vise le couloir de `firstToucherId` ; en 2v2, la cible est inchangée.
  - `opposingAttacker` en 3v3 : avec 2 touches adverses, il renvoie `firstToucherId` même si un autre adversaire est plus près du filet ; il renvoie la règle actuelle si `firstToucherId` est à 4 m ou plus du filet. En 2v2, il ignore `firstToucherId`.
  - `defenseSlots` (comparaisons à 1e-9 près, pour ne pas distinguer `0` et `-0`) :
    - `(2, 0, 3)` → `(-1, -6)`, `(1.6, -5)`, `(0, -3)` ;
    - `(0, 0, 2)` → `(0, -6)`, `(2, -5)` (décalage) ;
    - `(0.5, 1, 2)` → `(-0.25, 6)`, `(2, 5)` ;
    - `(-4, 0, 2)` → poste n° 2 à `x = -3.2`.
  - Pour tout `ax` de −4 à 4 par pas de 0,1 et `k = 3`, les postes sont deux à deux à au moins 1,5 m.
  - `assignSlots` : deux joueurs croisés par rapport à deux postes reçoivent chacun le plus proche ; en cas d'égalité, le plus petit id prend le premier poste.
  - `targetPosition` en 3v3 `defending` : les deux `defender` visent deux postes distincts, à au moins 1,5 m l'un de l'autre. En 2v2 `covering`, les deux joueurs visent la même cible qu'aujourd'hui.
  - `tests/scenarios/matches3v3.test.ts`, avec 5 seeds (`SEEDS`), en `config(seed, 'normal', 'normal')` et `playersPerTeam: 3` :
    - chaque match atteint `matchEnd` avant `MAX_TICKS`, avec un score valide ;
    - deux exécutions de la même seed donnent le même `final.tick` et le même `final.score` ;
    - sur les 5 matchs, au moins 40 % des échanges ont une séquence complète ;
    - pour chaque tick (via le rappel du harness) et chaque équipe en `defending` ou `covering` avec `opposingAttacker` non nul, les `targetPosition` des joueurs de rôle `defender` sont deux à deux à au moins 1,5 m.
- [ ] **Étape 3 : `npm test -- rules ai touch matches3v3`.** Attendu : FAIL sur les nouveaux tests.
- [ ] **Étape 4 : implémenter.**
  - `runMatch(config, maxTicks, onTick?: (state: GameState) => void)` appelle `onTick` après chaque `step`.
  - `rolePosition` reçoit les rôles déjà calculés par `targetPosition` (pas de second `assignRoles`).
  - Si un scénario 3v3 n'atteint pas 40 %, on ajuste d'abord les postes (`defenseSlots`) et le placement du couvreur (spec § 3.4, choix laissé au constructeur), jamais une valeur partagée avec le 2v2.
- [ ] **Étape 5 : `npm test`, `npm run typecheck` et `npm run build`.** Attendu : PASS, avec le golden inchangé.
- [ ] **Étape 6 : commit.** `feat(sim): mode 3 contre 3 (premier toucheur, rôles, postes de défense)`.

### Tâche 2 : simulation — détail d'`evaluatePress`, événement `press`, contre manqué

**Fichiers :**
- modifier `src/sim/types.ts`, `src/sim/touch.ts`, `src/sim/phases.ts`, `src/ui/overlay.ts` (`isInReach` seulement) et `src/render/players.ts` (Ruling 5) ;
- tests : `tests/sim/touch.test.ts`, `tests/sim/simulation.test.ts`.

Spec : § 5.2 (simulation), § 5.3. Rulings 4 et 5.

**Interfaces :**
- Consomme : rien de la tâche 1, à part le contrat de `types.ts`.
- Produit, dans `src/sim/types.ts` :

```ts
export type PressBreakdown = {
  placement: number | null; timing: number | null; distance: number | null; deltaTicks: number | null;
};
export type WhiffCause = 'ballChanged' | 'blockMissed';
// GameEvent gagne :
//   | { type: 'press'; playerId: number; gesture: Gesture; quality: number | null; breakdown: PressBreakdown }
// et le whiff devient { type: 'whiff'; playerId: number; gesture: Gesture; cause?: WhiffCause }
```

- Produit, dans `src/sim/touch.ts` : `export type PressEvaluation = { quality: number | null; breakdown: PressBreakdown }`, et `evaluatePress(state, playerId, gesture, charge = 0.5): PressEvaluation` (Ruling 4).
- Émission de `press`, au tick de l'appui et **avant** le `touch` ou le `whiff` du même tick, dans `hitServe`, `playContact`, `playGroundHit` et `startJumpGesture` (attaque, feinte avec le geste `attack`, et contre). Le lancer du service et le plongeon n'émettent pas de `press`.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `evaluatePress` :
    - placement et timing parfaits → `{ quality: 1, breakdown: { placement: 1, timing: 1, distance: 0 (±1e-9), deltaTicks: 0 } }` ;
    - joueur à 2 m → `quality: null`, `placement: null`, `distance ≈ 2` ;
    - `maxTicks + 1` trop tôt → `timing: null` et `deltaTicks === -(maxTicks + 1)` ;
    - ballon qui ne redescend jamais à la hauteur de contact → les quatre champs à `null`.
  - Les tests existants de `evaluatePress` sont réécrits avec la nouvelle forme, et leurs valeurs numériques ne changent pas.
  - Simulation :
    - une réception appuyée hors portée émet, dans le même tick, `press` (`placement: null`) puis `whiff` ;
    - une réception parfaite émet `press` puis `touch`, avec la même `quality` ;
    - un appui d'attaque émet `press` au tick de l'appui, et le `touch` arrive au sommet du saut ;
    - un contre sans interception émet, au tick `resolveTick`, `{ type: 'whiff', gesture: 'block', cause: 'blockMissed' }` ;
    - une attaque bien évaluée dont le ballon a été rejoué avant le sommet émet un `whiff` avec `cause: 'ballChanged'`.
- [ ] **Étape 2 : `npm test -- touch simulation`.** Attendu : FAIL.
- [ ] **Étape 3 : implémenter.** Les appelants de `phases.ts` testent `ev.quality === null` au lieu de `!ev`. `isInReach` teste `.quality !== null`.
- [ ] **Étape 4 : `npm test`, `npm run typecheck` et `npm run build`.** Attendu : PASS, avec le golden inchangé.
- [ ] **Étape 5 : commit.** `feat(sim): détail de l'appui (événement press) et contre manqué`.

### Tâche 3 : frame et carte du geste

**Fichiers :**
- modifier `src/frame.ts`, `src/ui/overlay.ts` (suppression de `explainPress` et de `PressExplanation`), `src/ui/pressCard.ts`, `src/ui/texts.ts` et `src/ui/hud.ts` (commentaire de `now`) ;
- tests : `tests/frame.test.ts`, `tests/ui/texts.test.ts`, `tests/ui/overlay.test.ts` (suppression du bloc `explainPress`).

Spec : § 5.2 (frame, causes, appariement, pause), § 5.3. Rulings 6 et 7.

**Interfaces :**
- Consomme : la tâche 2 (`press`, `PressBreakdown`, `WhiffCause`).
- Produit :
  - `Session.pendingPress: Extract<GameEvent, { type: 'press' }> | null`, qui remplace `pendingExplanation` ;
  - `Session.gameTime: number` (Ruling 7) ;
  - `LastPressView` (Ruling 6) ;
  - `src/ui/texts.ts` :
    - `missReasonText(b: PressBreakdown, cause: WhiffCause | null): string` ;
    - `hintText(b: PressBreakdown): string | null` (même règle qu'aujourd'hui ; `deltaTicks` nul compte comme positif) ;
  - `DIVE_BREAKDOWN` : les quatre champs à `null`.
- Algorithme de `playStep`, après `step`, sur `after.events` dans l'ordre (seulement pour les événements de l'humain) :
  1. `press` → `pendingPress = e` (il remplace le précédent) ;
  2. `touch` ou `whiff` en plongeon (même règle qu'aujourd'hui) → carte du plongeon ;
  3. sinon, `touch` ou `whiff` dont le geste est celui de `pendingPress` → carte construite à partir de `pendingPress.breakdown`, puis `pendingPress = null` ;
  4. sinon → ignoré.

  Enfin, si `after.phase !== before.phase`, `pendingPress = null`. La prédiction de l'appui avant le step (`gestureFor` et `explainPress`) est supprimée.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `missReasonText` :
    - `deltaTicks` nul → « Ballon injouable » ;
    - placement nul → « Trop loin » ;
    - timing nul → « Trop tôt » (`deltaTicks < 0`) ou « Trop tard » ;
    - tout non nul et cause `ballChanged` → « Ballon déjà joué » ;
    - tout non nul et cause `blockMissed` → « Contre manqué ».
  - Frame :
    - la carte affichée reprend **exactement** le `breakdown` du `press` émis par la simulation ;
    - une touche de palier `miss` affiche un indice non nul ;
    - un `press` d'attaque suivi d'un `press` de contre n'est jamais apparié au `whiff` de l'attaque ;
    - vigilance 2 : un contre de l'humain pendant lequel le point se termine ne produit aucune carte, et la touche du point suivant (sans nouvel appui) n'en produit pas non plus ;
    - un contre manqué de l'humain affiche « Contre manqué » ;
    - une pause de 5 s (plus longue que `feedbackSeconds`) juste après une touche : la carte est toujours visible à la reprise (`now - at < feedbackSeconds`) ;
    - les tests actuels qui comparent `pendingExplanation` à `explainPress` sont remplacés par la comparaison avec le `press` de `after.events`.
- [ ] **Étape 2 : `npm test -- frame texts overlay`.** Attendu : FAIL.
- [ ] **Étape 3 : implémenter.** L'affichage debug (`lastQuality`) lit `lastPress.breakdown`.
- [ ] **Étape 4 : `npm test`, `npm run typecheck` et `npm run build`.** Attendu : PASS. `grep -rn "explainPress\|PressExplanation" src tests` ne renvoie rien.
- [ ] **Étape 5 : commit.** `feat(ui): carte du geste calculée par la simulation, causes de raté`.

### Tâche 4 : sons

**Fichiers :**
- créer `src/audio/sounds.ts` et `src/audio/synth.ts` ;
- tests : créer `tests/audio/sounds.test.ts` et `tests/audio/synth.test.ts`.

Spec : § 4.1 à 4.3 (sauf le branchement dans `main.ts`, qui est à la tâche 5). Ruling 8.

**Interfaces :**
- Consomme : `GameEvent` (tâche 2 : `press` ne produit aucun son).
- Produit :
  - `src/audio/sounds.ts` :
    - `export type SoundKind = 'bump' | 'spike' | 'serve' | 'groundHit' | 'block' | 'diveTouch' | 'whiff' | 'dive' | 'net' | 'pointWon' | 'pointLost' | 'setEnd' | 'matchWon' | 'matchLost'` ;
    - `export type SoundCue = { kind: SoundKind; intensity: number }` ;
    - `export function soundsFor(events: readonly GameEvent[], humanTeam: TeamId | null): SoundCue[]`. Un événement donne au plus une indication, dans l'ordre des événements. Les intensités sont celles du tableau du § 4.2, bornées à [0, 1]. Une touche avec `dive` donne `diveTouch`, quel que soit le geste.
  - `src/audio/synth.ts` :
    - `export interface Synth { unlock(): void; play(cues: readonly SoundCue[]): void; setVolume(v: number): void; setMuted(m: boolean): void; setPaused(p: boolean): void }` ;
    - `export function createSynth(makeContext: () => AudioContext | null = defaultContext): Synth`.
    - Le contexte est créé paresseusement dans `unlock()`, ou repris s'il est suspendu.
    - `play` ne fait rien sans contexte, quand le son est coupé ou quand le moteur est en pause.
    - `setPaused(true)` suspend le contexte, et `setPaused(false)` le reprend.
    - Chaque méthode attrape toute exception.
    - Volume par défaut : 0,6. Le sifflet et la foule passent par un gain de 0,5 relatif aux impacts.
    - Compteur de variante interne : ±5 % de hauteur, ±10 % de filtre.
    - `Math.random` est permis ici.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - Une liste vide donne `[]`, et un `press` seul donne `[]`.
  - Chaque type d'événement du § 4.2 donne le bon `kind` (un cas par ligne du tableau).
  - L'intensité de `spike` vaut 0,5 à q = 0 et 1 à q = 1, et croît strictement entre les deux. Celle de `groundHit` vaut 0,8 · (0,5 + 0,5 · q).
  - Point : gagné par `humanTeam` → `pointWon` ; perdu → `pointLost` ; `humanTeam` nul → `pointLost`. Même logique pour `matchWon` et `matchLost`.
  - `synth` (vigilance 4) : avec une fabrique qui renvoie `null`, puis avec une fabrique qui lève, toutes les méthodes s'appellent sans exception.
- [ ] **Étape 2 : `npm test -- audio`.** Attendu : FAIL.
- [ ] **Étape 3 : implémenter.** Les sons restent courts (≤ 300 ms pour les impacts, ≤ 1,5 s pour la foule) et pas agressifs : pas de signal carré brut à plein volume.
- [ ] **Étape 4 : `npm test`, `npm run typecheck` et `npm run build`.** Attendu : PASS.
- [ ] **Étape 5 : commit.** `feat(audio): sons synthétisés (correspondance et moteur Web Audio)`.

### Tâche 5 : réglages enregistrés, menu et branchement

**Fichiers :**
- créer `src/ui/settings.ts` ;
- modifier `src/ui/menu.ts`, `src/ui/texts.ts`, `src/ui/styles.css` (curseur de volume) et `src/main.ts` ;
- tests : créer `tests/ui/settings.test.ts` ; compléter `tests/ui/texts.test.ts`.

Spec : § 3.5, § 3.6, § 4.1 (branchement), § 4.2 (volume, M), § 6.1. Ruling 9.

**Interfaces :**
- Consomme : la tâche 4 (`createSynth`, `soundsFor`).
- Produit :
  - `src/ui/settings.ts` :
    - `export type Settings = { format: MatchFormat; playersPerTeam: 2 | 3; teammate: Difficulty; opponents: Difficulty; assistZone: boolean; magnet: boolean; volume: number; muted: boolean }` ;
    - `export const DEFAULT_SETTINGS: Settings` (valeurs du § 6.1) ;
    - `export const SETTINGS_KEY = 'volley-club:settings:v1'` ;
    - `export function loadSettings(storage: Pick<Storage, 'getItem'> | null): Settings` : chaque champ est validé seul ; `volume` doit être un nombre fini de [0, 1] ;
    - `export function saveSettings(storage: Pick<Storage, 'setItem'> | null, settings: Settings): void`, qui ne lève jamais.
  - `src/ui/texts.ts` :
    - `TEAM_SIZE_LABELS: Record<2 | 3, string>` ;
    - `teammateLevelLabel(playersPerTeam: number): string`.
  - `src/ui/menu.ts` :
    - `createMenu(root, initial: Settings, handlers: { onPlay(config: MatchConfig, settings: Settings): void; onAudio(volume: number, muted: boolean): void }): Menu` ;
    - `Menu` gagne `setMuted(muted: boolean): void`.
  - `src/main.ts` :
    - `safeStorage(): Storage | null` (accès à `localStorage` dans un `try`) ;
    - un seul `Synth` ;
    - `unlock()` dans `startMatch` et dans `resume()` ;
    - à chaque frame : `synth.setPaused(session?.paused ?? false)`, puis `synth.play(soundsFor(overlay.events, humanTeam))` ;
    - touche M (Ruling 9) : bascule la coupure, l'enregistre et met à jour le menu ;
    - `DEFAULT_CONFIG` reste en 2v2.

- [ ] **Étape 1 : écrire les tests qui échouent** (faux stockage en mémoire).
  - Aller-retour complet `saveSettings` puis `loadSettings`.
  - JSON corrompu → `DEFAULT_SETTINGS`.
  - `playersPerTeam: 4`, ou `volume: 2` → défaut pour ce champ seulement.
  - `storage` nul → défauts.
  - Vigilance 3 : un `getItem` qui lève → défauts ; un `setItem` qui lève → aucune exception.
  - `teammateLevelLabel(2) === 'Niveau du coéquipier'`, `teammateLevelLabel(3) === 'Niveau des coéquipiers'`.
- [ ] **Étape 2 : `npm test -- settings texts`.** Attendu : FAIL.
- [ ] **Étape 3 : implémenter.** Le menu se pré-remplit avec les réglages chargés et enregistre au clic sur « Jouer ». Le volume et la coupure sont enregistrés dès qu'ils changent.
- [ ] **Étape 4 : `npm test`, `npm run typecheck` et `npm run build`.** Attendu : PASS.
- [ ] **Étape 5 : vérification manuelle**, notée dans le rapport.
  - Un match 3v3 se lance et se joue jusqu'au bout. La minimap montre 6 points, et l'aide au placement suit le rôle de l'humain (capture d'écran si Playwright est disponible).
  - Liste de contrôle des sons :
    - rien ne joue avant le premier clic ;
    - chaque son est audible ;
    - M coupe et rétablit le son, dans le menu, en match, en pause et à l'écran de fin ;
    - la pause rend muet ;
    - M avec le focus sur une liste du menu ne change pas la sélection (vigilance 5) ;
    - les réglages sont retrouvés après un rechargement.
  - Ce qui n'a pas pu être vérifié sans écran est listé pour le contrôleur.
- [ ] **Étape 6 : commit.** `feat(ui): menu 3 contre 3, volume et réglages enregistrés`.

### Tâche 6 : build, Node, CI et documentation

**Fichiers :**
- modifier `vite.config.ts`, `package.json` et `package-lock.json` (si `npm install --package-lock-only` le change) ;
- créer `.nvmrc` et `.github/workflows/ci.yml` ;
- modifier `README.md`, `docs/documentation-technique.md`, `docs/tester-et-heberger.md` et `CLAUDE.md`.

Spec : § 6.2 et § 6.3.

**Interfaces :** aucune dans le code. Le comportement du jeu ne change pas.

- [ ] **Étape 1 : `vite.config.ts`.**
  - `base: './'` ;
  - `three` dans un chunk séparé, avec l'option que Vite 8.3.4 accepte **sans avertissement de dépréciation** (vérifier dans `node_modules/vite` : `build.rolldownOptions.output.advancedChunks` ou `manualChunks`) ;
  - si le chunk `three` dépasse 500 ko, relever `chunkSizeWarningLimit` à la taille mesurée arrondie à la centaine supérieure, avec un commentaire.
- [ ] **Étape 2 : `npm run build`.** Attendu : aucune ligne d'avertissement (`(!)`, `warning`, `deprecated`) dans la sortie, avec `three` dans son propre fichier de `dist/assets/`.
- [ ] **Étape 3 : Node.**
  - `"engines": { "node": ">=22.12" }` dans `package.json` ;
  - `.nvmrc` contenant `22` ;
  - `npm install --package-lock-only`, puis `npm ci` pour vérifier que l'installation propre marche.
- [ ] **Étape 4 : CI.** `.github/workflows/ci.yml` se déclenche sur `push` et `pull_request`. Un job sur `ubuntu-latest` enchaîne :
  - `actions/checkout@v4` ;
  - `actions/setup-node@v4` avec `node-version: 22` et `cache: npm` ;
  - `npm ci`, `npm run typecheck`, `npm test` et `npm run build`.
- [ ] **Étape 5 : documentation** (spec § 6.3).
  - `README.md` : 3v3, sons et touche M, badge CI `https://github.com/Tonoplas909/volley-club/actions/workflows/ci.yml/badge.svg` ;
  - `docs/documentation-technique.md` : nombre de tests (relevé par `npm test`), `src/audio/`, `settings.ts`, événement `press`, `firstToucherId` et postes de défense ; mise à jour des limites connues et des suggestions ;
  - `docs/tester-et-heberger.md` : nombre de tests, Node 22.12 et `base: './'` déjà en place ;
  - `CLAUDE.md` : un tableau des modèles pour ce chantier (tâches 1 à 6, revue finale) sous le tableau V1, avec le statut « à faire ».
- [ ] **Étape 6 : `npm test`, `npm run typecheck` et `npm run build`.** Attendu : PASS, sans avertissement au build.
- [ ] **Étape 7 : commit.** `chore: build sans avertissement, Node 22.12, CI et documentation`.

### Revue finale (après la tâche 6)

Elle vérifie :
- les critères de réussite de la spec (§ 1.2), en particulier le golden inchangé depuis le début de la branche (`git diff main -- tests/scenarios/golden.test.ts` est vide) ;
- les anti-objectifs (§ 1.4) ;
- les contraintes globales et les décisions (Ruling) de ce plan ;
- les points de vigilance du plan ;
- la cohérence des interfaces entre les tâches (`PressBreakdown`, `LastPressView`, `SoundCue`, `Settings`) ;
- les remarques Minor du journal.
