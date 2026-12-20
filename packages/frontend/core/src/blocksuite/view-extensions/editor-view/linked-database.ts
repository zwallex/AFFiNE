import { DocsService } from '@affine/core/modules/doc';
import { DocsSearchService } from '@affine/core/modules/docs-search';
import { GuardService } from '@affine/core/modules/permissions';
import {
  type Workspace,
  WorkspaceService,
} from '@affine/core/modules/workspace';
import {
  LinkedDatabaseExtension,
  type LinkedDatabaseService,
} from '@blocksuite/affine/shared/services';
import type { FrameworkProvider } from '@toeverything/infra';

import { createLinkedDatabaseService } from './linked-database-service';

const services = new WeakMap<Workspace, LinkedDatabaseService>();

/**
 * Gives the editor access to databases in other docs of the workspace. All
 * editors of a workspace share one service, so the docs it keeps loaded for
 * one editor stay loaded until the last editor is gone.
 */
export function patchLinkedDatabase(framework: FrameworkProvider) {
  const workspace = framework.get(WorkspaceService).workspace;
  let service = services.get(workspace);
  if (!service) {
    service = createLinkedDatabaseService({
      docsService: framework.get(DocsService),
      docsSearch: framework.get(DocsSearchService),
      guard: framework.get(GuardService),
    });
    services.set(workspace, service);
  }
  return LinkedDatabaseExtension(service);
}
