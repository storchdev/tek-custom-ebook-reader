/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  deinflect,
  deinflectionMatches,
  wordClassesOf
} from '../../src/lib/functions/dictionary/deinflect.ts';
import {
  buildLookupQuery,
  selectResults,
  type DictionaryEntry
} from '../../src/lib/functions/dictionary/lookup.ts';
import { pitchPattern, toHiragana, toMorae } from '../../src/lib/functions/dictionary/japanese.ts';

function dictionaryForms(text: string, rules: string) {
  return deinflect(text)
    .filter((d) => deinflectionMatches(d, rules))
    .map((d) => d.text);
}

function reasonsFor(text: string, base: string, rules: string) {
  return deinflect(text).find((d) => d.text === base && deinflectionMatches(d, rules))?.reasons;
}

const cases: [string, string, string][] = [
  ['食べなかった', '食べる', 'v1'],
  ['食べている', '食べる', 'v1'],
  ['食べてた', '食べる', 'v1'],
  ['食べられない', '食べる', 'v1'],
  ['食べさせられた', '食べる', 'v1'],
  ['食べたくない', '食べる', 'v1'],
  ['食べちゃった', '食べる', 'v1'],
  ['書きました', '書く', 'v5'],
  ['書いて', '書く', 'v5'],
  ['書けば', '書く', 'v5'],
  ['書ける', '書く', 'v5'],
  ['書かれた', '書く', 'v5'],
  ['泳いでいる', '泳ぐ', 'v5'],
  ['話さず', '話す', 'v5'],
  ['待とう', '待つ', 'v5'],
  ['死んだ', '死ぬ', 'v5'],
  ['飛んでいった', '飛ぶ', 'v5'],
  ['読みたかった', '読む', 'v5'],
  ['帰らなきゃ', '帰る', 'v5'],
  ['会った', '会う', 'v5'],
  ['行って', '行く', 'v5'],
  ['行っちゃう', '行く', 'v5'],
  ['勉強した', '勉強する', 'vs'],
  ['勉強しません', '勉強する', 'vs'],
  ['させる', 'する', 'vs'],
  ['しなければ', 'する', 'vs'],
  ['来なかった', '来る', 'vk'],
  ['きた', 'くる', 'vk'],
  ['こられる', 'くる', 'vk'],
  ['論じた', '論ずる', 'vz'],
  ['高くない', '高い', 'adj-i'],
  ['高かった', '高い', 'adj-i'],
  ['高ければ', '高い', 'adj-i'],
  ['高さ', '高い', 'adj-i'],
  ['なかった', 'ない', 'adj-i']
];

for (const [inflected, base, rules] of cases) {
  test(`deinflects ${inflected} to ${base}`, () => {
    assert.ok(
      dictionaryForms(inflected, rules).includes(base),
      `${inflected} → ${dictionaryForms(inflected, rules).join(', ')}`
    );
  });
}

test('records the deinflection steps innermost first', () => {
  assert.deepEqual(reasonsFor('食べなかった', '食べる', 'v1'), ['negative', 'past']);
  assert.deepEqual(reasonsFor('書きました', '書く', 'v5'), ['polite past']);
});

test('does not deinflect into the wrong word class', () => {
  // 見る is v1: 見た must not come from a godan 見つ / 見う
  assert.ok(!dictionaryForms('食べた', 'v5').includes('食べる'));
  assert.ok(!dictionaryForms('高かった', 'v1').includes('高い'));
  assert.ok(!dictionaryForms('書いて', 'v1').includes('書く'));
});

test('keeps the text itself as the first candidate', () => {
  assert.deepEqual(deinflect('猫')[0], { text: '猫', classes: null, reasons: [] });
  assert.ok(dictionaryForms('猫', '').includes('猫'));
});

test('maps Yomitan rule names to word classes', () => {
  assert.deepEqual(wordClassesOf('v5k-s'), ['v5']);
  assert.deepEqual(wordClassesOf('v1 vs'), ['v1', 'vs']);
  assert.deepEqual(wordClassesOf('adj-i'), ['adj-i']);
  assert.deepEqual(wordClassesOf(''), []);
});

function entry(w: string, r: string, ru: string, s = 0): DictionaryEntry {
  return { w, r, ru, t: '', s, d: 'Test', b: { g: [{ s: [{ g: [`${w} gloss`] }] }] } };
}

test('prefers the longest match, then shorter ones', () => {
  const query = buildLookupQuery('食べなかったので');

  assert.ok(query.terms.includes('食べる'));
  assert.ok(query.terms.includes('食'));

  const results = selectResults(query, {
    食べる: [entry('食べる', 'たべる', 'v1')],
    食: [entry('食', 'しょく', '')]
  });

  assert.equal(results[0].entry.w, '食べる');
  assert.equal(results[0].length, 6);
  assert.equal(results[0].source, '食べなかった');
  assert.deepEqual(results[0].reasons, ['negative', 'past']);
  assert.equal(results[1].entry.w, '食');
});

test('ignores entries whose word class does not fit the inflection', () => {
  const results = selectResults(buildLookupQuery('きた'), {
    くる: [entry('来る', 'くる', 'vk')],
    きる: [entry('着る', 'きる', 'v1'), entry('切る', 'きる', 'v5')],
    き: [entry('木', 'き', '')]
  });
  const words = results.map((r) => r.entry.w);

  assert.ok(words.includes('来る'));
  assert.ok(words.includes('着る'));
  assert.ok(!words.includes('切る'));
});

test('ranks exact surface matches first', () => {
  const results = selectResults(buildLookupQuery('する'), {
    する: [entry('為る', 'する', 'vs', 1), entry('掏る', 'する', 'v5', 5)]
  });

  assert.deepEqual(
    results.map((r) => r.entry.w),
    ['掏る', '為る']
  );
});

test('looks up katakana as hiragana too', () => {
  assert.ok(buildLookupQuery('タベタ').terms.includes('たべる'));
});

test('kana helpers', () => {
  assert.equal(toHiragana('カタカナー'), 'かたかなー');
  assert.deepEqual(toMorae('きょうと'), ['きょ', 'う', 'と']);
  assert.deepEqual(pitchPattern(3, 0), { high: [false, true, true], particleHigh: true });
  assert.deepEqual(pitchPattern(3, 1), { high: [true, false, false], particleHigh: false });
  assert.deepEqual(pitchPattern(3, 2), { high: [false, true, false], particleHigh: false });
});

test('merges spellings that share reading and definition', () => {
  const body = { g: [{ s: [{ g: ['to understand'] }] }] };
  const results = selectResults(buildLookupQuery('わかる'), {
    わかる: [
      { ...entry('分かる', 'わかる', 'v5'), b: body },
      { ...entry('解る', 'わかる', 'v5'), b: body }
    ]
  });

  assert.equal(results.length, 1);
  assert.deepEqual(results[0].forms, ['解る']);
});

test('copes with entries the server sends without rules or tags', () => {
  // ttu-sync leaves out empty "ru" and "t": this used to throw
  // "Cannot read properties of undefined (reading 'split')" on inflected text
  const bare = { w: '来る', r: 'くる', s: 0, d: 'Test', b: { g: [{ s: [{ g: ['come'] }] }] } };
  const results = selectResults(buildLookupQuery('来なかった'), {
    来る: [bare as DictionaryEntry],
    来: [{ w: '来', r: 'らい', s: 0, d: 'Test', b: { g: [] } } as DictionaryEntry],
    // malformed rows are skipped, not fatal
    来な: [null as unknown as DictionaryEntry]
  });

  assert.ok(results.some((r) => r.entry.w === '来'));
  assert.deepEqual(wordClassesOf(undefined), []);
});
