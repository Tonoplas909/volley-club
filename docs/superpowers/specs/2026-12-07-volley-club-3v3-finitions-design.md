# Volley Club — Design « 3 contre 3 et finitions »

- **Date :** 2026-12-07
- **Statut :** relu par un agent constructeur, en attente de validation
- **Base :** les specs V1, V1.1, Plongeon, Caméra 3e personne et Attaque v2 (`docs/superpowers/specs/`). Ce qui n'est pas modifié ici reste valable.

## 1. Vision

« Finir le jeu ». On ajoute le **mode 3 contre 3**, que l'utilisateur voulait dès sa demande initiale, puis on fait une passe de **finitions** pour que le jeu paraisse terminé : des sons, une explication fiable des gestes, des réglages qui se souviennent, et un projet propre à construire et à déployer.

### 1.1 Ce que l'utilisateur a demandé

- **Choix explicites :** les finitions et le mode 3 contre 3. Le multijoueur local et en ligne ne sont pas dans ce chantier.
- **En 3v3, les rôles se répartissent par couloir, comme en 2v2** (option « a ») :
  - celui qui réceptionne attaque ;
  - parmi les deux autres, celui qui est le plus près de la zone de passe fait la passe ;
  - le troisième couvre.

  Il n'y a **pas** de rôle fixe choisi au menu.
- **Approches retenues :**
  - **1A :** on généralise les fonctions de rôles existantes à N joueurs, sans module IA séparé ;
  - **2A :** les sons sont synthétisés avec Web Audio, sans fichier audio.

### 1.2 Critères de réussite

1. Le menu propose **« 2 contre 2 » / « 3 contre 3 »**. Un match 3v3 se joue du menu à l'écran de fin : 3 joueurs par équipe, l'humain et 2 coéquipiers IA contre 3 IA.
2. **Rôles en 3v3** : le receveur attaque, le non-toucheur le plus proche de la zone de passe fait la passe, la passe vise le receveur, et le troisième joueur couvre. En défense, un joueur contre et les deux autres défendent sur des **postes distincts** : jamais au même endroit, au moins 1,5 m d'écart entre leurs cibles.
3. **Non-régression 2v2 exacte** : les 10 matchs de référence (`tests/scenarios/golden.test.ts`) donnent les mêmes scores et les mêmes ticks. Aucun tirage aléatoire supplémentaire, aucun changement de décision en 2v2.
4. **Sons** : chaque touche, raté, plongeon, filet, point, fin de set et fin de match produit un son synthétisé. Le volume se règle au menu, et la touche **M** coupe ou rétablit le son. Rien ne joue pendant la pause.
5. **Explication du geste** : la carte du geste (barres placement/timing et cause) affiche les valeurs **calculées par la simulation** au tick de l'appui. Un « RATÉ » a toujours une cause.
6. **Réglages enregistrés** : les options du menu et le volume sont retrouvés au rechargement de la page. Si le stockage est indisponible, le jeu marche quand même, avec les valeurs par défaut.
7. **Projet propre :**
   - le build ne produit plus d'avertissement de taille ;
   - une CI GitHub lance typecheck, tests et build à chaque push et à chaque PR ;
   - la version de Node est déclarée ;
   - la documentation est à jour.
8. La simulation reste pure et déterministe : pas de DOM, pas de `three`, pas de `Math.random` dans `src/sim`.

### 1.3 Hors périmètre

- Multijoueur local ou en ligne.
- Rôle fixe (passeur dédié) choisi au menu.
- Fichiers audio et musique.
- Terrain plus grand pour le 3v3 : on garde 8 × 16 m.
- Personnalisation des personnages.
- Mobile et tactile.

### 1.4 Anti-objectifs

Le chantier est raté, même s'il « marche », dans ces cas :
- le 2v2 change de ressenti ou de résultats, puisque le golden doit rester identique ;
- les sons sont agaçants : trop forts, répétitifs à l'identique, ou impossibles à couper ;
- le 3v3 ressemble à du 2v2 avec un joueur planté : le troisième joueur doit couvrir et défendre réellement.

## 2. Approches

| Sujet | Option retenue | Option écartée | Pourquoi |
|---|---|---|---|
| IA 3v3 | **1A** : généraliser `assignRoles`, `whoTakesBall`, `targetPosition` et la cible de passe à N joueurs. En 2v2, chaque branche doit donner exactement le même résultat qu'aujourd'hui. | 1B : un module IA séparé pour le 3v3 | Le 3v3 hérite de tout le réglage existant (contre, élan, visée). On évite une logique en double, et le golden protège le 2v2. |
| Sons | **2A** : synthèse Web Audio (oscillateurs, bruit filtré, enveloppes) | 2B : fichiers audio CC0 | Pas d'asset ni de licence, rien à charger, et cohérent avec le style low-poly « sans assets ». Le rendu est stylisé plutôt que réaliste. |
| Finitions techniques | Une seule voie raisonnable (§ 6) | — | — |

## 3. Mode 3 contre 3 — simulation et IA

### 3.1 Ce qui marche déjà pour N joueurs (inchangé)

- Les ids valent `team·n + couloir`. `laneCenterX` et `laneOf` acceptent `n`. En 3v3, les couloirs ont une largeur de 8/3 m et leurs centres sont à x = −2,67, 0 et +2,67.
- `startPosition` : le serveur est à 9 m, les autres joueurs de son équipe à 3 m, et l'équipe qui reçoit à 5 m, chacun dans son couloir.
- La rotation du service vaut `(i + 1) % playersPerTeam`.
- L'humain garde l'id 0, donc le couloir 0 (à gauche, vu depuis la caméra). *Choix de conception : on ne renumérote pas les ids.*

### 3.2 Mémoriser le receveur

On ajoute un champ à `RallyState` (`src/sim/types.ts`) :

```ts
firstToucherId: number | null; // auteur de la 1re touche de la possession en cours (touchingTeam)
```

- Il est mis à jour par `registerTouch`. Quand la touche change d'équipe (`touches` revient à 1), il prend la valeur du toucheur. Sinon, il est conservé. `newRally()` le met à `null`.
- Le contre compte comme une touche, comme aujourd'hui. Après un contre, le contreur est donc le premier toucheur de la possession suivante de son équipe.
- Ce champ n'entre dans aucune décision en 2v2 : voir les règles du § 3.3, qui donnent le même résultat qu'aujourd'hui quand il n'y a qu'un seul candidat.

### 3.3 Rôles (`src/sim/ai/decisions.ts`, `assignTeamRoles`)

Les règles ci-dessous s'appliquent à N joueurs. Pour chacune, on indique pourquoi le résultat en 2v2 ne change pas.

| Situation | Règle N joueurs | En 2v2 |
|---|---|---|
| `serving`, `awaitingServe`, `receiving`, `covering` | Inchangé. | Identique. |
| `setting` (1 touche) | Le **passeur** est, parmi les non-toucheurs, le plus proche de la zone de passe (comme aujourd'hui). Le **dernier toucheur** devient `attacker`. Les **autres** deviennent `defender` : ce sont les couvreurs. | L'ensemble des « autres » est vide, donc le résultat ne change pas. |
| `attacking` (2 touches) | L'**attaquant** est `firstToucherId` s'il fait partie des candidats (non-dernier-toucheur). Sinon, on garde la règle actuelle : le plus proche du point de frappe. Tous les autres deviennent `defender`. | Il n'y a qu'un candidat, qui est aussi le premier toucheur, donc le résultat ne change pas. |
| `defending` | Un seul `blocker` (règle actuelle). Les autres sont `defender`, sur des **postes distincts** (§ 3.4). | Un seul défenseur occupe le poste n° 1, qui est la formule actuelle. |

**Cible de la passe** (`setTargetPlayer`, `src/sim/touch.ts`). La passe vise `rally.firstToucherId` s'il s'agit d'un coéquipier différent du passeur. Sinon, on garde la règle actuelle : le coéquipier le mieux placé dans son couloir. En 2v2, c'est l'unique coéquipier dans les deux cas. *Cas couvert : l'humain est le receveur, et l'IA passeuse lui envoie le ballon.*

`gestureFor` ne lit pas les rôles et reste inchangé. En 3v3, l'humain peut toujours faire une passe ou une attaque s'il est sous le ballon. Les IA ne pressent que si `whoTakesBall` les désigne.

**Attaquant adverse** (`opposingAttacker`, dans `decisions.ts` et sa copie dans `touch.ts`). Cette fonction alimente le choix du contreur, l'instant idéal du contre, `canBlock` et l'abscisse `ax` de la défense.
- **Si `playersPerTeam ≥ 3`** et que l'équipe adverse a 2 touches : on prend `rally.firstToucherId`, s'il désigne un adversaire qui n'est pas le dernier toucheur et qui est à moins de 4 m du filet.
- **Sinon** (et toujours en 2v2), on garde la règle actuelle.

*Choix de conception : en 2v2, la règle actuelle peut renvoyer `null` quand le receveur est à plus de 4 m du filet. Changer ce cas modifierait les décisions, d'où la restriction à N ≥ 3.*

### 3.4 Postes de défense (`rolePosition`, rôle `defender` face à un attaquant adverse)

**Portée.** Les postes ne s'appliquent que si `playersPerTeam ≥ 3`. En 2v2, tous les défenseurs gardent la formule actuelle, y compris en `covering` où les deux joueurs partagent aujourd'hui la même cible : c'est la condition pour que le golden reste identique. *Choix de conception.*

En 3v3, les postes concernent **tous les défenseurs face à un attaquant adverse identifié** : les deux non-contreurs en `defending`, et les trois joueurs en `covering`. En `serving`, il n'y a pas d'attaquant adverse : les non-serveurs restent au centre de leur couloir, ce qui donne déjà des cibles distinctes.

Soit `ax` l'abscisse de l'attaquant adverse et `s = sideOf(team)`. On définit des postes ordonnés :

| N° | Poste | Position |
|---|---|---|
| 1 | Diagonale profonde (formule actuelle) | `(DEFENSE_DIAGONAL · ax, s · DEFENSE_DEPTH)` |
| 2 | Ligne | `(clamp(0.8 · ax, −3.2, 3.2), s · 5)` |
| 3 | Couverture courte (feinte) | `(0, s · 3)` |

- Les `k` défenseurs d'une équipe occupent les `k` premiers postes.
- L'affectation joueur → poste minimise la somme des distances entre la position actuelle des joueurs et les postes. On énumère les permutations, ce qui reste raisonnable puisque k ≤ 3 en 3v3 (6 permutations au plus).
- En cas d'égalité, on prend l'ordre des ids, pour rester déterministe.
- Si les postes n° 1 et n° 2 sont à moins de 1,5 m l'un de l'autre (attaquant au centre), le poste n° 2 est décalé latéralement à `x = ±2` (du côté opposé au poste n° 1, et vers +2 si `ax = 0`), afin de respecter le critère § 1.2-2.
- Les valeurs 0,8, 5, 3, 3,2, 2 et 1,5 vont dans `TUNING.ai` (nouveau sous-objet `defenseSlots`).
- **Le défenseur sans attaquant adverse identifié** garde sa position actuelle (centre de son couloir, `RECEIVE_DEPTH`).

**Couvreur en `setting`** (rôle `defender` sans attaquant adverse) : il se place au centre de son couloir à `RECEIVE_DEPTH`, ce que fait déjà `rolePosition`. *Choix laissé au constructeur : il peut avancer légèrement pour couvrir le contre adverse, s'il le justifie par une mesure dans les scénarios.*

### 3.5 Ce qui peut changer avec plus de joueurs

- La charge d'attaque de l'humain est annulée si `whoTakesBall` change en cours de charge (`src/frame.ts`). Avec l'attaquant fixé par `firstToucherId`, ce cas n'arrive plus pour le receveur humain. Un test le vérifie en 3v3.
- Le niveau des coéquipiers s'applique aux **deux** IA de l'équipe 0. Le menu affiche « Niveau des coéquipiers » en 3v3 et « Niveau du coéquipier » en 2v2.

### 3.6 Menu, ATH et rendu

- **Menu :** on ajoute un champ **« Équipes »** avec les choix « 2 contre 2 » (par défaut) et « 3 contre 3 ». Il remplace la constante `PLAYERS_PER_TEAM` de `src/ui/menu.ts`. Le libellé du niveau des coéquipiers suit le choix.
- **Fond du menu** (`DEFAULT_CONFIG`, `src/main.ts`) : il reste en 2v2.
- **ATH, minimap, aide au placement :** déjà indépendants de N. Il faut seulement vérifier à l'œil qu'en 3v3 la minimap montre bien 6 points et que l'aide au placement suit le rôle de l'humain.
- **Rendu :** inchangé. Les joueurs d'une équipe ont la même couleur, et l'humain garde son anneau.

### 3.7 Tests 3v3

- **Unitaires (`tests/sim/ai.test.ts`, `tests/sim/rules.test.ts`, `tests/sim/touch.test.ts`) :**
  - rôles en `setting` et en `attacking` pour N = 3 ;
  - passe vers `firstToucherId` ;
  - postes de défense distincts et à au moins 1,5 m d'écart, y compris avec un attaquant au centre ;
  - rotation du service sur 3 joueurs : chaque équipe fait tourner ses 3 serveurs ;
  - `firstToucherId` après un contre et après une touche adverse.
- **Scénarios (`tests/scenarios/`) :** 5 matchs 3v3 IA contre IA en format rapide, avec des seeds fixes. Ils doivent :
  - se terminer sans exception ;
  - donner des scores valides et être déterministes ;
  - avoir au moins 40 % d'échanges contenant une séquence complète réception → passe → attaque ;
  - n'avoir **aucun** tick où deux défenseurs d'une même équipe visent des cibles à moins de 1,5 m. On contrôle les ticks où l'équipe est en situation `defending` ou `covering` et où un attaquant adverse est identifié.
- **Golden 2v2 :** il doit passer sans être modifié.

## 4. Sons (`src/audio/`)

### 4.1 Architecture

- `src/audio/sounds.ts` : une fonction **pure** `soundsFor(events: GameEvent[], humanTeam: TeamId | null): SoundCue[]`. Elle traduit les événements de jeu en indications de son. Elle est testée sans navigateur.
- `src/audio/synth.ts` : le moteur Web Audio. Il crée un `AudioContext` paresseusement, joue des `SoundCue`, gère le volume principal et la coupure. Il n'est pas testé unitairement, mais protégé : sans Web Audio, il ne fait rien.
- **Branchement** dans `src/main.ts`, sur `overlay.events` déjà accumulés à chaque frame, là où le rendu les consomme. Pendant la pause, la simulation ne produit aucun événement. De plus, le contexte audio est suspendu à l'entrée en pause et repris à la sortie.
- **Déblocage :** les navigateurs exigent un geste de l'utilisateur. Le contexte est créé ou repris au clic sur « Jouer » ou sur « Rejouer », et à **chaque sortie de pause**, quel que soit le chemin : bouton « Reprendre », Échap, Start ou clic sur le canvas.

### 4.2 Correspondance événements → sons

`SoundCue` vaut `{ kind: SoundKind; intensity: number /* 0..1 */; variant: number /* entier, pour varier */ }`.

| Événement | Son | Intensité |
|---|---|---|
| `touch`, geste `reception` / `set` | « pouf » mat (bruit filtré passe-bas et courte sinusoïde grave) | qualité |
| `touch`, geste `attack` | claquement sec (bruit passe-haut et attaque très courte), plus fort qu'une passe | 0,5 + 0,5 · qualité |
| `touch`, geste `serve` | claquement moyen | qualité |
| `touch`, frappe au sol | claquement de l'attaque, un peu plus mat | 0,8 · (0,5 + 0,5 · qualité) |
| `touch`, geste `block` | claquement double et court | qualité |
| `touch` avec `dive` | « pouf » et souffle de sable | qualité |
| `whiff` | souffle d'air bref (« fsst ») | 0,4 |
| `dive` | glissade dans le sable (bruit filtré, 250 ms) | 0,6 |
| `net` | vibration du filet (bruit en bande, 300 ms) | 0,7 |
| `point` gagné par l'équipe de l'humain | coup de sifflet court et clameur de foule qui monte | 1 |
| `point` perdu (ou IA contre IA) | coup de sifflet court et murmure déçu (foule grave, brève) | 0,6 |
| `setEnd` | double coup de sifflet et applaudissements | 1 |
| `matchEnd` | triple coup de sifflet et longue clameur (victoire) ou applaudissements polis (défaite) | 1 |

**Anti-répétition.** `variant` vient d'un compteur qui tourne, côté moteur, pas de la simulation. Il fait varier la hauteur de ±5 % et le filtre de ±10 %. Le moteur peut utiliser `Math.random` : il ne fait pas partie de la simulation.

**Volume.**
- Le volume principal va de 0 à 100 %, **60 % par défaut**. Le sifflet et la foule sont mixés plus bas que les impacts.
- La touche **M** (`KeyM`, libre aujourd'hui) coupe ou rétablit le son **à tout moment** : menu, match, pause, écran de fin. Le menu affiche l'état de coupure à côté du curseur, et la liste des contrôles gagne la ligne « Son : M ».
- Le temps de jeu ralenti (`timeScale` des effets) n'affecte pas les sons, qui sont joués une fois par événement.

### 4.3 Tests

- `tests/audio/sounds.test.ts` :
  - chaque type d'événement donne le bon `kind` ;
  - l'intensité de l'attaque croît avec la qualité ;
  - le son du point dépend de `humanTeam` (gagné, perdu, ou null pour IA contre IA) ;
  - aucun son pour une liste vide.
- Le moteur se vérifie à la main, avec une liste de contrôle dans le rapport de tâche : chaque son est audible, M coupe le son, la pause rend muet, et rien ne joue avant le premier clic.

## 5. Explication du geste calculée par la simulation

### 5.1 Problème actuel

La carte du geste est prédite dans `src/frame.ts` par `explainPress` (`src/ui/overlay.ts`), à partir de l'état **avant** le step. La simulation évalue l'appui **après** le déplacement du tick (`actPlayer`, `src/sim/phases.ts`). Cela donne jusqu'à 0,23 d'écart en attaque, et des « RATÉ » sans cause, puisque `evaluatePress` renvoie `null` sans détail.

### 5.2 Changement

- **`evaluatePress`** (`src/sim/touch.ts`) renvoie aussi le détail en cas de raté :

```ts
type PressBreakdown = {
  placement: number | null; // null = hors portée
  timing: number | null;    // null = hors fenêtre
  distance: number | null;   // m, comme utilisé par la sim ; null si pas d'instant idéal
  deltaTicks: number | null; // appui − instant idéal ; null si le ballon n'atteint jamais la hauteur de contact
};
```

  Le type de retour devient `{ quality: number | null; breakdown: PressBreakdown }`, où `quality` vaut `null` quand le geste est raté. Les appelants de la simulation sont adaptés sans changer leur comportement.
- **Nouvel événement**, émis **au tick de l'appui** pour chaque appui qui déclenche un geste évalué (contact immédiat ou geste sauté : attaque, contre, frappe au sol) :

```ts
| { type: 'press'; playerId: number; gesture: Gesture; quality: number | null; breakdown: PressBreakdown }
```

  - Le service et le plongeon gardent leur logique actuelle. Le service est évalué au même endroit que les autres contacts et émet aussi `press`. Le plongeon garde son explication neutre `DIVE_EXPLANATION`.
  - L'ajout de cet événement ne consomme aucun tirage et ne change aucun état : le golden reste identique.
- **`src/frame.ts`** remplit la carte du geste à partir de l'événement `press` de l'humain, avec les barres et la cause, et non plus avec `explainPress` avant le step. La couleur du palier vient toujours de l'événement `touch` ou `whiff`. `explainPress` et ce qui ne sert plus dans `src/ui/overlay.ts` sont supprimés.
- **Cause d'un raté.** Tout raté de l'humain affiche une cause. On les essaie dans cet ordre :
  1. « Ballon injouable » : `deltaTicks` vaut `null`.
  2. « Trop loin » : le placement vaut `null`.
  3. « Trop tôt » ou « Trop tard » : le timing vaut `null`, selon le signe de `deltaTicks`.
  4. « Ballon déjà joué » : une attaque évaluée correctement, mais dont le ballon a changé avant le sommet du saut (`sameBall` faux dans `resolvePendingAttacks`).
  5. « Contre manqué » : un contre dont le saut se termine sans interception.

  Les textes existants sont réutilisés, et les nouveaux vont dans `src/ui/texts.ts`. *Choix de conception.*
- **Contre sans interception.** Quand la simulation efface une `pending` de contre sans avoir intercepté le ballon, elle émet désormais un `whiff` avec le geste `block`. C'est un événement de plus, sans tirage ni changement d'état, donc le golden reste identique. Ce raté a ainsi un son et une carte. *Choix de conception.*
- **Appariement `press` / résultat.**
  - Pour un geste immédiat (réception, passe, service, frappe au sol), `press` et `touch`/`whiff` arrivent dans le même tick.
  - Pour l'attaque et le contre, `press` arrive au départ du saut et le résultat plus tard. La frame garde le dernier `press` de l'humain, comme `pendingExplanation` aujourd'hui, et crée la carte à l'arrivée du `touch` ou du `whiff` du même joueur et du même geste.
  - Un `press` en attente est oublié au `press` suivant, au changement de phase, ou après le résultat qui l'a consommé. Il n'est jamais apparié à un résultat d'un autre geste.
- **La carte ne disparaît plus pendant la pause.** Son délai d'affichage est compté en temps de jeu (frames non en pause), et non en temps réel.

### 5.3 Tests

- **Simulation :** un appui hors portée émet `press` avec `placement: null`. Un appui trop tôt émet `timing: null` et `deltaTicks < 0`. Un appui parfait donne une qualité égale à celle de l'événement `touch`.
- **Frame :** la carte affichée reprend exactement le `breakdown` de l'événement. La carte ne s'efface pas pendant une pause plus longue que son délai.
- **Contre :** un contre de l'humain sans interception émet un `whiff` avec `block`, et la carte affiche « Contre manqué ».
- **Appui en attente :** un `press` d'attaque suivi d'un `press` de contre n'est jamais apparié au résultat de l'attaque.
- **Attaque perdue :** une attaque dont le ballon a changé avant le sommet affiche « Ballon déjà joué ».
- **Golden :** inchangé.

## 6. Finitions techniques

### 6.1 Réglages enregistrés

- `src/ui/settings.ts` contient des fonctions pures `loadSettings(storage: Storage | null): Settings` et `saveSettings(storage, settings)`.
  - La clé est `volley-club:settings:v1`, au format JSON validé champ par champ. Toute valeur invalide ou absente prend sa valeur par défaut.
  - Le paramètre `storage` est injecté, et vaut `null` si l'accès à `localStorage` lève une exception.
- **Champs :**

  | Champ | Valeurs | Défaut |
  |---|---|---|
  | `format` | `standard` / `quick` | `standard` |
  | `playersPerTeam` | 2 / 3 | 2 |
  | `teammate` | difficulté | `normal` |
  | `opponents` | difficulté | `normal` |
  | `assistZone` | booléen | `false` |
  | `magnet` | booléen | `true` |
  | `volume` | 0..1 | 0,6 |
  | `muted` | booléen | `false` |

- Le menu se pré-remplit avec les réglages chargés et les enregistre au clic sur « Jouer ». Le volume et la coupure sont enregistrés dès qu'ils changent, y compris avec la touche M en jeu.
- **Tests (`tests/ui/settings.test.ts`, avec un faux stockage) :**
  - aller-retour complet ;
  - JSON corrompu → valeurs par défaut ;
  - champ invalide → défaut pour ce champ seulement ;
  - `storage` null → défauts, sans exception ;
  - un `setItem` qui lève ne fait pas planter le jeu.

### 6.2 Build et déploiement

- **`vite.config.ts` :**
  - `base: './'`, pour l'hébergement statique dans un sous-dossier, comme le décrit `docs/tester-et-heberger.md` ;
  - un chunk séparé pour `three` (`manualChunks` ou l'option équivalente de la version de Vite installée).

  Si le chunk `three` dépasse encore 500 ko minifié, on relève `chunkSizeWarningLimit` au strict nécessaire, avec un commentaire qui explique que c'est la bibliothèque 3D. Le build doit finir **sans avertissement**.
- **`package.json` :**
  - `"engines": { "node": ">=22.12" }`. Vitest 5 exige Node 22.12 ou plus, même si Vite accepte 20.19 : on retient la contrainte la plus stricte. Le README et `docs/tester-et-heberger.md` sont alignés. *Choix de conception.*
  - un fichier `.nvmrc` contenant `22`.
- **CI** (`.github/workflows/ci.yml`) :
  - se déclenche sur `push` et `pull_request` ;
  - tourne sur `ubuntu-latest` avec Node 22 et le cache npm ;
  - enchaîne `npm ci`, `npm run typecheck`, `npm test` et `npm run build`.

  Si les scénarios dépassent 10 min, on les garde quand même, car ce sont eux qui protègent le golden.

### 6.3 Documentation

- **`README.md` :** mentionner le 3v3 et les sons (touche M), et ajouter un badge CI.
- **`docs/documentation-technique.md` :**
  - mettre à jour le nombre de tests ;
  - retirer des « limites connues » ce qui est corrigé (carte du geste, carte en pause, bouton « Reprendre » qui existe déjà) ;
  - retirer des « suggestions » ce qui est fait (audio, 3v3, CI, réglages, découpage du bundle) ;
  - décrire `src/audio/` et `settings.ts`.
- **`docs/tester-et-heberger.md` :** mettre à jour le nombre de tests et indiquer que `base: './'` est déjà en place.
- **`CLAUDE.md` :** ajouter ce chantier au tableau des modèles.

## 7. Ce qui est laissé au constructeur

- La forme exacte des sons (fréquences, durées, enveloppes), dans l'esprit du § 4.2 : courts, clairs, pas agressifs.
- Le découpage en tâches et le choix des modèles, selon `CLAUDE.md`.
- Le réglage fin des postes de défense du § 3.4, à condition de respecter le critère des 1,5 m et le golden.
- La mise en page du nouveau champ « Équipes » et du curseur de volume dans le menu existant.
