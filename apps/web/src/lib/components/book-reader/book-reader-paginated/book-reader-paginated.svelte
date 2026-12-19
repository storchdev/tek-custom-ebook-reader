<script lang="ts">
  import { browser } from '$app/environment';
  import {
    getTocTargetLocationKey,
    groupTocTargetsBySourceHref,
    nextChapter$,
    setActiveTocItem,
    tocTargets$,
    type TocTarget
  } from '$lib/components/book-reader/book-toc/book-toc';
  import HtmlRenderer from '$lib/components/html-renderer.svelte';
  import type { BooksDbBookmarkData } from '$lib/data/database/books-db/versions/books-db';
  import type { Section } from '$lib/data/database/books-db/versions/v3/books-db-v3';
  import { SECTION_CHANGE } from '$lib/data/events';
  import { isStoredFont } from '$lib/data/fonts';
  import { FuriganaStyle } from '$lib/data/furigana-style';
  import { PaginationTransitionMode } from '$lib/data/pagination-transition-mode';
  import { logger } from '$lib/data/logger';
  import { getCharacterCount } from '$lib/functions/get-character-count';
  import {
    disableWheelNavigation$,
    firstDimensionMargin$,
    selectionToBookmarkEnabled$,
    skipKeyDownListener$,
    swipeThreshold$,
    userFonts$
  } from '$lib/data/store';
  import { clearRange, createRange, pulseElement } from '$lib/functions/range-util';
  import { getReaderViewportRect } from '$lib/functions/reader-viewport';
  import {
    ReaderReferenceAttribute,
    findReaderTargetElement,
    type ReaderTarget
  } from '$lib/functions/reader-reference-layer/epub-reference';
  import { highlightReaderTargetElementAfterPaint } from '$lib/functions/reader-reference-layer/highlight';
  import { readerTargetNavigation$ } from '$lib/functions/reader-reference-layer/navigation';
  import { iffBrowser } from '$lib/functions/rxjs/iff-browser';
  import {
    getReaderFontFamilyCssValue,
    waitForReaderFontLoad
  } from '$lib/functions/reader-typography';
  import { getExternalTargetElement, isMobile$ } from '$lib/functions/utils';
  import { faBookmark } from '@fortawesome/free-solid-svg-icons';
  import ReaderLoadingScreen from '../reader-loading-screen.svelte';
  import {
    BehaviorSubject,
    combineLatest,
    debounceTime,
    distinctUntilChanged,
    filter,
    fromEvent,
    map,
    merge,
    skip,
    Subject,
    switchMap,
    take,
    takeUntil,
    throttleTime
  } from 'rxjs';
  import Fa from 'svelte-fa';
  import { swipe } from 'svelte-gestures';
  import type {
    BookmarkManager,
    PageManager,
    ReaderContentChange,
    SectionNavigator
  } from '../types';
  import { BookmarkManagerPaginated } from './bookmark-manager-paginated';
  import { SYNCED_BOOKMARK_COLOR, isSameBookmarkPosition } from '$lib/data/synced-bookmark';
  import { PageManagerPaginated } from './page-manager-paginated';
  import SectionContinuation from './section-continuation.svelte';
  import { SectionCharacterStatsCalculator } from './section-character-stats-calculator';
  import { createEventDispatcher, onDestroy, onMount, tick } from 'svelte';
  import { getParagraphNodes } from '../get-paragraph-nodes';

  export let htmlContent: string;

  export let bookSections: Section[] = [];

  export let width: number;

  export let height: number;

  export let verticalMode: boolean;

  export let fontFeatureSettings: string;

  export let verticalTextOrientation: string;

  export let prioritizeReaderStyles: boolean;

  export let enableTextJustification: boolean;

  export let enableTextWrapPretty: boolean;

  export let ignorePublisherFontColors: boolean;

  export let fontColor: string;

  export let backgroundColor: string;

  export let selectionFontColor = '';

  export let selectionBackgroundColor = '';

  export let hintFuriganaFontColor: string;

  export let hintFuriganaShadowColor: string;

  export let fontFamilyGroupOne: string;

  export let fontFamilyGroupTwo: string;

  export let fontSize: number;

  export let lineHeight: number;

  export let textIndentation: number;

  export let textMarginValue: number;

  export let hideSpoilerImage: boolean;

  export let hideFurigana: boolean;

  export let furiganaStyle: FuriganaStyle;

  export let loadingState: boolean;

  export let bookmarkData: Promise<BooksDbBookmarkData | undefined>;

  export let syncedBookmark: BooksDbBookmarkData | undefined = undefined;

  export let pageManager: PageManager | undefined;

  export let bookmarkManager: BookmarkManager | undefined;

  export let sectionNavigator: SectionNavigator | undefined;

  export let exploredCharCount: number;

  export let bookCharCount: number;

  export let isBookmarkScreen = false;

  export let avoidPageBreak = true;

  export let pageColumns: number;

  export let paginationTransitionMode: PaginationTransitionMode;

  export let firstDimensionMargin: number;

  export let autoBookmark = false;

  export let autoBookmarkTime: number;

  export let customReadingPointRange: Range | undefined;

  export let showCustomReadingPoint: boolean;

  const dispatch = createEventDispatcher<{
    bookmark: void;
    contentChange: ReaderContentChange;
    trackerPause: void;
  }>();

  let scrollEl: HTMLElement | undefined;

  let windowEl: HTMLElement | undefined;

  let contentEl: HTMLElement | undefined;

  let sectionContentEl: HTMLElement | undefined;

  let motionEl: HTMLElement | undefined;

  let tailSpacerEl: HTMLElement | undefined;

  let calculator: SectionCharacterStatsCalculator | undefined;

  let preparedCalculator: SectionCharacterStatsCalculator | undefined;

  let calculatorSectionIndex = -1;

  type ReaderSection = {
    id: string;
    sourceHref?: string;
    html: string;
    characterCount: number;
  };

  let sections: ReaderSection[] = [];

  let concretePageManager: PageManagerPaginated | undefined;

  let concreteBookmarkManager: BookmarkManagerPaginated | undefined;

  let scrollWhenReady: boolean;

  let allowDisplay = false;

  let restoringPosition = false;

  let contentRevision = 0;

  let displayedHtml = '';

  let displayedSectionIndex = -1;

  let displayedSectionRenderToken = 0;

  let displayedSectionMountKey = 0;

  let previousIntendedCount = 0;

  let useExploredCharCount = false;

  let isResizing = false;

  type BookmarkMarker = {
    top: string | undefined;
    left: string | undefined;
    right: string | undefined;
    transform: string | undefined;
  };

  let bookmarkMarker: BookmarkMarker | undefined;
  let syncedBookmarkMarker: BookmarkMarker | undefined;
  // Scroll position each marker was placed at, so it can follow the text while a page glides
  let bookmarkMarkerScrollPos = 0;
  let syncedBookmarkMarkerScrollPos = 0;
  let localBookmark: BooksDbBookmarkData | undefined;

  let fontLoadAttempt = 0;

  let currentSectionId = '';

  let currentSectionSourceHref = '';

  let swipeStartedWithTouch = false;

  let sectionJumpToken = 0;

  let sectionJumpPending = false;

  let wheelNavigationLocked = false;

  let wheelNavigationUnlockTimer: ReturnType<typeof setTimeout> | undefined;

  let tocTargets: TocTarget[] = [];

  let tocTargetsBySourceHref = new Map<string, TocTarget[]>();

  let activeTocFrame: number | undefined;

  let activeTocTargetCacheRoot: HTMLElement | undefined;

  let activeTocTargetCacheSectionIndex = -1;

  let activeTocTargetCache = new Map<string, ResolvedPaginatedTocTarget | undefined>();

  let activeTocLayoutKey = '';

  const width$ = new Subject<number>();

  const height$ = new Subject<number>();

  const sectionIndex$ = new BehaviorSubject<number>(-1);

  const pageChange$ = new Subject<boolean>();

  const virtualScrollPos$ = new BehaviorSubject(0);

  const sectionRenderComplete$ = new Subject<number>();

  const sectionReady$ = new Subject<SectionCharacterStatsCalculator>();

  const sectionReadyWithIndex$ = new Subject<{
    index: number;
    calculator: SectionCharacterStatsCalculator;
  }>();

  const currentSection$ = sectionIndex$.pipe(
    map((index) => ({
      index,
      html: sections[index]?.html || ''
    }))
  );

  const cssClassOverflowHidden = 'overflow-hidden';

  const gap = 40;

  const destroy$ = new Subject<void>();

  $: bookmarkData.then((data) => {
    useExploredCharCount = false;
    updateBookmarkScreen(data);
  });

  // Redraw when the synced bookmark changes
  $: (syncedBookmark, updateSyncedBookmarkScreen());

  $: if (width) width$.next(width);

  $: if (height) height$.next(height);

  $: columnCount = verticalMode ? 1 : pageColumns || Math.ceil(width / 1000);

  $: pageBleed =
    browser && windowEl
      ? getPageBleed(windowEl, width, height, verticalMode, paginationTransitionMode)
      : 0;

  $: followingSection = sections[displayedSectionIndex + 1];
  $: nextSectionTitle = getSectionTitle(followingSection, tocTargets);

  function getSectionTitle(section: ReaderSection | undefined, targets: TocTarget[]) {
    if (!section) return 'Next section';
    const target =
      targets.find((entry) => entry.id === section.id) ||
      (section.sourceHref && targets.find((entry) => entry.sourceHref === section.sourceHref));
    return target ? target.label : 'Next section';
  }

  function getPageBleed(
    element: HTMLElement,
    pageWidth: number,
    pageHeight: number,
    vertical: boolean,
    transitionMode: PaginationTransitionMode
  ) {
    if (transitionMode !== PaginationTransitionMode.Glide || !element.parentElement) return 0;

    const parentStyle = getComputedStyle(element.parentElement);
    const availableSpace = vertical
      ? window.innerHeight -
        parseFloat(parentStyle.paddingTop) -
        parseFloat(parentStyle.paddingBottom) -
        pageHeight
      : window.innerWidth - pageWidth - 16;

    return Math.max(0, Math.min(192, Math.floor(availableSpace / 2)));
  }

  $: if (browser) {
    const nextActiveTocLayoutKey = [
      displayedSectionIndex,
      width,
      height,
      columnCount,
      verticalMode
    ].join('|');

    if (nextActiveTocLayoutKey !== activeTocLayoutKey) {
      activeTocLayoutKey = nextActiveTocLayoutKey;
      clearActiveTocTargetCache();
    }
  }

  $: {
    if (htmlContent) {
      contentRevision += 1;
      allowDisplay = false;
      restoringPosition = false;
      scrollWhenReady = true;
    }
  }

  $: {
    if (browser) {
      sections = createReaderSections(htmlContent, bookSections);
      sectionIndex$.next(0);
    }
  }

  $: {
    if (contentEl && motionEl && scrollEl && tailSpacerEl && sections) {
      setPageManager(
        new PageManagerPaginated(
          contentEl,
          scrollEl,
          tailSpacerEl,
          sections.map((section) => section.id),
          sectionIndex$,
          virtualScrollPos$,
          width,
          height,
          gap,
          columnCount,
          verticalMode,
          paginationTransitionMode,
          pageChange$,
          sectionRenderComplete$,
          pageBleed,
          motionEl
        )
      );
    }
  }

  $: {
    if (calculator && calculator === preparedCalculator && width && height && !loadingState) {
      const c = calculator;
      const sectionIndex = calculatorSectionIndex;

      void tick().then(() => {
        if (
          c !== calculator ||
          c !== preparedCalculator ||
          sectionIndex !== calculatorSectionIndex
        ) {
          return;
        }

        void onContentDisplayChange(c, sectionIndex);
      });
    }
  }

  $: {
    if (calculator && !loadingState) {
      const sectionIndex = displayedSectionIndex;
      const section = sections[sectionIndex];

      if (section) {
        currentSectionId = section.id;
        currentSectionSourceHref = section.sourceHref || '';
      }
    }
  }

  $: {
    if (calculator && concretePageManager) {
      concreteBookmarkManager = new BookmarkManagerPaginated(
        calculator,
        concretePageManager,
        sectionReadyWithIndex$,
        sectionIndex$,
        (c) => (previousIntendedCount = c),
        destroy$
      );
      bookmarkManager = concreteBookmarkManager;
    }
  }

  $: if (browser) {
    // because Yomitan popup creates overflow on vertical-rl
    document.body.classList.add(cssClassOverflowHidden);
  }

  $: updateAfterCustomReadingPointUpdate(customReadingPointRange);

  /** Experimental Code - May be removed any time without warning */
  onMount(() => {
    sectionNavigator = {
      jumpToSectionTarget
    };

    document.addEventListener('ttu-action', handleAction, false);
  });

  async function handleAction({ detail }: any) {
    if (!detail.type || !calculator || !concretePageManager) {
      return;
    }

    if (detail.type === 'cue') {
      const targetSection = getTargetSection(detail.selector);

      if (targetSection === -1) {
        return;
      }

      const currentSection = sectionIndex$.getValue();
      let activeCalculator: SectionCharacterStatsCalculator | undefined = calculator;

      if (currentSection !== targetSection) {
        activeCalculator = await jumpToSectionStart(targetSection, false);
      }

      if (!activeCalculator) {
        return;
      }

      const scrollPos = getTargetScrollPos(activeCalculator, detail.selector);

      if (scrollPos < 0) {
        return;
      }

      concretePageManager.scrollTo(scrollPos, true);

      if (currentSection !== targetSection) {
        document.dispatchEvent(new CustomEvent(SECTION_CHANGE));
      }
    } else if (detail.type === 'pauseTracker') {
      const targetSection = getTargetSection(detail.selector);

      if (targetSection === -1) {
        return;
      }

      if (targetSection !== sectionIndex$.getValue()) {
        dispatch('trackerPause');
        return;
      }

      const scrollPos = getTargetScrollPos(calculator, detail.selector);

      if (scrollPos < 0) {
        return;
      }

      const currentScrollPos = calculator.getScrollPosByCharCount(
        calculator.calcExploredCharCount(customReadingPointRange)
      );

      if (scrollPos !== currentScrollPos) {
        dispatch('trackerPause');
      }
    }
  }

  function getTargetSection(selector: string) {
    let targetSection = -1;

    for (let index = 0, { length } = sections; index < length; index += 1) {
      if (sectionContainsSelector(sections[index], selector)) {
        targetSection = index;
        break;
      }
    }

    return targetSection;
  }

  function getTargetScrollPos(
    calculatorInstance: SectionCharacterStatsCalculator,
    selector: string
  ) {
    const targetElement = getExternalTargetElement(document, selector);

    if (!targetElement) {
      return -1;
    }

    return getTargetElementScrollPos(calculatorInstance, targetElement);
  }

  function getTargetElementScrollPos(
    calculatorInstance: SectionCharacterStatsCalculator,
    targetElement: Element
  ) {
    const nodeRange = createTargetElementRange(targetElement);

    return calculatorInstance.getScrollPosByCharCount(
      calculatorInstance.calcExploredCharCount(nodeRange)
    );
  }

  function createTargetElementRange(targetElement: Element) {
    const firstReadableNode = getParagraphNodes(targetElement)[0];

    if (firstReadableNode) {
      // Some EPUB ToC ids point at a whole chapter wrapper; anchor to its first readable node.
      return createRange(firstReadableNode);
    }

    const nodeRange = document.createRange();
    nodeRange.setStart(targetElement, 0);
    nodeRange.setEnd(targetElement, targetElement.childNodes.length);

    return nodeRange;
  }

  function createReaderSections(
    bookHtmlContent: string,
    knownSections: ReadonlyArray<Section>
  ): ReaderSection[] {
    const tempContainer = document.createElement('div');
    const characterCountsByReference = createCharacterCountsByReference(knownSections);

    tempContainer.innerHTML = bookHtmlContent;

    const readerSections = Array.from(tempContainer.children).map((section) => ({
      id: section.id,
      sourceHref: section.getAttribute(ReaderReferenceAttribute.sourceHref) || undefined,
      html: section.innerHTML,
      characterCount: getKnownSectionCharacterCount(section, characterCountsByReference)
    }));

    tempContainer.textContent = '';

    return readerSections;
  }

  function createCharacterCountsByReference(knownSections: ReadonlyArray<Section>) {
    const characterCountsByReference = new Map<string, number>();
    // A chapter's `characters` also includes the spine items grouped under it, so it only
    // equals the chapter's own spine count when nothing is grouped under it.
    const chaptersWithChildren = new Set(
      knownSections.map((section) => section.parentChapter).filter(Boolean)
    );

    knownSections.forEach((section) => {
      if (typeof section.characters === 'number' && !chaptersWithChildren.has(section.reference)) {
        characterCountsByReference.set(section.reference, Math.max(0, section.characters));
      }
    });

    return characterCountsByReference;
  }

  function getKnownSectionCharacterCount(
    section: Element,
    characterCountsByReference: Map<string, number>
  ) {
    if (characterCountsByReference.has(section.id)) {
      return characterCountsByReference.get(section.id) as number;
    }

    return getSectionCharacterCount(section);
  }

  function getSectionCharacterCount(section: Element) {
    return getParagraphNodes(section).reduce(
      (characterCount, node) => characterCount + getCharacterCount(node),
      0
    );
  }

  function sectionContainsSelector(section: ReaderSection, selector: string) {
    const tempContainer = createTempSectionElement(section);

    const hasMatch = !!getExternalTargetElement(tempContainer, selector);
    tempContainer.textContent = '';

    return hasMatch;
  }

  function sectionContainsReaderTarget(section: ReaderSection, target: ReaderTarget) {
    const tempContainer = createTempSectionElement(section);
    const hasMatch = !!findReaderTargetElement(tempContainer, target);

    tempContainer.textContent = '';

    return hasMatch;
  }

  function createTempSectionElement(section: ReaderSection) {
    const tempContainer = document.createElement('div');
    tempContainer.id = section.id;

    if (section.sourceHref) {
      tempContainer.setAttribute(ReaderReferenceAttribute.sourceHref, section.sourceHref);
    }

    tempContainer.innerHTML = section.html;

    return tempContainer;
  }
  /** Experimental Code - May be removed or changed any time without warning */

  onDestroy(() => {
    contentRevision += 1;
    document.removeEventListener('ttu-action', handleAction, false);
    sectionNavigator = undefined;
    fontLoadAttempt += 1;
    clearWheelNavigationLock();

    document.body.classList.remove(cssClassOverflowHidden);

    cancelActiveTocFrame();
    calculator?.destroy();
    concretePageManager?.destroy();
    pageManager = undefined;

    destroy$.next();
    destroy$.complete();
  });

  combineLatest([width$, height$])
    .pipe(
      skip(1),
      switchMap(() => sectionReady$.pipe(take(1))),
      takeUntil(destroy$)
    )
    .subscribe(() => {
      if (!calculator || !concretePageManager) return;

      concretePageManager.scrollTo(0, false);
      calculator.updateParagraphPos();

      const scrollPos = calculator.getScrollPosByCharCount(previousIntendedCount);

      if (scrollPos < 0) return;

      concretePageManager.scrollTo(scrollPos, false);
      isResizing = false;
    });

  pageChange$.pipe(takeUntil(destroy$)).subscribe((isUser) => {
    if (!calculator) return;

    if (!isResizing) {
      showCustomReadingPoint = false;

      pulseElement(customReadingPointRange?.endContainer?.parentElement, 'remove', 1);

      customReadingPointRange = undefined;
    }

    exploredCharCount = calculator.calcExploredCharCount(customReadingPointRange);

    if (isUser) {
      previousIntendedCount = exploredCharCount;

      if ($selectionToBookmarkEnabled$) {
        clearRange(window);
      }
    }

    bookmarkData.then((data) => {
      useExploredCharCount = isUser || !!customReadingPointRange;
      updateBookmarkScreen(data);
    });
    scheduleActiveTocItemUpdate();
  });

  tocTargets$.pipe(takeUntil(destroy$)).subscribe((targets) => {
    tocTargets = targets;
    tocTargetsBySourceHref = groupTocTargetsBySourceHref(targets);
    clearActiveTocTargetCache();
    scheduleActiveTocItemUpdate();
  });

  if (autoBookmark) {
    pageChange$
      .pipe(debounceTime(autoBookmarkTime * 1000), takeUntil(destroy$))
      .subscribe((isUser) => {
        if (isUser) {
          dispatch('bookmark');
        }
      });
  }

  currentSection$
    .pipe(
      distinctUntilChanged(
        (previous, current) => previous.index === current.index && previous.html === current.html
      ),
      takeUntil(destroy$)
    )
    .subscribe(() => {
      clearActiveTocTargetCache();
      allowDisplay = false;
    });

  currentSection$.pipe(takeUntil(destroy$)).subscribe(({ index, html }) => {
    const renderToken = ++displayedSectionRenderToken;
    displayedSectionIndex = index;
    currentSectionId = sections[index]?.id || '';
    currentSectionSourceHref = sections[index]?.sourceHref || '';
    displayedHtml = html;
    displayedSectionMountKey = renderToken;
  });

  iffBrowser(() => fromEvent<WheelEvent>(document.body, 'wheel', { passive: true }))
    .pipe(
      filter(
        () =>
          !sectionJumpPending &&
          !wheelNavigationLocked &&
          !$disableWheelNavigation$ &&
          !$skipKeyDownListener$
      ),
      throttleTime(50),
      takeUntil(destroy$)
    )
    .subscribe((ev) => {
      let multiplier = (ev.deltaX < 0 ? -1 : 1) * (verticalMode ? -1 : 1);
      if (!ev.deltaX) {
        multiplier = ev.deltaY < 0 ? -1 : 1;
      }

      if (paginationTransitionMode === PaginationTransitionMode.Glide) {
        concretePageManager?.flipColumn(multiplier as -1 | 1);
      } else {
        concretePageManager?.flipPage(multiplier as -1 | 1);
      }

      if (concretePageManager?.isSectionTransitionPending()) {
        lockWheelNavigation();
      }
    });

  function updateAfterCustomReadingPointUpdate(updatedCustomReadingPosition: Range | undefined) {
    if (!calculator) {
      return;
    }

    exploredCharCount = calculator.calcExploredCharCount(updatedCustomReadingPosition);
    previousIntendedCount = exploredCharCount;

    updateSectionData(updatedCustomReadingPosition);
  }

  function updateSectionData(updatedCustomReadingRange: Range | undefined) {
    if (!concretePageManager || !calculator) {
      return;
    }

    concretePageManager.updateSectionDataByOffset(
      calculator.getOffsetToRange(updatedCustomReadingRange, columnCount)
    );
  }

  function waitForSectionReady(sectionIndex: number) {
    return new Promise<SectionCharacterStatsCalculator | undefined>((resolve) => {
      let resolved = false;

      sectionReadyWithIndex$
        .pipe(
          filter(({ index }) => index === sectionIndex),
          take(1),
          takeUntil(
            merge(
              destroy$,
              sectionIndex$.pipe(
                skip(1),
                filter((index) => index !== sectionIndex)
              )
            )
          )
        )
        .subscribe({
          next: ({ calculator: readyCalculator }) => {
            resolved = true;
            resolve(readyCalculator);
          },
          complete: () => {
            if (!resolved) {
              resolve(undefined);
            }
          }
        });
    });
  }

  function setPageManager(nextPageManager: PageManagerPaginated) {
    sectionJumpToken += 1;
    sectionJumpPending = false;
    clearActiveTocTargetCache();
    cancelActiveTocFrame();
    concretePageManager?.destroy();
    concretePageManager = nextPageManager;
    pageManager = nextPageManager;
  }

  function lockWheelNavigation() {
    wheelNavigationLocked = true;

    if (wheelNavigationUnlockTimer) {
      clearTimeout(wheelNavigationUnlockTimer);
    }

    wheelNavigationUnlockTimer = setTimeout(() => {
      wheelNavigationLocked = false;
      wheelNavigationUnlockTimer = undefined;
    }, 700);
  }

  function clearWheelNavigationLock() {
    if (wheelNavigationUnlockTimer) {
      clearTimeout(wheelNavigationUnlockTimer);
      wheelNavigationUnlockTimer = undefined;
    }

    wheelNavigationLocked = false;
  }

  async function jumpToSectionStart(sectionIndex: number, isUser: boolean) {
    const pageManagerInstance = concretePageManager;

    if (!pageManagerInstance || sectionIndex < 0 || sectionIndex >= sections.length) {
      return undefined;
    }

    const jumpToken = ++sectionJumpToken;
    sectionJumpPending = true;

    try {
      pageManagerInstance.beginSectionTransition(sectionIndex);

      if (
        sectionIndex$.getValue() !== sectionIndex ||
        displayedSectionIndex !== sectionIndex ||
        calculatorSectionIndex !== sectionIndex
      ) {
        const sectionReadyPromise = waitForSectionReady(sectionIndex);

        sectionIndex$.next(sectionIndex);

        const updatedCalculator = await sectionReadyPromise;

        if (
          !updatedCalculator ||
          jumpToken !== sectionJumpToken ||
          sectionIndex$.getValue() !== sectionIndex
        ) {
          return undefined;
        }

        pageManagerInstance.jumpTo(0, isUser);
        updatedCalculator.updateParagraphPos();
        return updatedCalculator;
      }

      pageManagerInstance.jumpTo(0, isUser);
      calculator?.updateParagraphPos();
      return calculator;
    } finally {
      if (jumpToken === sectionJumpToken) {
        pageManagerInstance.completeSectionTransition(sectionIndex);
        sectionJumpPending = false;
      }
    }
  }

  async function jumpToSectionTarget(targetId: string, isUser = true) {
    const nextSectionIndex = sections.findIndex(
      (section) => section.id === targetId || sectionContainsSelector(section, `[id="${targetId}"]`)
    );

    if (nextSectionIndex < 0) {
      return false;
    }

    return !!(await jumpToSectionStart(nextSectionIndex, isUser));
  }

  async function jumpToReaderTarget(target: ReaderTarget, isUser = true, highlight = true) {
    const nextSectionIndex = sections.findIndex((section) =>
      sectionContainsReaderTarget(section, target)
    );

    if (nextSectionIndex < 0) {
      if (target.sourceHref) {
        return false;
      }

      return target.fragment ? jumpToSectionTarget(target.fragment, isUser) : false;
    }

    const updatedCalculator = await jumpToSectionStart(nextSectionIndex, isUser);

    if (!updatedCalculator || !contentEl) {
      return false;
    }

    if (target.sourceHref && !target.fragment && !target.blockId) {
      return true;
    }

    const targetElement = findReaderTargetElement(contentEl, target);

    if (!targetElement) {
      return true;
    }

    const targetScrollPos = getTargetElementScrollPos(updatedCalculator, targetElement);

    if (targetScrollPos < 0) {
      return true;
    }

    concretePageManager?.jumpTo(targetScrollPos, isUser);
    updatedCalculator.updateParagraphPos();

    if (highlight) {
      highlightReaderTargetElementAfterPaint(targetElement);
    }

    return true;
  }

  function onHtmlLoad() {
    if (!scrollEl || !contentEl || !sectionContentEl || displayedSectionIndex < 0) return;

    const loadedSectionIndex = displayedSectionIndex;
    if (loadedSectionIndex !== calculatorSectionIndex) {
      // Measure the new section in its own coordinates, before resolving a destination.
      scrollEl.scrollTo({ [verticalMode ? 'top' : 'left']: 0 });
      virtualScrollPos$.next(0);
    }
    const nextCalculator = new SectionCharacterStatsCalculator(
      sectionContentEl,
      sections.map((section) => section.characterCount),
      virtualScrollPos$,
      () => width,
      () => height,
      () => gap,
      verticalMode,
      scrollEl,
      document
    );
    calculator?.destroy();
    clearActiveTocTargetCache();
    preparedCalculator = undefined;
    calculator = nextCalculator;
    calculatorSectionIndex = loadedSectionIndex;
    exploredCharCount = 0;
    previousIntendedCount = 0;
    bookCharCount = nextCalculator.charCount;

    const activeFontLoadAttempt = ++fontLoadAttempt;
    const timeout = isStoredFont(fontFamilyGroupOne, $userFonts$) ? 30000 : 10000;

    void waitForReaderFontLoad(fontSize, fontFamilyGroupOne, timeout)
      .then((result) => {
        if (activeFontLoadAttempt !== fontLoadAttempt) {
          return;
        }

        if (result === 'error' || result === 'timeout') {
          logger.error(`Error loading primary Font: ${fontFamilyGroupOne}`);
        }

        triggerContentChange(nextCalculator, loadedSectionIndex);
      })
      .catch((error: any) => {
        if (activeFontLoadAttempt !== fontLoadAttempt) {
          return;
        }

        logger.error(`Error checking Font Load: ${error.message}`);
        triggerContentChange(nextCalculator, loadedSectionIndex);
      });
  }

  function triggerContentChange(
    calculatorInstance = calculator,
    sectionIndex = calculatorSectionIndex
  ) {
    if (
      !calculatorInstance ||
      !scrollEl ||
      !contentEl ||
      !sectionContentEl ||
      sectionIndex < 0 ||
      calculatorInstance !== calculator ||
      sectionIndex !== calculatorSectionIndex ||
      sectionIndex !== displayedSectionIndex ||
      sectionIndex !== sectionIndex$.getValue() ||
      !sections[sectionIndex]
    )
      return;

    calculatorInstance.updateCurrentSection(sectionIndex);
    preparedCalculator = calculatorInstance;
    dispatch('contentChange', {
      contentEl: sectionContentEl,
      scope: 'section',
      sectionId: sections[sectionIndex].id
    });
  }

  async function onContentDisplayChange(
    _calculator: SectionCharacterStatsCalculator,
    sectionIndex: number
  ) {
    if (
      sectionIndex < 0 ||
      _calculator !== calculator ||
      _calculator !== preparedCalculator ||
      sectionIndex !== calculatorSectionIndex ||
      displayedSectionIndex !== sectionIndex ||
      sectionIndex$.getValue() !== sectionIndex
    ) {
      return;
    }

    _calculator.updateParagraphPos();
    exploredCharCount = _calculator.calcExploredCharCount(customReadingPointRange);
    sectionReady$.next(_calculator);
    sectionReadyWithIndex$.next({
      index: sectionIndex,
      calculator: _calculator
    });
    sectionRenderComplete$.next(sectionIndex);
    scheduleActiveTocItemUpdate();

    if (scrollWhenReady) {
      scrollWhenReady = false;
      restoringPosition = true;
      const revision = contentRevision;
      try {
        const data = await bookmarkData;
        if (revision !== contentRevision) return;
        if (data && bookmarkManager) {
          exploredCharCount = data.exploredCharCount || 0;
          await bookmarkManager.scrollToBookmark(data);
        }
      } catch (error) {
        logger.error(`Failed to restore reading position: ${error}`);
      } finally {
        if (revision === contentRevision) restoringPosition = false;
      }
      if (revision !== contentRevision) return;
    } else {
      bookmarkData.then(updateBookmarkScreen);
    }
    if (restoringPosition) return;
    const renderToken = displayedSectionRenderToken;
    const revision = contentRevision;
    if (
      revision === contentRevision &&
      renderToken === displayedSectionRenderToken &&
      displayedSectionIndex === sectionIndex$.getValue() &&
      calculatorSectionIndex === displayedSectionIndex &&
      !restoringPosition
    ) {
      allowDisplay = true;
    }
  }

  function updateBookmarkScreen(data: BooksDbBookmarkData | undefined) {
    localBookmark = data;
    updateSyncedBookmarkScreen();

    const bookmarkCharCount = data?.exploredCharCount;
    if (
      !calculator ||
      !data ||
      bookmarkCharCount === undefined ||
      !Number.isFinite(bookmarkCharCount)
    )
      return;

    const result = calculator.checkBookmarkOnScreen(
      bookmarkCharCount,
      concreteBookmarkManager?.getBookmarkScrollPosition(data)
    );

    const placement = calculator.getBookmarkPlacement(
      bookmarkCharCount,
      concreteBookmarkManager?.getBookmarkScrollPosition(data)
    );
    bookmarkMarker = placement && getBookmarkMarker(placement);
    bookmarkMarkerScrollPos = placement?.pageScrollPos ?? 0;

    if (result.isBookmarkScreen && data.exploredCharCount !== undefined) {
      if (result.node && !useExploredCharCount && !result.isFirstNode) {
        updateSectionData(createRange(result.node));
      } else if (result.isFirstNode) {
        updateSectionData(undefined);
      }

      exploredCharCount = useExploredCharCount ? exploredCharCount : data.exploredCharCount;
      previousIntendedCount = exploredCharCount;
    }

    useExploredCharCount = true;
    isBookmarkScreen = result.isBookmarkScreen;
  }

  /** Marker for the synced bookmark, unless it is where this device's bookmark is. */
  function updateSyncedBookmarkScreen() {
    const charCount = syncedBookmark?.exploredCharCount;

    if (
      !calculator ||
      !syncedBookmark ||
      charCount === undefined ||
      !Number.isFinite(charCount) ||
      isSameBookmarkPosition(localBookmark, syncedBookmark)
    ) {
      syncedBookmarkMarker = undefined;
      return;
    }

    const placement = calculator.getBookmarkPlacement(
      charCount,
      concreteBookmarkManager?.getBookmarkScrollPosition(syncedBookmark)
    );
    syncedBookmarkMarker = placement && getBookmarkMarker(placement);
    syncedBookmarkMarkerScrollPos = placement?.pageScrollPos ?? 0;
  }

  /** Marker as placed on the bookmark's own page; getMarkerTransform moves it with the text. */
  function getBookmarkMarker(
    result: NonNullable<ReturnType<SectionCharacterStatsCalculator['getBookmarkPlacement']>>
  ): BookmarkMarker {
    if (!scrollEl) {
      return getDefaultBookmarkMarker(0);
    }

    const dimentionAdjustment = Number(
      getComputedStyle(scrollEl)[verticalMode ? 'marginTop' : 'marginRight'].replace(/px$/, '')
    );

    if (!result.bookmarkPos) {
      return getDefaultBookmarkMarker(dimentionAdjustment);
    }

    const { lineCenter } = result.bookmarkPos;

    if (verticalMode) {
      return {
        top: dimentionAdjustment ? `${dimentionAdjustment}px` : '0.5rem',
        left: `${lineCenter ?? result.bookmarkPos.left}px`,
        right: undefined,
        transform: lineCenter === undefined ? undefined : 'translateX(-50%)'
      };
    }

    return {
      top: `${lineCenter ?? result.bookmarkPos.top}px`,
      transform: lineCenter === undefined ? undefined : 'translateY(-50%)',
      right: undefined,
      left:
        result.bookmarkPos.left > 0
          ? `calc(${result.bookmarkPos.left}px - ${$isMobile$ ? '15' : '20'}px)`
          : `calc(${Math.max($isMobile$ ? 15 : 20, dimentionAdjustment)}px)`
    };
  }

  /** Shown while any of the marker's page is on screen, so it slides in and out with it. */
  function isMarkerOnScreen(markerScrollPos: number, scrollPos: number) {
    return Math.abs(markerScrollPos - scrollPos) < (verticalMode ? height : width);
  }

  /** Moves a marker by the same amount as the text during a page glide. */
  function getMarkerTransform(
    marker: BookmarkMarker,
    markerScrollPos: number,
    scrollPos: number,
    vertical: boolean
  ) {
    const shift = markerScrollPos - scrollPos;
    if (Math.abs(shift) < 0.5) return marker.transform;

    const translate = vertical ? `translate3d(0, ${shift}px, 0)` : `translate3d(${shift}px, 0, 0)`;
    return marker.transform ? `${translate} ${marker.transform}` : translate;
  }

  function getDefaultBookmarkMarker(dimensionAdjustment: number): BookmarkMarker {
    if (verticalMode) {
      return {
        transform: undefined,
        top: dimensionAdjustment ? `${dimensionAdjustment}px` : '0.5rem',
        left: $firstDimensionMargin$ ? `${width - $firstDimensionMargin$}px` : undefined,
        right: $firstDimensionMargin$ ? undefined : '0.75rem'
      };
    }

    return {
      transform: undefined,
      top: $firstDimensionMargin$ ? `${$firstDimensionMargin$}px` : '0.5rem',
      left: dimensionAdjustment ? `calc(${dimensionAdjustment}px + 0.75rem)` : '0.75rem',
      right: undefined
    };
  }

  function scheduleActiveTocItemUpdate() {
    if (!browser) {
      return;
    }

    cancelActiveTocFrame();

    activeTocFrame = requestAnimationFrame(() => {
      activeTocFrame = undefined;
      updateActiveTocItemFromPage();
    });
  }

  function updateActiveTocItemFromPage() {
    if (!contentEl || !scrollEl || !calculator || !tocTargets.length) {
      return;
    }

    const sourceHref = sections[displayedSectionIndex]?.sourceHref;

    if (!sourceHref) {
      return;
    }

    const activeTarget = getActivePaginatedTocTarget(tocTargetsBySourceHref.get(sourceHref) || []);

    if (!activeTarget) {
      return;
    }

    setActiveTocItem({
      id: activeTarget.id,
      sourceHref: activeTarget.sourceHref,
      targetFragment: activeTarget.targetFragment
    });
  }

  function getActivePaginatedTocTarget(sourceTargets: TocTarget[]) {
    if (!contentEl || !scrollEl || !calculator || !sourceTargets.length) {
      return undefined;
    }

    const currentScrollPos = virtualScrollPos$.getValue();
    const viewportRect = getReaderViewportRect(scrollEl);
    let closestReachedTarget: PaginatedTocTargetCandidate | undefined;
    let closestUpcomingTarget: PaginatedTocTargetCandidate | undefined;

    sourceTargets.forEach((target) => {
      const resolvedTarget = resolvePaginatedTocTarget(target);

      if (!resolvedTarget) {
        return;
      }

      const rect = resolvedTarget.element.getBoundingClientRect();
      const candidate = {
        target,
        pageDistance: Math.abs(resolvedTarget.scrollPos - currentScrollPos),
        visualDistance: getPaginatedTocVisualDistance(rect, viewportRect),
        visible: rectIntersects(rect, viewportRect),
        specificity: target.targetFragment ? 1 : 0,
        depth: target.depth,
        order: target.order
      };

      if (resolvedTarget.scrollPos <= currentScrollPos + 1) {
        if (isBetterPaginatedTocTargetCandidate(candidate, closestReachedTarget, true)) {
          closestReachedTarget = candidate;
        }
      } else if (isBetterPaginatedTocTargetCandidate(candidate, closestUpcomingTarget, false)) {
        closestUpcomingTarget = candidate;
      }
    });

    return (closestReachedTarget || closestUpcomingTarget)?.target;
  }

  type PaginatedTocTargetCandidate = {
    target: TocTarget;
    pageDistance: number;
    visualDistance: number;
    visible: boolean;
    specificity: number;
    depth: number;
    order: number;
  };

  type ResolvedPaginatedTocTarget = {
    element: Element;
    scrollPos: number;
  };

  function isBetterPaginatedTocTargetCandidate(
    candidate: PaginatedTocTargetCandidate,
    current: PaginatedTocTargetCandidate | undefined,
    preferLater: boolean
  ) {
    if (!current) {
      return true;
    }

    if (Math.abs(candidate.pageDistance - current.pageDistance) > 1) {
      return candidate.pageDistance < current.pageDistance;
    }

    if (candidate.visible !== current.visible) {
      return candidate.visible;
    }

    if (candidate.specificity !== current.specificity) {
      return candidate.specificity > current.specificity;
    }

    if (Math.abs(candidate.visualDistance - current.visualDistance) > 1) {
      return candidate.visualDistance < current.visualDistance;
    }

    if (candidate.depth !== current.depth) {
      return candidate.depth > current.depth;
    }

    return preferLater ? candidate.order > current.order : candidate.order < current.order;
  }

  function getPaginatedTocVisualDistance(rect: DOMRect, viewportRect: DOMRect) {
    const readingPoint = verticalMode
      ? viewportRect.right - (firstDimensionMargin || 0)
      : viewportRect.top + (firstDimensionMargin || 0);
    const axisPosition = verticalMode ? rect.right : rect.top;

    return Math.abs(axisPosition - readingPoint);
  }

  function rectIntersects(rect: DOMRect, viewportRect: DOMRect) {
    return (
      rect.right >= viewportRect.left &&
      rect.left <= viewportRect.right &&
      rect.bottom >= viewportRect.top &&
      rect.top <= viewportRect.bottom &&
      (rect.width > 0 || rect.height > 0)
    );
  }

  function cancelActiveTocFrame() {
    if (activeTocFrame === undefined) {
      return;
    }

    cancelAnimationFrame(activeTocFrame);
    activeTocFrame = undefined;
  }

  function resolvePaginatedTocTarget(target: TocTarget) {
    if (!contentEl || !calculator) {
      return undefined;
    }

    if (
      activeTocTargetCacheRoot !== contentEl ||
      activeTocTargetCacheSectionIndex !== displayedSectionIndex
    ) {
      clearActiveTocTargetCache();
      activeTocTargetCacheRoot = contentEl;
      activeTocTargetCacheSectionIndex = displayedSectionIndex;
    }

    const cacheKey = getTocTargetLocationKey(target);

    if (activeTocTargetCache.has(cacheKey)) {
      return activeTocTargetCache.get(cacheKey);
    }

    const targetElement = findReaderTargetElement(contentEl, {
      sourceHref: target.sourceHref,
      fragment: target.targetFragment
    });

    if (!targetElement) {
      activeTocTargetCache.set(cacheKey, undefined);
      return undefined;
    }

    const targetScrollPos = getTargetElementScrollPos(calculator, targetElement);
    const resolvedTarget =
      targetScrollPos < 0
        ? undefined
        : {
            element: targetElement,
            scrollPos: targetScrollPos
          };

    activeTocTargetCache.set(cacheKey, resolvedTarget);

    return resolvedTarget;
  }

  function clearActiveTocTargetCache() {
    activeTocTargetCacheRoot = undefined;
    activeTocTargetCacheSectionIndex = -1;
    activeTocTargetCache.clear();
  }

  function onSwipe(ev: CustomEvent<{ direction: 'top' | 'right' | 'left' | 'bottom' | null }>) {
    if (!concretePageManager || sectionJumpPending || $skipKeyDownListener$) return;
    if (!swipeStartedWithTouch) return;
    if (ev.detail.direction !== 'left' && ev.detail.direction !== 'right') return;
    const swipeLeft = ev.detail.direction === 'left';
    const nextPage = verticalMode ? !swipeLeft : swipeLeft;
    concretePageManager.flipPage(nextPage ? 1 : -1);
  }

  function onSwipePointerDown(ev: PointerEvent) {
    swipeStartedWithTouch = ev.pointerType === 'touch';
  }

  function onSwipeTouchStart() {
    swipeStartedWithTouch = true;
  }

  function onSwipeMouseDown() {
    swipeStartedWithTouch = false;
  }

  function onKeydown(ev: KeyboardEvent) {
    if (
      !concretePageManager ||
      sectionJumpPending ||
      $skipKeyDownListener$ ||
      ev.defaultPrevented ||
      ev.altKey ||
      ev.ctrlKey ||
      ev.shiftKey ||
      ev.metaKey ||
      ev.repeat ||
      isEditableEventTarget(ev.target)
    )
      return;
    switch (ev.code) {
      case 'ArrowLeft':
      case 'KeyA':
        concretePageManager[verticalMode ? 'nextPage' : 'prevPage']();
        break;
      case 'ArrowRight':
      case 'KeyD':
        concretePageManager[verticalMode ? 'prevPage' : 'nextPage']();
        break;
      case 'ArrowUp':
        concretePageManager.prevPage();
        break;
      case 'ArrowDown':
        concretePageManager.nextPage();
        break;
      default:
        return;
    }

    ev.preventDefault();
    ev.stopImmediatePropagation();
  }

  function isEditableEventTarget(target: EventTarget | null) {
    return (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    );
  }

  nextChapter$.pipe(takeUntil(destroy$)).subscribe((chapterId) => {
    void jumpToSectionTarget(chapterId, true);
  });

  readerTargetNavigation$.pipe(takeUntil(destroy$)).subscribe(({ target, highlight = true }) => {
    void jumpToReaderTarget(target, true, highlight);
  });
</script>

<div
  class="book-content-window m-auto"
  class:book-content-window--glide={paginationTransitionMode === PaginationTransitionMode.Glide}
  class:book-content-window--vertical={verticalMode}
  bind:this={windowEl}
  style:--book-content-page-bleed="{pageBleed}px"
  style:--book-content-window-background={backgroundColor}
  style:view-transition-name="ttu-reader-page"
  style:width="{width}px"
  style:padding-top={verticalMode ? `${pageBleed}px` : undefined}
  style:padding-bottom={verticalMode ? `${pageBleed}px` : undefined}
>
  <div
    bind:this={scrollEl}
    data-ttu-viewport-inset-x={verticalMode ? 0 : pageBleed}
    data-ttu-viewport-inset-y={verticalMode ? pageBleed : 0}
    style:color={fontColor}
    style:font-size="{fontSize}px"
    style:line-height={lineHeight}
    style:padding-top={!verticalMode && firstDimensionMargin
      ? `${firstDimensionMargin}px`
      : verticalMode && pageBleed
        ? `${pageBleed}px`
        : undefined}
    style:padding-bottom={!verticalMode && firstDimensionMargin
      ? `${firstDimensionMargin}px`
      : verticalMode && pageBleed
        ? `${pageBleed}px`
        : undefined}
    style:padding-left={verticalMode && firstDimensionMargin
      ? `${firstDimensionMargin}px`
      : !verticalMode && pageBleed
        ? `${pageBleed}px`
        : undefined}
    style:padding-right={verticalMode && firstDimensionMargin
      ? `${firstDimensionMargin}px`
      : !verticalMode && pageBleed
        ? `${pageBleed}px`
        : undefined}
    style:margin-left={!verticalMode && pageBleed ? `-${pageBleed}px` : undefined}
    style:margin-right={!verticalMode && pageBleed ? `-${pageBleed}px` : undefined}
    style:margin-top={verticalMode && pageBleed ? `-${pageBleed}px` : undefined}
    style:margin-bottom={verticalMode && pageBleed ? `-${pageBleed}px` : undefined}
    style:max-width={width ? `${width + (verticalMode ? 0 : pageBleed * 2)}px` : undefined}
    style:max-height={verticalMode && height ? `${height + pageBleed * 2}px` : undefined}
    style:--book-content-page-bleed="{pageBleed}px"
    style:--book-content-page-bleed-x="{verticalMode ? 0 : pageBleed}px"
    style:--font-family-serif={getReaderFontFamilyCssValue(fontFamilyGroupOne)}
    style:--font-family-sans-serif={getReaderFontFamilyCssValue(fontFamilyGroupTwo, 'Noto Sans JP')}
    style:--book-content-hint-furigana-font-color={hintFuriganaFontColor}
    style:--book-content-hint-furigana-shadow-color={hintFuriganaShadowColor}
    style:--book-content-selection-color={selectionFontColor || undefined}
    style:--book-content-selection-background-color={selectionBackgroundColor || undefined}
    style:--book-content-child-width="{width}px"
    style:--book-content-child-height="{height}px"
    style:--book-content-child-column-width={!verticalMode && columnCount === 1 ? `${width}px` : ''}
    style:--book-content-column-count={columnCount}
    style:--book-content-image-max-width="{verticalMode
      ? width
      : (width + gap) / columnCount - gap}px"
    style:--book-content-text-margin="{textMarginValue ?? 0}rem"
    style:--book-content-text-intendation="{textIndentation ?? 0}rem"
    style:font-feature-settings={fontFeatureSettings}
    style:text-orientation={verticalTextOrientation}
    class:book-content--avoid-page-break={avoidPageBreak}
    class:book-content--scroll-window={pageBleed > 0}
    class:book-content--writing-vertical-rl={verticalMode}
    class:book-content--writing-horizontal-rl={!verticalMode}
    class:book-content--hide-furigana={hideFurigana}
    class:book-content--hide-spoiler-image={hideSpoilerImage}
    class:book-content--furigana-style-hide={furiganaStyle === FuriganaStyle.Hide}
    class:book-content--furigana-style-partial={furiganaStyle === FuriganaStyle.Partial}
    class:book-content--furigana-style-toggle={furiganaStyle === FuriganaStyle.Toggle}
    class:book-content--furigana-style-full={furiganaStyle === FuriganaStyle.Full}
    class:ttu-apply-important={prioritizeReaderStyles}
    class:ttu-apply-justification={enableTextJustification}
    class:ttu-text-wrap-pretty={enableTextWrapPretty}
    class:book-content--ignore-publisher-text-colors={ignorePublisherFontColors}
    class="book-content m-auto"
    use:swipe={{ timeframe: 500, minSwipeDistance: $swipeThreshold$, touchAction: 'pan-y' }}
    on:pointerdown={onSwipePointerDown}
    on:touchstart={onSwipeTouchStart}
    on:mousedown={onSwipeMouseDown}
    on:swipe={onSwipe}
  >
    <div class="book-content-motion" bind:this={motionEl}>
      <div class="book-content-container" bind:this={contentEl}>
        <div
          class="book-section-text"
          id={currentSectionId || null}
          data-ttu-source-href={currentSectionSourceHref || null}
          bind:this={sectionContentEl}
        >
          {#key displayedSectionMountKey}
            <HtmlRenderer html={displayedHtml} on:load={onHtmlLoad} />
          {/key}
        </div>
        {#if followingSection && displayedSectionIndex >= 0}
          <SectionContinuation
            {nextSectionTitle}
            {verticalMode}
            on:continue={() => concretePageManager?.nextSection()}
          />
        {/if}
      </div>
    </div>
    <div class="book-content-tail-spacer" bind:this={tailSpacerEl} aria-hidden="true"></div>
  </div>
</div>

{#if !allowDisplay}
  <ReaderLoadingScreen {fontColor} {backgroundColor} />
{/if}

{#if syncedBookmarkMarker && isMarkerOnScreen(syncedBookmarkMarkerScrollPos, $virtualScrollPos$)}
  <div
    class="pointer-events-none fixed flex text-base opacity-70 sm:text-xl"
    style:color={SYNCED_BOOKMARK_COLOR}
    style:top={syncedBookmarkMarker.top}
    style:left={syncedBookmarkMarker.left}
    style:right={syncedBookmarkMarker.right}
    style:transform={getMarkerTransform(
      syncedBookmarkMarker,
      syncedBookmarkMarkerScrollPos,
      $virtualScrollPos$,
      verticalMode
    )}
    title="Synced bookmark"
  >
    <Fa icon={faBookmark} />
  </div>
{/if}

{#if bookmarkMarker && isMarkerOnScreen(bookmarkMarkerScrollPos, $virtualScrollPos$)}
  {@const inSync = isSameBookmarkPosition(localBookmark, syncedBookmark)}
  <div
    class="fixed flex text-base sm:text-xl"
    class:opacity-25={!inSync}
    class:opacity-70={inSync}
    style:color={inSync ? SYNCED_BOOKMARK_COLOR : fontColor}
    style:top={bookmarkMarker.top}
    style:left={bookmarkMarker.left}
    style:right={bookmarkMarker.right}
    style:transform={getMarkerTransform(
      bookmarkMarker,
      bookmarkMarkerScrollPos,
      $virtualScrollPos$,
      verticalMode
    )}
  >
    <Fa icon={faBookmark} />
  </div>
{/if}

<svelte:window on:keydown={onKeydown} on:resize={() => (isResizing = true)} />

<style lang="scss">
  @use '../styles';

  @mixin ruby-edge-clearance($property) {
    :global(
      .book-section-text
        > *:not(.ttu-book-html-wrapper)
        > *:has(ruby):has(rt):not(:has(> :is(p, div, section, article, blockquote, ul, ol)))
    ),
    :global(
      .book-section-text
        > div.ttu-book-html-wrapper
        > div.ttu-book-body-wrapper
        > *:has(ruby):has(rt):not(:has(> :is(p, div, section, article, blockquote, ul, ol)))
    ),
    :global(
      .book-section-text
        > div.ttu-book-html-wrapper
        > div.ttu-book-body-wrapper
        > *
        > *:has(ruby):has(rt)
    ) {
      #{$property}: var(--book-content-ruby-edge-clearance) !important;
    }
  }

  .book-content {
    overflow: hidden;
    position: relative;
    width: calc(var(--book-content-child-width, 95vh) + var(--book-content-page-bleed-x, 0px) * 2);
  }

  .book-content-window {
    position: relative;

    &.book-content-window--glide {
      // Paint only the small edge bands instead of masking the entire text layer.
      &::before,
      &::after {
        content: '';
        position: absolute;
        pointer-events: none;
        z-index: 1;
        top: 0;
        bottom: 0;
        width: var(--book-content-page-bleed, 0px);
      }

      &::before {
        left: calc(-1 * var(--book-content-page-bleed, 0px));
        background: linear-gradient(
          to right,
          var(--book-content-window-background, var(--background-color)),
          transparent
        );
      }

      &::after {
        right: calc(-1 * var(--book-content-page-bleed, 0px));
        background: linear-gradient(
          to left,
          var(--book-content-window-background, var(--background-color)),
          transparent
        );
      }

      &.book-content-window--vertical {
        &::before,
        &::after {
          left: 0;
          right: 0;
          width: auto;
          height: var(--book-content-page-bleed, 0px);
        }

        &::before {
          bottom: auto;
          background: linear-gradient(
            to bottom,
            var(--book-content-window-background, var(--background-color)),
            transparent
          );
        }

        &::after {
          top: auto;
          background: linear-gradient(
            to top,
            var(--book-content-window-background, var(--background-color)),
            transparent
          );
        }
      }
    }
  }

  .book-content-motion {
    position: relative;
    width: 100%;
  }

  .book-content-container {
    column-count: var(--book-content-column-count, 1);
    column-width: var(
      --book-content-child-column-width,
      auto
    ); // required for WebKit + column-count 1
    column-gap: 40px;
    column-fill: auto;
    height: var(--book-content-child-height, 95vh);

    :global(.ttu-illustration-container) {
      max-width: var(--book-content-image-max-width, 95vh) !important;
      max-height: var(--book-content-child-height, 95vh) !important;
    }
  }

  .book-content-tail-spacer {
    visibility: hidden;
    pointer-events: none;
    width: 0;
    height: 0;
  }

  .book-content--scroll-window .book-content-tail-spacer {
    position: absolute;
    top: 0;
    left: 0;
  }

  .book-content {
    :global(svg),
    :global(img) {
      max-width: var(--book-content-image-max-width, 100vw);
      max-height: var(--book-content-child-height, 100vh);
    }

    &.book-content--avoid-page-break {
      :global(p) {
        break-inside: avoid;
      }
    }

    :global(.ttu-img-container) {
      // Needed for Blink rendering engine
      break-inside: avoid;
    }
  }

  .book-content--writing-vertical-rl {
    .book-content-container {
      column-width: var(--book-content-child-height, 100vh);
      width: 100%;
      height: auto;
    }

    @include ruby-edge-clearance('padding-right');
  }

  .book-content--writing-horizontal-rl {
    @include ruby-edge-clearance('padding-top');
  }

  :global(::view-transition-old(root)),
  :global(::view-transition-new(root)) {
    animation: none;
  }

  :global(::view-transition-group(ttu-reader-page)) {
    animation-duration: 180ms;
  }

  :global(::view-transition-old(ttu-reader-page)),
  :global(::view-transition-new(ttu-reader-page)) {
    animation-duration: 180ms;
    animation-timing-function: ease-in-out;
  }

  :global(
    html:active-view-transition-type(ttu-reader-unfurl)::view-transition-group(ttu-reader-page)
  ) {
    animation: none;
  }

  :global(
    html:active-view-transition-type(ttu-reader-unfurl)::view-transition-old(ttu-reader-page)
  ),
  :global(
    html:active-view-transition-type(ttu-reader-unfurl)::view-transition-new(ttu-reader-page)
  ) {
    --unfurl-x: 12px;
    --unfurl-y: 0px;
    --unfurl-scale-x: 0.985;
    --unfurl-scale-y: 1;
    transform-origin: left center;
    animation-fill-mode: both;
  }

  :global(
    html:active-view-transition-type(ttu-reader-backward)::view-transition-old(ttu-reader-page)
  ),
  :global(
    html:active-view-transition-type(ttu-reader-backward)::view-transition-new(ttu-reader-page)
  ) {
    --unfurl-x: -12px;
  }

  :global(
    html:active-view-transition-type(ttu-reader-vertical)::view-transition-old(ttu-reader-page)
  ),
  :global(
    html:active-view-transition-type(ttu-reader-vertical)::view-transition-new(ttu-reader-page)
  ) {
    --unfurl-x: 0px;
    --unfurl-y: 12px;
    --unfurl-scale-x: 1;
    --unfurl-scale-y: 0.985;
    transform-origin: center top;
  }

  :global(
    html:active-view-transition-type(ttu-reader-vertical):active-view-transition-type(
        ttu-reader-backward
      )::view-transition-old(ttu-reader-page)
  ),
  :global(
    html:active-view-transition-type(ttu-reader-vertical):active-view-transition-type(
        ttu-reader-backward
      )::view-transition-new(ttu-reader-page)
  ) {
    --unfurl-y: -12px;
  }

  :global(
    html:active-view-transition-type(ttu-reader-unfurl)::view-transition-old(ttu-reader-page)
  ) {
    animation-name: ttu-reader-tuck;
    animation-duration: 130ms;
    animation-timing-function: cubic-bezier(0.4, 0, 1, 1);
  }

  :global(
    html:active-view-transition-type(ttu-reader-unfurl)::view-transition-new(ttu-reader-page)
  ) {
    animation-name: ttu-reader-unfurl;
    animation-duration: 250ms;
    animation-delay: 130ms;
    animation-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  }

  @keyframes -global-ttu-reader-tuck {
    to {
      opacity: 0;
      transform: translate(calc(-1 * var(--unfurl-x)), calc(-1 * var(--unfurl-y)))
        scale(var(--unfurl-scale-x), var(--unfurl-scale-y));
    }
  }

  @keyframes -global-ttu-reader-unfurl {
    from {
      opacity: 0;
      transform: translate(var(--unfurl-x), var(--unfurl-y))
        scale(var(--unfurl-scale-x), var(--unfurl-scale-y));
    }
    to {
      opacity: 1;
      transform: translate(0, 0) scale(1, 1);
    }
  }
</style>
