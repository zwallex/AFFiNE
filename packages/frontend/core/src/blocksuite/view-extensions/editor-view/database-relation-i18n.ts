import { I18n } from '@affine/i18n';
import { DatabaseRelationI18nExtension } from '@blocksuite/affine/shared/services';

/**
 * Gives the database relation feature the app's translations. Keys the app
 * does not know return `undefined`, so BlockSuite falls back to English.
 */
export function patchDatabaseRelationI18n() {
  return DatabaseRelationI18nExtension({
    t: (key, params) => {
      const text = I18n.t(key, params);
      return text === key ? undefined : text;
    },
  });
}
