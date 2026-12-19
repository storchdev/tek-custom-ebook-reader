<script lang="ts">
  import { faBookmark, faXmark } from '@fortawesome/free-solid-svg-icons';
  import type { BooksDbBookmarkData } from '$lib/data/database/books-db/versions/books-db';
  import {
    SYNCED_BOOKMARK_COLOR,
    formatBookmarkDate,
    formatBookmarkProgress
  } from '$lib/data/synced-bookmark';
  import { getReaderChromeStyle } from '$lib/functions/reader-typography';
  import { createEventDispatcher } from 'svelte';
  import Fa from 'svelte-fa';
  import { quintOut } from 'svelte/easing';
  import { fly } from 'svelte/transition';

  export let syncedBookmark: BooksDbBookmarkData;
  export let deviceBookmark: BooksDbBookmarkData | undefined;
  export let fontSize = 20;
  export let fontColor = '';
  export let backgroundColor = '';

  const dispatch = createEventDispatcher<{ jump: void; dismiss: void }>();

  $: chromeStyle = `${getReaderChromeStyle({ fontSize, fontColor, backgroundColor })}; --synced-bookmark: ${SYNCED_BOOKMARK_COLOR}`;
  $: syncedDate = formatBookmarkDate(syncedBookmark);
</script>

<!-- Kept out of the page's tap handling: a tap here must not turn the page -->
<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
<div
  class="synced-notice writing-horizontal-tb"
  data-ttu-dictionary-sheet
  style={chromeStyle}
  role="status"
  transition:fly={{ y: 24, duration: 160, easing: quintOut }}
  on:click|stopPropagation
  on:mousedown|stopPropagation
  on:touchstart|stopPropagation
  on:keydown|stopPropagation
>
  <div class="synced-notice-text">
    <div class="synced-notice-line">
      <span class="synced-notice-icon synced-notice-icon--synced"><Fa icon={faBookmark} /></span>
      <span>
        Synced bookmark <strong>{formatBookmarkProgress(syncedBookmark)}</strong>{#if syncedDate}
          <span class="synced-notice-muted"> · {syncedDate}</span>{/if}
      </span>
    </div>
    <div class="synced-notice-line">
      <span class="synced-notice-icon"><Fa icon={faBookmark} /></span>
      <span>
        This device <strong>{formatBookmarkProgress(deviceBookmark)}</strong>
      </span>
    </div>
  </div>
  <div class="synced-notice-actions">
    <button
      type="button"
      class="synced-notice-action synced-notice-action--primary"
      on:click={() => dispatch('jump')}
    >
      Continue from synced
    </button>
    <button type="button" class="synced-notice-action" on:click={() => dispatch('dismiss')}>
      Stay here
    </button>
  </div>
  <button
    type="button"
    class="synced-notice-close"
    title="Dismiss"
    aria-label="Dismiss"
    on:click={() => dispatch('dismiss')}
  >
    <Fa icon={faXmark} />
  </button>
</div>

<style lang="scss">
  .synced-notice {
    position: fixed;
    left: 50%;
    bottom: max(0.75rem, env(safe-area-inset-bottom));
    z-index: 55;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1rem;
    width: min(32rem, calc(100vw - 1rem));
    padding: 0.7rem 2.4rem 0.7rem 0.9rem;
    transform: translateX(-50%);
    border: 1px solid color-mix(in srgb, var(--synced-bookmark) 45%, var(--reader-page-bg));
    border-radius: 0.9rem;
    background: color-mix(in srgb, var(--reader-page-bg) 94%, var(--reader-page-text));
    box-shadow: 0 18px 42px rgba(5, 7, 10, 0.32);
    color: var(--reader-page-text);
    font-size: calc(var(--reader-ui-font-size, 1rem) * 0.9);
    line-height: 1.4;
  }

  .synced-notice-text {
    display: flex;
    flex: 1 1 12rem;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
  }

  .synced-notice-line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .synced-notice-icon {
    width: 1rem;
    text-align: center;
    opacity: 0.45;
  }

  .synced-notice-icon--synced {
    color: var(--synced-bookmark);
    opacity: 1;
  }

  .synced-notice-muted {
    opacity: 0.6;
  }

  .synced-notice-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .synced-notice-action {
    min-height: 2.25rem;
    padding: 0 0.8rem;
    border-radius: 0.55rem;
    border: 1px solid color-mix(in srgb, var(--reader-page-text) 18%, transparent);
    font-size: 0.9em;

    &:hover,
    &:focus-visible {
      background: color-mix(in srgb, var(--reader-page-text) 10%, transparent);
    }
  }

  .synced-notice-action--primary {
    border-color: var(--synced-bookmark);
    background: var(--synced-bookmark);
    color: #fff;

    &:hover,
    &:focus-visible {
      background: color-mix(in srgb, var(--synced-bookmark) 85%, #000);
    }
  }

  .synced-notice-close {
    position: absolute;
    top: 0.35rem;
    right: 0.35rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.9rem;
    height: 1.9rem;
    border-radius: 0.5rem;
    opacity: 0.6;

    &:hover,
    &:focus-visible {
      opacity: 1;
      background: color-mix(in srgb, var(--reader-page-text) 10%, transparent);
    }
  }
</style>
