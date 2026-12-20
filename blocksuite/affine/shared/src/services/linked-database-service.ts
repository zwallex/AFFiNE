import { createIdentifier } from '@blocksuite/global/di';
import type { ExtensionType } from '@blocksuite/store';
import type { ReadonlySignal } from '@preact/signals-core';

/** A database block in a doc of the workspace, as found by a search. */
export type LinkedDatabaseCandidate = {
  docId: string;
  databaseId: string;
  databaseName: string;
  docTitle: string;
};

/**
 * Gives the editor access to databases in other docs of the workspace. Only
 * the app that hosts the editor can search its index, keep a doc synced and
 * knows about permissions and the trash, so it provides this service.
 */
export interface LinkedDatabaseService {
  /**
   * Databases matching `query` by database name or doc title, from docs that
   * are not in the trash. An empty query lists databases of the most
   * recently updated docs.
   */
  searchDatabases(
    query: string,
    signal: AbortSignal
  ): Promise<LinkedDatabaseCandidate[]>;
  /**
   * Starts loading `docId` and keeps it loaded and synced until the returned
   * function is called. `onReady` runs once the doc's blocks can be read,
   * possibly before this returns.
   */
  retainDoc(docId: string, onReady: () => void): () => void;
  /** Whether this user may change the doc. False while that is not known. */
  canEdit$(docId: string): ReadonlySignal<boolean>;
  /** Whether the doc is in the trash. */
  isTrashed$(docId: string): ReadonlySignal<boolean>;
  /** True while the search index has not caught up with the workspace. */
  readonly indexing$: ReadonlySignal<boolean>;
}

/** Looks up the app's `LinkedDatabaseService`, if the app provides one. */
export const LinkedDatabaseProvider = createIdentifier<LinkedDatabaseService>(
  'AffineLinkedDatabaseService'
);

/** Provides the app's access to databases in other docs to the editor. */
export function LinkedDatabaseExtension(
  service: LinkedDatabaseService
): ExtensionType {
  return {
    setup: di => {
      di.override(LinkedDatabaseProvider, () => service);
    },
  };
}
