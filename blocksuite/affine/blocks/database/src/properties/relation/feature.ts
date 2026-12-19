import { FeatureFlagService } from '@blocksuite/affine-shared/services';
import type { Store } from '@blocksuite/store';

/** The experimental flag that gates relations, rollups and row icons. */
export const RELATION_FEATURE_FLAG = 'enable_database_relation';

/**
 * Property types offered in the "add property" menu only while the flag is
 * on. Values of existing properties keep resolving either way, so turning the
 * flag off never hides data that is already there.
 */
const FLAGGED_TYPES = new Set([
  'relation',
  'rollup',
  'relation-filter',
  'icon',
]);

/**
 * A reverse relation only exists as the other half of a relation, which
 * creates it; adding one by hand would leave it without a source.
 */
const NEVER_OFFERED = new Set(['relation-reverse']);

export const isRelationFeatureEnabled = (store: Store): boolean =>
  store.getOptional(FeatureFlagService)?.getFlag(RELATION_FEATURE_FLAG) ??
  false;

export const isPropertyTypeOffered = (store: Store, type: string): boolean => {
  if (NEVER_OFFERED.has(type)) return false;
  if (FLAGGED_TYPES.has(type)) return isRelationFeatureEnabled(store);
  return true;
};
