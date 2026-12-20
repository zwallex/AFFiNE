import {
  type TranslationParams,
  TranslationProvider,
} from '@blocksuite/affine-shared/services';
import type { BlockStdScope } from '@blocksuite/std';

/**
 * Keys of the database block texts that the app translates. The texts
 * themselves, English included, live in the app's translation files.
 */
export const DATABASE_I18N_KEYS = [
  'com.affine.database.relation.linked-database',
  'com.affine.database.relation.linked-database.not-set',
  'com.affine.database.relation.linked-database.none',
  'com.affine.database.relation.linked-database.search',
  'com.affine.database.relation.linked-database.indexing',
  'com.affine.database.relation.linked-database.in-doc',
  'com.affine.database.relation.loading',
  'com.affine.database.relation.not-available',
  'com.affine.database.relation.show-on',
  'com.affine.database.relation.read-only',
  'com.affine.database.relation.untitled',
  'com.affine.database.relation.picker.no-target',
  'com.affine.database.relation.picker.no-rows',
  'com.affine.database.relation.retarget.title',
  'com.affine.database.relation.retarget.message-one',
  'com.affine.database.relation.retarget.message-many',
  'com.affine.database.relation.retarget.confirm',
  'com.affine.database.relation.cancel',
  'com.affine.database.relation.two-way-off.title',
  'com.affine.database.relation.two-way-off.confirm',
  'com.affine.database.relation.dependants',
  'com.affine.database.relation.dependant.property',
  'com.affine.database.relation.dependant.filter',
  'com.affine.database.relation.dependant.sort',
  'com.affine.database.relation.dependant.group',
  'com.affine.database.relation.through-relation',
  'com.affine.database.relation.add-relation-first',
  'com.affine.database.relation.rollup.property',
  'com.affine.database.relation.rollup.calculate',
  'com.affine.database.relation.rollup.show-as',
  'com.affine.database.relation.rollup.show-as.number',
  'com.affine.database.relation.rollup.show-as.bar',
  'com.affine.database.relation.filter.property',
  'com.affine.database.relation.filter.condition',
  'com.affine.database.relation.filter.condition.isChecked',
  'com.affine.database.relation.filter.condition.isUnchecked',
  'com.affine.database.relation.filter.condition.isEmpty',
  'com.affine.database.relation.filter.condition.isNotEmpty',
  'com.affine.database.relation.filter.value',
  'com.affine.database.row-icon.add',
  'com.affine.database.row-icon.change',
] as const;

/** A key of {@link DATABASE_I18N_KEYS}. */
export type DatabaseI18nKey = (typeof DATABASE_I18N_KEYS)[number];

/** Translates a database block text, filling in its `{{name}}` params. */
export type DatabaseT = (
  key: DatabaseI18nKey,
  params?: TranslationParams
) => string;

/**
 * The translator for one editor, read from its `std` or any other scope that
 * provides the app's {@link TranslationProvider}. Where the app has no text
 * for a key, as in tests or a host without translations, it returns the key
 * itself, as the app's own translator does for unknown keys.
 */
export const databaseT =
  (std: Pick<BlockStdScope, 'getOptional'> | undefined): DatabaseT =>
  (key, params) =>
    std?.getOptional(TranslationProvider)?.translate(key, params) ?? key;
