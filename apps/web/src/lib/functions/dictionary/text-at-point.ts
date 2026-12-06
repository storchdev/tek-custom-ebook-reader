/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { isJapaneseChar, isWordChar } from '$lib/functions/dictionary/japanese';
import { MAX_SCAN_LENGTH } from '$lib/functions/dictionary/lookup';

interface TextPosition {
  node: Text;
  offset: number;
}

export interface ScannedText {
  text: string;
  /** builds the range covering the first `length` UTF-16 units of `text` */
  rangeFor(length: number): Range;
}

const TOLERANCE = 2;

function caretFromPoint(x: number, y: number): TextPosition | undefined {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };

  if (doc.caretPositionFromPoint) {
    const position = doc.caretPositionFromPoint(x, y);

    if (position?.offsetNode instanceof Text) {
      return { node: position.offsetNode, offset: position.offset };
    }

    return undefined;
  }

  const range = document.caretRangeFromPoint?.(x, y);

  if (range?.startContainer instanceof Text) {
    return { node: range.startContainer, offset: range.startOffset };
  }

  return undefined;
}

function charContainsPoint(node: Text, offset: number, x: number, y: number) {
  if (offset < 0 || offset >= node.length) {
    return false;
  }

  const range = document.createRange();
  const code = node.data.charCodeAt(offset);
  const isHighSurrogate = code >= 0xd800 && code <= 0xdbff;

  range.setStart(node, offset);
  range.setEnd(node, Math.min(node.length, offset + (isHighSurrogate ? 2 : 1)));

  return [...range.getClientRects()].some(
    (rect) =>
      x >= rect.left - TOLERANCE &&
      x <= rect.right + TOLERANCE &&
      y >= rect.top - TOLERANCE &&
      y <= rect.bottom + TOLERANCE
  );
}

function isRubyAnnotation(node: Node) {
  return !!node.parentElement?.closest('rt, rp');
}

function blockOf(node: Node, root: Element) {
  let element = node.parentElement;

  while (element && element !== root) {
    const { display } = getComputedStyle(element);

    if (!display.startsWith('inline') && !display.startsWith('ruby') && display !== 'contents') {
      return element;
    }

    element = element.parentElement;
  }

  return root;
}

/**
 * The text starting at the character under (x, y) inside `root`, running across inline
 * elements (ruby bases included, furigana skipped) up to the first non-word character or
 * the end of the paragraph. Undefined unless that character is Japanese.
 */
export function scanTextAtPoint(
  x: number,
  y: number,
  root: Element,
  maxLength = MAX_SCAN_LENGTH
): ScannedText | undefined {
  const caret = caretFromPoint(x, y);

  if (!caret || !root.contains(caret.node) || isRubyAnnotation(caret.node)) {
    return undefined;
  }

  // the caret lands between characters: take the one actually under the point
  let start = caret;

  if (!charContainsPoint(caret.node, caret.offset, x, y)) {
    if (!charContainsPoint(caret.node, caret.offset - 1, x, y)) {
      return undefined;
    }

    start = { node: caret.node, offset: caret.offset - 1 };
  }

  const startCode = start.node.data.charCodeAt(start.offset);

  // landed on the low half of a surrogate pair
  if (startCode >= 0xdc00 && startCode <= 0xdfff && start.offset > 0) {
    start = { node: start.node, offset: start.offset - 1 };
  }

  const first = String.fromCodePoint(start.node.data.codePointAt(start.offset) ?? 0);

  if (!isJapaneseChar(first)) {
    return undefined;
  }

  const block = blockOf(start.node, root);
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const positions: TextPosition[] = [];
  let text = '';
  let chars = 0;
  let node: Text | null = start.node;
  let offset = start.offset;

  walker.currentNode = start.node;

  scan: while (node) {
    if (!isRubyAnnotation(node)) {
      while (offset < node.length) {
        const char = String.fromCodePoint(node.data.codePointAt(offset) ?? 0);

        if (!isWordChar(char) || chars >= maxLength) {
          break scan;
        }

        for (let unit = 0; unit < char.length; unit += 1) {
          positions.push({ node, offset: offset + unit });
        }

        text += char;
        chars += 1;
        offset += char.length;
      }
    }

    node = walker.nextNode() as Text | null;
    offset = 0;
  }

  return {
    text,
    rangeFor(length: number) {
      const range = document.createRange();
      const end = positions[Math.min(length, positions.length) - 1];

      range.setStart(positions[0].node, positions[0].offset);
      range.setEnd(end.node, end.offset + 1);

      return range;
    }
  };
}

const highlightName = 'ttu-lookup';

/** Marks the looked-up word without touching the DOM (CSS Custom Highlight API). */
export function showLookupHighlight(range: Range | undefined) {
  const registry = (globalThis as any).CSS?.highlights;
  const HighlightClass = (globalThis as any).Highlight;

  if (!registry || !HighlightClass) {
    return;
  }

  if (range) {
    registry.set(highlightName, new HighlightClass(range));
  } else {
    registry.delete(highlightName);
  }
}
