import { getOrCreateI18n, SUPPORTED_LANGUAGES } from '@affine/i18n';
import { DATABASE_I18N_KEYS } from '@blocksuite/affine/blocks/database';
import { effect } from '@preact/signals-core';
import { afterEach, describe, expect, test } from 'vitest';

import { createTranslationService } from './translation';

const loadResource = async (
  language: 'en' | 'de'
): Promise<Record<string, string>> => {
  const resource = SUPPORTED_LANGUAGES[language].resource;
  return typeof resource === 'function' ? (await resource()).default : resource;
};

describe('editor translations', () => {
  afterEach(async () => {
    await getOrCreateI18n().changeLanguage('en');
  });

  test('every database text and the relation flag exist in English and German', async () => {
    const flag =
      'com.affine.settings.workspace.experimental-features.enable-database-relation';
    const keys = [...DATABASE_I18N_KEYS, `${flag}.name`, `${flag}.description`];
    for (const language of ['en', 'de'] as const) {
      const resource = await loadResource(language);
      for (const key of keys) {
        expect(resource[key], `${language}: ${key}`).toBeTruthy();
      }
    }
  });

  test('fills in params and has no text for unknown keys', () => {
    const service = createTranslationService();
    expect(
      service.translate('com.affine.database.relation.show-on', {
        database: 'Tasks',
      })
    ).toBe('Show on Tasks');
    expect(service.translate('com.affine.database.unknown')).toBeUndefined();
  });

  test('a render that reads a text runs again when the language changes', async () => {
    const service = createTranslationService();
    const seen: (string | undefined)[] = [];
    const stop = effect(() => {
      seen.push(service.translate('com.affine.database.row-icon.add'));
    });
    await getOrCreateI18n().changeLanguage('de');
    stop();
    expect(seen).toEqual(['Add icon', 'Symbol hinzufügen']);
  });
});
