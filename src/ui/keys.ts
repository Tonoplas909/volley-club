/** Les champs de `KeyboardEvent` dont les prédicats de touche ont besoin (permet de les tester sans DOM). */
export type KeyEventLike = {
  code: string;
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
};

/**
 * Touche M : coupe ou rétablit le son. On accepte la position physique QWERTY (`code === 'KeyM'`) et la lettre
 * produite (`key`), pour que la touche marquée M fonctionne aussi sur un clavier AZERTY, où elle a le code
 * `Semicolon` ; effet de bord assumé, la touche « , » d'un AZERTY coupe aussi le son. Les raccourcis avec
 * Ctrl, Alt ou Méta (Ctrl+M, Cmd+M…) restent au navigateur.
 */
export function isMuteKey(e: KeyEventLike): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  return e.code === 'KeyM' || e.key === 'm' || e.key === 'M';
}
