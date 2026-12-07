<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { fly } from 'svelte/transition';
  import { quintOut } from 'svelte/easing';
  import Fa from 'svelte-fa';
  import {
    faBookmark,
    faCheck,
    faCopy,
    faHighlighter,
    faSpinner,
    faXmark
  } from '@fortawesome/free-solid-svg-icons';
  import {
    annotationColorOptions,
    type AnnotationColor
  } from '$lib/components/book-reader/book-annotations/annotation-colors';
  import { getReaderChromeStyle } from '$lib/functions/reader-typography';
  import { pitchPattern, toMorae } from '$lib/functions/dictionary/japanese';
  import type { LookupResult } from '$lib/functions/dictionary/lookup';

  /** the scanned text (the matched part is results[0].source) */
  export let text = '';
  export let results: LookupResult[] = [];
  export let loading = false;
  export let error = '';
  /** where the sheet sits: away from the looked-up word */
  export let placement: 'top' | 'bottom' = 'bottom';
  /** the word is inside an existing highlight */
  export let inHighlight = false;
  /** draw the pitch accent over the reading (when the server has pitch data) */
  export let showPitch = false;
  export let fontSize = 20;
  export let fontColor = '';
  export let backgroundColor = '';

  const dispatch = createEventDispatcher<{
    close: void;
    highlight: AnnotationColor;
    openHighlight: void;
    bookmark: void;
  }>();

  let copied = false;
  let showColors = false;
  let scrollEl: HTMLElement | undefined;

  $: chromeStyle = getReaderChromeStyle({ fontSize, fontColor, backgroundColor });
  $: word = results[0]?.source || text;
  $: if (text && scrollEl) {
    scrollEl.scrollTop = 0;
    showColors = false;
    copied = false;
  }

  function shortTags(tags: string | undefined) {
    return `${tags ?? ''}`
      .split(' ')
      .map((tag) => tag.replace(/ /g, ' ').trim())
      .filter((tag) => tag && tag !== '★');
  }

  function isCommon(result: LookupResult) {
    return `${result.entry.t ?? ''}`.split(' ').includes('★');
  }

  function reasonText(result: LookupResult) {
    return result.reasons.join(' › ');
  }

  async function copyWord() {
    try {
      await navigator.clipboard.writeText(results[0]?.entry.w || word);
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch {
      // clipboard needs a secure context; nothing sensible to fall back to
    }
  }

  /**
   * Scrolling over the sheet must never move the book: stop the reader's own wheel
   * handlers (page turns, vertical scrolling) and cancel the browser's scroll chaining
   * to the page whenever the entry list cannot take the scroll itself (at its ends,
   * too short to scroll, or over the toolbar).
   */
  function listCanScroll(target: EventTarget | null, deltaY: number) {
    if (!scrollEl || !(target instanceof Node) || !scrollEl.contains(target) || !deltaY) {
      return false;
    }

    const max = scrollEl.scrollHeight - scrollEl.clientHeight;

    return deltaY < 0 ? scrollEl.scrollTop > 0 : scrollEl.scrollTop < max - 1;
  }

  function onWheel(event: WheelEvent) {
    event.stopPropagation();

    if (
      Math.abs(event.deltaX) > Math.abs(event.deltaY) ||
      !listCanScroll(event.target, event.deltaY)
    ) {
      event.preventDefault();
    }
  }

  let touchY = 0;

  function onTouchStart(event: TouchEvent) {
    event.stopPropagation();
    touchY = event.touches[0]?.clientY ?? 0;
  }

  function onTouchMove(event: TouchEvent) {
    event.stopPropagation();

    const y = event.touches[0]?.clientY ?? touchY;
    const deltaY = touchY - y;

    touchY = y;

    if (event.cancelable && (event.touches.length > 1 || !listCanScroll(event.target, deltaY))) {
      event.preventDefault();
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      dispatch('close');
    }
  }
</script>

<svelte:window on:keydown|capture={onKeydown} />

<div
  class="dictionary-sheet writing-horizontal-tb"
  class:dictionary-sheet--top={placement === 'top'}
  style={chromeStyle}
  data-ttu-dictionary-sheet
  role="dialog"
  aria-label={`Dictionary: ${word}`}
  transition:fly={{ y: placement === 'top' ? -24 : 24, duration: 160, easing: quintOut }}
  on:wheel|nonpassive={onWheel}
  on:touchstart={onTouchStart}
  on:touchmove|nonpassive={onTouchMove}
>
  <div class="dictionary-toolbar">
    <span class="dictionary-word" lang="ja">{word}</span>
    <div class="dictionary-actions">
      {#if showColors}
        {#each annotationColorOptions as color (color.id)}
          <button
            type="button"
            class="dictionary-color"
            style:background-color={color.value}
            title={`Highlight ${color.label} (${color.purposeLabel})`}
            aria-label={`Highlight ${color.label}`}
            on:click={() => dispatch('highlight', color.id)}
          />
        {/each}
      {:else}
        {#if inHighlight}
          <button
            type="button"
            class="dictionary-action"
            on:click={() => dispatch('openHighlight')}
          >
            <Fa icon={faHighlighter} />
            <span>Open highlight</span>
          </button>
        {:else}
          <button
            type="button"
            class="dictionary-action"
            title="Highlight this word"
            on:click={() => (showColors = true)}
          >
            <Fa icon={faHighlighter} />
            <span>Highlight</span>
          </button>
        {/if}
        <button
          type="button"
          class="dictionary-action"
          title="Bookmark here"
          aria-label="Bookmark here"
          on:click={() => dispatch('bookmark')}
        >
          <Fa icon={faBookmark} />
        </button>
        <button
          type="button"
          class="dictionary-action"
          title="Copy the word"
          aria-label="Copy the word"
          on:click={copyWord}
        >
          <Fa icon={copied ? faCheck : faCopy} />
        </button>
      {/if}
      <button
        type="button"
        class="dictionary-action"
        title="Close"
        aria-label="Close"
        on:click={() => dispatch('close')}
      >
        <Fa icon={faXmark} />
      </button>
    </div>
  </div>

  <div class="dictionary-body" bind:this={scrollEl}>
    {#if loading && !results.length}
      <div class="dictionary-status"><Fa icon={faSpinner} spin /></div>
    {:else if error}
      <div class="dictionary-status">{error}</div>
    {:else if !results.length}
      <div class="dictionary-status">No entries found</div>
    {:else}
      {#each results as result, index (index)}
        {@const entry = result.entry}
        <article class="dictionary-entry">
          <header class="dictionary-entry-header" lang="ja">
            <span class="dictionary-headword">{entry.w}</span>
            {#if entry.r && (entry.r !== entry.w || (showPitch && entry.p?.length))}
              {#if showPitch && entry.p?.length}
                {#each entry.p as position}
                  {@const morae = toMorae(entry.r)}
                  {@const pattern = pitchPattern(morae.length, position)}
                  <span
                    class="dictionary-reading dictionary-pitch"
                    title={`Pitch accent [${position}]`}
                  >
                    {#each morae as mora, moraIndex}
                      <span
                        class:high={pattern.high[moraIndex]}
                        class:drop={pattern.high[moraIndex] &&
                          (moraIndex === morae.length - 1
                            ? !pattern.particleHigh
                            : !pattern.high[moraIndex + 1])}>{mora}</span
                      >
                    {/each}
                  </span>
                {/each}
              {:else}
                <span class="dictionary-reading">{entry.r}</span>
              {/if}
            {/if}
            {#if isCommon(result)}
              <span class="dictionary-tag dictionary-tag--common">common</span>
            {/if}
            {#if result.forms.length}
              <span class="dictionary-forms">{result.forms.join('・')}</span>
            {/if}
          </header>
          {#if result.reasons.length}
            <div class="dictionary-reasons">
              <span lang="ja">{result.source}</span> ← {reasonText(result)}
            </div>
          {/if}
          {#each entry.b?.g ?? [] as group}
            {#if group.pos?.length}
              <div class="dictionary-pos">
                {#each group.pos as pos}
                  <span class="dictionary-tag">{pos}</span>
                {/each}
              </div>
            {/if}
            <ol class="dictionary-senses" class:single={group.s?.length === 1}>
              {#each group.s ?? [] as sense}
                <li>
                  {#each shortTags((sense.t || []).join(' ')) as tag}
                    <span class="dictionary-tag dictionary-tag--sense">{tag}</span>
                  {/each}
                  {(sense.g ?? []).join('; ')}
                </li>
              {/each}
            </ol>
          {/each}
          {#if entry.b?.ex && index === 0}
            <div class="dictionary-example">
              <div lang="ja">{entry.b.ex.ja}</div>
              {#if entry.b.ex.en}<div class="dictionary-example-en">{entry.b.ex.en}</div>{/if}
            </div>
          {/if}
        </article>
      {/each}
    {/if}
  </div>
</div>

<style lang="scss">
  .dictionary-sheet {
    position: fixed;
    left: 50%;
    bottom: max(0.5rem, env(safe-area-inset-bottom));
    z-index: 55;
    display: flex;
    flex-direction: column;
    width: min(40rem, calc(100vw - 1rem));
    max-height: min(46vh, 26rem);
    transform: translateX(-50%);
    border: 1px solid color-mix(in srgb, var(--reader-page-text) 22%, var(--reader-page-bg));
    border-radius: 0.9rem;
    background: color-mix(in srgb, var(--reader-page-bg) 94%, var(--reader-page-text));
    box-shadow: 0 18px 42px rgba(5, 7, 10, 0.32);
    color: var(--reader-page-text);
    font-size: calc(var(--reader-ui-font-size, 1rem) * 0.95);
    line-height: 1.45;
    overflow: hidden;
    overscroll-behavior: contain;
    touch-action: pan-y;
  }

  .dictionary-sheet--top {
    top: max(0.5rem, env(safe-area-inset-top));
    bottom: auto;
  }

  .dictionary-toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 0.4rem 0.4rem 0.85rem;
    border-bottom: 1px solid color-mix(in srgb, var(--reader-page-text) 12%, transparent);
  }

  .dictionary-word {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.7;
  }

  .dictionary-actions {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .dictionary-action {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.25rem;
    min-width: 2.25rem;
    justify-content: center;
    padding: 0 0.6rem;
    border-radius: 0.55rem;
    font-size: 0.85em;

    &:hover,
    &:focus-visible {
      background: color-mix(in srgb, var(--reader-page-text) 10%, transparent);
    }
  }

  .dictionary-color {
    width: 1.75rem;
    height: 1.75rem;
    margin: 0.25rem 0.15rem;
    border-radius: 9999px;
    border: 2px solid color-mix(in srgb, var(--reader-page-bg) 70%, transparent);
  }

  .dictionary-body {
    overflow-y: auto;
    padding: 0.2rem 0.9rem 0.8rem;
    overscroll-behavior: contain;
  }

  .dictionary-status {
    padding: 1rem 0;
    text-align: center;
    opacity: 0.75;
  }

  .dictionary-entry {
    padding: 0.6rem 0;

    & + & {
      border-top: 1px solid color-mix(in srgb, var(--reader-page-text) 12%, transparent);
    }
  }

  .dictionary-entry-header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.6rem;
  }

  .dictionary-headword {
    font-size: 1.45em;
    font-weight: 600;
  }

  .dictionary-reading {
    opacity: 0.85;
  }

  .dictionary-pitch span {
    display: inline-block;
    padding-top: 1px;
    border-top: 1.5px solid transparent;

    &.high {
      border-top-color: currentColor;
    }

    &.drop {
      border-right: 1.5px solid currentColor;
    }
  }

  .dictionary-forms {
    font-size: 0.85em;
    opacity: 0.6;
  }

  .dictionary-reasons {
    margin-top: 0.1rem;
    font-size: 0.85em;
    opacity: 0.7;
  }

  .dictionary-pos {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin-top: 0.4rem;
  }

  .dictionary-tag {
    display: inline-block;
    padding: 0 0.4rem;
    border-radius: 0.35rem;
    background: color-mix(in srgb, var(--reader-page-text) 11%, transparent);
    font-size: 0.75em;
    line-height: 1.6;
    vertical-align: 0.1em;
  }

  .dictionary-tag--common {
    background: color-mix(in srgb, #48c78e 30%, transparent);
  }

  .dictionary-tag--sense {
    margin-right: 0.3rem;
  }

  .dictionary-senses {
    margin: 0.25rem 0 0;
    padding-left: 1.4rem;
    list-style: decimal;

    &.single {
      padding-left: 0;
      list-style: none;
    }

    li + li {
      margin-top: 0.15rem;
    }
  }

  .dictionary-example {
    margin-top: 0.5rem;
    padding-left: 0.6rem;
    border-left: 2px solid color-mix(in srgb, var(--reader-page-text) 20%, transparent);
    font-size: 0.9em;
  }

  .dictionary-example-en {
    opacity: 0.7;
  }
</style>
