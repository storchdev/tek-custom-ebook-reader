/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import {
  binarySearch,
  binarySearchNoNegative,
  binarySearchNodeInRange
} from '$lib/functions/binary-search';

import { formatPos } from '$lib/functions/format-pos';
import { getCharacterCount } from '$lib/functions/get-character-count';
import { getNodeBoundingRect } from '$lib/functions/range-util';
import { getParagraphNodes } from '$lib/components/book-reader/get-paragraph-nodes';
import { getReaderViewportRect } from '$lib/functions/reader-viewport';

export class CharacterStatsCalculator {
  readonly charCount: number;

  readonly accumulatedCharCount: number[];

  readonly paragraphPos: number[];

  private readonly paragraphs: Node[];

  private paragraphPosToAccCharCount = new Map<number, number>();

  private forcedInitTimer: number | undefined;

  constructor(
    public readonly containerEl: HTMLElement,
    private readonly axis: 'horizontal' | 'vertical',
    public readonly direction: 'ltr' | 'rtl',
    private readonly scrollEl: HTMLElement,
    private readonly document: Document
  ) {
    this.paragraphs = getParagraphNodes(containerEl);

    this.paragraphPos = Array(this.paragraphs.length);
    this.accumulatedCharCount = [];
    let exploredCharCount = 0;
    this.paragraphs.forEach((node) => {
      exploredCharCount += getCharacterCount(node);
      this.accumulatedCharCount.push(exploredCharCount);
    });
    this.charCount = exploredCharCount;
  }

  get verticalMode() {
    return this.axis === 'vertical';
  }

  updateParagraphPosIfNeeded(scrollPos = 0) {
    clearTimeout(this.forcedInitTimer);

    this.forcedInitTimer = window.setTimeout(() => {
      if (typeof this.paragraphPos[0] !== 'number') {
        this.updateParagraphPos(scrollPos);
      }
    });
  }

  destroy() {
    window.clearTimeout(this.forcedInitTimer);
    this.forcedInitTimer = undefined;
  }

  updateParagraphPos(scrollPos = 0) {
    window.clearTimeout(this.forcedInitTimer);
    const scrollElRect = getReaderViewportRect(this.scrollEl);
    const scrollElRight = formatPos(
      this.verticalMode ? scrollElRect.right : scrollElRect.top,
      this.direction
    );
    const dimensionAdjustment = Number(
      getComputedStyle(this.containerEl)[this.verticalMode ? 'paddingRight' : 'paddingTop'].replace(
        /px$/,
        ''
      )
    );
    const paragraphPosToIndices = new Map<number, number[]>();
    for (let i = 0; i < this.paragraphs.length; i += 1) {
      const node = this.paragraphs[i];

      const nodeRect = getNodeBoundingRect(this.document, node);

      const getParagraphPos = () => {
        const paragraphSize = this.verticalMode ? nodeRect.width : nodeRect.height;
        if (paragraphSize <= 0) {
          return this.paragraphPos[i - 1] || 0;
        }
        const nodeLeft = formatPos(
          this.verticalMode ? nodeRect.left : nodeRect.bottom,
          this.direction
        );

        return nodeLeft - scrollElRight - dimensionAdjustment + scrollPos;
      };
      const paragraphPos = getParagraphPos();
      this.paragraphPos[i] = paragraphPos;

      const indices = paragraphPosToIndices.get(paragraphPos) || [];
      paragraphPosToIndices.set(paragraphPos, indices);
      indices.push(i);
    }

    this.paragraphPosToAccCharCount = new Map(
      Array.from(paragraphPosToIndices.entries()).map(([paragraphPos, indices]) => [
        paragraphPos,
        Math.max(...indices.map((i) => this.accumulatedCharCount[i]))
      ])
    );
  }

  calcExploredCharCount(customReadingPointScrollOffset = 0) {
    return this.getCharCountByScrollPos(this.scrollPos + customReadingPointScrollOffset);
  }

  getCharCountByScrollPos(scrollPos: number) {
    const index = binarySearchNoNegative(this.paragraphPos, scrollPos);
    return this.paragraphPosToAccCharCount.get(this.paragraphPos[index]) || 0;
  }

  getBookMarkPosForSection(startCount: number, charCount: number) {
    const index = Math.max(0, binarySearch(this.accumulatedCharCount, charCount - startCount));

    let finalIndex = index;
    let bookmarkPos = this.processSectionBookmarkIteration(index, startCount, charCount);

    if (!bookmarkPos) {
      for (let i = index + 1, { length } = this.accumulatedCharCount; i < length; i += 1) {
        bookmarkPos = this.processSectionBookmarkIteration(i, startCount, charCount);

        if (bookmarkPos) {
          finalIndex = i;
          break;
        }
      }
    }

    return {
      bookmarkPos,
      node: bookmarkPos ? this.paragraphs[finalIndex] : undefined,
      isFirstNode: finalIndex === 0
    };
  }

  getScrollPosByCharCount(charCount: number) {
    const index = binarySearchNoNegative(this.accumulatedCharCount, charCount);
    return formatPos(this.paragraphPos[index], this.direction) || 0;
  }

  /** Char count of a bookmark on the paragraph holding the range, as a scroll there would give. */
  getCharCountAtRange(range: Range) {
    const index = binarySearchNodeInRange(this.paragraphs, range);
    const pos = this.paragraphPos[index];
    if (index < 0 || typeof pos !== 'number' || Number.isNaN(pos)) return undefined;
    return this.getCharCountByScrollPos(pos);
  }

  getCharCountToPoint(customReadingPoint: Range) {
    const index = Math.max(0, binarySearchNodeInRange(this.paragraphs, customReadingPoint));
    return this.accumulatedCharCount[index - 1] || 0;
  }

  /**
   * Like getBookMarkPosForSection, but measured on the part of the paragraph that the filter
   * accepts. A paragraph split over pages has one box per page, and the box around all of them
   * starts at the top of the page rather than at the paragraph.
   */
  getBookmarkFragmentPos(
    startCount: number,
    charCount: number,
    isOnPage: (rect: DOMRect) => boolean
  ) {
    const container = this.getBookmarkContainer(startCount, charCount);
    if (!container) return undefined;

    const range = this.document.createRange();
    range.selectNode(container);
    const rect = Array.from(range.getClientRects()).find(
      (box) => box.width > 0 && box.height > 0 && isOnPage(box)
    );

    return rect && this.getBookmarkPosForRect(container, rect);
  }

  private getBookmarkContainer(startCount: number, charCount: number) {
    // The first paragraph node that goes beyond the count is the bookmarked one
    const index = binarySearchNoNegative(this.accumulatedCharCount, charCount - startCount);
    const node = this.paragraphs.find(
      (_, i) => i >= index && this.accumulatedCharCount[i] + startCount > charCount
    );

    return node && this.getParagraphContainer(node);
  }

  private getParagraphContainer(node: Node): Node {
    return node.parentElement ? node.parentElement.closest('p') || node.parentElement : node;
  }

  private processSectionBookmarkIteration(index: number, startCount: number, charCount: number) {
    const currentCharSum = this.accumulatedCharCount[index] + startCount;

    let bookmarkPos;

    if (currentCharSum > charCount) {
      const container = this.getParagraphContainer(this.paragraphs[index]);

      bookmarkPos = this.getBookmarkPosForRect(
        container,
        getNodeBoundingRect(this.document, container)
      );
    }

    return bookmarkPos;
  }

  private getBookmarkPosForRect(container: Node, { top, right, left }: DOMRect) {
    const lineSize = this.getFirstLineSize(container);

    // lineCenter: center of the paragraph's first line, so the marker can sit on the text
    // rather than on the top edge of the (taller) line box
    return this.axis === 'horizontal'
      ? { left: right, lineCenter: lineSize ? right - lineSize / 2 : undefined }
      : { top, left, lineCenter: lineSize ? top + lineSize / 2 : undefined };
  }

  private getFirstLineSize(container: Node) {
    const element = container instanceof Element ? container : container.parentElement;
    if (!element) return undefined;

    const lineHeight = parseFloat(
      this.document.defaultView?.getComputedStyle(element).lineHeight || ''
    );

    return Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : undefined;
  }

  private get scrollPos() {
    return formatPos(this.scrollEl[this.scrollPosProp], this.direction);
  }

  private get scrollPosProp() {
    return this.verticalMode ? 'scrollLeft' : 'scrollTop';
  }
}
