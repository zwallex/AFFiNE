import { DatabaseRelationI18nProvider } from '@blocksuite/affine-shared/services';
import type { BlockStdScope } from '@blocksuite/std';

/**
 * Built-in English texts of the relation feature, keyed like the app's
 * translations (`packages/frontend/i18n/src/resources/en.json`). They are
 * used whenever the app provides no translation, e.g. in tests and the
 * playground, so a missing German key falls back to English.
 */
export const RELATION_I18N_EN = {
  'com.affine.database.relation.linked-database': 'Linked database',
  'com.affine.database.relation.linked-database.not-set': 'Not set',
  'com.affine.database.relation.linked-database.none':
    'No other database on this page',
  'com.affine.database.relation.show-on': 'Show on {{database}}',
  'com.affine.database.relation.untitled': 'Untitled',
  'com.affine.database.relation.picker.no-target':
    'Set the linked database in the property menu',
  'com.affine.database.relation.picker.no-rows':
    'That database has no rows yet',
  'com.affine.database.relation.retarget.title': 'Change linked database?',
  'com.affine.database.relation.retarget.message-one':
    '1 link will be removed.',
  'com.affine.database.relation.retarget.message-many':
    '{{count}} links will be removed.',
  'com.affine.database.relation.retarget.confirm': 'Change',
  'com.affine.database.relation.cancel': 'Cancel',
  'com.affine.database.relation.two-way-off.title': 'Hide on {{database}}?',
  'com.affine.database.relation.two-way-off.confirm': 'Hide',
  'com.affine.database.relation.dependants':
    'These use the column on {{database}} and will stop working:',
  'com.affine.database.relation.dependant.property': '{{name}} in {{database}}',
  'com.affine.database.relation.dependant.filter': 'Filter of view {{view}}',
  'com.affine.database.relation.dependant.sort': 'Sort of view {{view}}',
  'com.affine.database.relation.dependant.group': 'Grouping of view {{view}}',
  'com.affine.database.relation.through-relation': 'Through relation',
  'com.affine.database.relation.add-relation-first':
    'Add a relation property first',
  'com.affine.database.relation.rollup.property': 'Roll up property',
  'com.affine.database.relation.rollup.calculate': 'Calculate',
  'com.affine.database.relation.rollup.show-as': 'Show as',
  'com.affine.database.relation.rollup.show-as.number': 'Number',
  'com.affine.database.relation.rollup.show-as.bar': 'Bar',
  'com.affine.database.relation.rollup.calc.count': 'Count',
  'com.affine.database.relation.rollup.calc.countChecked': 'Count checked',
  'com.affine.database.relation.rollup.calc.percentChecked': 'Percent checked',
  'com.affine.database.relation.rollup.calc.sum': 'Sum',
  'com.affine.database.relation.rollup.calc.avg': 'Average',
  'com.affine.database.relation.rollup.calc.min': 'Min',
  'com.affine.database.relation.rollup.calc.max': 'Max',
  'com.affine.database.relation.filter.property': 'Where property',
  'com.affine.database.relation.filter.condition': 'Condition',
  'com.affine.database.relation.filter.value': 'Value',
  'com.affine.database.relation.filter.condition.checked': 'is checked',
  'com.affine.database.relation.filter.condition.unchecked': 'is not checked',
  'com.affine.database.relation.filter.condition.notEmpty': 'is not empty',
  'com.affine.database.relation.filter.condition.empty': 'is empty',
  'com.affine.database.relation.filter.condition.gte': 'is at least',
  'com.affine.database.relation.filter.condition.lt': 'is below',
  'com.affine.database.relation.icon.add': 'Add icon',
  'com.affine.database.relation.icon.change': 'Change icon',
} as const;

export type RelationI18nKey = keyof typeof RELATION_I18N_EN;
export type RelationI18nParams = Record<string, string | number>;
export type RelationT = (
  key: RelationI18nKey,
  params?: RelationI18nParams
) => string;

const interpolate = (text: string, params?: RelationI18nParams) =>
  params
    ? text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) =>
        name in params ? String(params[name]) : match
      )
    : text;

/**
 * The translator for one editor: the app's translation where it has one,
 * the built-in English text otherwise.
 */
export const relationT =
  (std: BlockStdScope | undefined): RelationT =>
  (key, params) =>
    std?.getOptional(DatabaseRelationI18nProvider)?.t(key, params) ??
    interpolate(RELATION_I18N_EN[key], params);
