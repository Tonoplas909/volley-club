import { describe, expect, it } from 'vitest';
import { isMuteKey, type KeyEventLike } from '../../src/ui/keys';

/** Événement clavier minimal : sans modificateur par défaut. */
const ev = (code: string, key: string, mods: Partial<KeyEventLike> = {}): KeyEventLike => ({
  code, key, ctrlKey: false, altKey: false, metaKey: false, ...mods,
});

describe('isMuteKey : touche M', () => {
  it('QWERTY : la touche M (code KeyM) coupe le son', () => {
    expect(isMuteKey(ev('KeyM', 'm'))).toBe(true);
  });

  it('AZERTY : la touche marquée M a le code Semicolon et la lettre « m », elle coupe aussi le son', () => {
    expect(isMuteKey(ev('Semicolon', 'm'))).toBe(true);
  });

  it('majuscule (Maj enfoncée, ou verrouillage majuscules)', () => {
    expect(isMuteKey(ev('KeyM', 'M'))).toBe(true);
    expect(isMuteKey(ev('Semicolon', 'M'))).toBe(true);
  });

  it('le code seul suffit, même si la lettre produite est autre (autre disposition de clavier)', () => {
    expect(isMuteKey(ev('KeyM', ','))).toBe(true);
  });

  it('Ctrl, Alt ou Méta enfoncés : pas de coupure, le raccourci reste au navigateur', () => {
    for (const mods of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { ctrlKey: true, altKey: true }]) {
      expect(isMuteKey(ev('KeyM', 'm', mods))).toBe(false);
      expect(isMuteKey(ev('Semicolon', 'M', mods))).toBe(false);
    }
  });

  it('les autres touches ne coupent pas le son', () => {
    expect(isMuteKey(ev('KeyN', 'n'))).toBe(false);
    expect(isMuteKey(ev('Comma', ','))).toBe(false);
    expect(isMuteKey(ev('Space', ' '))).toBe(false);
    expect(isMuteKey(ev('KeyQ', 'q'))).toBe(false);
    expect(isMuteKey(ev('Escape', 'Escape'))).toBe(false);
    expect(isMuteKey(ev('Digit1', '&'))).toBe(false);
    expect(isMuteKey(ev('', ''))).toBe(false);
  });
});
