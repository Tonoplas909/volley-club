import type { Difficulty, MatchConfig, MatchFormat } from '../sim/types';
import type { Settings } from './settings';
import {
  DIFFICULTY_LABELS, FORMAT_LABELS, MUTED_LABEL, TEAMS_LABEL, TEAM_SIZE_LABELS, teammateLevelLabel, VOLUME_LABEL,
} from './texts';

export interface Menu {
  show(): void;
  hide(): void;
  /** Affiche ou masque la mention « Coupé » à côté du curseur de volume (touche M, qui vit hors du menu). */
  setMuted(muted: boolean): void;
  dispose(): void;
}

export type MenuHandlers = {
  /** Clic sur « Jouer » : la configuration du match et les réglages choisis (à enregistrer). */
  onPlay(config: MatchConfig, settings: Settings): void;
  /** Le curseur de volume a bougé : volume de 0 à 1 et état de coupure courant. */
  onAudio(volume: number, muted: boolean): void;
};

const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];
const FORMATS: readonly MatchFormat[] = ['standard', 'quick'];
const TEAM_SIZES: readonly (2 | 3)[] = [2, 3];
const HUMAN_PLAYER_ID = 0;

const CONTROLS: readonly (readonly [string, string])[] = [
  ['Déplacement', 'ZQSD ou flèches · stick gauche'],
  ['Action (servir, passer, attaquer, contrer)', 'clic gauche · Espace · A'],
  ['Feinte', 'clic droit · X'],
  ['Frappe au sol', 'C · Y'],
  ['Plongeon', 'Maj · bouton B'],
  ['Visée', 'attaque : la vue (viseur) · autres gestes : direction tenue'],
  ['Caméra', 'souris · stick droit · A / E'],
  ['Pause', 'Échap · Start'],
  ['Son (couper / rétablir)', 'M'],
  ['Debug et ralenti', 'F1'],
];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Un champ du menu : son libellé (modifiable) au-dessus du contrôle. */
function field(label: string, control: HTMLElement): { wrap: HTMLLabelElement; label: HTMLSpanElement } {
  const wrap = el('label', 'field');
  const labelEl = el('span', 'field-label', label);
  wrap.append(labelEl, control);
  return { wrap, label: labelEl };
}

function difficultySelect(initial: Difficulty): HTMLSelectElement {
  const select = el('select');
  for (const d of DIFFICULTIES) {
    const option = el('option', undefined, DIFFICULTY_LABELS[d]);
    option.value = d;
    select.append(option);
  }
  select.value = initial;
  return select;
}

/** Volume affiché : pourcentage entier, comme le curseur (0 à 100). */
function percentText(volume: number): string {
  return `${Math.round(volume * 100)} %`;
}

/**
 * Menu de démarrage (HTML dans `#ui`), pré-rempli avec les réglages `initial`. `onPlay` reçoit la configuration du
 * match choisie et les réglages (à enregistrer) ; `onAudio` est appelé à chaque mouvement du curseur de volume.
 */
export function createMenu(root: HTMLElement, initial: Settings, handlers: MenuHandlers): Menu {
  const panel = el('div', 'panel menu');
  let muted = initial.muted;

  const formatSelect = el('select');
  for (const f of FORMATS) {
    const option = el('option', undefined, FORMAT_LABELS[f]);
    option.value = f;
    formatSelect.append(option);
  }
  formatSelect.value = initial.format;

  const teamsSelect = el('select');
  for (const n of TEAM_SIZES) {
    const option = el('option', undefined, TEAM_SIZE_LABELS[n]);
    option.value = String(n);
    teamsSelect.append(option);
  }
  teamsSelect.value = String(initial.playersPerTeam);
  const teamSize = (): 2 | 3 => (teamsSelect.value === '3' ? 3 : 2);

  const teammateSelect = difficultySelect(initial.teammate);
  const opponentsSelect = difficultySelect(initial.opponents);

  const assist = el('input');
  assist.type = 'checkbox';
  assist.checked = initial.assistZone;
  const assistField = el('label', 'field check');
  assistField.append(assist, el('span', undefined, 'Zone de placement conseillée'));

  const magnet = el('input');
  magnet.type = 'checkbox';
  magnet.checked = initial.magnet;
  const magnetField = el('label', 'field check');
  magnetField.append(magnet, el('span', undefined, 'Aimantation'));

  const slider = el('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.step = '1';
  slider.value = String(Math.round(initial.volume * 100));
  const volumeValue = el('span', 'volume-value', percentText(initial.volume));
  const mutedTag = el('span', 'volume-muted', MUTED_LABEL);
  mutedTag.hidden = !muted;
  const volumeRow = el('div', 'volume-row');
  volumeRow.append(slider, volumeValue, mutedTag);
  const volumeField = field(VOLUME_LABEL, volumeRow);

  const play = el('button', 'primary', 'Jouer');
  play.type = 'button';

  const controls = el('div', 'controls');
  controls.append(el('h2', undefined, 'Contrôles'));
  const list = el('dl');
  for (const [name, keys] of CONTROLS) list.append(el('dt', undefined, name), el('dd', undefined, keys));
  controls.append(list);

  const teamsField = field(TEAMS_LABEL, teamsSelect);
  const teammateField = field(teammateLevelLabel(teamSize()), teammateSelect);
  const opponentsField = field('Niveau des adversaires', opponentsSelect);

  panel.append(
    el('h1', undefined, 'Volley Club'),
    field('Format', formatSelect).wrap,
    teamsField.wrap,
    teammateField.wrap,
    opponentsField.wrap,
    assistField,
    magnetField,
    volumeField.wrap,
    play,
    controls,
  );
  root.append(panel);

  /** Le libellé du niveau des coéquipiers suit la taille de l'équipe (un coéquipier en 2v2, deux en 3v3). */
  const onTeamsChange = (): void => {
    teammateField.label.textContent = teammateLevelLabel(teamSize());
  };
  teamsSelect.addEventListener('change', onTeamsChange);

  const volume = (): number => Number(slider.value) / 100;
  const onVolumeInput = (): void => {
    volumeValue.textContent = percentText(volume());
    handlers.onAudio(volume(), muted);
  };
  slider.addEventListener('input', onVolumeInput);

  const onClick = (): void => {
    const playersPerTeam = teamSize();
    const settings: Settings = {
      format: formatSelect.value === 'quick' ? 'quick' : 'standard',
      playersPerTeam,
      teammate: toDifficulty(teammateSelect.value),
      opponents: toDifficulty(opponentsSelect.value),
      assistZone: assist.checked,
      magnet: magnet.checked,
      volume: volume(),
      muted,
    };
    handlers.onPlay({
      format: settings.format,
      playersPerTeam,
      humanPlayerId: HUMAN_PLAYER_ID,
      difficulty: { teammate: settings.teammate, opponents: settings.opponents },
      assistZone: settings.assistZone,
      seed: Date.now() >>> 0,
    }, settings);
  };
  play.addEventListener('click', onClick);

  return {
    show(): void {
      panel.hidden = false;
    },
    hide(): void {
      panel.hidden = true;
    },
    setMuted(value: boolean): void {
      muted = value;
      mutedTag.hidden = !value;
    },
    dispose(): void {
      play.removeEventListener('click', onClick);
      teamsSelect.removeEventListener('change', onTeamsChange);
      slider.removeEventListener('input', onVolumeInput);
      panel.remove();
    },
  };
}

function toDifficulty(value: string): Difficulty {
  return DIFFICULTIES.find((d) => d === value) ?? 'normal';
}
