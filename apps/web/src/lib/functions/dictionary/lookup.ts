/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { deinflect, deinflectionMatches, type Deinflection } from './deinflect.ts';
import { toHiragana } from './japanese.ts';

/** One entry of the sync server's dict/lookup response. */
export interface DictionaryEntry {
  /** headword */
  w: string;
  /** reading */
  r: string;
  /** Yomitan rules (word classes), e.g. "v5"; left out when empty */
  ru?: string;
  /** definition tags; left out when empty */
  t?: string;
  /** score */
  s: number;
  /** dictionary title */
  d: string;
  /** pitch accent positions */
  p?: number[];
  b: DictionaryBody;
}

export interface DictionaryBody {
  g: { pos?: string[]; s?: { t?: string[]; g?: string[] }[] }[];
  ex?: { ja: string; k?: string; en?: string };
}

export interface LookupResult {
  entry: DictionaryEntry;
  /** other headwords sharing reading and definition (分かる → 解る, 判る) */
  forms: string[];
  /** characters of the scanned text this entry covers */
  length: number;
  /** the scanned text, as written */
  source: string;
  /** deinflection steps, outermost last (食べなかった: negative, past) */
  reasons: string[];
}

export interface LookupQuery {
  text: string;
  /** every term to ask the server for */
  terms: string[];
  /** deinflections per scanned prefix length, longest first */
  candidates: { length: number; deinflections: Deinflection[] }[];
}

export const MAX_SCAN_LENGTH = 20;
const MAX_TERMS = 512;

export function buildLookupQuery(text: string): LookupQuery {
  const scanned = [...text].slice(0, MAX_SCAN_LENGTH);
  const terms = new Set<string>();
  const candidates: LookupQuery['candidates'] = [];

  for (let length = scanned.length; length > 0; length -= 1) {
    const prefix = scanned.slice(0, length).join('');
    const hiragana = toHiragana(prefix);
    const deinflections = deinflect(prefix);

    if (hiragana !== prefix) {
      deinflections.push(...deinflect(hiragana).slice(1));
    }

    candidates.push({ length: prefix.length, deinflections });

    for (const { text: term } of deinflections) {
      if (terms.size < MAX_TERMS) terms.add(term);
    }
  }

  return { text: scanned.join(''), terms: [...terms], candidates };
}

const MAX_RESULTS = 12;
/** shorter matches shown after the longest one (行かせる → also 行く ...) */
const EXTRA_LENGTHS = 2;

/** Picks what to show from the server's entries: longest match first, Yomitan-like. */
export function selectResults(
  query: LookupQuery,
  entries: Record<string, DictionaryEntry[] | undefined>
): LookupResult[] {
  const results: LookupResult[] = [];
  const byDefinition = new Map<string, LookupResult>();
  let lengthsUsed = 0;

  for (const { length, deinflections } of query.candidates) {
    const source = query.text.slice(0, length);
    const matched: (LookupResult & { exact: boolean })[] = [];

    for (const deinflection of deinflections) {
      for (const entry of entries[deinflection.text] ?? []) {
        if (!entry?.w || !deinflectionMatches(deinflection, entry.ru)) continue;

        const key = `${entry.d}|${entry.r}|${JSON.stringify(entry.b)}`;
        const same = byDefinition.get(key);

        if (same) {
          if (same.entry.w !== entry.w && !same.forms.includes(entry.w)) same.forms.push(entry.w);
          continue;
        }

        const result = {
          entry,
          forms: [],
          length,
          source,
          reasons: deinflection.reasons,
          exact: entry.w === source || entry.r === source
        };

        byDefinition.set(key, result);
        matched.push(result);
      }
    }

    if (!matched.length) continue;

    matched.sort(
      (a, b) =>
        Number(b.exact) - Number(a.exact) ||
        a.reasons.length - b.reasons.length ||
        b.entry.s - a.entry.s
    );
    results.push(...matched.map(({ exact: _exact, ...result }) => result));
    lengthsUsed += 1;

    if (results.length >= MAX_RESULTS || lengthsUsed > EXTRA_LENGTHS) break;
  }

  return results.slice(0, MAX_RESULTS);
}
