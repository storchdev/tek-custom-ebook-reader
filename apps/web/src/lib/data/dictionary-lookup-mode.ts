/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

/** When tapping Japanese text opens the built-in dictionary popup. */
export enum DictionaryLookupMode {
  OFF = 'off',
  /** Touch only: desktop keeps using Yomitan & co. on hover. */
  TOUCH = 'touch',
  ALWAYS = 'always'
}
