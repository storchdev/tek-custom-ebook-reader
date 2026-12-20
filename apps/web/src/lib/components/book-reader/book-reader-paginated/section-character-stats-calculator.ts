/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { BehaviorSubject } from 'rxjs';
import { CharacterStatsCalculator } from '$lib/components/book-reader/book-reader-continuous/character-stats-calculator';
import { binarySearchNoNegative } from '$lib/functions/binary-search';
import { dev } from '$app/environment';
import { formatPos } from '$lib/functions/format-pos';
import { getReaderViewportRect } from '$lib/functions/reader-viewport';

export class SectionCharacterStatsCalculator {
  readonly charCount: number;

  private readonly sectionAccCharCounts: number[];

  private sectionIndex = -1;

  private calculator: CharacterStatsCalculator | undefined;

  private updateParagraphPosTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    public readonly containerEl: HTMLElement,
    sectionCharacterCounts: ReadonlyArray<number>,
    private virtualScrollPos$: BehaviorSubject<number>,
    private getWidth: () => number,
    private getHeight: () => number,
    private getPageGap: () => number,
    public verticalMode: boolean,
    private readonly scrollEl: HTMLElement,
    private readonly document: Document
  ) {
    let exploredCharCount = 0;
    this.sectionAccCharCounts = sectionCharacterCounts.map((characterCount) => {
      exploredCharCount += characterCount;
      return exploredCharCount;
    });
    this.charCount = exploredCharCount;
  }

  updateCurrentSection(sectionIndex: number) {
    this.calculator?.destroy();
    this.clearUpdateParagraphPosTimer();

    this.calculator = new CharacterStatsCalculator(
      this.containerEl,
      this.verticalMode ? 'horizontal' : 'vertical',
      'ltr',
      this.scrollEl,
      this.document
    );
    this.sectionIndex = sectionIndex;

    this.updateParagraphPosTimer = setTimeout(() => {
      this.updateParagraphPosTimer = undefined;
      this.calculator?.updateParagraphPosIfNeeded(this.virtualScrollPos$.getValue());
    });
  }

  updateParagraphPos() {
    if (!this.calculator) return;
    this.calculator.updateParagraphPos(this.virtualScrollPos$.getValue());
  }

  calcExploredCharCount(customReadingPointRange: Range | undefined) {
    if (dev && this.getPageGap() === 0) {
      // Scroll position must be beyond text size for character count increment
      throw new Error('Formula assumes non-zero page gap');
    }

    if (customReadingPointRange && this.calculator) {
      return (
        this.getSectionStartCount() + this.calculator.getCharCountToPoint(customReadingPointRange)
      );
    }

    const offset = this.verticalMode ? 0 : -this.screenSize;
    return this.getCharCountByScrollPos(this.virtualScrollPos$.getValue() + offset);
  }

  getCharCountByBookmarkScrollPos(scrollPos: number) {
    const offset = this.verticalMode ? 0 : -this.screenSize;
    return this.getCharCountByScrollPos(scrollPos + offset);
  }

  getCharCountByScrollPos(scrollPos: number) {
    if (!this.calculator) return -1;
    const startCount = this.getSectionStartCount();
    return this.calculator.getCharCountByScrollPos(scrollPos) + startCount;
  }

  getSectionIndexByCharCount(charCount: number) {
    // At 100%, the destination is the final section, not an unrenderable index past it.
    return Math.max(
      0,
      Math.min(
        this.sectionAccCharCounts.length - 1,
        binarySearchNoNegative(this.sectionAccCharCounts, charCount) + 1
      )
    );
  }

  isCurrentSectionEnd(charCount: number) {
    return (
      charCount === this.sectionAccCharCounts[this.sectionIndex] &&
      charCount > this.getSectionStartCount()
    );
  }

  getScrollPosByCharCount(charCount: number) {
    if (!this.calculator) return -1;
    const startCount = this.getSectionStartCount();
    const endCount = this.sectionAccCharCounts[this.sectionIndex];
    const mirroredCount = charCount - startCount;
    const isEndChar = charCount === endCount && endCount - startCount > 0;
    if (mirroredCount < 0 || charCount > endCount || isEndChar) return -1;
    if (mirroredCount === 0) return 0;

    const index = binarySearchNoNegative(this.calculator.accumulatedCharCount, mirroredCount);
    const { accumulatedCharCount, paragraphPos } = this.calculator;
    const prevCharCount = accumulatedCharCount[index];
    if (Number.isNaN(Number(paragraphPos[index]))) return -1;

    const bestFitIndex = (from: number, to: number): number => {
      if (from >= to) return to;
      if (accumulatedCharCount[from] > prevCharCount) return from;
      return bestFitIndex(from + 1, to);
    };
    const scrollPos = paragraphPos[bestFitIndex(index + 1, accumulatedCharCount.length - 1)];

    const { screenSize } = this;
    const offsetCount = this.verticalMode ? -1 : 0;
    const screenPos = screenSize * (Math.ceil(scrollPos / screenSize) + offsetCount);
    return formatPos(screenPos, this.calculator.direction);
  }

  checkBookmarkOnScreen(charCount: number, scrollPos = this.getScrollPosByCharCount(charCount)) {
    const virtualPos = this.virtualScrollPos$.getValue();

    if (scrollPos !== -1 && scrollPos === virtualPos && this.calculator) {
      return {
        isBookmarkScreen: true,
        ...this.calculator.getBookMarkPosForSection(this.getSectionStartCount(), charCount)
      };
    }

    return {
      isBookmarkScreen: scrollPos !== -1 && scrollPos === virtualPos,
      bookmarkPos: undefined,
      node: undefined,
      isFirstNode: true
    };
  }

  /**
   * Where a bookmark in this section is drawn on its own page, measured even while another page
   * is showing. Undefined when the bookmark is in another section.
   */
  getBookmarkPlacement(charCount: number, scrollPos = this.getScrollPosByCharCount(charCount)) {
    if (scrollPos === -1 || !this.calculator) return undefined;

    const bookmarkPos = this.getBookmarkPosOnPage(charCount, scrollPos);
    // Rects are measured at the current scroll position; move them onto the bookmark's page.
    // Pages advance along x in horizontal text, and vertical text only uses x, which does not scroll.
    const offset = this.virtualScrollPos$.getValue() - scrollPos;

    return {
      pageScrollPos: scrollPos,
      bookmarkPos:
        bookmarkPos && !this.verticalMode && offset
          ? { ...bookmarkPos, left: bookmarkPos.left + offset }
          : bookmarkPos
    };
  }

  /** Whether any part of the paragraph bookmarked by the count is on the page at scrollPos. */
  isBookmarkParagraphOnPage(charCount: number, scrollPos: number) {
    return !!this.getBookmarkPosOnPage(charCount, scrollPos);
  }

  private getBookmarkPosOnPage(charCount: number, scrollPos: number) {
    const viewport = getReaderViewportRect(this.scrollEl);
    const offset = scrollPos - this.virtualScrollPos$.getValue();
    const start = (this.verticalMode ? viewport.top : viewport.left) + offset;
    const end = start + (this.verticalMode ? this.getHeight() : this.getWidth());

    return this.calculator?.getBookmarkFragmentPos(
      this.getSectionStartCount(),
      charCount,
      (rect) =>
        (this.verticalMode ? rect.bottom : rect.right) > start + 1 &&
        (this.verticalMode ? rect.top : rect.left) < end - 1
    );
  }

  getOffsetToRange(customReadingPointRange: Range | undefined, columns: number) {
    if (!customReadingPointRange) {
      return 0;
    }

    const rect = customReadingPointRange.getBoundingClientRect();

    if (this.verticalMode) {
      return 1 - rect.left / this.screenSizeMirrored;
    }

    const progressPerColumn = Math.floor(100 / columns);
    const toSlice = Math.floor(this.screenSize / columns);
    const progressInColumn = (progressPerColumn * rect.bottom) / this.screenSizeMirrored;

    let totalProgress = progressInColumn;
    let columnNumber = 0;

    for (let index = 0; index < this.screenSize; index += toSlice) {
      if (rect.right >= index) {
        totalProgress = columnNumber * progressPerColumn + progressInColumn;
        columnNumber += 1;
      } else {
        break;
      }
    }

    return totalProgress / 100;
  }

  destroy() {
    this.clearUpdateParagraphPosTimer();
    this.calculator?.destroy();
    this.calculator = undefined;
  }

  private getSectionStartCount() {
    return this.sectionAccCharCounts[this.sectionIndex - 1] || 0;
  }

  private get screenSize() {
    return (this.verticalMode ? this.getHeight() : this.getWidth()) + this.getPageGap();
  }

  private get screenSizeMirrored() {
    return (this.verticalMode ? this.getWidth() : this.getHeight()) + this.getPageGap();
  }

  private clearUpdateParagraphPosTimer() {
    if (!this.updateParagraphPosTimer) {
      return;
    }

    clearTimeout(this.updateParagraphPosTimer);
    this.updateParagraphPosTimer = undefined;
  }
}
