# Revue finale — « 3 contre 3 et finitions » (1d70642..b030102)

Relecteur : opus, revue en lecture seule de toute la branche `feat/3v3-finitions` (10 commits, 45 fichiers, +4148 / −526).
Référence : spec `docs/superpowers/specs/2026-12-07-volley-club-3v3-finitions-design.md` (autorité), plan `docs/superpowers/plans/2026-12-07-volley-club-3v3-finitions.md` (contraintes globales, Rulings 1 à 9, points de vigilance 1 à 5), journal `progress.md`.
J'ai fait la revue en trois passes : simulation (`src/sim/**`), frame et carte du geste (`src/frame.ts`, `src/ui/*`), puis audio, réglages, `main.ts` et build/docs.

## Vérifications exécutées

| Commande | Résultat |
|---|---|
| `git diff 1d70642 b030102 -- tests/scenarios/golden.test.ts` | **vide** (0 ligne) |
| `npm test` | **31 fichiers, 770 tests, 770 passés** (25,9 s). Le golden est inclus. Le chiffre « 770 » de la doc est juste. |
| `npm run typecheck` | OK, aucune erreur |
| `npm run build` | OK, **aucun avertissement** (ni `(!)`, ni `warning`, ni `deprecated`). `dist/assets/three-*.js` 544,65 kB (gzip 134,72), `index-*.js` 92,57 kB, CSS 9,82 kB. |
| `grep Math.random / three / document / window` dans `src/sim` | rien |
| « 2 » en dur pour le nombre de joueurs | rien dans `src/sim`, `src/frame.ts`, `src/audio`, `src/ui` (les `=== 2` restants comptent des **touches**, et `settings.ts:43` valide les valeurs autorisées 2 ou 3) |
| `src/sim/types.ts` | uniquement des ajouts : `RallyState.firstToucherId`, `PressBreakdown`, `WhiffCause`, l'événement `press`, `whiff.cause?` |

## Strengths

- **Non-régression 2v2 bien gardée.** Tout changement de comportement est derrière `playersPerTeam >= 3` (`touch.ts:102`, `decisions.ts:299`), et le reste est neutre par construction en 2v2 : `setTargetPlayer` (`touch.ts:431-446`) renvoie l'unique coéquipier dans les deux branches, l'attaquant en `attacking` (`decisions.ts:163`) n'a qu'un candidat, et l'ensemble des « autres » en `setting` est vide. `golden.test.ts` est intact et passe.
- **Ruling 1 propre.** Une seule `opposingAttacker` (`touch.ts:97`), réexportée par `decisions.ts:35`. La copie supprimée et l'originale avaient bien la même règle (premier minimum strict, même filtre).
- **Postes de défense lisibles et testés.** `defenseSlots` / `assignSlots` (`decisions.ts:218-262`) suivent la spec § 3.4 à la lettre : permutations dans l'ordre lexicographique, égalité résolue par id, décalage du poste n° 2 vers +2 si `ax = 0`. Toutes les valeurs sont dans `TUNING.ai.defenseSlots`. La sonde par tick de `matches3v3.test.ts` vérifie le critère § 1.2-2 (1,5 m) sur 5 matchs complets, ce qui protège réellement l'anti-objectif « joueur planté ».
- **`evaluatePress` / `press`.** La nouvelle forme garde **exactement** les nombres d'avant (Ruling 4). `press` est poussé avant `touch` / `whiff` dans les 4 points d'appui, sans tirage ni mutation : le golden le confirme.
- **Appariement de la carte (`frame.ts:274-298`).** Le remplacement au `press` suivant, la vérification du geste, l'oubli au changement de phase et la consommation après le résultat sont simples et couvrent les vigilances 2 et le cas attaque→contre. La règle `humanDiving && e.cause === undefined` évite qu'un contre manqué soit pris pour un raté de plongeon.
- **Horloge de jeu (Ruling 7).** `gameTime` n'avance que hors pause, et la carte ne s'efface plus pendant la pause.
- **Moteur audio défensif.** Chaque méthode a son `try`, les promesses `resume`/`suspend` sont absorbées, un contexte fermé est oublié, et le graphe qui échoue libère son contexte. La variante en suite de Weyl évite la répétition à l'identique sans toucher la simulation.
- **Réglages.** Validation champ par champ, un `storage` `null`, un `getItem` qui lève ou un `setItem` qui lève sont tous absorbés (vigilance 3).
- **Build.** `codeSplitting.groups` est l'option non dépréciée de Rolldown, et le seuil de 600 ko suit la règle du plan (taille mesurée arrondie à la centaine supérieure, avec un commentaire).

## Issues

### Critical (Must Fix)

Aucune.

### Important (Should Fix)

1. **Touche M inopérante sur clavier AZERTY** (Ruling du contrôleur, T5).
   - Fichier : `src/main.ts:183`.
   - Problème : le test `event.code !== 'KeyM'` lit la position physique QWERTY. Sur AZERTY, la touche marquée M a le code `Semicolon`, et c'est la touche « , » qui coupe le son. L'utilisateur est francophone, et le projet étiquette ses touches en AZERTY (ZQSD, A / E).
   - Impact : le critère § 1.2-4 (« la touche M coupe ou rétablit le son ») échoue pour l'utilisateur principal.
   - Correction : accepter `event.key === 'm' || event.key === 'M'` en plus de `code === 'KeyM'`. Le mieux est de passer par un prédicat pur `isMuteKey(event)` testé (voir la mineure de T5). Effet de bord assumé par le Ruling : sur AZERTY, « , » coupe aussi le son.
2. **`event.repeat` court-circuite `preventDefault`** (T5, « À CORRIGER EN REVUE FINALE »).
   - Fichier : `src/main.ts:183-184`.
   - Problème : si M reste enfoncée alors qu'une liste du menu a le focus, les répétitions ne sont pas bloquées. La liste saute alors sur l'option « Match … », ce que le Ruling 9 et la vigilance 5 interdisent.
   - Correction : tester d'abord la touche et les modificateurs, puis appeler `preventDefault()`, puis `if (event.repeat) return;`, puis basculer.

### Minor (Nice to Have)

1. **Second contreur de la même équipe qui reçoit `blockMissed`** (T2, « À TRIER »).
   - Fichier : `src/sim/phases.ts:217-221`.
   - Problème : `tryBlock` (`:385-403`) n'efface que la `pending` du contreur qui intercepte. Si l'humain saute à côté de l'IA contreuse et que c'est l'IA qui touche, l'humain reçoit à l'atterrissage la carte « RATÉ — Contre manqué », un son de raté et le marqueur « raté », juste après un contre réussi de son équipe. Le cas est plausible en 3v3, et en 2v2 quand l'humain contre aussi.
   - Correction : ne pas émettre si `s.ball.lastTouch` est un `block` de la même équipe avec `tick >= pending.pressTick`. C'est un simple événement en moins, sans tirage ni état : le golden reste identique. Ajouter un test simulation.
   - Verdict : **à corriger**. C'est peu coûteux, et le message est faux du point de vue du joueur.
2. **`play()` sur un contexte suspendu hors pause** (T4).
   - Fichier : `src/audio/synth.ts:435`.
   - Problème : si `resume()` n'a pas abouti (refus du navigateur, ou état `interrupted`), `currentTime` est figé. Les sons sont alors programmés au même instant, puis joués en rafale à la reprise, ce qui va contre l'anti-objectif « sons agaçants ».
   - Correction : ajouter `|| g.ctx.state !== 'running'` à la garde. On perd au pire un son dans les ~16 ms qui suivent une reprise.
   - Verdict : **à corriger**, en une ligne.
3. **CLAUDE.md : la dernière ligne du tableau a 4 cellules pour 3 colonnes.**
   - Fichier : `CLAUDE.md:80`.
   - Correction : `| Revue finale de la branche | **opus** | ✅ fait |`. Passer aussi la tâche 6 à ✅ (Ruling du journal).
4. **package-lock.json : 10 champs `libc` perdus.**
   - Problème : c'est une normalisation de npm 11 (Node 26). `npm ci` sur Linux glibc installe alors aussi les binaires musl optionnels de rolldown et lightningcss. Ce n'est pas bloquant, mais cela crée du bruit de diff au prochain `npm install` fait avec npm 10.
   - Correction : régénérer le fichier avec npm 10.x (Node 22) pour ne garder que l'ajout de `engines`.
5. **documentation-technique.md : deux phrases inexactes.**
   - Fichier : `docs/documentation-technique.md:29`. `firstToucherId` y est décrit « pour la règle des trois touches ». C'est faux : il sert aux rôles, à la cible de passe et à l'attaquant adverse.
   - Fichier : `docs/documentation-technique.md:32`. Le texte dit que les réglages sont « écrits à chaque changement ». En réalité, les options du menu sont écrites au clic sur « Jouer », et seuls le volume et la coupure le sont immédiatement (spec § 6.1).
   - Fichier : `docs/documentation-technique.md:4`. « CI verts » ne peut pas encore être constaté, puisque la branche n'a pas tourné sur GitHub. À vérifier après le push.
6. **Raté de plongeon sans cause.**
   - Fichier : `src/ui/pressCard.ts:89-90`.
   - Problème : la carte affiche « RATÉ » avec l'étiquette plongeon, mais sans cause, ce qui contredit à la lettre le critère § 1.2-5 (« un RATÉ a toujours une cause »).
   - Ce n'est pas un défaut : la spec § 5.2 garde volontairement l'explication neutre du plongeon. Je le signale pour que l'écart soit assumé. Option future : une cause « Plongeon trop court ».
7. **Échap et Start ne passent pas par `unlock()`** (spec § 4.1 : « créé ou repris … à chaque sortie de pause »).
   - Problème : ces deux chemins passent par `synth.setPaused(false)` dans la frame (`main.ts:228`), qui appelle `ctx.resume()` hors du gestionnaire d'événement. Ce n'est pas bloquant, car le contexte a déjà été débloqué au clic sur « Jouer » et l'activation reste acquise dans Chrome et Firefox.
   - À vérifier à l'oreille dans Safari (déjà dans la liste manuelle de Macalamar).
8. **Toutes les IA contreuses produisent un « fsst » à l'atterrissage de chaque contre manqué, pour les deux équipes.** C'est conforme à la spec (§ 5.2 et § 4.2), mais fréquent. À écouter pendant le test manuel, et à baisser (`intensity` du whiff `blockMissed`) si c'est agaçant.

## Tri des mineures différées du journal

| Origine | Mineure | Verdict |
|---|---|---|
| T1 | Ruling 2, 1re puce sans test (couvreur 3v3 en `setting`/`attacking`) | **keep** : code relu (`decisions.ts:273-275` renvoie le centre du couloir hors `defending`/`covering`), le 2v2 est protégé par le golden. Un test reste souhaitable plus tard. |
| T1 | `defenderPositionN` recalcule par défenseur | **keep** (coût négligeable, k ≤ 3) |
| T1 | Duplication dans `matches3v3.test.ts` | **keep** |
| T1 | Littéral `>= 3` (`touch.ts:102`, `decisions.ts:299`) | **keep** |
| T1 | Écart minimal mesuré à 1,500 m pile, sans commentaire | **keep** (déterministe, et le seuil est strict `<`) |
| T2 | Marqueur « raté » pour `blockMissed` (`markers.ts:227`) | **keep** (Ruling) |
| T2 | **À TRIER** : 2e contreur de la même équipe → `blockMissed` | **fix** (Minor 1 ci-dessus) |
| T2 | Contre de qualité nulle → `blockMissed` sans test | **keep** (Ruling ; la carte reste juste) |
| T2 | Filtre `blockMissed` de `players.ts:200` sans test | **keep** (vérification visuelle) |
| T2 | Forme (spread dans un ternaire, alias `quality`) | **keep** |
| T3 | Paramètre `now` mort dans `advanceFrame` (`frame.ts:313`) | **keep** (Ruling ; documenté, le retirer toucherait ~150 appels de test) |
| T3 | `const R` locaux redondants dans `frame.test.ts` | **keep** |
| T3 | Raté de plongeon déduit de `PlayerState.dive` | **keep** (garde `cause === undefined` ajoutée ; voir aussi Minor 6) |
| T4 | `synth.test.ts:288-301` finit par `expect(true)` | **keep** (la vigilance 4 est couverte par les tests « fabrique null / qui lève ») |
| T4 | `clamp01` dupliqué, sans garde NaN dans synth | **keep** (`setVolume` filtre NaN, et `sounds.ts` borne les intensités) |
| T4 | `play()` sans garde sur un contexte suspendu | **fix** (Minor 2, une ligne) |
| T4 | `unlock()` en pause re-suspend | **keep** (tous les appelants font `setPaused(false)` avant `unlock()`) |
| T4 | `synth.ts` de 479 lignes | **keep** |
| T5 | **À CORRIGER** : `event.repeat` avant `preventDefault` (`main.ts:183`) | **fix** (Important 2) |
| T5 | **Ruling** : M sur AZERTY via `event.key` | **fix** (Important 1) |
| T5 | Duplication FORMATS/DIFFICULTIES entre `menu.ts` et `settings.ts` | **keep** |
| T5 | `<div>` dans un `<label>` (`menu.ts:124-126`) | **keep** (rendu correct dans tous les navigateurs) |
| T5 | Pas de test du prédicat M | **fix** (avec Important 1 : `isMuteKey` pur et testé, AZERTY et QWERTY, modificateurs) |
| T5 | Titre « non fini » de `settings.test.ts:78,83` | **keep** |
| T5 | Volume arrondi au pas du curseur | **keep** (inaudible) |
| T5 | `setPaused(false)` relance `resume()` à chaque frame | **keep** (inoffensif, et sert de nouvel essai) |
| T6 | **À CORRIGER** : `package-lock.json` a perdu ses `libc` | **fix** (Minor 4) |
| T6 | **À CORRIGER** : CLAUDE.md, ligne à 4 cellules | **fix** (Minor 3 ; statuts à ✅) |
| T6 | Suggestion 2 réduite, suggestion 4 sans source | **keep** |
| T6 | `tester-et-heberger.md` sans sons, 3v3 ni M dans « à vérifier » ; « environ 25 s » | **keep** (25,9 s mesurées : le chiffre est juste) |
| T6 | `ci.yml` sans `permissions: contents: read` | **keep** (aucun secret, job en lecture ; durcissement optionnel) |

## Cohérence des interfaces entre tâches

- **`PressBreakdown` / `WhiffCause` / `press`** : `types.ts` → `touch.ts` (`PressEvaluation`) → `phases.ts` (`pressEvent`) → `frame.ts` (`pendingPress`, `LastPressView.breakdown`) → `texts.ts` (`missReasonText`, `hintText`, `pressCauseText`) → `pressCard.ts`. Les noms et les formes sont identiques de bout en bout. `soundsFor` ignore `press` explicitement. OK.
- **`LastPressView`** : conforme au Ruling 6 (`tier, breakdown, whiff, whiffCause, dive, at`). `at` et `HudView.now` sont en `gameTime`. OK.
- **`SoundCue`** : `{ kind, intensity }` sans `variant` (Ruling 8). Le compteur est interne à `createSynth`. `matchEnd` en IA contre IA donne `matchLost`. OK.
- **`Settings`** : les champs, les défauts et la clé `volley-club:settings:v1` sont conformes au § 6.1. Le menu est pré-rempli, et `onPlay` / `onAudio` / `setMuted` sont câblés. OK.
- **API `Synth` et son câblage dans `main.ts`** :
  - `unlock()` n'est appelé que dans `startMatch` (clic « Jouer » / « Rejouer ») et `resume()` (bouton « Reprendre », clic sur le canvas) : uniquement dans des gestes de l'utilisateur. OK.
  - `setPaused` est appelé à chaque frame avec `s.paused`, ce qui couvre Échap, Start, la perte de capture, le bouton et le clic. `pauseNow` (blur, onglet caché) appelle `setPaused(true)` tout de suite. Sans session, c'est `setPaused(false)`. OK.
  - `play(soundsFor(overlay.events, humanTeamOf(s)))` est appelé une fois par frame, et les événements sont vidés à chaque frame (`frame.ts:382`). En pause, il n'y a ni step ni événement. OK.

## Recommendations

- Faire la vague de correction en un seul commit `fix:` : Important 1-2 (avec `isMuteKey` testé), Minor 1 (avec un test simulation et le golden re-vérifié), Minor 2, puis la doc (Minor 3 et 5) et `package-lock.json` (Minor 4).
- Après le push, vérifier que la CI GitHub passe vraiment avant d'écrire « CI verts ».
- Recopier `progress.md` dans `docs/superpowers/progress/` : la copie versionnée s'arrête avant la revue de la tâche 6.
- Écoute manuelle (déjà listée pour Macalamar) : niveau et fréquence du « fsst » des contres manqués, M sur AZERTY après correction, Safari pour la reprise par Échap.

## Declined to judge

- Le choix des fréquences, enveloppes et niveaux des sons (`synth.ts` « voix ») : la spec § 7 le laisse au constructeur, et il se juge à l'oreille.
- Le ressenti des postes de défense et des rôles à trois en jeu réel : seule la mesure par scénario est possible ici. Elle passe (≥ 40 %, ≥ 1,5 m).
- Le rendu DOM de la carte (animation pop, « Contre manqué » à l'écran) et de la minimap 3v3 : la vérification manuelle est déjà listée par le contrôleur.
- Le comportement Safari et Firefox de `AudioContext.resume()` hors geste : je ne peux pas le vérifier ici (Minor 7).
- La portée N > 3 (`permutations(4)`, plus de 3 défenseurs) : le menu et `Settings` limitent à 2 ou 3, donc c'est hors périmètre.

## Assessment

**Ready to merge? With fixes**

**Reasoning :** la branche remplit les critères § 1.2. Le golden est intact et vert, la simulation est pure, `types.ts` n'a que des ajouts, et les tests (770), le typecheck et le build passent sans avertissement. Les interfaces entre tâches sont cohérentes. Deux défauts importants touchent la touche M (AZERTY, répétition sans `preventDefault`) et la rendent peu fiable pour l'utilisateur. S'y ajoutent quatre petites corrections peu coûteuses (2e contreur, garde de `play`, CLAUDE.md, lockfile) et deux phrases de doc à rectifier avant le merge.
