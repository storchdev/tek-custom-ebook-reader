<script lang="ts">
  import { browser } from '$app/environment';
  import {
    faCloudArrowUp,
    faPenToSquare,
    faPlus,
    faSpinner,
    faTableList,
    faTrash,
    faTriangleExclamation
  } from '@fortawesome/free-solid-svg-icons';
  import MessageDialog from '$lib/components/message-dialog.svelte';
  import Ripple from '$lib/components/ripple.svelte';
  import SettingsStorageSource from '$lib/components/settings/settings-storage-source.svelte';
  import { buttonClasses } from '$lib/css-classes';
  import type { BooksDbStorageSource } from '$lib/data/database/books-db/versions/books-db';
  import { dialogManager } from '$lib/data/dialog-manager';
  import { gDriveRevokeEndpoint } from '$lib/data/env';
  import { StorageOAuthManager, storageOAuthTokens } from '$lib/data/storage/storage-oauth-manager';
  import {
    isAppDefault,
    setStorageSourceDefault,
    type FsHandle,
    type StorageSourceSaveResult,
    type StorageUnlockAction,
    type RemoteContext,
    unlockStorageData
  } from '$lib/data/storage/storage-source-manager';
  import { StorageKey } from '$lib/data/storage/storage-types';
  import { getStorageIconData } from '$lib/data/storage/storage-view';
  import {
    autoReplication$,
    database,
    fsStorageSource$,
    gDriveStorageSource$,
    isOnline$,
    oneDriveStorageSource$,
    webDavStorageSource$,
    syncTarget$
  } from '$lib/data/store';
  import { AutoReplicationType } from '$lib/functions/replication/replication-options';
  import { dummyFn } from '$lib/functions/utils';
  import Fa from 'svelte-fa';

  export let storageSources: BooksDbStorageSource[];

  let listLoading = true;
  let listTooltip = 'Allows you to add a custom set of credentials';

  $: if (storageSources) {
    listLoading = false;
  }

  $: fileSystemAvailable = browser && 'showDirectoryPicker' in window;

  $: if (fileSystemAvailable) {
    listTooltip += ' or filesystem access';
  }

  function isSyncTarget(name: string, referenceName: string) {
    return name === referenceName;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function isStorageSourceDefault(name: string, type: StorageKey, _sources: string[] = []) {
    let configuredIsSourceDefault = false;

    switch (type) {
      case StorageKey.GDRIVE:
        configuredIsSourceDefault = name === $gDriveStorageSource$;
        break;
      case StorageKey.ONEDRIVE:
        configuredIsSourceDefault = name === $oneDriveStorageSource$;
        break;
      case StorageKey.FS:
        configuredIsSourceDefault = name === $fsStorageSource$;
        break;
      case StorageKey.WEBDAV:
        configuredIsSourceDefault = name === $webDavStorageSource$;
        break;
      default:
        break;
    }

    return configuredIsSourceDefault;
  }

  async function modifyStorageSource(storageSource?: BooksDbStorageSource) {
    let configuredRemoteData: StorageUnlockAction | undefined;
    let configuredFSData: FsHandle | undefined;

    if (storageSource && storageSource.type !== StorageKey.FS) {
      const unlockResult = await unlockStorageData(
        storageSource,
        'You are trying to access protected data',
        {
          action: `Enter the correct password for ${storageSource.name} to proceed`,
          encryptedData: storageSource.data
        }
      );

      if (!unlockResult) {
        return;
      }

      configuredRemoteData = unlockResult;
    } else if (storageSource && isFSHandle(storageSource.type, storageSource.data)) {
      configuredFSData = {
        directoryHandle: storageSource.data.directoryHandle,
        fsPath: storageSource.data.fsPath
      };
    }

    const saveResult = await new Promise<StorageSourceSaveResult>((resolver) => {
      dialogManager.dialogs$.next([
        {
          component: SettingsStorageSource,
          props: {
            configuredName: storageSource?.name,
            configuredType: storageSource?.type,
            configuredIsSyncTarget: storageSource ? $syncTarget$ === storageSource.name : false,
            configuredIsStorageSourceDefault: storageSource
              ? isStorageSourceDefault(storageSource.name, storageSource.type)
              : false,
            configuredFSData,
            configuredRemoteData,
            configuredStoredInManager: storageSource?.storedInManager,
            configuredEncryptionDisabled: storageSource?.encryptionDisabled,
            resolver
          },
          disableCloseOnClick: true
        }
      ]);
    });

    if (!saveResult) {
      return;
    }

    if (saveResult.old) {
      const oldToken = storageOAuthTokens.get(saveResult.old);

      storageOAuthTokens.delete(saveResult.old);

      if (oldToken && saveResult.new.type === storageSource?.type) {
        storageOAuthTokens.set(saveResult.new.name, oldToken);
      }

      database.storageSourcesChanged$.next(
        storageSources.map((entry) => (entry.name === saveResult.old ? saveResult.new : entry))
      );
    } else {
      database.storageSourcesChanged$.next([...storageSources, saveResult.new]);
    }
  }

  function isFSHandle(
    type: StorageKey,
    data: FsHandle | ArrayBuffer | RemoteContext
  ): data is FsHandle {
    return data && type === StorageKey.FS;
  }

  async function deleteStorageSource(
    storageSource: BooksDbStorageSource,
    wasSyncTarget: boolean,
    wasSourceDefault: boolean
  ) {
    const unlockResult = await unlockStorageData(
      storageSource,
      storageSource.type === StorageKey.FS
        ? 'You are trying to delete data'
        : 'You are trying to delete protected data',
      {
        action:
          storageSource.type === StorageKey.FS
            ? `Please confirm to proceed with deleting ${storageSource.name}`
            : `Enter the correct password for ${storageSource.name} to proceed`,
        requiresSecret: storageSource.type !== StorageKey.FS,
        showCancel: true,
        encryptedData: storageSource.type !== StorageKey.FS ? storageSource.data : undefined
      }
    );

    if (!unlockResult) {
      return;
    }

    const invalidateToken = storageSource.type === StorageKey.GDRIVE && unlockResult.refreshToken;

    if (invalidateToken && !$isOnline$) {
      dialogManager.dialogs$.next([
        {
          component: MessageDialog,
          props: {
            title: 'Error',
            message: 'You need to be online to delete this storage source'
          },
          disableCloseOnClick: true
        }
      ]);
      return;
    }

    await database.deleteStorageSource(storageSource, wasSyncTarget, wasSourceDefault);

    storageOAuthTokens.delete(storageSource.name);

    if (invalidateToken && unlockResult.refreshToken) {
      StorageOAuthManager.revokeToken(gDriveRevokeEndpoint, unlockResult.refreshToken);
    }

    database.storageSourcesChanged$.next(
      storageSources.filter((source) => source.name !== storageSource.name)
    );
  }
</script>

<div class="settings-section">
  <div class="settings-section-header">
    <div class="min-w-0">
      <h1 class="settings-section-title">Storage Sources</h1>
      <p class="settings-item-description settings-item-description--expanded">{listTooltip}</p>
      {#if $autoReplication$ !== AutoReplicationType.Off && !$syncTarget$}
        <p class="mt-1 flex items-center gap-1.5 text-xs text-[color:var(--app-danger)]">
          <Fa icon={faTriangleExclamation} />
          Auto import/export is on but no source is set as sync target
        </p>
      {/if}
    </div>
    <button
      class={buttonClasses}
      class:cursor-not-allowed={!storageSources}
      disabled={!storageSources}
      on:click={() => {
        modifyStorageSource();
      }}
    >
      <Fa icon={faPlus} />
      <span class="hidden sm:block">Add</span>
      <Ripple />
    </button>
  </div>
  <div class="mt-4">
    {#if !listLoading && storageSources}
      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {#each storageSources as storageSource (storageSource.name)}
          {@const icon = getStorageIconData(storageSource.type)}
          {@const isDefault = isAppDefault(storageSource.name)}
          {@const storageSourceIsSyncTarget = isSyncTarget(storageSource.name, $syncTarget$)}
          {@const storageSourceIsSourceDefault = isStorageSourceDefault(
            storageSource.name,
            storageSource.type,
            [
              $gDriveStorageSource$,
              $oneDriveStorageSource$,
              $fsStorageSource$,
              $webDavStorageSource$
            ]
          )}
          <div class="settings-source-card">
            <svg
              class="h-5 w-5 flex-none opacity-80"
              xmlns="http://www.w3.org/2000/svg"
              viewBox={icon.viewBox}
            >
              <path class="fill-current" d={icon.d} />
            </svg>
            <div class="min-w-0 flex-1 truncate text-sm font-medium" title={storageSource.name}>
              {storageSource.name}
            </div>
            <div class="flex flex-none gap-1.5">
              <div
                tabindex="0"
                role="button"
                title="Edit source"
                class="settings-icon-action"
                class:hidden={isDefault}
                on:click={() => modifyStorageSource(storageSource)}
                on:keyup={dummyFn}
              >
                <Fa icon={faPenToSquare} />
              </div>
              <div
                tabindex="0"
                role="button"
                title="Toggle source as sync target"
                class="settings-icon-action"
                class:settings-icon-action--on={storageSourceIsSyncTarget}
                on:click={() =>
                  syncTarget$.next($syncTarget$ === storageSource.name ? '' : storageSource.name)}
                on:keyup={dummyFn}
              >
                <Fa icon={faCloudArrowUp} />
              </div>
              <div
                tabindex="0"
                role="button"
                title="Toggle source as data source for this type"
                class="settings-icon-action"
                class:settings-icon-action--on={storageSourceIsSourceDefault}
                on:click={() =>
                  setStorageSourceDefault(
                    storageSourceIsSourceDefault ? '' : storageSource.name,
                    storageSource.type
                  )}
                on:keyup={dummyFn}
              >
                <Fa icon={faTableList} />
              </div>
              <div
                tabindex="0"
                role="button"
                title="Delete source"
                class="settings-icon-action settings-icon-action--danger-hover"
                class:hidden={isDefault}
                on:click={() =>
                  deleteStorageSource(
                    storageSource,
                    storageSourceIsSyncTarget,
                    storageSourceIsSourceDefault
                  )}
                on:keyup={dummyFn}
              >
                <Fa icon={faTrash} />
              </div>
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <div class="text-xl">
        <Fa icon={faSpinner} spin />
      </div>
    {/if}
  </div>
  <div />
</div>
