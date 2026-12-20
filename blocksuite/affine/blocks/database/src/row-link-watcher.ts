import { HighlightSelection } from '@blocksuite/affine-shared/selection';
import type { Container } from '@blocksuite/global/di';
import { DisposableGroup } from '@blocksuite/global/disposable';
import { LifeCycleWatcher } from '@blocksuite/std';

import { DatabaseBlockComponent } from './database-block.js';
import { isRelationFeatureEnabled } from './properties/relation/feature.js';
import {
  type RowOpener,
  RowOpenerIdentifier,
} from './properties/relation/row-opener.js';

/**
 * Opens database rows in their detail panel: on request, and, while
 * relations are enabled, when the editor is asked to highlight a row, so a
 * block link to a row (as relation chips to other docs emit) lands on that
 * row. Rows are drawn by the data view, not as block views, so the
 * scroll-anchoring widget alone cannot reach them.
 */
export class RowLinkWatcher extends LifeCycleWatcher implements RowOpener {
  static override readonly key = 'affine-database-row-link-watcher';

  static override setup(di: Container) {
    super.setup(di);
    di.addImpl(RowOpenerIdentifier, provider => provider.get(this));
  }

  private readonly _disposables = new DisposableGroup();

  /** The wait for a row that is not there yet; a newer request ends it. */
  private _pending?: DisposableGroup;

  override mounted() {
    super.mounted();
    if (!isRelationFeatureEnabled(this.std.store)) return;
    // The scroll-anchoring widget clears the highlight as soon as it is set,
    // so read it from the change event rather than from the selection.
    this._disposables.add(
      this.std.selection.slots.changed.subscribe(selections => {
        const highlight = selections.find(s => s.is(HighlightSelection));
        const blockId = highlight?.blockIds[0];
        // `highlight: false` marks a jump to a comment, not to the block.
        if (highlight?.mode !== 'page' || !highlight.highlight || !blockId) {
          return;
        }
        // The app sets the highlight while it handles the link and moves
        // focus right after, which would close a panel opened now.
        this.openRow(blockId, { nextFrame: true });
      })
    );
  }

  override unmounted() {
    super.unmounted();
    this._disposables.dispose();
    this._cancelPending();
  }

  /**
   * Scrolls the database of `rowId` into view and opens the row's detail
   * panel in the database's current view. Does nothing for a block that is
   * not a row. If the row or its database view is not there yet, as right
   * after opening a doc, waits for them until the user interacts.
   */
  openRow(rowId: string, { nextFrame = false } = {}) {
    this._cancelPending();
    const pending = new DisposableGroup();
    this._pending = pending;
    const open = (view: DatabaseBlockComponent) => {
      view.scrollIntoView({ behavior: 'instant', block: 'center' });
      view.openRowDetail(rowId);
    };
    const tryOpen = (): boolean => {
      const row = this.std.store.getModelById(rowId);
      if (!row) return false;
      const database = row.parent;
      if (database?.flavour !== 'affine:database') return true;
      const view = this.std.view.getBlock(database.id);
      if (!(view instanceof DatabaseBlockComponent)) return false;
      if (nextFrame) {
        const frame = requestAnimationFrame(() => open(view));
        pending.add(() => cancelAnimationFrame(frame));
      } else {
        open(view);
      }
      return true;
    };
    if (tryOpen()) return;

    const retry = () => {
      if (!tryOpen()) return;
      // Keep the frame callback cancellable, drop only the listeners.
      waiting.dispose();
    };
    const waiting = new DisposableGroup();
    pending.add(() => waiting.dispose());
    waiting.add(
      this.std.store.slots.blockUpdated.subscribe(({ type, id }) => {
        if (type === 'add' && id === rowId) retry();
      })
    );
    waiting.add(
      this.std.view.viewUpdated.subscribe(({ type, method, id }) => {
        const databaseId = this.std.store.getModelById(rowId)?.parent?.id;
        if (type === 'block' && method === 'add' && id === databaseId) {
          retry();
        }
      })
    );
    // A row that never arrives (a stale link) must not pop up later on.
    waiting.addFromEvent(this.std.host, 'pointerdown', () => waiting.dispose());
    waiting.addFromEvent(this.std.host, 'keydown', () => waiting.dispose());
  }

  private _cancelPending() {
    this._pending?.dispose();
    this._pending = undefined;
  }
}
