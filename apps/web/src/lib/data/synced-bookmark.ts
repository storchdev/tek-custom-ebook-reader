/**
 * @license BSD-3-Clause
 * Copyright (c) 2026, ッツ Reader Authors
 * All rights reserved.
 */

import type { BooksDbBookmarkData } from '$lib/data/database/books-db/versions/books-db';

/**
 * Each device keeps its own bookmark in its database. The synced bookmark is the
 * one on the sync target, shared by all devices. Opening a book never overwrites
 * the device bookmark with the synced one; the reader shows both and lets the
 * user pick. A copy of the synced bookmark is kept per book, to show it offline.
 */

/** Which bookmarks a bookmark made on this device moves. */
export enum BookmarkAdvance {
  /** This device and the synced bookmark */
  Both = 'both',
  /** Only this device */
  Device = 'device'
}

/** Accent of the synced bookmark, readable on light and dark themes. */
export const SYNCED_BOOKMARK_COLOR = '#0ea5e9';

const syncedKey = (title: string) => `syncedBookmark:${title}`;
const advanceKey = (title: string) => `bookmarkAdvance:${title}`;

export function getCachedSyncedBookmark(title: string): BooksDbBookmarkData | undefined {
  try {
    const raw = localStorage.getItem(syncedKey(title));

    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

export function setCachedSyncedBookmark(title: string, data: BooksDbBookmarkData | undefined) {
  try {
    if (data) {
      localStorage.setItem(syncedKey(title), JSON.stringify(data));
    } else {
      localStorage.removeItem(syncedKey(title));
    }
  } catch {
    // storage full or blocked: the synced bookmark is fetched again next time
  }
}

export function getBookmarkAdvance(title: string): BookmarkAdvance {
  try {
    return localStorage.getItem(advanceKey(title)) === BookmarkAdvance.Device
      ? BookmarkAdvance.Device
      : BookmarkAdvance.Both;
  } catch {
    return BookmarkAdvance.Both;
  }
}

export function setBookmarkAdvance(title: string, advance: BookmarkAdvance) {
  try {
    localStorage.setItem(advanceKey(title), advance);
  } catch {
    // not remembered across visits
  }
}

export function getBookmarkCharCount(data: BooksDbBookmarkData | undefined) {
  const count = data?.exploredCharCount;

  return typeof count === 'number' && Number.isFinite(count) ? count : undefined;
}

/** Whether two bookmarks point at the same place in the text. */
export function isSameBookmarkPosition(
  a: BooksDbBookmarkData | undefined,
  b: BooksDbBookmarkData | undefined
) {
  const countA = getBookmarkCharCount(a);

  return countA !== undefined && countA === getBookmarkCharCount(b);
}

export function formatBookmarkProgress(data: BooksDbBookmarkData | undefined) {
  const progress = Number(data?.progress);

  return Number.isFinite(progress) ? `${(progress * 100).toFixed(1)}%` : '?';
}

export function formatBookmarkDate(data: BooksDbBookmarkData | undefined) {
  if (!data?.lastBookmarkModified) return '';

  return new Date(data.lastBookmarkModified).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}
