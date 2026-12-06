/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

const japaneseCharPattern = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶヵ]/u;

/** A character that can start a dictionary lookup. */
export function isJapaneseChar(char: string) {
  return japaneseCharPattern.test(char);
}

/** A character a looked-up word can continue with (Japanese or fullwidth/latin alnum). */
export function isWordChar(char: string) {
  return isJapaneseChar(char) || /[\p{L}\p{N}]/u.test(char);
}

export function toHiragana(text: string) {
  let out = '';

  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;

    // ァ (U+30A1) .. ヶ (U+30F6) map onto ぁ .. ゖ
    out += code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : char;
  }

  return out;
}

const smallKana = new Set('ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ');

/** Splits a kana reading into morae (きょう → きょ, う) for pitch accent display. */
export function toMorae(reading: string) {
  const morae: string[] = [];

  for (const char of reading) {
    if (smallKana.has(char) && morae.length) {
      morae[morae.length - 1] += char;
    } else {
      morae.push(char);
    }
  }

  return morae;
}

/**
 * Pitch accent position → which morae are high, plus whether the particle after the
 * word is high. 0: heiban (low-high-high... particle high), 1: atamadaka, n: drop after
 * mora n.
 */
export function pitchPattern(moraCount: number, position: number) {
  const high: boolean[] = [];

  for (let index = 0; index < moraCount; index += 1) {
    if (position === 0) {
      high.push(index > 0);
    } else if (position === 1) {
      high.push(index === 0);
    } else {
      high.push(index > 0 && index < position);
    }
  }

  return { high, particleHigh: position === 0 };
}
