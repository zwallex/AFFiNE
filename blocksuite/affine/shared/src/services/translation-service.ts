import { createIdentifier } from '@blocksuite/global/di';
import type { ExtensionType } from '@blocksuite/store';

/** Values for the `{{name}}` placeholders of a translated text. */
export type TranslationParams = Record<string, string | number>;

/**
 * Translates BlockSuite texts with the translations of the app that hosts the
 * editor. The app owns the texts, so BlockSuite only passes keys.
 */
export interface TranslationService {
  /**
   * The text for `key` in the current language with `params` filled in, or
   * `undefined` when the app has no text for it. An implementation reads the
   * language from a signal, so a render that watches signals and calls this
   * renders again when the language changes. A `count` param also picks the
   * plural form where the app's translations have one.
   */
  translate(key: string, params?: TranslationParams): string | undefined;
}

export const TranslationProvider = createIdentifier<TranslationService>(
  'AffineTranslationService'
);

/** Provides the app's translations to the editor. */
export function TranslationExtension(
  service: TranslationService
): ExtensionType {
  return {
    setup: di => {
      di.override(TranslationProvider, () => service);
    },
  };
}
