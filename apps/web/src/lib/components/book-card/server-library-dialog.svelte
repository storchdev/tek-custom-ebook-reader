<script lang="ts">
  import { faSpinner } from '@fortawesome/free-solid-svg-icons';
  import { createEventDispatcher, onMount } from 'svelte';
  import Fa from 'svelte-fa';
  import DialogTemplate from '$lib/components/dialog-template.svelte';
  import Ripple from '$lib/components/ripple.svelte';
  import { buttonClasses, inputClasses, primaryButtonClasses } from '$lib/css-classes';
  import { downloadLibraryFile, listLibrary, type LibraryFile } from '$lib/data/sync-server-api';

  /** receives the downloaded books, or nothing when canceled */
  export let resolver: (files: File[] | undefined) => void;

  const dispatch = createEventDispatcher<{ close: void }>();

  let files: LibraryFile[] = [];
  let selected = new Set<string>();
  let filter = '';
  let loading = true;
  let downloading = 0;
  let error = '';

  $: shown = filter
    ? files.filter((file) => file.path.toLowerCase().includes(filter.toLowerCase()))
    : files;
  $: busy = loading || downloading > 0;

  onMount(async () => {
    try {
      files = await listLibrary();
    } catch (e: any) {
      error = e?.message || `${e}`;
    } finally {
      loading = false;
    }
  });

  function toggle(path: string) {
    if (selected.has(path)) {
      selected.delete(path);
    } else {
      selected.add(path);
    }

    selected = selected;
  }

  function formatSize(bytes: number) {
    return bytes > 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  function close(result?: File[]) {
    resolver(result);
    dispatch('close');
  }

  async function importSelected() {
    const chosen = files.filter((file) => selected.has(file.path));
    const downloaded: File[] = [];

    error = '';
    downloading = chosen.length;

    try {
      for (const file of chosen) {
        downloaded.push(await downloadLibraryFile(file));
        downloading -= 1;
      }
    } catch (e: any) {
      error = `Download failed: ${e?.message || e}`;
      downloading = 0;
      return;
    }

    close(downloaded);
  }
</script>

<DialogTemplate>
  <svelte:fragment slot="header">Import from Server</svelte:fragment>
  <svelte:fragment slot="content">
    {#if loading}
      <div class="flex justify-center py-6"><Fa icon={faSpinner} spin /></div>
    {:else if error && !files.length}
      <p>{error}</p>
    {:else if !files.length}
      <p>
        The library folder on the server is empty. Put .epub, .htmlz or .txt files in the folder
        given to ttu-sync with -library.
      </p>
    {:else}
      {#if files.length > 8}
        <input
          class="{inputClasses} mb-3 w-full"
          type="search"
          placeholder="Filter"
          bind:value={filter}
        />
      {/if}
      <ul class="server-library-list">
        {#each shown as file (file.path)}
          <li>
            <label class="flex cursor-pointer items-center gap-3 py-1.5">
              <input
                type="checkbox"
                checked={selected.has(file.path)}
                disabled={busy}
                on:change={() => toggle(file.path)}
              />
              <span class="min-w-0 flex-1 break-words">{file.path}</span>
              <span class="shrink-0 text-sm opacity-60">{formatSize(file.size)}</span>
            </label>
          </li>
        {/each}
      </ul>
      {#if error}
        <p class="mt-3">{error}</p>
      {/if}
    {/if}
  </svelte:fragment>
  <div class="flex grow flex-wrap justify-end gap-2" slot="footer">
    <button class={buttonClasses} disabled={downloading > 0} on:click={() => close()}>
      Cancel
      <Ripple />
    </button>
    <button
      class={primaryButtonClasses}
      disabled={busy || !selected.size}
      on:click={importSelected}
    >
      {#if downloading}
        <Fa icon={faSpinner} spin class="mr-2" />
        Downloading {selected.size - downloading + 1}/{selected.size}
      {:else}
        Import{selected.size ? ` ${selected.size}` : ''}
      {/if}
      <Ripple />
    </button>
  </div>
</DialogTemplate>

<style>
  .server-library-list {
    max-height: min(50vh, 28rem);
    overflow-y: auto;
  }
</style>
