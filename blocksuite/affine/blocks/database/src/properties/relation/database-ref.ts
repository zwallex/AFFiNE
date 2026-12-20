import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type {
  LinkedDatabaseCandidate,
  LinkedDatabaseService,
} from '@blocksuite/affine-shared/services';
import type { Store, Workspace } from '@blocksuite/store';
import {
  batch,
  computed,
  effect,
  type ReadonlySignal,
  type Signal,
  signal,
  untracked,
} from '@preact/signals-core';

import { getDatabase, getDatabases } from '../../utils/database-lookup.js';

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

/** Most results of a fallback search, as in the app. */
const RESULT_LIMIT = 20;

const workspaceChanges = new WeakMap<Workspace, ReadonlySignal<number>>();

/**
 * Makes the running computed re-run whenever docs are added to or removed
 * from `workspace` or their meta (title, trash, update time) changes.
 */
const trackWorkspaceChanges = (workspace: Workspace): number => {
  let changes = workspaceChanges.get(workspace);
  if (!changes) {
    const version = signal(0);
    workspace.slots.docListUpdated.subscribe(() => version.value++);
    workspaceChanges.set(workspace, version);
    changes = version;
  }
  return changes.value;
};

const docPresence = new WeakMap<
  Workspace,
  Map<string, ReadonlySignal<boolean>>
>();

/**
 * Whether `workspace` has the doc `docId`. Changes only when the doc is added
 * or removed, e.g. when sync delivers it, not on every meta change.
 */
const docExists$ = (
  workspace: Workspace,
  docId: string
): ReadonlySignal<boolean> => {
  let docs = docPresence.get(workspace);
  if (!docs) {
    docs = new Map();
    docPresence.set(workspace, docs);
  }
  let exists = docs.get(docId);
  if (!exists) {
    exists = computed(() => {
      trackWorkspaceChanges(workspace);
      return !!workspace.getDoc(docId);
    });
    docs.set(docId, exists);
  }
  return exists;
};

const always = computed(() => true);

/**
 * Without the app (unit tests, playground): docs are loaded in place and
 * ready at once, the trash is read from the workspace meta, every doc whose
 * store is not read-only can be changed, and search covers loaded docs only.
 */
const fallbackService = (workspace: Workspace): LinkedDatabaseService => {
  const metaOf = (docId: string) => {
    trackWorkspaceChanges(workspace);
    return workspace.meta.getDocMeta(docId);
  };
  const trashedDocs = new Map<string, ReadonlySignal<boolean>>();
  return {
    searchDatabases: async query => {
      const text = query.trim().toLowerCase();
      const docs = [...workspace.docs.values()]
        .filter(doc => doc.loaded && !metaOf(doc.id)?.trash)
        .sort(
          (a, b) =>
            (metaOf(b.id)?.updatedDate ?? 0) - (metaOf(a.id)?.updatedDate ?? 0)
        );
      const candidates: LinkedDatabaseCandidate[] = docs.flatMap(doc => {
        const docTitle = metaOf(doc.id)?.title ?? '';
        return getDatabases(doc.getStore({ id: doc.id })).map(db => ({
          docId: doc.id,
          databaseId: db.id,
          databaseName: db.props.title.toString(),
          docTitle,
        }));
      });
      return candidates
        .filter(
          ({ databaseName, docTitle }) =>
            !text ||
            databaseName.toLowerCase().includes(text) ||
            docTitle.toLowerCase().includes(text)
        )
        .slice(0, RESULT_LIMIT);
    },
    retainDoc: (docId, onReady) => {
      workspace.getDoc(docId)?.load();
      onReady();
      return () => {};
    },
    canEdit$: () => always,
    isTrashed$: docId => {
      let trashed = trashedDocs.get(docId);
      if (!trashed) {
        trashed = computed(() => !!metaOf(docId)?.trash);
        trashedDocs.set(docId, trashed);
      }
      return trashed;
    },
    indexing$: signal(false),
  };
};

type Registration = {
  service: LinkedDatabaseService;
  /** Editors that registered `service`; it is released with the last. */
  users: number;
  ready: Map<string, Signal<boolean>>;
  releases: (() => void)[];
};

const registrations = new WeakMap<Workspace, Registration>();

/**
 * Releases the docs `registration` retained. Their ready signals turn false,
 * so computeds that read them re-run and retain the docs again through the
 * service registered then.
 */
const releaseDocs = (registration: Registration) => {
  registration.releases.forEach(release => release());
  registration.releases = [];
  batch(() => {
    registration.ready.forEach(ready => {
      ready.value = false;
    });
  });
};

const registrationOf = (workspace: Workspace): Registration => {
  let registration = registrations.get(workspace);
  if (!registration) {
    registration = {
      service: fallbackService(workspace),
      users: 0,
      ready: new Map(),
      releases: [],
    };
    registrations.set(workspace, registration);
  }
  return registration;
};

/**
 * The service relations of `workspace` use to reach other docs: the one the
 * app registered, or a BlockSuite-only fallback.
 */
export const linkedDatabaseService = (
  workspace: Workspace
): LinkedDatabaseService => registrationOf(workspace).service;

/**
 * Lets relations of `workspace` reach other docs through the app's
 * `service`, e.g. to keep them synced. Each editor registers when it mounts
 * and disposes when it unmounts; editors of one app share one service, and
 * the docs it retained are released with the last of them. Registering a
 * different service replaces the current one and releases its docs.
 */
export const registerLinkedDatabaseService = (
  workspace: Workspace,
  service: LinkedDatabaseService
): (() => void) => {
  let registration = registrations.get(workspace);
  if (registration?.service !== service) {
    const replaced = registration;
    registration = { service, users: 0, ready: new Map(), releases: [] };
    registrations.set(workspace, registration);
    if (replaced) releaseDocs(replaced);
  }
  const current = registration;
  current.users++;
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    current.users--;
    if (current.users > 0 || registrations.get(workspace) !== current) return;
    registrations.delete(workspace);
    releaseDocs(current);
  };
};

/**
 * Whether this client may change the doc `db` lives in: its store is not
 * read-only, the user has edit permission and the doc is not in the trash.
 */
export const canWriteDatabase = (db: DatabaseBlockModel): boolean => {
  if (db.store.readonly) return false;
  const service = linkedDatabaseService(db.store.workspace);
  const docId = db.store.id;
  return service.canEdit$(docId).value && !service.isTrashed$(docId).value;
};

/**
 * Runs `write`, which changes only `partner`, as part of an edit made in doc
 * `fromDocId`. In that same doc it joins the caller's transaction and undo
 * step. Each doc has its own history, so in another doc it is a transaction
 * and undo step of that doc. Writes nothing and returns false when the
 * partner's doc is read-only.
 */
export const writePartner = (
  fromDocId: string,
  partner: DatabaseBlockModel,
  write: () => void
): boolean => {
  if (!canWriteDatabase(partner)) return false;
  const store = partner.store;
  if (store.id === fromDocId) {
    write();
    return true;
  }
  store.captureSync();
  store.transact(write);
  store.captureSync();
  return true;
};

/**
 * Whether the blocks of `docId` can be read. The first call per doc starts
 * loading it; the doc then stays loaded as long as its service is registered.
 */
const docReady$ = (
  workspace: Workspace,
  docId: string
): ReadonlySignal<boolean> => {
  const registration = registrationOf(workspace);
  const ready = registration.ready.get(docId);
  if (ready) return ready;
  const state = signal(false);
  registration.ready.set(docId, state);
  const release = untracked(() =>
    registration.service.retainDoc(docId, () => {
      state.value = true;
    })
  );
  registration.releases.push(release);
  return state;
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
  const workspace = from.workspace;
  const doc = docExists$(workspace, ref.docId).value
    ? workspace.getDoc(ref.docId)
    : null;
  if (!doc || linkedDatabaseService(workspace).isTrashed$(ref.docId).value) {
    return { status: 'missing' };
  }
  const ready = docReady$(workspace, ref.docId).value;
  const store = untracked(() => doc.getStore({ id: ref.docId }));
  const db = getDatabase(store, ref.databaseId);
  if (db) return { status: 'ready', db };
  return ready ? { status: 'missing' } : { status: 'loading' };
};

/**
 * The database `ref` names, if it can be read now. For reads that have
 * nothing to show until then: a database still loading reads as absent, like
 * a missing one. Use `resolveDatabase` where the two must be told apart.
 */
export const findDatabase = (
  from: Store,
  ref: DatabaseRef | undefined
): DatabaseBlockModel | undefined => {
  if (!ref) return undefined;
  const resolved = resolveDatabase(from, ref);
  return resolved.status === 'ready' ? resolved.db : undefined;
};

/**
 * Waits until none of `refs` resolves as `loading` from `from`, which starts
 * loading their docs. Resolves true once they are loaded (or turned out
 * missing), false if that takes longer than `timeoutMs`.
 */
export const whenLoaded = (
  from: Store,
  refs: (DatabaseRef | undefined)[],
  timeoutMs: number
): Promise<boolean> =>
  new Promise(resolve => {
    let settled = false;
    let stop: (() => void) | undefined;
    const settle = (loaded: boolean) => {
      settled = true;
      clearTimeout(timer);
      stop?.();
      resolve(loaded);
    };
    const timer = setTimeout(() => settle(false), timeoutMs);
    stop = effect(() => {
      const loaded = refs.every(
        ref => !ref || resolveDatabase(from, ref).status !== 'loading'
      );
      if (loaded && !settled) settle(true);
    });
    // The first run may have settled before `stop` was assigned.
    if (settled) stop();
  });
