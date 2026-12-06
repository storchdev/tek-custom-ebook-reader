/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

/**
 * Japanese deinflection for the built-in dictionary: turns an inflected surface form
 * (食べなかった) into the dictionary forms it may come from (食べない → 食べる), each with
 * the word classes the result must have for the chain to be valid.
 *
 * A rule rewrites a suffix. `inflected` lists the classes the text before the rewrite
 * must have (the text as written satisfies every class), `base` the classes the text
 * after the rewrite has. Classes that dictionary entries carry: v1 v5 vs vk vz adj-i;
 * the others (te, masu) only connect rules.
 */

export type WordClass = 'v1' | 'v5' | 'vs' | 'vk' | 'vz' | 'adj-i' | 'te';

export interface DeinflectRule {
  from: string;
  to: string;
  inflected: WordClass[];
  base: WordClass[];
  reason: string;
}

export interface Deinflection {
  text: string;
  /** null: the text as written (any entry matches) */
  classes: WordClass[] | null;
  reasons: string[];
}

export const entryWordClasses: readonly WordClass[] = ['v1', 'v5', 'vs', 'vk', 'vz', 'adj-i'];

interface VerbStems {
  /** dictionary form ending the stems replace */
  ending: string;
  /** 未然形 (ない, れる, せる) */
  a: string[];
  /** 未然形 used before ず/ぬ/ん when it differs (する → せず) */
  aZu?: string[];
  /** 連用形 (ます, たい) */
  i: string[];
  /** 仮定形 (ば) */
  e: string[];
  /** volitional (う / よう) */
  volitional: string[];
  te: string[];
  ta: string[];
  imperative: string[];
  passive: string[];
  causative: string[];
  /** potential forms conjugating like v1 (godan e-row + る) */
  potential?: string[];
}

const rules: DeinflectRule[] = [];

function add(from: string, to: string, inflected: WordClass[], base: WordClass[], reason: string) {
  if (from && from !== to) {
    rules.push({ from, to, inflected, base, reason });
  }
}

function addVerb(cls: WordClass, s: VerbStems) {
  const out: WordClass[] = [cls];
  const to = s.ending;

  for (const a of s.a) {
    add(`${a}ない`, to, ['adj-i'], out, 'negative');
    add(`${a}ないで`, to, [], out, 'negative te');
  }
  for (const a of s.aZu ?? s.a) {
    add(`${a}ず`, to, [], out, 'negative (-zu)');
    add(`${a}ずに`, to, [], out, 'without');
    add(`${a}ぬ`, to, [], out, 'negative (-nu)');
    add(`${a}ん`, to, [], out, 'negative (-n)');
  }
  for (const i of s.i) {
    add(i, to, [], out, 'stem');
    add(`${i}ます`, to, [], out, 'polite');
    add(`${i}ました`, to, [], out, 'polite past');
    add(`${i}ません`, to, [], out, 'polite negative');
    add(`${i}ませんでした`, to, [], out, 'polite past negative');
    add(`${i}ましょう`, to, [], out, 'polite volitional');
    add(`${i}まして`, to, [], out, 'polite te');
    add(`${i}たい`, to, ['adj-i'], out, 'want');
    add(`${i}たがる`, to, ['v5'], out, 'want');
    add(`${i}ながら`, to, [], out, 'while');
    add(`${i}なさい`, to, [], out, 'polite imperative');
    add(`${i}そう`, to, [], out, 'looks like');
    add(`${i}すぎる`, to, ['v1'], out, 'too much');
    add(`${i}やすい`, to, ['adj-i'], out, 'easy to');
    add(`${i}にくい`, to, ['adj-i'], out, 'hard to');
    add(`${i}づらい`, to, ['adj-i'], out, 'hard to');
  }
  for (const e of s.e) {
    add(`${e}ば`, to, [], out, 'conditional');
    add(`${e}りゃ`, to, [], out, 'conditional');
  }
  for (const v of s.volitional) {
    add(v, to, [], out, 'volitional');
  }
  for (const te of s.te) {
    add(te, to, ['te'], out, 'te');
  }
  for (const ta of s.ta) {
    add(ta, to, [], out, 'past');
    add(`${ta}ら`, to, [], out, 'conditional (-tara)');
    add(`${ta}り`, to, [], out, '-tari');
  }
  for (const imp of s.imperative) {
    add(imp, to, [], out, 'imperative');
  }
  for (const p of s.passive) {
    add(p, to, ['v1'], out, 'passive');
  }
  for (const c of s.causative) {
    add(c, to, ['v1'], out, 'causative');
  }
  for (const p of s.potential ?? []) {
    add(p, to, ['v1'], out, 'potential');
  }
}

// godan rows: ending, a, i, e, o, te, ta
const godanRows: [string, string, string, string, string, string, string][] = [
  ['う', 'わ', 'い', 'え', 'お', 'って', 'った'],
  ['く', 'か', 'き', 'け', 'こ', 'いて', 'いた'],
  ['ぐ', 'が', 'ぎ', 'げ', 'ご', 'いで', 'いだ'],
  ['す', 'さ', 'し', 'せ', 'そ', 'して', 'した'],
  ['つ', 'た', 'ち', 'て', 'と', 'って', 'った'],
  ['ぬ', 'な', 'に', 'ね', 'の', 'んで', 'んだ'],
  ['ぶ', 'ば', 'び', 'べ', 'ぼ', 'んで', 'んだ'],
  ['む', 'ま', 'み', 'め', 'も', 'んで', 'んだ'],
  ['る', 'ら', 'り', 'れ', 'ろ', 'って', 'った']
];

for (const [ending, a, i, e, o, te, ta] of godanRows) {
  addVerb('v5', {
    ending,
    a: [a],
    // honorific verbs: いらっしゃいます, なさい, ください
    i: ending === 'る' ? [i, 'い'] : [i],
    e: [e],
    volitional: [`${o}う`],
    te: [te],
    ta: [ta],
    imperative: [e],
    passive: [`${a}れる`],
    causative: [`${a}せる`, `${a}す`, `${a}せられる`],
    potential: [`${e}る`]
  });
}
// 行く: 行って / 行った
for (const stem of ['行', 'い', 'ゆ']) {
  add(`${stem}って`, `${stem}く`, ['te'], ['v5'], 'te');
  add(`${stem}った`, `${stem}く`, [], ['v5'], 'past');
  add(`${stem}ったら`, `${stem}く`, [], ['v5'], 'conditional (-tara)');
  add(`${stem}ったり`, `${stem}く`, [], ['v5'], '-tari');
}

addVerb('v1', {
  ending: 'る',
  a: [''],
  i: [''],
  e: ['れ'],
  volitional: ['よう'],
  te: ['て'],
  ta: ['た'],
  imperative: ['ろ', 'よ'],
  passive: ['られる'],
  causative: ['させる', 'さす', 'させられる'],
  // colloquial potential (ら抜き): 食べれる
  potential: ['れる']
});

addVerb('vs', {
  ending: 'する',
  a: ['し'],
  aZu: ['せ'],
  i: ['し'],
  e: ['すれ'],
  volitional: ['しよう'],
  te: ['して'],
  ta: ['した'],
  imperative: ['しろ', 'せよ'],
  passive: ['される'],
  causative: ['させる', 'さす', 'させられる']
});

for (const [ending, stem, ku, ko] of [
  ['くる', '', 'く', 'こ'],
  ['来る', '来', '来', '来']
]) {
  addVerb('vk', {
    ending,
    a: [ko],
    i: [stem || 'き'],
    e: [`${ku}れ`],
    volitional: [`${ko}よう`],
    te: [`${stem || 'き'}て`],
    ta: [`${stem || 'き'}た`],
    imperative: [`${ko}い`],
    passive: [`${ko}られる`],
    causative: [`${ko}させる`],
    potential: [`${ko}られる`, `${ko}れる`]
  });
}

addVerb('vz', {
  ending: 'ずる',
  a: ['じ'],
  aZu: ['ぜ'],
  i: ['じ'],
  e: ['ずれ'],
  volitional: ['じよう'],
  te: ['じて'],
  ta: ['じた'],
  imperative: ['じろ', 'ぜよ'],
  passive: ['じられる', 'ぜられる'],
  causative: ['じさせる', 'ぜさせる']
});

// i-adjectives (also ない, たい, ...)
add('く', 'い', [], ['adj-i'], 'adverbial');
add('くて', 'い', [], ['adj-i'], 'te');
add('かった', 'い', [], ['adj-i'], 'past');
add('かったら', 'い', [], ['adj-i'], 'conditional (-tara)');
add('かったり', 'い', [], ['adj-i'], '-tari');
add('くない', 'い', ['adj-i'], ['adj-i'], 'negative');
add('ければ', 'い', [], ['adj-i'], 'conditional');
add('けりゃ', 'い', [], ['adj-i'], 'conditional');
add('きゃ', 'い', [], ['adj-i'], 'conditional');
add('くちゃ', 'い', [], ['adj-i'], 'conditional');
add('さ', 'い', [], ['adj-i'], 'noun');
add('そう', 'い', [], ['adj-i'], 'looks like');
add('すぎる', 'い', ['v1'], ['adj-i'], 'too much');
add('かろう', 'い', [], ['adj-i'], 'volitional');
add('き', 'い', [], ['adj-i'], 'attributive (archaic)');
add('くなる', 'い', ['v5'], ['adj-i'], 'become');
add('くする', 'い', ['vs'], ['adj-i'], 'make');
add('くありません', 'い', [], ['adj-i'], 'polite negative');
add('くありませんでした', 'い', [], ['adj-i'], 'polite past negative');
add('ないで', 'ない', [], ['adj-i'], 'te');

// forms built on the te form (食べている → 食べて → 食べる)
const teForms: [string, WordClass[], string][] = [
  ['いる', ['v1'], 'progressive'],
  ['る', ['v1'], 'progressive'],
  ['おる', ['v5'], 'progressive'],
  ['ある', ['v5'], 'resultative'],
  ['おく', ['v5'], 'in advance'],
  ['しまう', ['v5'], 'completely'],
  ['みる', ['v1'], 'try'],
  ['いく', ['v5'], 'go on'],
  ['くる', ['vk'], 'come to'],
  ['くれる', ['v1'], 'for me'],
  ['くださる', ['v5'], 'for me'],
  ['ください', [], 'please'],
  ['もらう', ['v5'], 'have done'],
  ['いただく', ['v5'], 'have done'],
  ['あげる', ['v1'], 'for someone'],
  ['ほしい', ['adj-i'], 'want done'],
  ['から', [], 'after'],
  ['も', [], 'even if'],
  ['は', [], 'topic']
];
for (const t of ['て', 'で']) {
  for (const [suffix, cls, reason] of teForms) {
    add(`${t}${suffix}`, t, cls, ['te'], reason);
  }
}
// contractions: ちゃう (てしまう), とく (ておく), ちゃ (ては)
add('ちゃう', 'て', ['v5'], ['te'], 'completely');
add('じゃう', 'で', ['v5'], ['te'], 'completely');
add('ちまう', 'て', ['v5'], ['te'], 'completely');
add('じまう', 'で', ['v5'], ['te'], 'completely');
add('とく', 'て', ['v5'], ['te'], 'in advance');
add('どく', 'で', ['v5'], ['te'], 'in advance');
add('ちゃ', 'て', [], ['te'], 'topic');
add('じゃ', 'で', [], ['te'], 'topic');

export const deinflectRules: readonly DeinflectRule[] = rules;

const rulesByLastChar = new Map<string, DeinflectRule[]>();
for (const rule of rules) {
  const last = rule.from[rule.from.length - 1];
  const bucket = rulesByLastChar.get(last);

  if (bucket) {
    bucket.push(rule);
  } else {
    rulesByLastChar.set(last, [rule]);
  }
}

const MAX_DEPTH = 8;

/**
 * Every form `text` may be deinflected to, the text itself first. Results with
 * `classes` only match dictionary entries of one of those classes.
 */
export function deinflect(text: string): Deinflection[] {
  const results: Deinflection[] = [{ text, classes: null, reasons: [] }];
  const seen = new Set<string>([`${text}|*`]);

  for (let index = 0; index < results.length; index += 1) {
    const current = results[index];

    if (current.reasons.length >= MAX_DEPTH) {
      continue;
    }

    const candidates = rulesByLastChar.get(current.text[current.text.length - 1]) ?? [];

    for (const rule of candidates) {
      if (
        !current.text.endsWith(rule.from) ||
        (current.classes && !rule.inflected.some((cls) => current.classes?.includes(cls)))
      ) {
        continue;
      }

      const next = current.text.slice(0, current.text.length - rule.from.length) + rule.to;

      // a rule must leave something of the word itself (not just its ending)
      if (!next || next.length < rule.to.length + (rule.to ? 0 : 1)) {
        continue;
      }

      const key = `${next}|${rule.base.join(',')}`;

      if (seen.has(key)) {
        continue;
      }

      seen.add(key);
      results.push({ text: next, classes: rule.base, reasons: [rule.reason, ...current.reasons] });
    }
  }

  return results;
}

/** Word classes of a dictionary entry from its Yomitan rules field ("v5", "v1 vs", "v5k-s"). */
export function wordClassesOf(rules: string | undefined): WordClass[] {
  const out: WordClass[] = [];

  for (const rule of `${rules ?? ''}`.split(/\s+/)) {
    let cls: WordClass | undefined;

    if (rule.startsWith('v5')) cls = 'v5';
    else if (rule.startsWith('v1')) cls = 'v1';
    else if (rule === 'vk') cls = 'vk';
    else if (rule === 'vz') cls = 'vz';
    else if (rule.startsWith('vs')) cls = 'vs';
    else if (rule === 'adj-i' || rule === 'adj-ix') cls = 'adj-i';

    if (cls && !out.includes(cls)) out.push(cls);
  }

  return out;
}

/** Whether an entry with these rules can be the dictionary form of `deinflection`. */
export function deinflectionMatches(deinflection: Deinflection, rules: string | undefined) {
  if (!deinflection.classes) {
    return true;
  }

  const classes = wordClassesOf(rules);

  return deinflection.classes.some((cls) => classes.includes(cls));
}
