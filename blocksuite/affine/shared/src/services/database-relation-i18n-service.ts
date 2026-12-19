import { createIdentifier } from '@blocksuite/global/di';
import type { ExtensionType } from '@blocksuite/store';

/**
 * Translates the strings of the database relation feature. BlockSuite has no
 * i18n of its own, so the app provides this with its translations; without
 * it, the relation feature falls back to its built-in English texts.
 */
export interface DatabaseRelationI18nService {
  /**
   * The translated text for `key`, with `{{param}}` placeholders filled in,
   * or `undefined` when the app has no translation for it.
   */
  t(key: string, params?: Record<string, string | number>): string | undefined;
}

export const DatabaseRelationI18nProvider =
  createIdentifier<DatabaseRelationI18nService>(
    'AffineDatabaseRelationI18nService'
  );

export function DatabaseRelationI18nExtension(
  service: DatabaseRelationI18nService
): ExtensionType {
  return {
    setup: di => {
      di.override(DatabaseRelationI18nProvider, () => service);
    },
  };
}
