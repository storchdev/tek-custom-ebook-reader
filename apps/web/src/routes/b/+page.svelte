<script lang="ts">
  import {
    auditTime,
    combineLatest,
    startWith,
    debounceTime,
    EMPTY,
    filter,
    fromEvent,
    map,
    merge,
    NEVER,
    of,
    share,
    shareReplay,
    skip,
    Subject,
    switchMap,
    take,
    takeUntil,
    takeWhile,
    tap,
    timer
  } from 'rxjs';
  import { cubicOut, quintInOut } from 'svelte/easing';
  import { fade, fly } from 'svelte/transition';
  import { browser } from '$app/environment';
  import { HighlightStyle } from '$lib/data/highlight-style';
  import {
    getReaderScrollPosition,
    getReaderViewportRect,
    observeReaderViewport
  } from '$lib/functions/reader-viewport';
  import { transitionReaderNavigation } from '$lib/functions/reader-navigation-transition';
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import {
    faBookOpen,
    faChevronDown,
    faCircleCheck,
    faCircleExclamation,
    faCloudBolt,
    faFlag,
    faHourglassHalf,
    faPause,
    faPlay,
    faRotate,
    type IconDefinition
  } from '@fortawesome/free-solid-svg-icons';
  import BookReader from '$lib/components/book-reader/book-reader.svelte';
  import ReaderFooter from '$lib/components/book-reader/reader-footer.svelte';
  import type {
    AutoScroller,
    BookmarkManager,
    PageManager,
    SectionNavigator
  } from '$lib/components/book-reader/types';
  import LogReportDialog from '$lib/components/log-report-dialog.svelte';
  import MessageDialog from '$lib/components/message-dialog.svelte';
  import StyleSheetRenderer from '$lib/components/style-sheet-renderer.svelte';
  import {
    annotationHoverDelay$,
    annotationHoverEnabled$,
    autoBookmark$,
    autoBookmarkTime$,
    autoPositionOnResize$,
    avoidPageBreak$,
    bookReaderKeybindMap$,
    database,
    dictionaryLookupMode$,
    dictionaryPitchAccent$,
    highlightStyle$,
    enableTapEdgeToFlip$,
    enableTextJustification$,
    enableTextWrapPretty$,
    firstDimensionMargin$,
    fontFamilyGroupOne$,
    fontFamilyGroupTwo$,
    fontSize$,
    furiganaStyle$,
    hideFurigana$,
    hideSpoilerImage$,
    multiplier$,
    pageColumns$,
    paginationTransitionMode$,
    prioritizeReaderStyles$,
    secondDimensionMaxValue$,
    textIndentation$,
    textMarginValue$,
    theme$,
    trackerAutostartTime$,
    verticalMode$,
    writingMode$,
    viewMode$,
    selectionToBookmarkEnabled$,
    lineHeight$,
    syncTarget$,
    autoReplication$,
    skipKeyDownListener$,
    replicationSaveBehavior$,
    cacheStorageData$,
    confirmClose$,
    verticalCustomReadingPosition$,
    horizontalCustomReadingPosition$,
    customReadingPointEnabled$,
    statisticsEnabled$,
    openTrackerOnCompletion$,
    addCharactersOnCompletion$,
    statisticsMergeMode$,
    isOnline$,
    manualBookmark$,
    customThemes$,
    overwriteBookCompletion$,
    startDayHoursForTracker$,
    readingGoalsMergeMode$,
    pauseTrackerOnCustomPointChange$,
    hideSpoilerImageMode$,
    ignorePublisherFontColors$,
    enableVerticalFontKerning$,
    enableFontVPAL$,
    verticalTextOrientation$,
    showCharacterCounter$,
    readerControlsHidden$
  } from '$lib/data/store';
  import BookCompletionConfetti from '$lib/components/book-reader/book-completion-confetti/book-completion-confetti.svelte';
  import AnnotationSelectionToolbar from '$lib/components/book-reader/book-annotations/annotation-selection-toolbar.svelte';
  import BookAnnotationsPanel from '$lib/components/book-reader/book-annotations/book-annotations-panel.svelte';
  import { serializeAnnotationRange } from '$lib/components/book-reader/book-annotations/annotation-range';
  import DictionarySheet from '$lib/components/book-reader/book-dictionary/dictionary-sheet.svelte';
  import type { AnnotationColor } from '$lib/components/book-reader/book-annotations/annotation-colors';
  import { DictionaryLookupMode } from '$lib/data/dictionary-lookup-mode';
  import { hasSyncServer, lookupTerms, SyncServerError } from '$lib/data/sync-server-api';
  import {
    buildLookupQuery,
    selectResults,
    type LookupResult
  } from '$lib/functions/dictionary/lookup';
  import { scanTextAtPoint, showLookupHighlight } from '$lib/functions/dictionary/text-at-point';
  import BookSearchPanel from '$lib/components/book-reader/book-search/book-search-panel.svelte';
  import BookReaderHeader from '$lib/components/book-reader/book-reader-header.svelte';
  import LoadingDialog from '$lib/components/loading-dialog.svelte';
  import ReaderLoadingScreen from '$lib/components/book-reader/reader-loading-screen.svelte';
  import {
    readerImageGalleryPictures$,
    toggleImageGalleryPictureSpoiler$,
    updateImageGalleryPictureSpoilers$
  } from '$lib/components/book-reader/book-reader-image-gallery/book-reader-image-gallery';
  import BookReaderImageGallery from '$lib/components/book-reader/book-reader-image-gallery/book-reader-image-gallery.svelte';
  import {
    getDefaultStatistic,
    isTrackerMenuOpen$,
    isTrackerPaused$
  } from '$lib/components/book-reader/book-reading-tracker/book-reading-tracker';
  import BookReadingTracker from '$lib/components/book-reader/book-reading-tracker/book-reading-tracker.svelte';
  import {
    flattenBookTocEntries,
    getChapterData,
    getCurrentChapterLabel,
    nextChapter$,
    sectionList$,
    sectionProgress$,
    setActiveTocItem,
    tocIsOpen$,
    tocTargets$
  } from '$lib/components/book-reader/book-toc/book-toc';
  import BookToc from '$lib/components/book-reader/book-toc/book-toc.svelte';
  import ConfirmDialog from '$lib/components/confirm-dialog.svelte';
  import RestartBookDialog from '$lib/components/book-reader/restart-book-dialog.svelte';
  import { createRestartBookmark } from '$lib/data/database/books-db/reading-state';
  import {
    BookmarkAdvance,
    getBookmarkAdvance,
    getBookmarkCharCount,
    getCachedSyncedBookmark,
    isSameBookmarkPosition,
    setBookmarkAdvance,
    setCachedSyncedBookmark
  } from '$lib/data/synced-bookmark';
  import SyncedBookmarkNotice from '$lib/components/book-reader/synced-bookmark-notice.svelte';
  import NumberDialog from '$lib/components/number-dialog.svelte';
  import { mergeEntries } from '$lib/components/merged-header-icon/merged-entries';
  import { preFilteredTitlesForStatistics$ } from '$lib/components/statistics/statistics-types';
  import {
    currentDbVersion,
    type BooksDbAnnotation,
    type BooksDbBookData,
    type BooksDbBookmarkData,
    type BooksDbStatistic
  } from '$lib/data/database/books-db/versions/books-db';
  import { dialogManager } from '$lib/data/dialog-manager';
  import { pagePath } from '$lib/data/env';
  import { DB_VERSION, PAGE_CHANGE, SKIPKEYLISTENER, SYNCED } from '$lib/data/events';
  import { soundDesign } from '$lib/data/sound-design';
  import { createReaderPanelSound } from '$lib/functions/reader-panel-sound';
  import { fullscreenManager } from '$lib/data/fullscreen-manager';
  import { logger } from '$lib/data/logger';
  import { MergeMode } from '$lib/data/merge-mode';
  import { getStorageHandler } from '$lib/data/storage/storage-handler-factory';
  import { BaseStorageHandler } from '$lib/data/storage/handler/base-handler';
  import type { BrowserStorageHandler } from '$lib/data/storage/handler/browser-handler';
  import {
    StorageDataType,
    StorageSourceDefault,
    StorageKey
  } from '$lib/data/storage/storage-types';
  import { storageSource$ } from '$lib/data/storage/storage-view';
  import { availableThemes } from '$lib/data/theme-option';
  import { ViewMode } from '$lib/data/view-mode';
  import loadBookData from '$lib/functions/book-data-loader/load-book-data';
  import { formatPageTitle } from '$lib/functions/format-page-title';
  import { getReaderChromeStyle, getReaderSurfaceStyle } from '$lib/functions/reader-typography';
  import { iffBrowser } from '$lib/functions/rxjs/iff-browser';
  import {
    AutoReplicationType,
    ReplicationSaveBehavior
  } from '$lib/functions/replication/replication-options';
  import { replicateData } from '$lib/functions/replication/replicator';
  import { readableToObservable } from '$lib/functions/rxjs/readable-to-observable';
  import { reduceToEmptyString } from '$lib/functions/rxjs/reduce-to-empty-string';
  import { takeWhenBrowser } from '$lib/functions/rxjs/take-when-browser';
  import { tapDom } from '$lib/functions/rxjs/tap-dom';
  import { multiClickHandler } from '$lib/functions/multi-click-handler';
  import {
    executeReplicate$,
    type ReplicationContext
  } from '$lib/functions/replication/replication-progress';
  import { getDateKey } from '$lib/functions/statistic-util';
  import { clickOutside } from '$lib/functions/use-click-outside';
  import { convertRemToPixels, isMobile$, limitToRange } from '$lib/functions/utils';
  import {
    readerTargetNavigation$,
    type ReaderTargetNavigation
  } from '$lib/functions/reader-reference-layer/navigation';
  import {
    referenceTargetHighlightDuration,
    requestReaderTargetHoverFocus
  } from '$lib/functions/reader-reference-layer/highlight';
  import { onKeydownReader } from './on-keydown-reader';
  import { onDestroy, onMount, tick } from 'svelte';
  import Fa from 'svelte-fa';
  import {
    clearRange,
    getParagraphToPoint,
    getRangeForUserSelection,
    getReferencePoints,
    pulseElement
  } from '$lib/functions/range-util';

  let showSpinner = true;
  $: headerVisible = !$readerControlsHidden$;
  let readerControlsToggleEl: HTMLButtonElement | undefined;
  let isBookmarkScreen = false;
  let showFooter = true;
  let exploredCharCount = 0;
  let bookCharCount = 0;
  let autoScroller: AutoScroller | undefined;
  let bookmarkManager: BookmarkManager | undefined;
  let pageManager: PageManager | undefined;
  let sectionNavigator: SectionNavigator | undefined;
  let bookmarkData: Promise<BooksDbBookmarkData | undefined> = Promise.resolve(undefined);
  let customReadingPointTop = -2;
  let customReadingPointLeft = -2;
  let customReadingPoint = $verticalMode$
    ? $verticalCustomReadingPosition$
    : $horizontalCustomReadingPosition$;
  let customReadingPointScrollOffset = 0;
  let customReadingPointRange: Range | undefined;
  let lastSelectedRange: Range | undefined;
  let lastSelectedRangeWasEmpty = true;
  let annotationSelectionRect: DOMRect | undefined;
  let annotationSelectionAnchorRect: DOMRect | undefined;
  let annotationSelectionText = '';
  let annotations: BooksDbAnnotation[] = [];
  let annotationsBookId: number | undefined;
  let showAnnotationsPanel = false;
  let showSearchPanel = false;
  const panelSound = createReaderPanelSound((cue) => soundDesign.play(cue));
  $: panelSound.update(
    showAnnotationsPanel
      ? 'annotations'
      : showSearchPanel && $bookData$ && $rawBookData$
        ? 'search'
        : $tocIsOpen$ && $sectionData$
          ? 'contents'
          : undefined
  );
  let bookSearchQuery = '';
  let bookSearchQueryBookId = '';
  let activeAnnotationId = '';
  let activeAnnotationEditId = '';
  let annotationPopoverResetKey = 0;
  let selectionPointerStart:
    | {
        x: number;
        y: number;
        inReader: boolean;
      }
    | undefined;
  let selectionPointerMovedInReader = false;
  let lastReaderSelectionPointerUp = 0;
  let isSelectingCustomReadingPoint = false;
  let lookup:
    | {
        text: string;
        results: LookupResult[];
        loading: boolean;
        error: string;
        placement: 'top' | 'bottom';
        range: Range;
        highlightSpan?: HTMLElement;
      }
    | undefined;
  let lookupPointerDown:
    | { x: number; y: number; pointerType: string; hadSelection: boolean }
    | undefined;
  let lookupRequestId = 0;
  let lookupAbort: AbortController | undefined;
  /** the server has no dictionary: stop intercepting taps for this visit */
  let lookupUnavailable = false;
  let lookupBypass = false;
  let showCustomReadingPoint = false;
  let localStorageHandler: BrowserStorageHandler;
  let dataToReplicate: StorageDataType[] = [];
  let dataToReplicateQueue: StorageDataType[] = [];
  let externalStorageHandler: BaseStorageHandler | undefined;
  let externalStorageErrors = 0;

  let syncToast: { success: boolean; message: string } | undefined;

  let syncToastTimer: ReturnType<typeof setTimeout> | undefined;
  let isReplicating = false;
  let storedExploredCharacter = 0;
  let hasBookmarkData = false;
  /** Bookmark on the sync target; undefined when sync is off or none exists */
  let syncedBookmark: BooksDbBookmarkData | undefined;
  /** Bookmark to write to the sync target on the next replication */
  let pendingSyncedBookmark: { data: BooksDbBookmarkData; explicit: boolean } | undefined;
  let bookmarkAdvance: BookmarkAdvance = BookmarkAdvance.Both;
  let showSyncedBookmarkNotice = false;
  let deviceBookmark: BooksDbBookmarkData | undefined;
  let blockDataUpdates = false;
  let trackerElm: BookReadingTracker;
  let showTrackerIcon = false;
  let wasTrackerPaused = true;
  let frozenPosition = -1;
  let skipFirstFreezeChange = false;
  let bookCompleted = false;
  let readingStateChanging = false;
  let readerDestroyed = false;
  let confettiWidthModifier = 36;
  let confettiMaxRuns = 0;
  let showReaderImageGallery = false;
  let dismissDialogs = true;
  let syncedResolver: () => void;

  const syncedPromise = new Promise<void>((resolver) => {
    syncedResolver = resolver;
  });
  const routeDestroy$ = new Subject<void>();
  const queuedReaderImageGalleryPictures = new Map<string, boolean>();
  const emptyBookSections: NonNullable<BooksDbBookData['sections']> = [];
  const fontFeatureSettings = [
    $enableVerticalFontKerning$ && '"vkrn"',
    $enableFontVPAL$ && '"vpal"'
  ]
    .filter((f) => !!f && $verticalMode$)
    .join(', ');
  const verticalTextOrientation = $verticalMode$ ? $verticalTextOrientation$ : '';

  const bookId$ = iffBrowser(() => readableToObservable(page)).pipe(
    map((pageObj) => Number(pageObj.url.searchParams.get('id'))),
    shareReplay({ refCount: true, bufferSize: 1 })
  );

  const rawBookData$ = bookId$.pipe(
    switchMap(async (id) => {
      let bookData: BooksDbBookData | undefined;

      try {
        localStorageHandler = getStorageHandler(
          window,
          StorageKey.BROWSER,
          undefined,
          true,
          $cacheStorageData$,
          $replicationSaveBehavior$,
          $statisticsMergeMode$,
          $readingGoalsMergeMode$
        );

        localStorageHandler.startContext({ id, title: '' });
        bookData = await localStorageHandler.getBook();

        if (!bookData) {
          return bookData;
        }

        const currentContext = {
          id: bookData.id,
          title: bookData.title,
          imagePath: bookData.coverImage
        };

        localStorageHandler.startContext(currentContext);

        bookData.lastBookOpen = new Date().getTime();

        await localStorageHandler.updateLastRead(bookData);

        try {
          if (bookData.storageSource) {
            externalStorageHandler = await getStorageHandlerByName(bookData.storageSource, true);
          } else if ($autoReplication$ !== AutoReplicationType.Off) {
            externalStorageHandler = await getStorageHandlerByName($syncTarget$);
          }

          await syncDownData(externalStorageHandler, currentContext);
          await loadSyncedBookmark(externalStorageHandler, currentContext, bookData.id);
          bookData = await saveExternalLastRead(externalStorageHandler, bookData);
        } catch (error: any) {
          // A book that only lives on external storage cannot open without it
          if (bookData.storageSource || !bookData.elementHtml) {
            throw error;
          }

          // Otherwise read the local copy and tell the user sync failed
          externalStorageHandler = undefined;
          syncedBookmark = getCachedSyncedBookmark(currentContext.title);

          const message = `Could not sync with the sync target, reading local data instead: ${error.message}`;

          logger.warn(message);

          dialogManager.dialogs$.next([
            {
              component: MessageDialog,
              props: {
                title: 'Sync Error',
                message
              }
            }
          ]);
        }

        if (!$statisticsEnabled$) {
          const wasNew = (
            await database.setFirstBookRead(currentContext.title, $startDayHoursForTracker$)
          )[1];

          if (wasNew) {
            scheduleReplication(StorageDataType.STATISTICS);
          }
        }

        if (bookData.language) {
          document.documentElement.lang = bookData.language;
        }
      } catch (error: any) {
        const message = `Error loading book: ${error.message}`;

        logger.warn(message);

        // Keep the error visible after leaving for the library
        dismissDialogs = false;

        dialogManager.dialogs$.next([
          {
            component: MessageDialog,
            props: {
              title: 'Load Error',
              message
            }
          }
        ]);
        return undefined;
      } finally {
        syncedResolver();

        showSpinner = false;
      }

      if (externalStorageHandler) {
        externalStorageHandler.updateSettings(
          window,
          true,
          $replicationSaveBehavior$,
          $statisticsMergeMode$,
          $readingGoalsMergeMode$,
          $cacheStorageData$,
          false,
          bookData.storageSource || $syncTarget$
        );
      }

      return bookData;
    }),
    share()
  );

  const isBookFinished$ = combineLatest([
    rawBookData$,
    database.statisticsChanged$.pipe(startWith(undefined))
  ]).pipe(
    switchMap(async ([book]) =>
      book ? !!(await database.getStatisticForCompletedBook(book.title)) : false
    ),
    startWith(false),
    shareReplay({ refCount: true, bufferSize: 1 })
  );

  $: readerBookSections = $rawBookData$?.sections ?? emptyBookSections;
  $: bookSearchBookId = browser ? $page.url.searchParams.get('id') || '' : '';
  $: bookSearchCacheKey = $rawBookData$
    ? `${$rawBookData$.id}:${$rawBookData$.lastBookModified || 0}`
    : undefined;
  $: if (bookSearchBookId !== bookSearchQueryBookId) {
    bookSearchQueryBookId = bookSearchBookId;
    bookSearchQuery = '';
  }

  const leaveIfBookMissing$ = rawBookData$.pipe(
    tap((data) => {
      if (!data) {
        goto(`${pagePath}${mergeEntries.MANAGE.routeId}`);
      }
    }),
    reduceToEmptyString()
  );

  const initBookmarkData$ = rawBookData$.pipe(
    tap((rawBookData) => {
      if (!rawBookData) return;
      bookmarkData = database.getBookmark(rawBookData.id);
    }),
    reduceToEmptyString()
  );

  const initAnnotations$ = rawBookData$.pipe(
    switchMap((rawBookData) => {
      if (annotationsBookId !== rawBookData?.id) {
        annotationsBookId = rawBookData?.id;
        annotations = [];
        activeAnnotationId = '';
        activeAnnotationEditId = '';
      }

      return rawBookData ? database.getAnnotations(rawBookData.id) : of([]);
    }),
    tap((bookAnnotations) => {
      annotations = bookAnnotations;
    }),
    reduceToEmptyString()
  );

  const bookData$ = rawBookData$.pipe(
    switchMap((rawBookData) => {
      if (!rawBookData) {
        setActiveTocItem(undefined);
        tocTargets$.next([]);
        return EMPTY;
      }

      sectionList$.next(rawBookData.sections || []);
      setActiveTocItem(undefined);
      tocTargets$.next(flattenBookTocEntries(rawBookData.toc || []));

      return loadBookData(
        rawBookData,
        '.book-content',
        document,
        $viewMode$ === ViewMode.Paginated,
        $hideSpoilerImageMode$
      );
    }),
    shareReplay({ refCount: true, bufferSize: 1 })
  );

  const readerViewport$ = iffBrowser(() => observeReaderViewport(window)).pipe(
    shareReplay({ bufferSize: 1, refCount: true })
  );

  const containerViewportWidth$ = readerViewport$.pipe(
    map(({ width }) => width),
    takeWhenBrowser()
  );

  const containerViewportHeight$ = readerViewport$.pipe(
    map(({ height }) => height),
    takeWhenBrowser()
  );

  const themeOption$ = theme$.pipe(
    map(
      (theme) =>
        availableThemes.get(theme) || $customThemes$[theme] || availableThemes.get('light-theme')
    ),
    filter((o): o is NonNullable<typeof o> => !!o),
    takeWhenBrowser()
  );

  const backgroundColor$ = themeOption$.pipe(map((o) => o.backgroundColor));

  const collectReaderImageGallerySpoilerToggles$ = toggleImageGalleryPictureSpoiler$.pipe(
    tap((readerImageGalleryPicture) => {
      queuedReaderImageGalleryPictures.set(
        readerImageGalleryPicture.url,
        readerImageGalleryPicture.unspoilered
      );

      updateImageGalleryPictureSpoilers$.next();
    }),
    reduceToEmptyString()
  );

  const handleUpdateImageGalleryPictureSpoilers$ = updateImageGalleryPictureSpoilers$.pipe(
    debounceTime(250),
    tap(() => {
      $readerImageGalleryPictures$ = $readerImageGalleryPictures$.map((galleryPicture) => {
        const picture = galleryPicture;

        if (queuedReaderImageGalleryPictures.has(picture.url)) {
          picture.unspoilered = queuedReaderImageGalleryPictures.get(picture.url)!;
        }

        return picture;
      });

      queuedReaderImageGalleryPictures.clear();
    }),
    reduceToEmptyString()
  );

  const backgroundStyleName = 'background-color';
  const setBackgroundColor$ = backgroundColor$.pipe(
    tapDom(
      () => document.body,
      (backgroundColor, body) => body.style.setProperty(backgroundStyleName, backgroundColor),
      (body) => body.style.removeProperty(backgroundStyleName)
    ),
    reduceToEmptyString(),
    takeWhenBrowser()
  );

  const writingModeStyleName = 'writing-mode';
  const setWritingMode$ = writingMode$.pipe(
    tapDom(
      () => document.documentElement,
      (writingMode, documentElement) =>
        documentElement.style.setProperty(writingModeStyleName, writingMode),
      (documentElement) => documentElement.style.removeProperty(writingModeStyleName)
    ),
    reduceToEmptyString(),
    takeWhenBrowser()
  );

  const sectionData$ = iffBrowser(() => sectionProgress$).pipe(
    map((sectionProgress) => [...sectionProgress.values()])
  );

  const textSelector$ = iffBrowser(() => fromEvent(document, 'selectionchange')).pipe(
    debounceTime(200),
    tap(() => {
      const selection = window.getSelection();
      const currentSelected = selection?.toString().trim() || '';
      const isUserReaderSelection =
        (selectionPointerStart?.inReader && selectionPointerMovedInReader) ||
        new Date().getTime() - lastReaderSelectionPointerUp < 900;

      if (currentSelected && selection?.rangeCount && isUserReaderSelection) {
        const range = selection.getRangeAt(0).cloneRange();
        const selectionRects = getRangeViewportRects(range);

        if (!selectionRects) {
          hideAnnotationComposer();
          return;
        }

        lastSelectedRange = range;
        lastSelectedRangeWasEmpty = false;
        annotationSelectionRect = selectionRects.selectionRect;
        annotationSelectionAnchorRect = selectionRects.anchorRect;
        annotationSelectionText = currentSelected;
      } else {
        lastSelectedRangeWasEmpty = true;

        if (
          !(
            document.activeElement instanceof HTMLElement &&
            document.activeElement.closest('.annotation-toolbar')
          )
        ) {
          lastSelectedRange = undefined;
          hideAnnotationComposer();
        }
      }
    }),
    reduceToEmptyString()
  );

  const replicator$ = executeReplicate$.pipe(
    auditTime(60000),
    switchMap(() => executeReplication()),
    reduceToEmptyString()
  );

  const autoStartTracker$ = iffBrowser(() =>
    $statisticsEnabled$ && $trackerAutostartTime$ > 0 ? fromEvent(document, PAGE_CHANGE) : NEVER
  ).pipe(
    debounceTime($trackerAutostartTime$ * 1000),
    take(1),
    tap(() => {
      wasTrackerPaused = false;
      isTrackerPaused$.next(wasTrackerPaused);
    }),
    reduceToEmptyString()
  );

  $: if ($tocIsOpen$) {
    autoScroller?.off();
  }

  $: if (browser && bookCharCount) {
    document.dispatchEvent(new CustomEvent(PAGE_CHANGE, { detail: { exploredCharCount } }));
  }

  $: if (browser) {
    document.dispatchEvent(new CustomEvent(PAGE_CHANGE, { detail: { bookCharCount } }));
  }

  $: if (showCustomReadingPoint) {
    pauseTracker();

    pulseElement(customReadingPointRange?.endContainer?.parentElement, 'add', 1);

    fromEvent(document, 'click')
      .pipe(skip(1), take(1), takeUntil(routeDestroy$))
      .subscribe(() => {
        showCustomReadingPoint = false;
        pulseElement(customReadingPointRange?.endContainer?.parentElement, 'remove', 1);
        restartTrackerAfterCharacterChangeOrTime(1);
      });
  }

  $: if (frozenPosition !== -1 && exploredCharCount >= frozenPosition) {
    if (skipFirstFreezeChange) {
      skipFirstFreezeChange = false;
    } else {
      frozenPosition = -1;
    }
  }

  $: isPaginated = $viewMode$ === ViewMode.Paginated;

  $: firstDimensionMargin =
    browser && $enableTapEdgeToFlip$ && isPaginated && $verticalMode$
      ? limitToRange(convertRemToPixels(window, 0.5), window.innerWidth, $firstDimensionMargin$)
      : ($firstDimensionMargin$ ?? 0);

  $: tapButtonHeight = `calc(100% - ${headerVisible ? 5 : 4}rem)`;

  $: tapButtonTop = `${headerVisible ? 3 : 2}rem`;

  $: footerChapterLabel = getCurrentChapterLabel(
    $sectionData$,
    exploredCharCount,
    $rawBookData$?.title ?? ''
  );

  $: readerChromeStyle = getReaderChromeStyle({
    fontSize: $fontSize$,
    fontColor: $themeOption$?.fontColor ?? '',
    backgroundColor: $backgroundColor$ ?? ''
  });
  $: readerSurfaceStyle = getReaderSurfaceStyle({
    fontSize: $fontSize$,
    fontColor: $themeOption$?.fontColor ?? '',
    backgroundColor: $backgroundColor$ ?? ''
  });

  $: upSyncEnabled =
    externalStorageHandler &&
    ($autoReplication$ === AutoReplicationType.Up || $autoReplication$ === AutoReplicationType.All);

  $: bookmarkData.then((data) => {
    deviceBookmark = data;
    hasBookmarkData = !!data;
    storedExploredCharacter = data?.exploredCharCount || 0;
  });

  /** Experimental Code - May be removed any time without warning */

  $: if (browser) {
    document.dispatchEvent(new CustomEvent(SKIPKEYLISTENER, { detail: $skipKeyDownListener$ }));
  }

  onMount(() => document.addEventListener('ttu-action', handleAction, false));

  onMount(() => {
    document.addEventListener('click', handleLookupClick, true);
    document.addEventListener(PAGE_CHANGE, closeLookup, false);

    return () => {
      document.removeEventListener('click', handleLookupClick, true);
      document.removeEventListener(PAGE_CHANGE, closeLookup, false);
      closeLookup();
    };
  });

  $: if (annotationSelectionText) closeLookup();

  function handleAction({ detail }: any) {
    if (!detail.type) {
      return;
    }

    if (detail.type === 'dbVersion') {
      document.dispatchEvent(new CustomEvent(DB_VERSION, { detail: currentDbVersion }));
    } else if (detail.type === 'waitForSync') {
      syncedPromise.finally(() => document.dispatchEvent(new CustomEvent(SYNCED)));
    } else if (detail.type === 'skipKeyDownListener') {
      skipKeyDownListener$.next(detail.params.value);
    } else if (
      detail.type === 'sync' &&
      (detail.syncType === StorageDataType.AUDIOBOOK ||
        detail.syncType === StorageDataType.SUBTITLE)
    ) {
      scheduleReplication(detail.syncType);
    }
  }
  /** Experimental Code - May be removed any time without warning */

  $: if (browser) {
    document.documentElement.classList.toggle(
      'ttu-highlight-marker',
      $highlightStyle$ === HighlightStyle.MARKER
    );
  }

  onDestroy(() => {
    readerDestroyed = true;
    if (browser) {
      document.documentElement.classList.remove('ttu-highlight-marker');
      document.removeEventListener('ttu-action', handleAction, false);
      document.documentElement.lang = 'ja';
    }

    readerImageGalleryPictures$.next([]);

    if (dismissDialogs) {
      dialogManager.dialogs$.next([]);
    }

    clearTimeout(syncToastTimer);
    routeDestroy$.next();
    routeDestroy$.complete();
  });

  function handleUnload(event: BeforeUnloadEvent) {
    if (
      $confirmClose$ &&
      (isReplicating ||
        storedExploredCharacter !== exploredCharCount ||
        (upSyncEnabled && dataToReplicate.length) ||
        (upSyncEnabled && dataToReplicateQueue.length))
    ) {
      event.preventDefault();
      // eslint-disable-next-line no-param-reassign
      return (event.returnValue = 'Are you sure you want to exit?');
    }

    return event;
  }

  function trackerSingleClickHandler() {
    if (!statisticsEnabled$) {
      return;
    }

    wasTrackerPaused = $isTrackerPaused$;
    isTrackerPaused$.next(true);
    isTrackerMenuOpen$.next(true);
  }

  function trackerDblClickHandler() {
    if (!statisticsEnabled$) {
      return;
    }

    dialogManager.dialogs$.next([]);
    wasTrackerPaused = !$isTrackerPaused$;
    isTrackerPaused$.next(wasTrackerPaused);
  }

  async function handleJump() {
    const dataId = getBookIdSync();

    if (!bookmarkManager || !dataId) {
      return;
    }

    pauseTracker();
    skipKeyDownListener$.next(true);

    const target = await new Promise<number | undefined>((resolver) => {
      dialogManager.dialogs$.next([
        {
          component: NumberDialog,
          props: {
            dialogHeader: 'Jump to Position',
            minValue: 1,
            maxValue: bookCharCount || 1,
            resolver
          }
        }
      ]);
    });

    skipKeyDownListener$.next(false);

    if (typeof target !== 'number') {
      restartTrackerAfterCharacterChangeOrTime(1);
      return;
    }

    restartTrackerAfterCharacterChangeOrTime(1000);

    bookmarkManager.scrollToBookmark(
      {
        dataId: dataId,
        exploredCharCount: target,
        lastBookmarkModified: new Date().getTime(),
        progress: 0
      },
      customReadingPointScrollOffset
    );
  }

  async function completeBook() {
    if (!$rawBookData$ || readingStateChanging || blockDataUpdates) {
      return;
    }

    const wasAutoscrollerEnabled = autoScroller?.wasAutoScrollerEnabled$.getValue();
    const wasTrackerPausedBefore = $statisticsEnabled$ ? $isTrackerPaused$ : true;

    autoScroller?.off();

    if ($statisticsEnabled$) {
      wasTrackerPaused = true;
      isTrackerPaused$.next(true);
    }

    const diffToComplete =
      $statisticsEnabled$ && $addCharactersOnCompletion$
        ? Math.max(0, bookCharCount - exploredCharCount)
        : 0;
    const wasCanceled = await new Promise((resolver) => {
      dialogManager.dialogs$.next([
        {
          component: ConfirmDialog,
          props: {
            dialogHeader: 'Complete Book',
            dialogMessage: `Would you like to complete this Book${
              diffToComplete ? ` and capture ${diffToComplete} characters read` : ''
            }?`,
            resolver
          }
        }
      ]);
    });

    if (wasCanceled) {
      if ($statisticsEnabled$ && !wasTrackerPausedBefore) {
        wasTrackerPaused = false;
        $isTrackerPaused$ = false;
      }

      if (wasAutoscrollerEnabled) {
        autoScroller?.toggle();
      }

      return;
    }

    await openActionBackdrop('Completing book', faFlag);

    try {
      if (diffToComplete) {
        const [hadError] = await trackerElm.processStatistics(diffToComplete);

        if (hadError) {
          throw new Error('Character Update failed');
        }
      }

      const finishedStatistic = await database.getStatisticForCompletedBook($rawBookData$.title);
      const todayKey = getDateKey($startDayHoursForTracker$);
      const statisticsUntilToday = await database.getStatisticsUntilDate(
        $rawBookData$.title,
        todayKey
      );
      const todayStatistic =
        statisticsUntilToday.find((statistic) => statistic.dateKey === todayKey) ||
        getDefaultStatistic($rawBookData$.title, todayKey);
      const statisticsToStore: BooksDbStatistic[] = [];
      const lastStatisticModified = Date.now();

      todayStatistic.lastStatisticModified = lastStatisticModified;
      todayStatistic.completedBook = 1;
      todayStatistic.completedData = {
        ...{ dateKey: todayKey },
        ...BaseStorageHandler.getStatisticsMetadata(
          BaseStorageHandler.getStatisticsFileName(
            statisticsUntilToday,
            todayStatistic.lastStatisticModified
          )
        )
      };

      let updateFinishedStatistic = false;

      if (!finishedStatistic) {
        statisticsToStore.push(todayStatistic);
      } else if (
        $overwriteBookCompletion$ &&
        finishedStatistic.dateKey !== todayStatistic.dateKey
      ) {
        delete finishedStatistic.completedBook;
        delete finishedStatistic.completedData;
        finishedStatistic.lastStatisticModified = lastStatisticModified;
        statisticsToStore.push(todayStatistic, finishedStatistic);
        updateFinishedStatistic = true;
      } else if ($overwriteBookCompletion$) {
        statisticsToStore.push(todayStatistic);
      }

      if (statisticsToStore.length) {
        await database.storeStatistics(
          $rawBookData$.title,
          statisticsToStore,
          ReplicationSaveBehavior.Overwrite,
          MergeMode.LOCAL,
          lastStatisticModified
        );

        trackerElm?.updateCompletedBook(
          todayStatistic,
          updateFinishedStatistic ? finishedStatistic : undefined
        );

        scheduleReplication(StorageDataType.STATISTICS);
      }

      if (bookmarkManager) {
        const data = {
          ...bookmarkManager.formatBookmarkData($rawBookData$.id, customReadingPointScrollOffset),
          exploredCharCount: Math.max(0, bookCharCount - 1),
          progress: 1
        };

        await database.putBookmark(data);

        bookmarkData = Promise.resolve(data);

        queueSyncedBookmark(data, true);
      }

      if ($statisticsEnabled$ && $openTrackerOnCompletion$) {
        confettiWidthModifier = 36;
        confettiMaxRuns = 6;
        bookCompleted = window.matchMedia('(min-width: 900px)').matches;
        isTrackerMenuOpen$.next(true);
      } else {
        dialogManager.dialogs$.next([]);
        confettiWidthModifier = 0;
        confettiMaxRuns = 3;
        bookCompleted = true;

        merge(fromEvent(document, 'pointerup'), timer(10000))
          .pipe(take(1), takeUntil(routeDestroy$))
          .subscribe(() => {
            bookCompleted = false;
          });
      }
      soundDesign.play('complete');
    } catch ({ message }: any) {
      dialogManager.dialogs$.next([
        {
          component: MessageDialog,
          props: {
            title: 'Error',
            message: `Error completing Book: ${message}`
          }
        }
      ]);
    }
  }

  async function reopenBook(restart = false) {
    const book = $rawBookData$;
    if (!book || readingStateChanging || blockDataUpdates || (restart && !bookmarkManager)) return;
    readingStateChanging = true;
    const wasAutoscrollerEnabled = autoScroller?.wasAutoScrollerEnabled$.getValue();
    const wasPaused = $isTrackerPaused$;
    const wasManuallyPaused = wasTrackerPaused;
    let updatesBlocked = false;
    let restarted = false;
    autoScroller?.off();
    wasTrackerPaused = true;
    isTrackerPaused$.next(true);

    try {
      if (restart) {
        const confirmed = await new Promise<boolean>((resolver) => {
          dialogManager.dialogs$.next([
            { component: RestartBookDialog, props: { resolver }, nativeModal: true }
          ]);
        });
        if (!confirmed || readerDestroyed || getBookIdSync() !== book.id) return;
      }

      if (readerDestroyed || getBookIdSync() !== book.id || blockDataUpdates) return;
      blockDataUpdates = true;
      updatesBlocked = true;
      skipKeyDownListener$.next(true);
      await tick();
      const flushed = await trackerElm?.flushUpdates(true);
      if (flushed?.[0]) throw new Error('Unable to save pending reading statistics');
      if (readerDestroyed || getBookIdSync() !== book.id) return;
      const firstPage = restart ? createRestartBookmark(book.id) : undefined;
      const changed = await database.markBookUnfinished(book.title, firstPage);
      if (readerDestroyed || getBookIdSync() !== book.id) return;
      trackerElm?.clearCompletedBook(changed, restart ? 0 : undefined);
      bookCompleted = false;
      if (firstPage && bookmarkManager) {
        frozenPosition = -1;
        customReadingPointRange = undefined;
        lastSelectedRange = undefined;
        clearRange(window);
        await bookmarkManager.scrollToBookmark(firstPage, 0);
        exploredCharCount = 0;
        bookmarkData = Promise.resolve(firstPage);
        restarted = true;
        await tick();
        queueSyncedBookmark(firstPage, true);
      }
      if (changed.length || flushed?.[1]) scheduleReplication(StorageDataType.STATISTICS);
    } catch (error: any) {
      if (readerDestroyed || getBookIdSync() !== book.id) return;
      dialogManager.dialogs$.next([
        {
          component: MessageDialog,
          props: { title: 'Unable to update book', message: error.message }
        }
      ]);
    } finally {
      readingStateChanging = false;
      if (updatesBlocked) {
        blockDataUpdates = false;
        if (!readerDestroyed) skipKeyDownListener$.next(false);
      }
      // A confirmation may settle after leaving the reader; never resume another book's tracker.
      if (!readerDestroyed && getBookIdSync() === book.id) {
        wasTrackerPaused = wasManuallyPaused;
        isTrackerPaused$.next(wasPaused);
        if (!restarted && wasAutoscrollerEnabled) autoScroller?.toggle();
        if (dataToReplicate.length) executeReplicate$.next();
      }
    }
  }

  function freezeTrackerPosition() {
    if (!$statisticsEnabled$) {
      return;
    }

    if (frozenPosition > -1) {
      frozenPosition = -1;
    } else {
      skipFirstFreezeChange = true;
      frozenPosition = exploredCharCount;
    }
  }

  async function getStorageHandlerByName(storageSourceName: string, throwIfNotFound = false) {
    if (!storageSourceName) {
      if (throwIfNotFound) {
        throw new Error(`No storage source found`);
      }

      return undefined;
    }

    if (storageSourceName === StorageSourceDefault.GDRIVE_DEFAULT) {
      if (!$isOnline$) {
        dialogManager.dialogs$.next([
          {
            component: MessageDialog,
            props: {
              title: 'Load Error',
              message:
                'Sync disabled due to missing Online Connection - refresh Page after going Online to try again'
            }
          }
        ]);

        return undefined;
      }

      return getStorageHandler(
        window,
        StorageKey.GDRIVE,
        storageSourceName,
        true,
        $cacheStorageData$,
        $replicationSaveBehavior$,
        $statisticsMergeMode$,
        $readingGoalsMergeMode$
      );
    }
    if (storageSourceName === StorageSourceDefault.ONEDRIVE_DEFAULT) {
      if (!$isOnline$) {
        dialogManager.dialogs$.next([
          {
            component: MessageDialog,
            props: {
              title: 'Load Error',
              message:
                'Sync disabled due to missing Online Connection - refresh Page after going Online to try again'
            }
          }
        ]);

        return undefined;
      }

      return getStorageHandler(
        window,
        StorageKey.ONEDRIVE,
        storageSourceName,
        true,
        $cacheStorageData$,
        $replicationSaveBehavior$,
        $statisticsMergeMode$,
        $readingGoalsMergeMode$
      );
    }
    if (storageSourceName) {
      const db = await database.db;
      const storageSource = await db.get('storageSource', storageSourceName);

      if (storageSource) {
        if (storageSource.type !== StorageKey.FS && !$isOnline$) {
          dialogManager.dialogs$.next([
            {
              component: MessageDialog,
              props: {
                title: 'Load Error',
                message:
                  'Sync disabled due to missing Online Connection - refresh Page after going Online to try again'
              }
            }
          ]);

          return undefined;
        }

        return getStorageHandler(
          window,
          storageSource.type,
          storageSourceName,
          true,
          $cacheStorageData$,
          $replicationSaveBehavior$,
          $statisticsMergeMode$,
          $readingGoalsMergeMode$
        );
      }
      if (throwIfNotFound) {
        throw new Error(`No storage source with name ${storageSourceName} found`);
      }
    }

    const message = `No storage source with name ${storageSourceName} found - skipping auto import/export`;

    logger.warn(message);

    dialogManager.dialogs$.next([
      {
        component: MessageDialog,
        props: {
          title: 'Configuration Error',
          message
        }
      }
    ]);

    return undefined;
  }

  async function saveExternalLastRead(
    storageHandler: BaseStorageHandler | undefined,
    localBookData: BooksDbBookData
  ) {
    if (!storageHandler) {
      return localBookData;
    }

    // eslint-disable-next-line prefer-const
    let { id, ...bookData } = localBookData;

    if (localBookData.storageSource) {
      const externalBookData = await storageHandler.getBook();

      if (externalBookData && !(externalBookData instanceof File)) {
        bookData = {
          ...externalBookData,
          ...{
            id: localBookData.id,
            lastBookOpen: localBookData.lastBookOpen,
            storageSource: localBookData.storageSource
          }
        };
      }
    } else if (!localBookData.elementHtml) {
      throw new Error('Book has no data stored');
    }

    const dataToReturn = { id, ...bookData };

    await storageHandler.updateLastRead(dataToReturn).catch((error: any) => {
      const message = `Failed to update last read on external storage: ${error.message}`;

      logger.warn(message);

      dialogManager.dialogs$.next([
        {
          component: MessageDialog,
          props: {
            title: 'Update Error',
            message
          }
        }
      ]);
    });

    return dataToReturn;
  }

  async function syncDownData(
    storageHandler: BaseStorageHandler | undefined,
    context: ReplicationContext
  ) {
    if (localStorageHandler && storageHandler) {
      storageHandler.startContext(context);
    }

    if (
      localStorageHandler &&
      storageHandler &&
      ($autoReplication$ === AutoReplicationType.Down ||
        $autoReplication$ === AutoReplicationType.All)
    ) {
      const error = await replicateData(
        storageHandler,
        localStorageHandler,
        false,
        [context],
        [
          StorageDataType.ANNOTATIONS,
          StorageDataType.STATISTICS,
          StorageDataType.READING_GOALS,
          StorageDataType.AUDIOBOOK,
          StorageDataType.SUBTITLE
        ]
      );

      if (error) {
        throw new Error(error);
      }
    }
  }

  function onKeydown(ev: KeyboardEvent) {
    if (
      $skipKeyDownListener$ ||
      ev.defaultPrevented ||
      ev.altKey ||
      ev.ctrlKey ||
      ev.shiftKey ||
      ev.metaKey ||
      ev.repeat ||
      isEditableEventTarget(ev.target)
    ) {
      return;
    }

    const result = onKeydownReader(
      ev,
      bookReaderKeybindMap$.getValue(),
      bookmarkPage,
      scrollToBookmark,
      (x) => multiplier$.next(multiplier$.getValue() + x),
      autoScroller,
      pageManager,
      $verticalMode$,
      changeChapter,
      handleSetCustomReadingPoint,
      trackerDblClickHandler,
      freezeTrackerPosition,
      syncNow
    );

    if (!result) return;

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    ev.preventDefault();
  }

  function isEditableEventTarget(target: EventTarget | null) {
    return (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    );
  }

  function getBookIdSync() {
    let bookId: number | undefined;
    bookId$.subscribe((x) => (bookId = x)).unsubscribe();
    return bookId;
  }

  function getRangeViewportRects(range: Range) {
    if (!getRangeBookContent(range)) {
      return undefined;
    }

    const rects = Array.from(range.getClientRects()).filter((rect) => rect.width || rect.height);

    if (rects.length) {
      const top = Math.min(...rects.map((rect) => rect.top));
      const right = Math.max(...rects.map((rect) => rect.right));
      const bottom = Math.max(...rects.map((rect) => rect.bottom));
      const left = Math.min(...rects.map((rect) => rect.left));

      return {
        selectionRect: new DOMRect(left, top, right - left, bottom - top),
        anchorRect: new DOMRect(rects[0].left, rects[0].top, rects[0].width, rects[0].height)
      };
    }

    const rect = range.getBoundingClientRect();

    return rect.width || rect.height
      ? {
          selectionRect: rect,
          anchorRect: rect
        }
      : undefined;
  }

  function getRangeBookContent(range: Range) {
    const container = range.commonAncestorContainer;
    const containerElement = container instanceof Element ? container : container.parentElement;

    return containerElement?.closest('.book-content') as HTMLElement | undefined;
  }

  function hideAnnotationComposer() {
    annotationSelectionRect = undefined;
    annotationSelectionAnchorRect = undefined;
    annotationSelectionText = '';
  }

  function handleSelectionPointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    lookupPointerDown = {
      x: event.clientX,
      y: event.clientY,
      pointerType: event.pointerType,
      hadSelection: !!window.getSelection()?.toString()
    };

    selectionPointerStart = {
      x: event.clientX,
      y: event.clientY,
      inReader: isReaderSelectionTarget(event.target)
    };
    selectionPointerMovedInReader = false;
  }

  function handleSelectionPointerMove(event: PointerEvent) {
    if (!selectionPointerStart?.inReader) {
      return;
    }

    const selectionDistance = Math.hypot(
      event.clientX - selectionPointerStart.x,
      event.clientY - selectionPointerStart.y
    );

    if (selectionDistance > 4) {
      selectionPointerMovedInReader = true;
    }
  }

  function handleSelectionPointerUp() {
    if (selectionPointerStart?.inReader && selectionPointerMovedInReader) {
      lastReaderSelectionPointerUp = new Date().getTime();
    }

    selectionPointerStart = undefined;
    selectionPointerMovedInReader = false;
  }

  function isReaderSelectionTarget(target: EventTarget | null) {
    return (
      target instanceof Element &&
      !!target.closest('.book-content') &&
      !target.closest('.annotation-toolbar') &&
      !target.closest('[data-ttu-annotation-card]')
    );
  }

  function isLookupTap(event: MouseEvent, target: Element, down: typeof lookupPointerDown) {
    const mode = $dictionaryLookupMode$;

    return (
      mode !== DictionaryLookupMode.OFF &&
      !lookupUnavailable &&
      !!down &&
      (mode === DictionaryLookupMode.ALWAYS || down.pointerType !== 'mouse') &&
      Math.hypot(event.clientX - down.x, event.clientY - down.y) < 10 &&
      !down.hadSelection &&
      !isSelectingCustomReadingPoint &&
      !window.getSelection()?.toString() &&
      isReaderSelectionTarget(target) &&
      !target.closest('a, button, input, textarea, select, label, [contenteditable]') &&
      hasSyncServer()
    );
  }

  /**
   * Capture-phase click on the page: a tap on Japanese text in the book opens the
   * dictionary sheet instead of anything else (also on a highlight: the sheet offers
   * to open it). Long press keeps selecting text for highlights; swipes are no clicks.
   */
  function handleLookupClick(event: MouseEvent) {
    if (lookupBypass || !(event.target instanceof Element)) {
      return;
    }

    const target = event.target;
    const down = lookupPointerDown;

    lookupPointerDown = undefined;

    if (target.closest('[data-ttu-dictionary-sheet]')) {
      return;
    }

    const contentRoot = target.closest('.book-content');
    let scanned: ReturnType<typeof scanTextAtPoint>;

    try {
      scanned =
        contentRoot && isLookupTap(event, target, down)
          ? scanTextAtPoint(event.clientX, event.clientY, contentRoot)
          : undefined;
    } catch (error) {
      // odd markup we can't scan: let the click do whatever it normally does
      console.warn('dictionary scan failed', error);
      scanned = undefined;
    }

    if (!scanned) {
      // tapping anywhere else dismisses the sheet (and still does what it does); not
      // while loading, which may be waiting on the storage password dialog
      if (!lookup?.loading) closeLookup();
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    void startLookup(
      scanned,
      target.closest('[data-ttu-annotation-id]') as HTMLElement | null,
      event.clientY
    );
  }

  async function startLookup(
    scanned: NonNullable<ReturnType<typeof scanTextAtPoint>>,
    highlightSpan: HTMLElement | null,
    y: number
  ) {
    const requestId = ++lookupRequestId;
    let firstChar: Range;
    let query: ReturnType<typeof buildLookupQuery>;

    try {
      firstChar = scanned.rangeFor(1);
      query = buildLookupQuery(scanned.text);
    } catch (error) {
      console.warn('dictionary lookup failed', error);
      closeLookup();
      return;
    }

    lookupAbort?.abort();
    lookupAbort = new AbortController();
    lookup = {
      text: query.text,
      results: [],
      loading: true,
      error: '',
      placement: y > window.innerHeight * 0.5 ? 'top' : 'bottom',
      range: firstChar,
      highlightSpan: highlightSpan || undefined
    };
    showLookupHighlight(firstChar);

    try {
      const entries = await lookupTerms(query.terms, lookupAbort.signal);

      if (requestId !== lookupRequestId || !lookup) {
        return;
      }

      const results = selectResults(query, entries);
      const range = results.length ? scanned.rangeFor(results[0].length) : firstChar;

      lookup = { ...lookup, results, loading: false, range };
      showLookupHighlight(range);
    } catch (error: any) {
      if (requestId !== lookupRequestId || !lookup || error?.name === 'AbortError') {
        return;
      }

      if (!(error instanceof SyncServerError)) {
        // a bug on our side (bad entry, unexpected response): drop the tap quietly
        // rather than showing a raw "Cannot read properties of undefined"
        console.warn('dictionary lookup failed', error);
        closeLookup();
        return;
      }

      if (error.status === 404) {
        lookupUnavailable = true;
      }

      lookup = {
        ...lookup,
        loading: false,
        error: lookupUnavailable
          ? `${error.message}. Tap to look up is off until the reader is reloaded.`
          : error.message
      };
    }
  }

  function closeLookup() {
    if (!lookup) {
      return;
    }

    lookupRequestId += 1;
    lookupAbort?.abort();
    lookupAbort = undefined;
    lookup = undefined;
    showLookupHighlight(undefined);
  }

  function highlightLookup(color: AnnotationColor) {
    if (!lookup) {
      return;
    }

    lastSelectedRange = lookup.range.cloneRange();
    annotationSelectionText = lookup.results[0]?.source || lookup.text.slice(0, 1);
    closeLookup();
    void createAnnotation(new CustomEvent('save', { detail: { color, comment: '' } }));
  }

  function openLookupHighlight() {
    const span = lookup?.highlightSpan;

    closeLookup();

    if (span?.isConnected) {
      lookupBypass = true;
      span.click();
      lookupBypass = false;
    }
  }

  async function createAnnotation({
    detail
  }: CustomEvent<{ color: BooksDbAnnotation['color']; comment: string }>) {
    const bookId = getBookIdSync();

    if (!bookId || !lastSelectedRange) {
      hideAnnotationComposer();
      return;
    }

    const contentRoot = getRangeBookContent(lastSelectedRange);
    const anchor = serializeAnnotationRange(lastSelectedRange, contentRoot);

    if (!anchor) {
      dialogManager.dialogs$.next([
        {
          component: MessageDialog,
          props: {
            title: 'Annotation',
            message: 'Select text inside a single reader section to create an annotation.'
          }
        }
      ]);
      hideAnnotationComposer();
      return;
    }

    const now = new Date().getTime();
    const bookmarkPosition =
      isPaginated && bookmarkManager
        ? bookmarkManager.formatBookmarkDataByRange(bookId, lastSelectedRange)
        : bookmarkManager?.formatBookmarkData(bookId, customReadingPointScrollOffset);
    const annotationExploredCharCount = bookmarkPosition?.exploredCharCount || exploredCharCount;
    const annotation: BooksDbAnnotation = {
      id: createAnnotationId(),
      dataId: bookId,
      color: detail.color,
      comment: detail.comment,
      selectedText: annotationSelectionText || anchor.text,
      anchor,
      progress: bookCharCount ? annotationExploredCharCount / bookCharCount : 0,
      exploredCharCount: annotationExploredCharCount,
      createdAt: now,
      updatedAt: now,
      editedAt: 0
    };

    await database.putAnnotation(annotation);
    scheduleReplication(StorageDataType.ANNOTATIONS);
    soundDesign.play(annotation.comment.trim() ? 'save' : 'toggle');

    annotations = [...annotations, annotation];
    activeAnnotationId = annotation.id;
    activeAnnotationEditId = annotation.id;
    hideAnnotationComposer();
    clearRange(window, 0, false);
  }

  function createAnnotationId() {
    if (crypto.randomUUID) {
      return crypto.randomUUID();
    }

    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  async function deleteAnnotation(annotation: BooksDbAnnotation) {
    await database.deleteAnnotation(annotation.id);
    scheduleReplication(StorageDataType.ANNOTATIONS);
    soundDesign.play('remove');

    annotations = annotations.filter((item) => item.id !== annotation.id);

    if (activeAnnotationId === annotation.id) {
      activeAnnotationId = '';
    }
    if (activeAnnotationEditId === annotation.id) {
      activeAnnotationEditId = '';
    }
  }

  async function updateAnnotationComment({
    detail
  }: CustomEvent<{
    annotation: BooksDbAnnotation;
    comment: string;
    isInitialComment?: boolean;
  }>) {
    if (detail.comment === detail.annotation.comment) {
      activeAnnotationId = detail.annotation.id;
      if (activeAnnotationEditId === detail.annotation.id) {
        activeAnnotationEditId = '';
      }
      return;
    }

    const updatedAt = new Date().getTime();
    const updatedAnnotation: BooksDbAnnotation = {
      ...detail.annotation,
      comment: detail.comment,
      updatedAt,
      editedAt: detail.isInitialComment ? (detail.annotation.editedAt ?? 0) : updatedAt
    };

    await database.putAnnotation(updatedAnnotation);
    scheduleReplication(StorageDataType.ANNOTATIONS);
    soundDesign.play('save');

    annotations = annotations.map((annotation) =>
      annotation.id === updatedAnnotation.id ? updatedAnnotation : annotation
    );
    if (activeAnnotationEditId === updatedAnnotation.id) {
      activeAnnotationEditId = '';
    }
  }

  let annotationNavigationToken = 0;

  async function jumpToAnnotation(annotation: BooksDbAnnotation) {
    panelSound.navigate('annotations');
    const navigationToken = ++annotationNavigationToken;
    closeAnnotationsPanel();
    activeAnnotationId = '';
    annotationPopoverResetKey += 1;
    await tick();

    if (annotation.exploredCharCount !== exploredCharCount) {
      pauseTracker(true);
    }

    const navigate = async () => {
      // An annotation already on the mounted section needs no trip via its beginning.
      const sectionLoaded =
        getRenderedAnnotationElements(annotation.id).length > 0 ||
        (annotation.anchor.sectionId
          ? await sectionNavigator?.jumpToSectionTarget(annotation.anchor.sectionId, true)
          : false);
      if (navigationToken !== annotationNavigationToken) return;

      if (!sectionLoaded && bookmarkManager) {
        await bookmarkManager.scrollToBookmark(
          {
            dataId: annotation.dataId,
            exploredCharCount: annotation.exploredCharCount,
            progress: annotation.progress,
            lastBookmarkModified: annotation.updatedAt
          },
          customReadingPointScrollOffset
        );
      } else if (!sectionLoaded) {
        nextChapter$.next(annotation.anchor.sectionId);
      }

      await scrollToRenderedAnnotation(annotation.id, navigationToken);
    };

    if (isPaginated) await transitionReaderNavigation(navigate);
    else await navigate();
  }

  async function scrollToRenderedAnnotation(annotationId: string, navigationToken: number) {
    for (let attempt = 0; attempt < 18; attempt += 1) {
      if (navigationToken !== annotationNavigationToken) return false;
      if (attempt) {
        await waitForAnnotationRenderAttempt();
      } else {
        await tick();
      }

      if (navigationToken !== annotationNavigationToken) return false;

      const annotationElements = getRenderedAnnotationElements(annotationId);
      const annotationElement = getAnnotationNavigationElement(annotationElements);

      if (!annotationElement) {
        continue;
      }

      if (isPaginated) {
        scrollPaginatedAnnotationIntoView(annotationElements);
      } else {
        annotationElement.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
          inline: 'center'
        });
      }

      requestReaderTargetHoverFocus(annotationElement, referenceTargetHighlightDuration);
      pulseRenderedAnnotation(annotationId, referenceTargetHighlightDuration);
      return true;
    }

    return false;
  }

  function waitForAnnotationRenderAttempt() {
    return new Promise<void>((resolve) => {
      window.setTimeout(resolve, 120);
    });
  }

  function getRenderedAnnotationElements(annotationId: string) {
    return Array.from(document.querySelectorAll<HTMLElement>('[data-ttu-annotation-id]')).filter(
      (element) => element.dataset.ttuAnnotationId === annotationId
    );
  }

  function getAnnotationNavigationElement(annotationElements: HTMLElement[]) {
    return annotationElements[0];
  }

  function scrollPaginatedAnnotationIntoView(annotationElements: HTMLElement[]) {
    if (!pageManager) {
      return;
    }

    const annotationElement = getAnnotationNavigationElement(annotationElements);

    if (!annotationElement) {
      return;
    }

    const readerElement = annotationElement.closest<HTMLElement>('.book-content');

    if (!readerElement) {
      return;
    }

    const readerRect = getReaderViewportRect(readerElement);
    const annotationRect = getPaginatedAnnotationTargetRect(annotationElements);

    if (!annotationRect) {
      return;
    }

    const offset = $verticalMode$
      ? annotationRect.top - readerRect.top
      : annotationRect.left - readerRect.left;
    const targetScroll = Math.max(
      0,
      getReaderScrollPosition(readerElement, $verticalMode$) + offset
    );

    pageManager.scrollToColumn(targetScroll, false, { animate: false });
  }

  function getPaginatedAnnotationTargetRect(annotationElements: HTMLElement[]) {
    // Inline annotation spans can split across CSS columns, so use the final rendered
    // fragment instead of the union rect that may start in an earlier column.
    const rects = annotationElements.flatMap((element) =>
      Array.from(element.getClientRects()).filter((rect) => rect.width || rect.height)
    );

    if (!rects.length) {
      return annotationElements[0]?.getBoundingClientRect();
    }

    return rects.reduce((bestRect, rect) => {
      if ($verticalMode$) {
        return rect.top > bestRect.top ? rect : bestRect;
      }

      if (Math.abs(rect.left - bestRect.left) > 1) {
        return rect.left > bestRect.left ? rect : bestRect;
      }

      return rect.top > bestRect.top ? rect : bestRect;
    }, rects[0]);
  }

  function pulseRenderedAnnotation(
    annotationId: string,
    duration = referenceTargetHighlightDuration
  ) {
    const annotationElements = getRenderedAnnotationElements(annotationId);

    annotationElements.forEach((element) => {
      element.style.setProperty('--book-annotation-arrival-duration', `${duration}ms`);
      element.classList.add('book-annotation-highlight--arrival');
    });

    window.setTimeout(() => {
      annotationElements.forEach((element) =>
        element.classList.remove('book-annotation-highlight--arrival')
      );
    }, duration);
  }

  function closeAnnotationsPanel() {
    showAnnotationsPanel = false;

    if ($statisticsEnabled$ && !wasTrackerPaused) {
      isTrackerPaused$.next(false);
    }
  }

  function closeSearchPanel() {
    showSearchPanel = false;

    if ($statisticsEnabled$ && !wasTrackerPaused) {
      isTrackerPaused$.next(false);
    }
  }

  function jumpToSearchTarget(navigation: ReaderTargetNavigation) {
    panelSound.navigate('search');
    closeSearchPanel();
    pauseTracker(true);
    readerTargetNavigation$.next(navigation);
  }

  /** Bookmarks the paragraph of the word open in the dictionary sheet. */
  function bookmarkLookup() {
    if (!lookup) return;

    const range = lookup.range.cloneRange();
    closeLookup();
    void bookmarkPage(true, range);
  }

  async function bookmarkPage(audible = true, atRange?: Range) {
    const bookId = getBookIdSync();
    if (!bookId || !bookmarkManager || readingStateChanging) return;

    // An automatic bookmark saves the top of the page. When the bookmark is already on this
    // page (e.g. mid-page, from a device with other page breaks), keep its exact position
    // instead of pulling it back to the top.
    if (!audible && isPaginated && isBookmarkScreen) return;

    let data: BooksDbBookmarkData;

    if (isPaginated) {
      const userSelectedRange = $selectionToBookmarkEnabled$
        ? getRangeForUserSelection(window, lastSelectedRange)
        : undefined;
      const bookmarkRange = atRange || userSelectedRange || customReadingPointRange;

      pulseElement(bookmarkRange?.endContainer?.parentElement, 'add', 0.5, 500);

      data = bookmarkManager.formatBookmarkDataByRange(bookId, bookmarkRange);

      if (userSelectedRange) {
        clearRange(window);
      }
    } else if (atRange) {
      pulseElement(atRange.endContainer?.parentElement, 'add', 0.5, 500);
      data = bookmarkManager.formatBookmarkDataByRange(bookId, atRange);
    } else {
      data = bookmarkManager.formatBookmarkData(bookId, customReadingPointScrollOffset);
    }

    await database.putBookmark(data);

    if (audible) soundDesign.play('save');

    bookmarkData = Promise.resolve(data);

    // A bookmark the user made can move the synced one anywhere; automatic ones only forward
    queueSyncedBookmark(data, audible);
  }

  /**
   * Fetches the bookmark on the sync target without touching this device's bookmark,
   * except on a device that has none yet: it starts where the synced one is.
   */
  async function loadSyncedBookmark(
    storageHandler: BaseStorageHandler | undefined,
    context: ReplicationContext,
    bookId: number
  ) {
    syncedBookmark = undefined;
    showSyncedBookmarkNotice = false;
    bookmarkAdvance = getBookmarkAdvance(context.title);

    if (!storageHandler || $autoReplication$ === AutoReplicationType.Off) {
      return;
    }

    storageHandler.startContext(context);

    const remote = await storageHandler.getProgress();

    if (!remote || remote instanceof File) {
      setCachedSyncedBookmark(context.title, undefined);
      return;
    }

    syncedBookmark = { ...remote, dataId: bookId };
    setCachedSyncedBookmark(context.title, syncedBookmark);

    const local = await database.getBookmark(bookId);

    if (!local) {
      await database.putBookmark(syncedBookmark);
    } else if (!isSameBookmarkPosition(local, syncedBookmark)) {
      showSyncedBookmarkNotice = true;
    }
  }

  function queueSyncedBookmark(data: BooksDbBookmarkData, explicit: boolean) {
    if (bookmarkAdvance !== BookmarkAdvance.Both) {
      return;
    }

    // Keep an explicit request queued even if an automatic save follows it
    if (pendingSyncedBookmark?.explicit && !explicit) {
      pendingSyncedBookmark = { data: pendingSyncedBookmark.data, explicit: true };
      return;
    }

    pendingSyncedBookmark = { data, explicit };
    scheduleReplication(StorageDataType.PROGRESS);
  }

  async function uploadSyncedBookmark(context: ReplicationContext) {
    const pending = pendingSyncedBookmark;

    pendingSyncedBookmark = undefined;

    if (!pending || !externalStorageHandler) {
      return;
    }

    try {
      // Fresh file list: another device may have moved the synced bookmark meanwhile
      externalStorageHandler.clearData(false);
      externalStorageHandler.startContext(context);

      if (!pending.explicit) {
        const remote = await externalStorageHandler.getProgress();

        if (remote && !(remote instanceof File)) {
          syncedBookmark = { ...remote, dataId: pending.data.dataId };
          setCachedSyncedBookmark(context.title, syncedBookmark);

          if ((getBookmarkCharCount(remote) ?? 0) > (getBookmarkCharCount(pending.data) ?? 0)) {
            return;
          }
        }
      }

      if (isSameBookmarkPosition(pending.data, syncedBookmark)) {
        return;
      }

      await externalStorageHandler.saveProgress(pending.data);

      syncedBookmark = pending.data;
      setCachedSyncedBookmark(context.title, syncedBookmark);
    } catch (error) {
      // Try again with the next replication unless something newer is queued
      pendingSyncedBookmark = pendingSyncedBookmark || pending;

      throw error;
    }
  }

  async function scrollToSyncedBookmark() {
    if (!syncedBookmark || !bookmarkManager) return;

    showSyncedBookmarkNotice = false;

    if (syncedBookmark.exploredCharCount !== exploredCharCount) {
      pauseTracker(true);
    }

    await bookmarkManager.scrollToBookmark(syncedBookmark, customReadingPointScrollOffset);
  }

  /** Moves this device's bookmark to the synced one and goes there. */
  async function useSyncedBookmarkHere() {
    if (!syncedBookmark || !$rawBookData$) return;

    const data = { ...syncedBookmark, dataId: $rawBookData$.id };

    await database.putBookmark(data);
    bookmarkData = Promise.resolve(data);
    await scrollToSyncedBookmark();
  }

  /** Moves the synced bookmark to this device's bookmark. */
  async function pushDeviceBookmark() {
    const data = await bookmarkData;

    if (!data || !externalStorageHandler) return;

    showSyncedBookmarkNotice = false;
    pendingSyncedBookmark = { data, explicit: true };
    scheduleReplication(StorageDataType.PROGRESS);
  }

  function setAdvance(advance: BookmarkAdvance) {
    bookmarkAdvance = advance;

    if ($rawBookData$) {
      setBookmarkAdvance($rawBookData$.title, advance);
    }
  }

  async function scrollToBookmark() {
    const data = await bookmarkData;
    if (!data || !bookmarkManager) return;

    if (data.exploredCharCount !== exploredCharCount) {
      pauseTracker(true);
    }

    bookmarkManager.scrollToBookmark(data, customReadingPointScrollOffset);
  }

  function onFullscreenClick() {
    if (!fullscreenManager.fullscreenElement) {
      fullscreenManager.requestFullscreen(document.documentElement);
      return;
    }
    fullscreenManager.exitFullscreen();
  }

  function onDomainHintClick() {
    dialogManager.dialogs$.next([
      {
        component: MessageDialog,
        props: {
          title: 'Old Domain',
          message:
            'You are currently using an old TTU Reader domain - consider switching to https://reader.ttsu.app to prevent issues and to ensure full features'
        },
        disableCloseOnClick: true
      }
    ]);
  }

  function changeChapter(offset: number) {
    if (!$sectionData$?.length) {
      return;
    }

    const [mainChapters, currentChapterIndex] = getChapterData($sectionData$);

    if (
      (!currentChapterIndex && offset === -1) ||
      (offset === 1 && currentChapterIndex === mainChapters.length - 1)
    ) {
      return;
    }

    const nextChapter = mainChapters[currentChapterIndex + offset];

    if (!nextChapter) {
      return;
    }

    if (nextChapter.startCharacter !== exploredCharCount) {
      pauseTracker(true);
    }

    nextChapter$.next(nextChapter.reference);
  }

  /**
   * Pushes this book's reading data (only newer data is uploaded) and reports the outcome.
   * The book file itself is left out: its upload is keyed on the last-open time, so it would be
   * re-uploaded every reading session.
   */
  async function syncNow() {
    if (!externalStorageHandler) {
      showSyncToast(false, 'No sync target set up');
      return;
    }

    if (isReplicating) {
      return;
    }

    const syncTypes = [
      StorageDataType.PROGRESS,
      StorageDataType.ANNOTATIONS,
      StorageDataType.STATISTICS,
      StorageDataType.READING_GOALS
    ];

    dataToReplicate = [...new Set([...dataToReplicate, ...syncTypes])];

    const pauseTrackerDuringSync = $statisticsEnabled$ && !$isTrackerPaused$;

    if (pauseTrackerDuringSync) {
      isTrackerPaused$.next(true);
    }

    try {
      await executeReplication(false);
    } finally {
      if (pauseTrackerDuringSync) {
        isTrackerPaused$.next(false);
      }
    }

    showSyncToast(!externalStorageErrors, externalStorageErrors ? 'Sync failed' : 'Synced');
  }

  function showSyncToast(success: boolean, message: string) {
    clearTimeout(syncToastTimer);
    syncToast = { success, message };
    syncToastTimer = setTimeout(() => (syncToast = undefined), success ? 1800 : 3500);
  }

  async function executeReplication(isSilent = true) {
    if (isReplicating || !dataToReplicate.length || !$rawBookData$ || !externalStorageHandler) {
      return;
    }

    isReplicating = true;

    if (!isSilent) {
      skipKeyDownListener$.next(true);
      logger.clearHistory();
      await openActionBackdrop('Syncing reader data', faRotate);
    }

    const currentHandlerStorageSource = $rawBookData$.storageSource || $syncTarget$;
    const replicationContext = {
      id: $rawBookData$.id,
      title: $rawBookData$.title,
      imagePath: $rawBookData$.coverImage
    };
    // The synced bookmark is written on its own, while the handler still returns parsed
    // data: the device bookmark must not overwrite it
    const otherData = dataToReplicate.filter((type) => type !== StorageDataType.PROGRESS);
    let error: string | undefined;

    if (dataToReplicate.includes(StorageDataType.PROGRESS)) {
      error = await uploadSyncedBookmark(replicationContext)
        .then(() => undefined)
        .catch((err: any) => `Error saving synced bookmark: ${err.message}`);
    }

    externalStorageHandler.updateSettings(
      window,
      false,
      $replicationSaveBehavior$,
      $statisticsMergeMode$,
      $readingGoalsMergeMode$,
      $cacheStorageData$,
      !isSilent,
      currentHandlerStorageSource
    );

    if (otherData.length) {
      const otherError = await replicateData(
        localStorageHandler,
        externalStorageHandler,
        !isSilent && $storageSource$ === externalStorageHandler.storageType,
        [replicationContext],
        otherData
      ).catch((err: any) => err.message);

      error = error || otherError;
    }

    externalStorageHandler.updateSettings(
      window,
      true,
      $replicationSaveBehavior$,
      $statisticsMergeMode$,
      $readingGoalsMergeMode$,
      $cacheStorageData$,
      false,
      currentHandlerStorageSource
    );

    isReplicating = false;

    if (error) {
      if (!isSilent) {
        const showReport = logger.errorCount > 1;

        logger.warn(error);

        dialogManager.dialogs$.next([
          {
            component: showReport ? LogReportDialog : MessageDialog,
            props: {
              title: 'Error Processing Data',
              message: showReport
                ? `Some or all data could not be stored on an external storage`
                : error
            }
          }
        ]);
      }

      externalStorageErrors += 1;
    } else {
      externalStorageErrors = 0;

      if (!isSilent) {
        dialogManager.dialogs$.next([]);
      }

      if (dataToReplicateQueue.length) {
        const isAudioBookOnly =
          dataToReplicate.length === 1 && dataToReplicate[0] === StorageDataType.AUDIOBOOK;
        dataToReplicate = JSON.parse(JSON.stringify(dataToReplicateQueue));
        dataToReplicateQueue = [];

        if (isSilent || isAudioBookOnly) {
          executeReplicate$.next();
        } else if (!isAudioBookOnly) {
          await executeReplication(false);
        } else {
          dataToReplicate = [];
        }
      } else {
        dataToReplicate = [];
      }
    }

    if (!isSilent) {
      skipKeyDownListener$.next(false);
    }
  }

  async function openActionBackdrop(label = 'Working', icon: IconDefinition = faHourglassHalf) {
    dialogManager.dialogs$.next([
      {
        component: LoadingDialog,
        props: { label, icon },
        disableCloseOnClick: true
      }
    ]);

    await tick();
    await waitForNextPaint();
  }

  function waitForNextPaint() {
    return new Promise<void>((resolve) => {
      let settled = false;
      const settle = () => {
        if (settled) {
          return;
        }

        settled = true;
        resolve();
      };

      requestAnimationFrame(settle);
      setTimeout(settle, 80);
    });
  }

  async function leaveReader(routeId: string, deleteLastItem = true) {
    let message;

    try {
      blockDataUpdates = true;

      await tick();

      autoScroller?.off();
      wasTrackerPaused = true;
      isTrackerPaused$.next(true);

      if ($confirmClose$ && storedExploredCharacter !== exploredCharCount) {
        const wasCanceled = await new Promise((resolver) => {
          dialogManager.dialogs$.next([
            {
              component: ConfirmDialog,
              props: {
                dialogHeader: 'Confirm Exit',
                dialogMessage: 'Your current location was not bookmarked. Continue leaving?',
                resolver
              },

              disableCloseOnClick: true
            }
          ]);
        });

        if (wasCanceled) {
          blockDataUpdates = false;
          return;
        }

        await tick();
      }

      await openActionBackdrop('Opening page', faBookOpen);

      if (deleteLastItem) {
        await database.deleteLastItem();
      }

      if (!$manualBookmark$) {
        await bookmarkPage(false);
      }

      if ($statisticsEnabled$ && trackerElm) {
        const [hadError, updated] = await trackerElm.flushUpdates(true);

        if (hadError) {
          throw new Error('Error updating Statistics');
        }

        if (updated) {
          scheduleReplication(StorageDataType.STATISTICS);
        }
      }

      dialogManager.dialogs$.next([]);

      if (upSyncEnabled) {
        await executeReplication(false);
      }
    } catch (error: any) {
      message = error.message;
    }

    if (message) {
      logger.error(message);

      dismissDialogs = false;
      dialogManager.dialogs$.next([
        {
          component: MessageDialog,
          props: {
            title: 'Error',
            message
          },
          disableCloseOnClick: true
        }
      ]);
    }

    goto(`${pagePath}${routeId}`);
  }

  function handleSetCustomReadingPoint() {
    if (!$customReadingPointEnabled$ && !isPaginated) {
      return;
    }

    const contentEl = document.querySelector('.book-content');

    if (!contentEl) {
      return;
    }

    autoScroller?.off();

    if ($pauseTrackerOnCustomPointChange$) {
      pauseTracker();
    }

    if (isPaginated) {
      customReadingPointTop = window.innerHeight / 2 - 2;
      customReadingPointLeft = window.innerWidth / 2 - 2;
    }

    isSelectingCustomReadingPoint = true;
    document.body.classList.add('cursor-crosshair');

    const {
      elLeftReferencePoint,
      elTopReferencePoint,
      elRightReferencePoint,
      elBottomReferencePoint,
      pointGap
    } = getReferencePoints(window, contentEl, $verticalMode$, firstDimensionMargin);

    merge(fromEvent(document, 'pointerup'), fromEvent(document, 'pointermove'))
      // eslint-disable-next-line rxjs/no-ignored-takewhile-value
      .pipe(
        takeWhile(() => isSelectingCustomReadingPoint),
        takeUntil(routeDestroy$)
      )
      .subscribe((event: Event) => {
        if (!(event instanceof PointerEvent)) {
          return;
        }

        if (event.type === 'pointerup') {
          document.body.classList.remove('cursor-crosshair');
          isSelectingCustomReadingPoint = false;

          tick().then(() => {
            customReadingPointLeft = $verticalMode$ ? event.x : customReadingPointLeft;
            customReadingPointTop = $verticalMode$ ? customReadingPointTop : event.y;

            const result = getParagraphToPoint(customReadingPointLeft, customReadingPointTop);

            if (result) {
              pulseElement(result.parent, 'add', 0.5, 500);
            }

            if (isPaginated) {
              customReadingPointRange = result?.range;
            } else {
              let newPercentage = 0;

              if ($verticalMode$) {
                newPercentage = Math.ceil(
                  (Math.max(0, customReadingPointLeft - elLeftReferencePoint) /
                    (elRightReferencePoint - elLeftReferencePoint)) *
                    100
                );

                verticalCustomReadingPosition$.next(newPercentage);
              } else {
                newPercentage = Math.ceil(
                  (Math.max(0, customReadingPointTop - elTopReferencePoint) /
                    (elBottomReferencePoint - elTopReferencePoint)) *
                    100
                );

                horizontalCustomReadingPosition$.next(newPercentage);
              }

              customReadingPoint = newPercentage;
            }

            if ($pauseTrackerOnCustomPointChange$) {
              restartTrackerAfterCharacterChangeOrTime(1000);
            }
          });
        } else {
          const insideXBound =
            event.x >= elLeftReferencePoint + pointGap && event.x <= elRightReferencePoint;
          const insideYBound =
            event.y >= elTopReferencePoint && event.y <= elBottomReferencePoint - pointGap;

          if (isPaginated) {
            customReadingPointTop = insideYBound ? event.y : customReadingPointTop;
            customReadingPointLeft = insideXBound ? event.x : customReadingPointLeft;
          } else if ($verticalMode$ && insideXBound) {
            customReadingPointLeft = event.x;
          } else if (!$verticalMode$ && insideYBound) {
            customReadingPointTop = event.y;
          }
        }
      });
  }

  function pauseTracker(restartAfterCharacterChange = false) {
    if ($statisticsEnabled$ && !$isTrackerPaused$) {
      wasTrackerPaused = false;
      $isTrackerPaused$ = true;

      if (restartAfterCharacterChange) {
        restartTrackerAfterCharacterChangeOrTime();
      }
    }
  }

  function restartTrackerAfterCharacterChangeOrTime(timerAmount = 0) {
    if (!$statisticsEnabled$ || wasTrackerPaused) {
      return;
    }

    merge(fromEvent(document, PAGE_CHANGE), timerAmount ? timer(timerAmount) : NEVER)
      .pipe(debounceTime(200), take(1), takeUntil(routeDestroy$))
      .subscribe(() => {
        wasTrackerPaused = false;
        $isTrackerPaused$ = false;
      });
  }

  function scheduleReplication(dataType: StorageDataType) {
    if (upSyncEnabled) {
      const toReplicate = isReplicating ? dataToReplicateQueue : dataToReplicate;

      if (!toReplicate.includes(dataType)) {
        toReplicate.push(dataType);
      }

      if (!isReplicating) {
        dataToReplicate = [...dataToReplicate];
      }

      if (!blockDataUpdates) {
        executeReplicate$.next();
      }
    }
  }
</script>

<svelte:head>
  <title>{formatPageTitle($rawBookData$?.title ?? '')}</title>
</svelte:head>

{$collectReaderImageGallerySpoilerToggles$ ?? ''}
{$handleUpdateImageGalleryPictureSpoilers$ ?? ''}
{#if !headerVisible}
  <button
    bind:this={readerControlsToggleEl}
    type="button"
    class="reader-chrome-toggle reader-controls-reveal"
    style={readerChromeStyle}
    title="Show controls"
    aria-label="Show reader controls"
    aria-expanded="false"
    aria-controls="reader-controls"
    on:click|stopPropagation={async () => {
      $readerControlsHidden$ = false;
      await tick();
      document.getElementById('reader-header-toggle')?.focus({ preventScroll: true });
    }}
  >
    <Fa icon={faChevronDown} />
  </button>
{/if}
{#if headerVisible}
  <div
    id="reader-controls"
    class="writing-horizontal-tb fixed inset-x-0 top-0 z-40 w-full"
    transition:fly|local={{ y: -300, easing: quintInOut }}
  >
    <BookReaderHeader
      on:hideControls={async () => {
        $readerControlsHidden$ = true;
        await tick();
        readerControlsToggleEl?.focus({ preventScroll: true });
      }}
      bookTitle={$rawBookData$?.title ?? ''}
      fontSize={$fontSize$}
      fontColor={$themeOption$?.fontColor ?? ''}
      backgroundColor={$backgroundColor$ ?? ''}
      hasChapterData={!!$sectionData$?.length}
      hasText={!!bookCharCount}
      hasCustomReadingPoint={!!(
        ($customReadingPointEnabled$ || isPaginated) &&
        ((isPaginated && customReadingPointRange) ||
          (!isPaginated && customReadingPointLeft > -1 && customReadingPointTop > -1))
      )}
      showFullscreenButton={fullscreenManager.fullscreenEnabled}
      autoScrollMultiplier={$multiplier$}
      {hasBookmarkData}
      {deviceBookmark}
      {syncedBookmark}
      canPushBookmark={!!externalStorageHandler && upSyncEnabled}
      {bookmarkAdvance}
      annotationCount={annotations.length}
      isFinished={$isBookFinished$}
      bind:isBookmarkScreen
      on:tocClick={() => {
        pauseTracker();

        tocIsOpen$.next(true);
      }}
      on:jumpClick={handleJump}
      on:completeBook={completeBook}
      on:restartBook={() => reopenBook(true)}
      on:markUnfinished={() => reopenBook()}
      on:setCustomReadingPoint={handleSetCustomReadingPoint}
      on:showCustomReadingPoint={() => {
        showCustomReadingPoint = true;
      }}
      on:resetCustomReadingPoint={() => {
        if ($pauseTrackerOnCustomPointChange$) {
          pauseTracker();
        }

        if (isPaginated) {
          customReadingPointRange = undefined;
        } else if ($verticalMode$) {
          verticalCustomReadingPosition$.next(100);
          customReadingPoint = 100;
        } else {
          horizontalCustomReadingPosition$.next(0);
          customReadingPoint = 0;
        }

        if ($pauseTrackerOnCustomPointChange$) {
          restartTrackerAfterCharacterChangeOrTime(1000);
        }
      }}
      on:fullscreenClick={onFullscreenClick}
      on:bookmarkClick={() => bookmarkPage()}
      on:scrollToBookmarkClick={() => {
        scrollToBookmark();
      }}
      on:scrollToSyncedBookmarkClick={scrollToSyncedBookmark}
      on:useSyncedBookmarkClick={useSyncedBookmarkHere}
      on:pushBookmarkClick={pushDeviceBookmark}
      on:bookmarkAdvanceChange={({ detail }) => setAdvance(detail)}
      on:statisticsClick={() => {
        if ($rawBookData$) {
          $preFilteredTitlesForStatistics$ = new Set([$rawBookData$.title]);
        }

        leaveReader(mergeEntries.STATISTICS.routeId, false);
      }}
      on:readerImageGalleryClick={() => {
        showReaderImageGallery = true;
      }}
      on:annotationsClick={() => {
        pauseTracker();
        showAnnotationsPanel = true;
      }}
      on:searchClick={() => {
        pauseTracker();
        showSearchPanel = true;
      }}
      on:settingsClick={() => leaveReader(mergeEntries.SETTINGS.routeId, false)}
      on:domainHintClick={onDomainHintClick}
      on:bookManagerClick={() => leaveReader(mergeEntries.MANAGE.routeId, false)}
    />
  </div>
{/if}

{#if $bookData$ && $rawBookData$}
  {#if $statisticsEnabled$}
    <BookReadingTracker
      fontColor={$themeOption$.fontColor}
      fontSize={$fontSize$}
      backgroundColor={$backgroundColor$}
      bookTitle={$rawBookData$.title}
      sectionData={$sectionData$}
      {frozenPosition}
      {exploredCharCount}
      {bookCharCount}
      {autoScroller}
      {blockDataUpdates}
      bind:wasTrackerPaused
      bind:this={trackerElm}
      on:freezeCurrentLocation={freezeTrackerPosition}
      on:statisticsSaved={() => {
        if (!blockDataUpdates) {
          scheduleReplication(StorageDataType.STATISTICS);
        }
      }}
      on:trackerAvailable={() => (showTrackerIcon = true)}
      on:trackerMenuClosed={() => {
        if (!wasTrackerPaused) {
          isTrackerPaused$.next(false);
        }

        isTrackerMenuOpen$.next(false);

        bookCompleted = false;
      }}
    />
  {/if}
  <StyleSheetRenderer styleSheet={$bookData$.styleSheet} />
  <BookReader
    htmlContent={$bookData$.htmlContent}
    bookSections={readerBookSections}
    width={$containerViewportWidth$ ?? 0}
    height={$containerViewportHeight$ ?? 0}
    {fontFeatureSettings}
    {verticalTextOrientation}
    prioritizeReaderStyles={$prioritizeReaderStyles$}
    enableTextJustification={$enableTextJustification$}
    enableTextWrapPretty={$enableTextWrapPretty$}
    ignorePublisherFontColors={$ignorePublisherFontColors$}
    verticalMode={$verticalMode$}
    fontColor={$themeOption$?.fontColor}
    backgroundColor={$backgroundColor$}
    selectionFontColor={$themeOption$?.selectionFontColor ?? ''}
    selectionBackgroundColor={$themeOption$?.selectionBackgroundColor ?? ''}
    hintFuriganaFontColor={$themeOption$?.hintFuriganaFontColor}
    hintFuriganaShadowColor={$themeOption$?.hintFuriganaShadowColor}
    fontFamilyGroupOne={$fontFamilyGroupOne$}
    fontFamilyGroupTwo={$fontFamilyGroupTwo$}
    fontSize={$fontSize$}
    lineHeight={$lineHeight$}
    textIndentation={$textIndentation$}
    textMarginValue={$textMarginValue$}
    hideSpoilerImage={$hideSpoilerImage$}
    hideFurigana={$hideFurigana$}
    furiganaStyle={$furiganaStyle$}
    viewMode={$viewMode$}
    secondDimensionMaxValue={$secondDimensionMaxValue$}
    {firstDimensionMargin}
    autoPositionOnResize={$autoPositionOnResize$}
    avoidPageBreak={$avoidPageBreak$}
    pageColumns={$pageColumns$}
    paginationTransitionMode={$paginationTransitionMode$}
    autoBookmark={$autoBookmark$ && !readingStateChanging}
    autoBookmarkTime={$autoBookmarkTime$}
    multiplier={$multiplier$}
    bind:exploredCharCount
    bind:bookCharCount
    bind:isBookmarkScreen
    bind:bookmarkData
    {syncedBookmark}
    bind:autoScroller
    bind:bookmarkManager
    bind:pageManager
    bind:sectionNavigator
    bind:customReadingPoint
    bind:customReadingPointTop
    bind:customReadingPointLeft
    bind:customReadingPointScrollOffset
    bind:customReadingPointRange
    bind:showCustomReadingPoint
    {annotations}
    {activeAnnotationId}
    {activeAnnotationEditId}
    {annotationPopoverResetKey}
    annotationHoverEnabled={$annotationHoverEnabled$}
    annotationHoverDelay={$annotationHoverDelay$}
    on:annotationActivate={({ detail }) => (activeAnnotationId = detail)}
    on:annotationEditHandled={({ detail }) => {
      if (activeAnnotationEditId === detail) {
        activeAnnotationEditId = '';
      }
    }}
    on:annotationUpdate={updateAnnotationComment}
    on:annotationDelete={({ detail }) => deleteAnnotation(detail)}
    on:bookmark={() => bookmarkPage(false)}
    on:trackerPause={() => pauseTracker(true)}
  />
  {#if lookup}
    <DictionarySheet
      text={lookup.text}
      results={lookup.results}
      loading={lookup.loading}
      error={lookup.error}
      placement={lookup.placement}
      inHighlight={!!lookup.highlightSpan}
      showPitch={$dictionaryPitchAccent$}
      fontSize={$fontSize$}
      fontColor={$themeOption$?.fontColor ?? ''}
      backgroundColor={$backgroundColor$ ?? ''}
      on:close={closeLookup}
      on:highlight={({ detail }) => highlightLookup(detail)}
      on:openHighlight={openLookupHighlight}
      on:bookmark={bookmarkLookup}
    />
  {/if}
  <AnnotationSelectionToolbar
    selectionRect={annotationSelectionRect}
    anchorRect={annotationSelectionAnchorRect}
    verticalMode={$verticalMode$}
    fontSize={$fontSize$}
    fontColor={$themeOption$?.fontColor ?? ''}
    backgroundColor={$backgroundColor$ ?? ''}
    on:save={createAnnotation}
    on:dismiss={hideAnnotationComposer}
  />
  {#if showSyncedBookmarkNotice && syncedBookmark}
    <SyncedBookmarkNotice
      {syncedBookmark}
      {deviceBookmark}
      fontSize={$fontSize$}
      fontColor={$themeOption$?.fontColor ?? ''}
      backgroundColor={$backgroundColor$ ?? ''}
      on:jump={useSyncedBookmarkHere}
      on:dismiss={() => (showSyncedBookmarkNotice = false)}
    />
  {/if}
  {$initBookmarkData$ ?? ''}
  {$initAnnotations$ ?? ''}
  {$setBackgroundColor$ ?? ''}
  {$setWritingMode$ ?? ''}
  {$textSelector$ ?? ''}
  {$replicator$ ?? ''}
  {$autoStartTracker$ ?? ''}
{:else}
  {$leaveIfBookMissing$ ?? ''}
{/if}

{#if $tocIsOpen$ && $sectionData$}
  <div
    class="reader-side-panel-shell writing-horizontal-tb fixed top-0 left-0 z-[60] flex h-full w-full max-w-xl flex-col justify-between"
    style={readerSurfaceStyle}
    in:fly|local={{ x: -100, duration: 180, easing: cubicOut }}
    use:clickOutside={() => {
      if ($statisticsEnabled$ && !wasTrackerPaused) {
        isTrackerPaused$.next(false);
      }
      tocIsOpen$.next(false);
    }}
  >
    <BookToc
      on:navigate={({ detail }) => panelSound.navigate('contents', detail.closePanel)}
      sectionData={$sectionData$}
      tocEntries={$rawBookData$?.toc ?? []}
      verticalMode={$verticalMode$}
      {exploredCharCount}
      {wasTrackerPaused}
      fontSize={$fontSize$}
      fontColor={$themeOption$?.fontColor ?? ''}
      backgroundColor={$backgroundColor$ ?? ''}
    />
  </div>
{/if}

{#if showSearchPanel && $bookData$ && $rawBookData$}
  <div
    class="reader-side-panel-shell writing-horizontal-tb fixed top-0 left-0 z-[60] flex h-full w-full max-w-xl flex-col justify-between"
    style={readerSurfaceStyle}
    in:fly|local={{ x: -100, duration: 180, easing: cubicOut }}
    use:clickOutside={closeSearchPanel}
  >
    <BookSearchPanel
      htmlContent={$bookData$.htmlContent}
      searchCacheKey={bookSearchCacheKey}
      bind:searchQuery={bookSearchQuery}
      sectionData={$sectionData$ ?? []}
      fontSize={$fontSize$}
      fontColor={$themeOption$?.fontColor ?? ''}
      backgroundColor={$backgroundColor$ ?? ''}
      on:close={closeSearchPanel}
      on:jump={({ detail }) => jumpToSearchTarget(detail)}
    />
  </div>
{/if}

{#if showAnnotationsPanel}
  <div
    class="reader-side-panel-shell writing-horizontal-tb fixed top-0 left-0 z-[60] flex h-full w-full max-w-xl flex-col justify-between"
    style={readerSurfaceStyle}
    in:fly|local={{ x: -100, duration: 180, easing: cubicOut }}
    use:clickOutside={closeAnnotationsPanel}
  >
    <BookAnnotationsPanel
      {annotations}
      sectionData={$sectionData$ ?? []}
      fontSize={$fontSize$}
      fontColor={$themeOption$?.fontColor ?? ''}
      backgroundColor={$backgroundColor$ ?? ''}
      on:close={closeAnnotationsPanel}
      on:jump={({ detail }) => jumpToAnnotation(detail)}
      on:update={updateAnnotationComment}
      on:delete={({ detail }) => deleteAnnotation(detail)}
    />
  </div>
{/if}

{#if showReaderImageGallery}
  <BookReaderImageGallery
    fontColor={$themeOption$.fontColor}
    fontSize={$fontSize$}
    backgroundColor={$backgroundColor$}
    on:close={() => (showReaderImageGallery = false)}
  />
{/if}

{#if (isSelectingCustomReadingPoint && !$isMobile$) || (!isPaginated && showCustomReadingPoint)}
  <div
    class="fixed left-0 z-20 h-[1px] w-full border border-red-500"
    style:top={`${customReadingPointTop}px`}
  />
  <div
    class="fixed top-0 z-20 h-full w-[1px] border border-red-500"
    style:left={`${customReadingPointLeft}px`}
  />
{/if}

{#if $enableTapEdgeToFlip$ && isPaginated && !$skipKeyDownListener$}
  <button
    class="fixed left-0 z-10 w-5"
    on:click={$verticalMode$ ? () => pageManager?.nextPage() : () => pageManager?.prevPage()}
    style:height={tapButtonHeight}
    style:top={tapButtonTop}
  />
  <button
    class="fixed right-0 z-10 w-5"
    on:click={$verticalMode$ ? () => pageManager?.prevPage() : () => pageManager?.nextPage()}
    style:height={tapButtonHeight}
    style:top={tapButtonTop}
  />
{/if}

{#if showSpinner}
  <ReaderLoadingScreen
    fontColor={$themeOption$?.fontColor ?? ''}
    backgroundColor={$themeOption$?.backgroundColor ?? ''}
    label="Opening book"
    icon={faBookOpen}
  />
{/if}

{#if syncToast}
  <div
    class="reader-sync-toast writing-horizontal-tb fixed bottom-16 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 px-4 py-2"
    class:reader-sync-toast--error={!syncToast.success}
    style={readerChromeStyle}
    role="status"
    transition:fade={{ duration: 150 }}
  >
    <Fa icon={syncToast.success ? faCircleCheck : faCircleExclamation} />
    <span>{syncToast.message}</span>
  </div>
{/if}

<ReaderFooter
  chapterLabel={footerChapterLabel}
  {exploredCharCount}
  {bookCharCount}
  sectionData={$sectionData$ ?? []}
  showCharacterCounter={$showCharacterCounter$}
  expanded={showFooter}
  chromeStyle={readerChromeStyle}
  on:toggle={() => (showFooter = !showFooter)}
>
  <svelte:fragment slot="actions">
    {#if showTrackerIcon}
      <button
        type="button"
        title="Click to open Tracker Menu or Double Click to toggle Tracker"
        aria-label="Open or toggle reading tracker"
        class="reader-footer-pill"
        class:reader-footer-pill--active={$isTrackerPaused$}
        class:animate-pulse={frozenPosition > -1}
        use:multiClickHandler={[trackerSingleClickHandler, trackerDblClickHandler]}
      >
        <Fa icon={$isTrackerPaused$ ? faPlay : faPause} />
      </button>
    {/if}
    {#if dataToReplicate.length}
      <button
        type="button"
        aria-label="Sync reader data"
        class="reader-footer-pill"
        class:reader-footer-pill--danger={externalStorageErrors > 1}
        class:animate-pulse={externalStorageErrors > 1 || isReplicating}
        on:click|stopPropagation={() => {
          if ($statisticsEnabled$) {
            wasTrackerPaused = $isTrackerPaused$;
            isTrackerPaused$.next(true);
          }
          executeReplication(false).finally(() => {
            if ($statisticsEnabled$ && !wasTrackerPaused) {
              isTrackerPaused$.next(false);
            }
          });
        }}
      >
        <Fa icon={faCloudBolt} />
      </button>
    {/if}
  </svelte:fragment>
</ReaderFooter>

{#if bookCompleted}
  <BookCompletionConfetti {confettiWidthModifier} {confettiMaxRuns} {window} />
{/if}

<svelte:window
  on:keydown={onKeydown}
  on:pointerdown={handleSelectionPointerDown}
  on:pointermove={handleSelectionPointerMove}
  on:pointerup={handleSelectionPointerUp}
  on:pointercancel={handleSelectionPointerUp}
  on:beforeunload={handleUnload}
  on:resize={() => {
    if ($statisticsEnabled$ && !$isTrackerPaused$) {
      pauseTracker();

      merge(fromEvent(document, PAGE_CHANGE), timer(1000))
        .pipe(debounceTime(1000), take(1), takeUntil(routeDestroy$))
        .subscribe(() => {
          restartTrackerAfterCharacterChangeOrTime(1000);
        });
    }
  }}
/>
