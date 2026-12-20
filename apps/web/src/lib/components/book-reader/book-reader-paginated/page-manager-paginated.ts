/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { Observable, take, type Subject, type BehaviorSubject, type Subscription } from 'rxjs';
import {
  sectionProgress$,
  sectionList$,
  type SectionWithProgress
} from '$lib/components/book-reader/book-toc/book-toc';
import { PaginationTransitionMode } from '$lib/data/pagination-transition-mode';
import { setReaderAnimatedScrollPosition } from '$lib/functions/reader-viewport';
import { transitionReaderNavigation } from '$lib/functions/reader-navigation-transition';
import { logger } from '$lib/data/logger';
import { soundDesign } from '$lib/data/sound-design';
import type { PageManager } from '../types';
import { silentPageMotion, type PageMotionSound } from '$lib/functions/page-motion-sound';
import { getGlideRemainingSeconds } from '$lib/functions/reader-glide-timing';

export class PageManagerPaginated implements PageManager {
  private destroyed = false;

  private animationFrame: number | undefined;

  private animationTargetPos: number | undefined;

  private animationVelocity = 0;

  private animationScrollSize: number | undefined;

  private animationIsUser = false;
  private animationSound: PageMotionSound | undefined;
  private animationSoundSpan = 1;
  private animationSoundProgress = 0;
  private sectionSound: PageMotionSound | undefined;

  private sectionTransitionIndex: number | undefined;

  private sectionTransitionSubscription: Subscription | undefined;

  private sectionTransitionResolve: (() => void) | undefined;

  private trailingBlankSpace = 0;

  private sectionData: Map<string, SectionWithProgress> = new Map();

  constructor(
    private contentEl: HTMLElement,
    private scrollEl: HTMLElement,
    private trailingBlankEl: HTMLElement,
    private sectionIds: string[],
    private sectionIndex$: BehaviorSubject<number>,
    private virtualScrollPos$: BehaviorSubject<number>,
    private width: number,
    private height: number,
    private pageGap: number,
    private columnCount: number,
    private verticalMode: boolean,
    private transitionMode: PaginationTransitionMode,
    private pageChange$: Subject<boolean>,
    private sectionRenderComplete$: Subject<number>,
    private pageBleed = 0,
    private motionEl = contentEl
  ) {
    this.clearTrailingBlankSpace();
    this.clearContentTransform();

    sectionList$.pipe(take(1)).subscribe((entries) => {
      if (!entries.length) {
        return;
      }

      entries.forEach((section) => {
        this.sectionData.set(section.reference, { ...section, progress: 0 });
      });

      sectionProgress$.next(this.sectionData);
    });
  }

  nextPage() {
    this.flipPage(1);
  }

  prevPage() {
    this.flipPage(-1);
  }

  updateSectionDataByOffset(offset = 0) {
    const viewportSize = this.verticalMode ? this.height : this.width;
    const scrollSizeProp = this.verticalMode ? 'scrollHeight' : 'scrollWidth';
    const scrollSize = this.getMeasuredScrollSize(scrollSizeProp);
    const currentPercentage = this.getProgressPercentage(
      this.virtualScrollPos$.getValue(),
      scrollSize
    );

    if (offset) {
      const nextPageOffset = this.virtualScrollPos$.getValue() + viewportSize + this.pageGap;
      const diffPercentage =
        this.getProgressPercentage(nextPageOffset, scrollSize) - currentPercentage;

      this.updateSectionData(
        this.sectionIds[this.sectionIndex$.getValue()],
        currentPercentage + diffPercentage * offset
      );
    } else {
      this.updateSectionData(this.sectionIds[this.sectionIndex$.getValue()], currentPercentage);
    }
  }

  flipPage(multiplier: 1 | -1) {
    this.flipBy(this.getSpreadPitch(), multiplier);
  }

  flipColumn(multiplier: 1 | -1) {
    this.flipBy(this.getColumnPitch(), multiplier, this.getSpreadPitch());
  }

  scrollTo(scrollPos: number, isUser: boolean) {
    const scrollSizeProp = this.verticalMode ? 'scrollHeight' : 'scrollWidth';
    const viewportSize = this.verticalMode ? this.height : this.width;
    this.moveToPos(
      this.snapToPageStart(scrollPos, viewportSize),
      this.getMeasuredScrollSize(scrollSizeProp),
      viewportSize,
      isUser
    );
  }

  scrollToBookmarkPosition(scrollPos: number, isUser: boolean) {
    this.jumpTo(this.snapToColumnStart(scrollPos), isUser);
  }

  scrollToColumn(scrollPos: number, isUser: boolean, options?: { animate?: boolean }) {
    if (options?.animate === false) {
      this.jumpTo(this.snapToColumnStart(scrollPos), isUser);
      return;
    }
    const scrollSizeProp = this.verticalMode ? 'scrollHeight' : 'scrollWidth';
    const viewportSize = this.verticalMode ? this.height : this.width;
    this.moveToPos(
      this.snapToColumnStart(scrollPos),
      this.getMeasuredScrollSize(scrollSizeProp),
      viewportSize,
      isUser
    );
  }

  getCurrentBookmarkPosition() {
    const scrollSizeProp = this.verticalMode ? 'scrollHeight' : 'scrollWidth';
    const currentPosition = this.getCurrentVisualPos(
      this.getMeasuredScrollSize(scrollSizeProp),
      this.getColumnPitch()
    );

    return this.snapToColumnStart(currentPosition);
  }

  /** False for positions saved with other page sizes, which fall between two columns. */
  isBookmarkPosition(scrollPos: number) {
    return Math.abs(this.snapToColumnStart(scrollPos) - scrollPos) < 1;
  }

  getSectionIndexById(sectionId: string) {
    return this.sectionIds.indexOf(sectionId);
  }

  getLastBookmarkPosition() {
    const scrollSizeProp = this.verticalMode ? 'scrollHeight' : 'scrollWidth';
    return this.getLastScrollPos(this.getMeasuredScrollSize(scrollSizeProp), this.getColumnPitch());
  }

  beginSectionTransition(index: number, releaseSound = false) {
    this.cancelAnimation(releaseSound);
    this.clearSectionTransitionSubscription();
    this.clearTrailingBlankSpace();
    this.clearContentTransform();
    this.sectionTransitionIndex = index;
  }

  completeSectionTransition(index: number) {
    if (this.sectionTransitionIndex === index) {
      this.sectionTransitionIndex = undefined;
    }
  }

  isSectionTransitionPending() {
    return this.sectionTransitionIndex !== undefined;
  }

  destroy() {
    this.destroyed = true;
    this.sectionSound?.cancel();
    this.sectionSound = undefined;
    this.cancelAnimation();
    this.clearSectionTransitionSubscription();
    this.clearTrailingBlankSpace();
    this.clearContentTransform();
    this.sectionTransitionIndex = undefined;
  }

  jumpTo(scrollPos: number, isUser: boolean, scrollSize?: number) {
    const scrollSizeProp = this.verticalMode ? 'scrollHeight' : 'scrollWidth';
    const viewportSize = this.verticalMode ? this.height : this.width;
    this.jumpToPos(
      scrollPos,
      scrollSize ?? this.getMeasuredScrollSize(scrollSizeProp),
      viewportSize,
      isUser
    );
  }

  private flipBy(offset: number, multiplier: 1 | -1, boundaryOffset = offset) {
    if (this.destroyed || this.sectionTransitionIndex !== undefined) {
      return;
    }

    const scrollSizeProp = this.verticalMode ? 'scrollHeight' : 'scrollWidth';
    const viewportSize = this.verticalMode ? this.height : this.width;
    const isUser = true;

    const minValue = 0;
    const maxValue = this.getMeasuredScrollSize(scrollSizeProp);
    const currentValue = this.getCurrentVisualPos(maxValue, offset);
    const newValue = currentValue + offset * multiplier;
    const newValueCeil = Math.ceil(newValue);

    if (newValueCeil < minValue) {
      if (currentValue !== minValue) {
        this.moveToPos(minValue, maxValue, viewportSize, isUser);
        return;
      }

      this.prevSection(boundaryOffset, scrollSizeProp, viewportSize, isUser);
      return;
    }
    if (newValueCeil >= maxValue) {
      if (multiplier < 0) {
        this.moveToPos(this.getLastScrollPos(maxValue, offset), maxValue, viewportSize, isUser);
        return;
      }

      this.nextSection(isUser);
      return;
    }

    this.moveToPos(newValue, maxValue, viewportSize, isUser);
  }

  private prevSection(
    offset: number,
    scrollSizeProp: 'scrollWidth' | 'scrollHeight',
    viewportSize: number,
    isUser: boolean
  ) {
    const nextPage = this.sectionIndex$.getValue() - 1;
    if (nextPage < 0) return false;

    this.changeSection(
      nextPage,
      () => {
        const scrollSize = this.getMeasuredScrollSize(scrollSizeProp);
        this.jumpToPos(this.getLastScrollPos(scrollSize, offset), scrollSize, viewportSize, isUser);
      },
      isUser
    );
    return true;
  }

  nextSection(isUser = true) {
    if (this.destroyed || this.sectionTransitionIndex !== undefined) return false;
    const nextPage = this.sectionIndex$.getValue() + 1;
    if (nextPage >= this.sectionIds.length) return false;

    this.changeSection(
      nextPage,
      () => {
        const scrollSizeProp = this.verticalMode ? 'scrollHeight' : 'scrollWidth';
        const viewportSize = this.verticalMode ? this.height : this.width;
        this.jumpToPos(0, this.getMeasuredScrollSize(scrollSizeProp), viewportSize, isUser);
        this.updateSectionData(this.sectionIds[nextPage - 1], 100, false);
        this.updateSectionData(this.sectionIds[nextPage], 0);
      },
      isUser
    );
    return true;
  }

  private changeSection(index: number, positionDestination: () => void, isUser: boolean) {
    const direction = index < this.sectionIndex$.getValue() ? -1 : 1;
    this.sectionTransitionIndex = index;
    const update = () =>
      new Promise<void>((resolve, reject) => {
        if (this.destroyed) {
          resolve();
          return;
        }
        this.beginSectionTransition(index, isUser);
        this.sectionTransitionResolve = resolve;
        this.sectionTransitionSubscription = this.updateSectionIndex(index).subscribe({
          next: () => {
            try {
              positionDestination();
              this.completeSectionTransition(index);
              resolve();
            } catch (error) {
              reject(error);
            }
          },
          error: reject,
          complete: () => this.clearSectionTransitionSubscription()
        });
      });

    const navigation =
      this.transitionMode === PaginationTransitionMode.Glide
        ? transitionReaderNavigation(update, {
            kind: 'section',
            direction,
            vertical: this.verticalMode,
            onMotion: isUser
              ? () => {
                  if (this.destroyed) return silentPageMotion;
                  this.sectionSound = soundDesign.beginPageMotion();
                  return this.sectionSound;
                }
              : undefined,
            onInstant: () => {
              if (isUser && !this.destroyed) soundDesign.play('page');
            }
          })
        : update().then(() => {
            if (isUser && !this.destroyed) soundDesign.play('page');
          });
    void navigation.catch((error) => {
      this.completeSectionTransition(index);
      this.clearSectionTransitionSubscription();
      logger.error(`Failed to change reading section: ${error}`);
    });
  }

  private moveToPos(pos: number, scrollSize: number, viewportSize: number, isUser: boolean) {
    const targetPos = Math.max(0, pos);
    if (this.transitionMode === PaginationTransitionMode.Glide) {
      this.animateToPos(targetPos, scrollSize, viewportSize, isUser);
      return;
    }

    if (isUser && targetPos !== this.virtualScrollPos$.getValue()) soundDesign.play('page');
    this.jumpToPos(targetPos, scrollSize, viewportSize, isUser);
  }

  private jumpToPos(pos: number, scrollSize: number, viewportSize: number, isUser: boolean) {
    this.cancelAnimation();
    this.updateSectionData(
      this.sectionIds[this.sectionIndex$.getValue()],
      this.getProgressPercentage(pos, scrollSize)
    );
    this.setVisualPos(pos, scrollSize, viewportSize);
    this.pageChange$.next(isUser);
  }

  private animateToPos(pos: number, scrollSize: number, viewportSize: number, isUser: boolean) {
    const start = this.virtualScrollPos$.getValue();
    const distance = Math.abs(pos - start);

    if (
      distance < 1 ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      this.jumpToPos(pos, scrollSize, viewportSize, isUser);
      if (isUser && distance >= 1) soundDesign.play('page');
      return;
    }

    this.animationTargetPos = pos;
    this.animationIsUser = isUser;
    if (!isUser) {
      this.animationSound?.cancel();
      this.animationSound = undefined;
    }
    this.animationScrollSize = scrollSize;
    // Keep the audio phase continuous when a running spring gets a new target.
    this.animationSoundSpan = distance / Math.max(0.001, 1 - this.animationSoundProgress);
    // Reserve the final extent once, before any animation frames run.
    this.setTrailingBlankSpace(
      Math.max(0, Math.ceil(Math.max(start, pos) + viewportSize - scrollSize)),
      scrollSize
    );

    // Retarget the running spring without losing its position or velocity.
    if (this.animationFrame !== undefined) return;

    const nativeStart = this.scrollEl[this.verticalMode ? 'scrollTop' : 'scrollLeft'];
    let previousTimestamp = performance.now();
    this.motionEl.style.willChange = 'transform';

    const animate = (timestamp: number) => {
      const elapsed = Math.max(0, (timestamp - previousTimestamp) / 1000);
      previousTimestamp = timestamp;
      const target = this.animationTargetPos!;
      const displacement = this.virtualScrollPos$.getValue() - target;
      const stiffness = 18;
      const decay = Math.exp(-stiffness * elapsed);
      const coefficient = this.animationVelocity + stiffness * displacement;
      // Exact critically damped motion stays stable even when a frame is missed.
      const nextPos = Math.max(0, target + (displacement + coefficient * elapsed) * decay);
      this.animationVelocity = (this.animationVelocity - stiffness * coefficient * elapsed) * decay;

      if (Math.abs(nextPos - target) > 0.25 || Math.abs(this.animationVelocity) > 8) {
        const offset = nativeStart - nextPos;
        this.motionEl.style.transform = this.verticalMode
          ? `translate3d(0, ${offset}px, 0)`
          : `translate3d(${offset}px, 0, 0)`;
        this.virtualScrollPos$.next(nextPos);
        setReaderAnimatedScrollPosition(this.scrollEl, nextPos);
        this.animationSoundProgress = Math.min(
          1,
          Math.max(0, 1 - Math.abs(target - nextPos) / this.animationSoundSpan)
        );
        if (this.animationIsUser) {
          this.animationSound ??= soundDesign.beginPageMotion();
          this.animationSound.update(
            this.animationSoundProgress,
            this.animationVelocity / viewportSize,
            this.animationVelocity < 0 ? -1 : 1,
            getGlideRemainingSeconds(nextPos - target, this.animationVelocity, stiffness)
          );
        }
        this.animationFrame = requestAnimationFrame(animate);
        return;
      }

      this.animationFrame = undefined;
      this.animationTargetPos = undefined;
      this.animationVelocity = 0;
      this.animationScrollSize = undefined;
      // Commit native scrolling once, removing the temporary layer in the same frame.
      this.setVisualPos(target, scrollSize, viewportSize);
      this.animationSound?.finish();
      this.animationSound = undefined;
      this.animationSoundProgress = 0;
      this.updateSectionData(
        this.sectionIds[this.sectionIndex$.getValue()],
        this.getProgressPercentage(target, scrollSize)
      );
      this.pageChange$.next(this.animationIsUser);
    };

    this.animationFrame = requestAnimationFrame(animate);
  }

  private setVisualPos(pos: number, scrollSize: number, viewportSize: number) {
    this.setTrailingBlankSpace(Math.max(0, Math.ceil(pos + viewportSize - scrollSize)), scrollSize);
    this.scrollToPos(pos);
  }

  private scrollToPos(pos: number) {
    this.clearContentTransform();
    this.virtualScrollPos$.next(pos);
    this.scrollEl.scrollTo({ [this.verticalMode ? 'top' : 'left']: pos });
  }

  private snapToPageStart(pos: number, viewportSize: number) {
    return this.snapToPitchStart(pos, viewportSize + this.pageGap);
  }

  private snapToColumnStart(pos: number) {
    return this.snapToPitchStart(pos, this.getColumnPitch());
  }

  private snapToPitchStart(pos: number, pitch: number) {
    if (pitch <= 0) {
      return Math.max(0, pos);
    }

    return Math.max(0, Math.floor((pos + 0.5) / pitch) * pitch);
  }

  private getSpreadPitch() {
    return (this.verticalMode ? this.height : this.width) + this.pageGap;
  }

  private getColumnPitch() {
    if (this.verticalMode) {
      return this.getSpreadPitch();
    }

    return this.getSpreadPitch() / Math.max(1, this.columnCount);
  }

  private getProgressPercentage(pos: number, scrollSize: number) {
    if (!scrollSize) {
      return 0;
    }

    return (pos / scrollSize) * 100;
  }

  private getMeasuredScrollSize(scrollSizeProp: 'scrollWidth' | 'scrollHeight') {
    if (this.animationScrollSize !== undefined) return this.animationScrollSize;
    if (this.pageBleed) {
      // The surrounding window is wider than the logical page. Measure only text.
      return this.contentEl[scrollSizeProp];
    }

    return Math.max(0, this.scrollEl[scrollSizeProp] - this.trailingBlankSpace);
  }

  private getCurrentVisualPos(scrollSize: number, offset: number) {
    const currentPos = this.animationTargetPos ?? this.virtualScrollPos$.getValue();

    if (currentPos > scrollSize) {
      return this.getLastScrollPos(scrollSize, offset);
    }

    return Math.max(0, currentPos);
  }

  private getLastScrollPos(scrollSize: number, offset: number) {
    if (offset <= 0) {
      return 0;
    }

    let scrollValue = offset * (Math.ceil(scrollSize / offset) - 1);
    if (Math.ceil(scrollValue) >= scrollSize) {
      scrollValue -= offset;
    }

    return Math.max(0, scrollValue);
  }

  private cancelAnimation(releaseSound = false) {
    if (releaseSound) this.animationSound?.finish();
    else this.animationSound?.cancel();
    this.animationSound = undefined;
    this.animationSoundProgress = 0;
    if (this.animationFrame !== undefined) {
      cancelAnimationFrame(this.animationFrame);
    }

    this.animationFrame = undefined;
    this.animationTargetPos = undefined;
    this.animationVelocity = 0;
    this.animationScrollSize = undefined;
  }

  private clearSectionTransitionSubscription() {
    this.sectionTransitionSubscription?.unsubscribe();
    this.sectionTransitionSubscription = undefined;
    this.sectionTransitionResolve?.();
    this.sectionTransitionResolve = undefined;
  }

  private clearContentTransform() {
    if (this.motionEl.style.transform) this.motionEl.style.removeProperty('transform');
    if (this.motionEl.style.willChange) this.motionEl.style.removeProperty('will-change');
    setReaderAnimatedScrollPosition(this.scrollEl, undefined);
  }

  private setTrailingBlankSpace(size: number, scrollSize: number) {
    const nextSize = Math.max(0, size);
    this.trailingBlankSpace = nextSize;
    const extent = Math.ceil(scrollSize + nextSize + this.pageBleed * 2);

    if (nextSize || (this.pageBleed && scrollSize)) {
      this.trailingBlankEl.style.width = this.verticalMode ? '1px' : `${extent}px`;
      this.trailingBlankEl.style.height = this.verticalMode ? `${extent}px` : '1px';
      return;
    }

    this.trailingBlankEl.style.width = '';
    this.trailingBlankEl.style.height = '';
  }

  private clearTrailingBlankSpace() {
    this.setTrailingBlankSpace(0, 0);
  }

  /**
   * Updates the section index if necessary
   * @param index New section index
   * @returns An observable that emits when the section index equals to the new index
   */
  private updateSectionIndex(index: number) {
    return new Observable<void>((subscriber) => {
      if (this.sectionIndex$.getValue() === index) {
        subscriber.next();
        subscriber.complete();
        return undefined;
      }

      const subscription = this.sectionRenderComplete$.subscribe((newIndex) => {
        if (newIndex === index) {
          subscriber.next();
          subscriber.complete();
          subscription.unsubscribe();
        }
      });
      this.sectionIndex$.next(index);
      return subscription;
    });
  }

  private updateSectionData(ref: string, progress: number, emit = true) {
    if (!ref || !this.sectionData.has(ref)) return;

    const sections = [...this.sectionData.values()];
    const currentReference = this.sectionIds[this.sectionIndex$.getValue()];
    let currentRefSeen = false;

    sections.forEach((section) => {
      const entry = this.sectionData.get(section.reference) as SectionWithProgress;
      const isCurrentRef = section.reference === ref;
      entry.isCurrent = section.reference === currentReference;

      if (isCurrentRef) {
        entry.progress = progress;
      } else if (currentRefSeen) {
        entry.progress = 0;
      } else {
        entry.progress = 100;
      }

      if (!currentRefSeen && isCurrentRef) {
        currentRefSeen = true;
      }
      this.sectionData.set(section.reference, entry);
    });

    if (emit) {
      sectionProgress$.next(this.sectionData);
    }
  }
}
