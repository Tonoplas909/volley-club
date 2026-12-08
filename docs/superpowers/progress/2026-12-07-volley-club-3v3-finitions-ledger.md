# SDD ledger — plan: docs/superpowers/plans/2026-12-07-volley-club-3v3-finitions.md

Spec : docs/superpowers/specs/2026-12-07-volley-club-3v3-finitions-design.md (validée le 2026-12-07).
Branche : feat/3v3-finitions. Base de la branche : 1b23bf0 (merge-base main = 1d70642).

## Pré-vol : table des conflits

| Paire / tâche | Produit → consommé | Constat |
|---|---|---|
| T1 ↔ T2 `src/sim/types.ts` | T1 ajoute `RallyState.firstToucherId` ; T2 ajoute `PressBreakdown`, `WhiffCause`, `press`, `whiff.cause?` | Ajouts disjoints, pas de conflit |
| T1 ↔ T2 `src/sim/touch.ts` | T1 exporte `opposingAttacker`, change `setTargetPlayer` ; T2 change `evaluatePress` | Fonctions disjointes |
| T2 ↔ T3 `src/ui/overlay.ts` | T2 adapte `isInReach` ; T3 supprime `explainPress`/`PressExplanation` | Zones disjointes |
| T2 → T3 | `press`, `PressBreakdown`, `WhiffCause` | Noms identiques dans les deux tâches |
| T2 → T4 | `GameEvent` (`press` sans son, `whiff.cause`) | OK |
| T3 ↔ T5 `src/ui/texts.ts` | T3 `missReasonText`/`hintText` ; T5 `TEAM_SIZE_LABELS`, `teammateLevelLabel` | Disjoints |
| T4 → T5 | `createSynth`, `Synth`, `soundsFor`, `SoundCue` | Signatures identiques |
| T5 → T6 | `src/ui/settings.ts`, `src/audio/` décrits dans la doc | OK |
| T1 (cohérence interne) | tests ↔ `defenseSlots`/`assignSlots`/`teamSituation` | Valeurs de test recalculées par le contrôleur : cohérentes avec § 3.4 |
| T2 (cohérence interne) | tests ↔ Ruling 4/5 | OK |
| T3 (cohérence interne) | « palier miss → indice non nul » ↔ `hintText` (q < 0,3 ⇒ min < 0,6) | OK |
| T4 (cohérence interne) | tests ↔ Ruling 8 (pas de `variant`) | OK |
| T5 (cohérence interne) | vigilance 5 vérifiée à la main | OK (pas de DOM dans les tests) |
| T6 (cohérence interne) | tableau CLAUDE.md « à faire » alors que T1–T5 seront finies | Ruling ci-dessous |

Ruling: à la tâche 6, le tableau de CLAUDE.md marque les tâches 1 à 5 « ✅ fait » et laisse la tâche 6 et la revue finale « à faire » ; le contrôleur les passe à ✅ à la fin — le plan disait « à faire » pour tout, ce qui serait faux au moment du commit — coût si faux : une ligne de doc à corriger.
Ruling: on travaille dans le checkout courant sur feat/3v3-finitions (pas de worktree), comme les chantiers précédents — la branche est dédiée et CLAUDE.md impose des implémenteurs séquentiels — coût si faux : aucun, le travail reste sur la branche.

## Tâches
Task 1: dispatched (opus, base 1b23bf0)
Task 1: implemented d578636 (650 tests, 3v3 full sequences 73.9 %, min defender gap 1.500 m) — review dispatched (sonnet)
Task 2: dispatched (sonnet, base d578636)
Task 1: ⚠️ golden résolu — golden.test.ts absent du diff (git diff vide) et passé 10/10 dans le rapport de l'implémenteur ; re-vérifié par la tâche 2 qui doit le passer sur la même base.
Task 1: minor (deferred): Ruling 2, 1re puce sans test (couvreur 3v3 en setting/attacking avec un adversaire à < 4 m) — decisions.ts:271-279
Task 1: minor (deferred): defenderPositionN recalcule situation/attaquant/affectation par défenseur (coût négligeable) — decisions.ts:271-279
Task 1: minor (deferred): matches3v3.test.ts duplique QUICK_TARGET, TIMEOUT_MS et le bloc de validité du score de matches.test.ts
Task 1: minor (deferred): seuil `playersPerTeam >= 3` en littéral dans touch.ts:101 et decisions.ts:299 (constante partagée souhaitable)
Task 1: minor (deferred): écart minimal mesuré 1,500 m pile — commentaire à ajouter sur le lien entre defenseSlots et la sonde
Task 1: complete (commits 1b23bf0..d578636, review clean)
Task 2: implemented c6c287c (666 tests, golden inchangé) — DONE_WITH_CONCERNS
Ruling: le marqueur « raté » de src/render/markers.ts s'affiche aussi pour un whiff `blockMissed` (IA comprises) — un contre qui n'intercepte pas est un raté au sens de la spec (§ 5.2 : « ce raté a ainsi un son et une carte »), le marqueur est cohérent avec ça — coût si faux : un marqueur de plus au-dessus des contreurs, à filtrer comme dans players.ts.
Ruling: `blockMissed` est émis aussi pour un contre dont la qualité était nulle (Ruling 5 à la lettre) — la carte reste juste car « Trop tôt / Trop tard » passe avant « Contre manqué » — coût si faux : aucun visible.
Task 2: review dispatched (sonnet)
Task 3: dispatched (sonnet, base c6c287c)
Task 2: ⚠️ résolus — golden absent du diff, aucun tirage ajouté (relecteur) ; consommation transitoire du whiff blockMissed par frame.ts remplacée par la tâche 3.
Task 2: minor (deferred): markers.ts:226 marqueur « raté » aussi pour blockMissed (Ruling pris : gardé)
Task 2: minor (deferred) — À TRIER EN REVUE FINALE : phases.ts:216-221 un 2e contreur de la même équipe reçoit blockMissed alors que son coéquipier a contré (carte « Contre manqué » + son de raté pour l'humain) — envisager de ne pas émettre si le ballon a été contré par l'équipe depuis pressTick
Task 2: minor (deferred): contre mal synchronisé (quality null) → blockMissed sans test qui le fixe
Task 2: minor (deferred): filtre blockMissed de players.ts:200 sans test (vérif visuelle)
Task 2: minor (deferred): forme — spread `{ cause: 'ballChanged' } as const` dans un ternaire (phases.ts:326), alias inutile `const quality = ev.quality` (phases.ts:297)
Task 2: complete (commits d578636..c6c287c, review clean)
Task 3: implemented af4659e (682 tests) — DONE_WITH_CONCERNS ; review dispatched (sonnet)
Ruling: le paramètre `now` d'advanceFrame, devenu inutilisé, reste en place (documenté) — le retirer toucherait main.ts et ~150 appels de test hors fiche ; la revue finale décide — coût si faux : un paramètre mort.
Task 4: dispatched (sonnet, base af4659e)
Task 3: ⚠️ résolus — pressCard.ts (DOM) : vérification manuelle ajoutée à la liste de la tâche 5 (carte visible après pause > 1,5 s, « Contre manqué », animation pop) ; golden hors diff.
Task 3: minor (deferred): paramètre `now` mort dans advanceFrame (frame.ts:312) — voir Ruling
Task 3: minor (deferred): `const R` locaux redondants dans tests/frame.test.ts (:310, :396, :482, :693)
Task 3: minor (deferred): raté de plongeon déduit de PlayerState.dive + « sans cause » (frame.ts:274/283) — fragile ; option : marquer le whiff de plongeon côté sim
Task 3: complete (commits c6c287c..af4659e, review clean)
Task 4: implemented 046d4f4 (753 tests) — review dispatched (sonnet)
Task 5: dispatched (sonnet, base 046d4f4) — porte la vérif manuelle de la carte (⚠️ T3) et la consigne setPaused(false) à chaque sortie de pause (T4)
Task 4: ⚠️ résolus — écoute des sons : vérification par Macalamar à la fin (rapport final) ; câblage : porté par la tâche 5 (consigne setPaused(false) transmise).
Task 4: minor (deferred): synth.test.ts:288-301 test « resume/suspend rejetés » se termine par expect(true).toBe(true) et n'exerce pas suspend()
Task 4: minor (deferred): clamp01 dupliqué (synth.ts:76 / sounds.ts:17) sans garde NaN dans synth
Task 4: minor (deferred): play() sans garde sur contexte suspendu (synth.ts:432-441) — sons en file puis rafale à la reprise si le contexte reste bloqué
Task 4: minor (deferred): unlock() pendant la pause re-suspend au lieu de reprendre (synth.ts:414-421), écart à la fiche, divulgué
Task 4: minor (deferred): synth.ts 479 lignes mêle moteur et voix — découpage voices.ts optionnel
Task 4: complete (commits af4659e..046d4f4, review clean)
Task 5: implemented f637cf8 (770 tests) — DONE_WITH_CONCERNS ; review dispatched (sonnet)
Ruling: la touche M ignore Ctrl/Alt/Meta (écart au Ruling 9) — ne pas avaler Ctrl+M du navigateur — coût si faux : aucun, M seul marche.
Ruling: pauseNow (blur/onglet caché) appelle aussi synth.setPaused(true) immédiatement — un onglet caché n'a plus de frame pour le faire — coût si faux : aucun.
Non vérifié à la main (à faire par Macalamar) : écoute de chaque son et des niveaux, aide au placement en 3v3, « Contre manqué » à l'écran, rejeu de l'animation pop.
Task 6: dispatched (haiku, base f637cf8)
Task 5: ⚠️ résolus — écoute, Safari/Firefox, aide au placement 3v3, « Contre manqué » à l'écran, localStorage réel qui lève, M sur AZERTY : non vérifiables ici, listés pour Macalamar dans le message final.
Task 5: minor (deferred) — À CORRIGER EN REVUE FINALE : main.ts:183 `event.repeat` court-circuite preventDefault (M maintenu avec une liste focus → saut sur « Match… »)
Ruling: la touche M doit aussi marcher sur clavier AZERTY : accepter `event.key` 'm'/'M' en plus de `code === 'KeyM'` — à faire dans la vague de correction de la revue finale — l'utilisateur est francophone et le projet étiquette ses touches en AZERTY (ZQSD) ; sur AZERTY la touche M a le code `Semicolon` — coût si faux : une touche de plus qui coupe le son.
Task 5: minor (deferred): FORMATS, DIFFICULTIES et validation dupliqués entre menu.ts:22-24/211-212 et settings.ts:31-32
Task 5: minor (deferred): <div class="volume-row"> dans un <label> (menu.ts:124-126)
Task 5: minor (deferred): pas de test du prédicat M (un helper pur isMuteKey le rendrait testable)
Task 5: minor (deferred): settings.test.ts:78,83 titre « non fini » mais seul null testé ('{"volume":1e999}' couvrirait Infinity)
Task 5: minor (deferred): « Jouer » enregistre le volume arrondi au pas du curseur sans le réappliquer au synth (inaudible)
Task 5: minor (deferred): setPaused(false) relance ctx.resume() à chaque frame tant que le contexte n'est pas running (main.ts:228)
Task 5: complete (commits 046d4f4..f637cf8, review clean)
Task 6: implemented 981e834 (770 tests, build sans avertissement) — review dispatched (sonnet)
Task 6: review ❌ — 1 Important : documentation-technique.md:48 suggestion 6 liste encore le bouton « Reprendre » (existe déjà, spec § 6.3)
Task 6: minor (deferred) — À CORRIGER EN REVUE FINALE : package-lock.json a perdu 10 champs `libc` (normalisation npm de Node 26) → 2 binaires musl inutiles en CI ; régénérer avec npm 10.9 pour ne garder que le bloc `engines`
Task 6: minor (deferred) — À CORRIGER EN REVUE FINALE : CLAUDE.md dernière ligne du nouveau tableau a 4 cellules pour 3 colonnes
Task 6: minor (deferred): documentation-technique suggestion 2 (« 2 contre 2 jeu en équipe avec passes humaines ») retirée hors spec ; suggestion 4 « couverture de la carte du geste » sans source
Task 6: minor (deferred): tester-et-heberger.md ne liste pas sons, 3v3, touche M dans « à vérifier à la main » ; « environ 25 s » non mesuré
Task 6: minor (deferred): ci.yml sans `permissions: contents: read`
Task 6: ⚠️ nombre de tests 770 — à confirmer par la sortie de npm test en revue finale
Task 6: fix round 1/5 (1 addressed, 0 open — suggestion « Reprendre » retirée ; commits b57ce9f..b030102)
Task 6: complete (commits f637cf8..b030102, review clean)
Final review: dispatched (opus, 1d70642..HEAD)
Final review: prêt après corrections — 770/770, typecheck propre, build sans avertissement, golden intact. 2 Important (M AZERTY, repeat avant preventDefault) + mineures à corriger (2e contreur blockMissed, play() sur contexte non running, CLAUDE.md, lockfile libc, 3 phrases de documentation-technique, test isMuteKey). Autres mineures : keep.
Final review: fix wave dispatched (sonnet, base b030102)
Final review: fix wave a941e92 (778 tests, build sans avertissement) — scoped re-review dispatched (sonnet)
Final review: fix wave re-review — 7/7 addressed, aucune casse (commits b030102..a941e92)
Final review: minor (deferred, keep): un contreur dont le resolveTick tombe au tick même de l'interception du coéquipier reçoit encore blockMissed (cas d'un tick)
Final review: complete — branche prête au merge (778 tests, typecheck, build sans avertissement, golden intact)
