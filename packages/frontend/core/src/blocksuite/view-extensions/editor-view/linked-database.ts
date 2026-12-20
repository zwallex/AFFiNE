import { DocsService } from '@affine/core/modules/doc';
import { DocsSearchService } from '@affine/core/modules/docs-search';
import { GuardService } from '@affine/core/modules/permissions';
import { WorkspaceService } from '@affine/core/modules/workspace';
import { DebugLogger } from '@affine/debug';
import {
  LinkedDatabaseExtension,
  type LinkedDatabaseService,
} from '@blocksuite/affine/shared/services';
import type { ReadonlySignal } from '@preact/signals-core';
import type { FrameworkProvider } from '@toeverything/infra';

import {
  type IndexedDocInfo,
  searchLinkedDatabases,
} from './linked-database-search';

const logger = new DebugLogger('affine:linked-database');

/** One signal per doc, created on first use and kept with the service. */
const perDoc = <T>(create: (docId: string) => ReadonlySignal<T>) => {
  const signals = new Map<string, ReadonlySignal<T>>();
  return (docId: string) => {
    let value = signals.get(docId);
    if (!value) {
      value = create(docId);
      signals.set(docId, value);
    }
    return value;
  };
};

const services = new WeakMap<object, LinkedDatabaseService>();

/**
 * The linked database service of the workspace `framework` belongs to. All
 * editors of a workspace share it, so docs it retains for one editor are
 * kept until the last editor is gone.
 */
export function createLinkedDatabaseService(
  framework: FrameworkProvider
): LinkedDatabaseService {
  const workspace = framework.get(WorkspaceService).workspace;
  const existing = services.get(workspace);
  if (existing) return existing;

  const docsService = framework.get(DocsService);
  const docsSearch = framework.get(DocsSearchService);
  const guard = framework.get(GuardService);
  const docInfo = (docId: string): IndexedDocInfo | undefined => {
    const record = docsService.list.doc$(docId).value;
    return (
      record && {
        title: record.title$.value,
        trash: record.trash$.value,
        updatedDate: record.updatedAt$.value,
      }
    );
  };

  const service: LinkedDatabaseService = {
    searchDatabases: (query, signal) =>
      searchLinkedDatabases(docsSearch.indexer, docInfo, query, signal),
    retainDoc: (docId, onReady) => {
      let docRef: ReturnType<DocsService['open']>;
      try {
        docRef = docsService.open(docId);
      } catch (error) {
        // No such doc: report it ready, so it reads as missing.
        logger.warn('Linked doc cannot be opened', { docId, error });
        onReady();
        return () => {};
      }
      let released = false;
      let disposePriority: (() => void) | undefined =
        docRef.doc.addPriorityLoad(10);
      const endPriority = () => {
        disposePriority?.();
        disposePriority = undefined;
      };
      docRef.doc
        .waitForSyncReady()
        .then(() => {
          if (!released) onReady();
        })
        .catch(error => logger.error('Linked doc failed to sync', error))
        .finally(endPriority);
      return () => {
        if (released) return;
        released = true;
        endPriority();
        docRef.release();
      };
    },
    canEdit$: perDoc(docId => {
      guard.revalidateCan('Doc_Update', docId);
      return guard.can$('Doc_Update', docId).map(can => !!can).signal;
    }),
    isTrashed$: perDoc(
      docId =>
        docsService.list
          .doc$(docId)
          .map(record => record?.trash$ ?? false)
          .flat().signal
    ),
    indexing$: docsSearch.indexerState$.map(state => state.indexing > 0).signal,
  };
  services.set(workspace, service);
  return service;
}

/** Gives the editor access to databases in other docs of the workspace. */
export function patchLinkedDatabase(framework: FrameworkProvider) {
  return LinkedDatabaseExtension(createLinkedDatabaseService(framework));
}
