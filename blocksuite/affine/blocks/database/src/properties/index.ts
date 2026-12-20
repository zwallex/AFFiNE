import { propertyPresets } from '@blocksuite/data-view/property-presets';

import { createdTimeColumnConfig } from './created-time/cell-renderer.js';
import { iconColumnConfig } from './icon/cell-renderer.js';
import { linkColumnConfig } from './link/cell-renderer.js';
import {
  relationColumnConfig,
  reverseRelationColumnConfig,
} from './relation/cell-renderer.js';
import { relationFilterColumnConfig } from './relation-filter/cell-renderer.js';
import { richTextColumnConfig } from './rich-text/cell-renderer.js';
import { rollupColumnConfig } from './rollup/cell-renderer.js';
import { titleColumnConfig } from './title/cell-renderer.js';

export * from './converts.js';
export { setRowIcon } from './icon/row-icon.js';
export type {
  RelationPropertyData,
  ReverseRelationPropertyData,
} from './relation/data.js';
export {
  type DatabaseRef,
  isSameDatabase,
  linkedDatabaseService,
  refOf,
  registerLinkedDatabaseService,
  resolveDatabase,
  type ResolvedDatabase,
  whenLoaded,
} from './relation/database-ref.js';
export {
  countRelationLinks,
  type RelationCandidate,
  relationCandidates,
  retargetRelation,
  setRelationTwoWay,
  setReverseLinks,
  toggleReverseLink,
} from './relation/edit.js';
export {
  type PropertyDependant,
  propertyDependants,
  reverseDependants,
} from './relation/lifecycle.js';
export { LinkedDatabaseWatcher } from './relation/linked-database-watcher.js';
export { openLinkedRow } from './relation/open-row.js';
export {
  ensureReverseProperty,
  findReverseProperty,
  linkedDatabaseStatus,
  resolveLinkedRows,
} from './relation/resolve.js';
export { type RowOpener, RowOpenerIdentifier } from './relation/row-opener.js';
export {
  computeRelationFilter,
  relationFilterFunctions,
} from './relation-filter/compute.js';
export {
  computeRollup,
  createRollupWalk,
  type RollupPropertyData,
  rollupStatistics,
  type RollupWalk,
} from './rollup/compute.js';
const {
  checkboxPropertyConfig,
  datePropertyConfig,
  multiSelectPropertyConfig,
  numberPropertyConfig,
  progressPropertyConfig,
  selectPropertyConfig,
} = propertyPresets;
export const databaseBlockProperties = {
  checkboxColumnConfig: checkboxPropertyConfig,
  dateColumnConfig: datePropertyConfig,
  multiSelectColumnConfig: multiSelectPropertyConfig,
  numberColumnConfig: numberPropertyConfig,
  progressColumnConfig: progressPropertyConfig,
  selectColumnConfig: selectPropertyConfig,
  imageColumnConfig: propertyPresets.imagePropertyConfig,
  linkColumnConfig,
  richTextColumnConfig,
  titleColumnConfig,
  createdTimeColumnConfig,
  iconColumnConfig,
  relationColumnConfig,
  reverseRelationColumnConfig,
  relationFilterColumnConfig,
  rollupColumnConfig,
};
