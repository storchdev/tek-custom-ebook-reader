/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import { getWebDavCredentials } from '$lib/data/storage/handler/webdav-handler';
import { webDavStorageSource$ } from '$lib/data/store';
import type { DictionaryEntry } from '$lib/functions/dictionary/lookup';

/**
 * Client for the extra API of the self-hosted ttu-sync server (apps/sync-server),
 * reached through the default WebDAV storage source: dictionary lookups and the
 * server's book library.
 */

export interface SyncServerInfo {
  library: boolean;
  dictionary: { ready: boolean; loading: boolean; titles?: string[]; error?: string };
}

export interface LibraryFile {
  path: string;
  size: number;
  modified: number;
}

export class SyncServerError extends Error {
  constructor(
    message: string,
    readonly status = 0
  ) {
    super(message);
  }
}

export function hasSyncServer() {
  return !!webDavStorageSource$.getValue();
}

async function apiFetch(path: string, init: RequestInit = {}) {
  const storageSourceName = webDavStorageSource$.getValue();

  if (!storageSourceName) {
    throw new SyncServerError('No WebDAV storage source set up (Settings → Storage Sources)');
  }

  const { baseUrl, authorization } = await getWebDavCredentials(storageSourceName);
  let response: Response;

  try {
    response = await fetch(new URL(`.ttu-api/${path}`, baseUrl), {
      ...init,
      headers: { ...init.headers, Authorization: authorization }
    });
  } catch (error: any) {
    throw new SyncServerError(`Could not reach the sync server: ${error?.message || error}`);
  }

  if (!response.ok) {
    let message = '';

    try {
      message = (await response.json()).error || '';
    } catch {
      // not our JSON: an older ttu-sync, or a plain WebDAV server
    }

    if (!message || message === 'not found') {
      message =
        response.status === 404 || response.status === 405
          ? 'This server has no reader API (needs a recent ttu-sync)'
          : `${response.status} ${response.statusText}`;
    }

    throw new SyncServerError(message, response.status);
  }

  return response;
}

let infoPromise: Promise<SyncServerInfo> | undefined;
let infoSource = '';

/** What the server offers; cached per storage source until a lookup fails. */
export function getSyncServerInfo(refresh = false) {
  const storageSourceName = webDavStorageSource$.getValue();

  if (!infoPromise || refresh || infoSource !== storageSourceName) {
    infoSource = storageSourceName;
    infoPromise = apiFetch('info').then((response) => response.json());
    infoPromise.catch(() => {
      infoPromise = undefined;
    });
  }

  return infoPromise;
}

export async function lookupTerms(terms: string[], signal?: AbortSignal) {
  const response = await apiFetch('dict/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ terms }),
    signal
  });
  const { entries } = await response.json();

  return (entries || {}) as Record<string, DictionaryEntry[]>;
}

export async function listLibrary(): Promise<LibraryFile[]> {
  const response = await apiFetch('library');

  return (await response.json()).files || [];
}

export async function downloadLibraryFile(file: LibraryFile) {
  const response = await apiFetch(
    `library/${file.path.split('/').map(encodeURIComponent).join('/')}`
  );
  const blob = await response.blob();
  const name = file.path.split('/').pop() || file.path;

  return new File([blob], name, { lastModified: file.modified, type: blob.type });
}
