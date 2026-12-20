import { LinkedDatabaseProvider } from '@blocksuite/affine-shared/services';
import { LifeCycleWatcher } from '@blocksuite/std';

import { registerLinkedDatabaseService } from './database-ref.js';
import { isRelationFeatureEnabled } from './feature.js';

/**
 * Lets relations reach other docs through the app's linked database service
 * while this editor is mounted and relations are enabled. Otherwise they
 * use the BlockSuite fallback.
 */
export class LinkedDatabaseWatcher extends LifeCycleWatcher {
  static override readonly key = 'affine-linked-database-watcher';

  private _unregister?: () => void;

  override mounted() {
    super.mounted();
    const service = this.std.getOptional(LinkedDatabaseProvider);
    if (!service || !isRelationFeatureEnabled(this.std.store)) return;
    this._unregister = registerLinkedDatabaseService(
      this.std.workspace,
      service
    );
  }

  override unmounted() {
    super.unmounted();
    this._unregister?.();
    this._unregister = undefined;
  }
}
