import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type { Store, Workspace } from '@blocksuite/store';
import { type ReadonlySignal, signal, untracked } from '@preact/signals-core';

import { getDatabase } from '../../utils/database-lookup.js';

/**
 * Where a database lives: its doc and its block. A relation can point at a
 * database in another doc, and one doc can be open in several stores, each
 * with its own models, so databases are compared and looked up by this
 * reference rather than by model.
 */
export type DatabaseRef = { docId: string; databaseId: string };

/** A database looked up by reference, or why it cannot be read yet. */
export type ResolvedDatabase =
  | { status: 'ready'; db: DatabaseBlockModel }
  | { status: 'loading' }
  | { status: 'missing' };

/** Where `db` lives. A store's id is the id of its doc. */
export const refOf = (db: DatabaseBlockModel): DatabaseRef => ({
  docId: db.store.id,
  databaseId: db.id,
});

/** Whether two references name the same database; never for a missing one. */
export const isSameDatabase = (
  a: DatabaseRef | undefined,
  b: DatabaseRef | undefined
): boolean =>
  !!a && !!b && a.docId === b.docId && a.databaseId === b.databaseId;

/** Loads the docs that relations point into. */
export interface DocLoader {
  /**
   * Starts loading `docId` and keeps it loaded until the returned function
   * is called. `onReady` runs once the doc's blocks can be read, possibly
   * before this returns.
   */
  retainDoc(docId: string, onReady: () => void): () => void;
}

/** Without an app loader: load the doc in place, it is ready at once. */
const fallbackLoader = (workspace: Workspace): DocLoader => ({
  retainDoc: (docId, onReady) => {
    workspace.getDoc(docId)?.load();
    onReady();
    return () => {};
  },
});

type Registration = {
  loader: DocLoader;
  ready: Map<string, ReadonlySignal<boolean>>;
  releases: (() => void)[];
};

const registrations = new WeakMap<Workspace, Registration>();

const registrationOf = (workspace: Workspace): Registration => {
  let registration = registrations.get(workspace);
  if (!registration) {
    registration = {
      loader: fallbackLoader(workspace),
      ready: new Map(),
      releases: [],
    };
    registrations.set(workspace, registration);
  }
  return registration;
};

/**
 * Lets the app load docs for relations of `workspace`, e.g. to keep them
 * synced. The last registration wins. Disposing it releases every doc it
 * retained; later lookups load through the fallback again.
 */
export const registerDocLoader = (
  workspace: Workspace,
  loader: DocLoader
): (() => void) => {
  registrationOf(workspace).releases.forEach(release => release());
  const registration: Registration = { loader, ready: new Map(), releases: [] };
  registrations.set(workspace, registration);
  return () => {
    if (registrations.get(workspace) !== registration) return;
    registration.releases.forEach(release => release());
    registrations.delete(workspace);
  };
};

/**
 * Whether the blocks of `docId` can be read. The first call per doc starts
 * loading it; the doc then stays loaded as long as its loader is registered.
 */
const docReady$ = (
  workspace: Workspace,
  docId: string
): ReadonlySignal<boolean> => {
  const registration = registrationOf(workspace);
  let ready = registration.ready.get(docId);
  if (ready) return ready;
  // `onReady` may run before `retainDoc` returns, inside a computed that
  // is resolving a database; only a later call has to notify.
  let readyNow = false;
  let state: ReturnType<typeof signal<boolean>> | undefined;
  const release = untracked(() =>
    registration.loader.retainDoc(docId, () => {
      if (state) state.value = true;
      else readyNow = true;
    })
  );
  registration.releases.push(release);
  state = signal(readyNow);
  ready = state;
  registration.ready.set(docId, ready);
  return ready;
};

/**
 * Looks up a database by reference from a store. A database of `from`'s own
 * doc is read from `from`, synchronously, without loading anything. A
 * database of another doc is read from the store the editor uses for that
 * doc, which is loaded on first use: until then it is `loading`. Reads go
 * through signals, so a computed that resolves a database re-runs when its
 * doc arrives or the database is added or removed.
 */
export const resolveDatabase = (
  from: Store,
  ref: DatabaseRef
): ResolvedDatabase => {
  if (ref.docId === from.id) {
    const db = getDatabase(from, ref.databaseId);
    return db ? { status: 'ready', db } : { status: 'missing' };
  }
  const doc = from.workspace.getDoc(ref.docId);
  if (!doc) return { status: 'missing' };
  const ready = docReady$(from.workspace, ref.docId).value;
  const store = untracked(() => doc.getStore({ id: ref.docId }));
  const db = getDatabase(store, ref.databaseId);
  if (db) return { status: 'ready', db };
  return ready ? { status: 'missing' } : { status: 'loading' };
};

/** The database `ref` names, if it can be read now. */
export const findDatabase = (
  from: Store,
  ref: DatabaseRef | undefined
): DatabaseBlockModel | undefined => {
  if (!ref) return undefined;
  const resolved = resolveDatabase(from, ref);
  return resolved.status === 'ready' ? resolved.db : undefined;
};
