import { getOrCreateI18n } from '@affine/i18n';
import {
  TranslationExtension,
  type TranslationService,
} from '@blocksuite/affine/shared/services';
import { type ReadonlySignal, signal } from '@preact/signals-core';

let language$: ReadonlySignal<string> | undefined;

/** The app's language as a signal, created once for the app's lifetime. */
function languageSignal(): ReadonlySignal<string> {
  if (!language$) {
    const i18n = getOrCreateI18n();
    const current = signal(i18n.language);
    i18n.on('languageChanged', (language: string) => {
      current.value = language;
    });
    language$ = current;
  }
  return language$;
}

/**
 * Translates editor texts with the app's translations. It reads the language
 * from a signal, so editor parts that render a translated text render again
 * when the user switches the language.
 */
export function createTranslationService(): TranslationService {
  const language = languageSignal();
  return {
    translate: (key, params) => {
      const lng = language.value;
      // Params go to i18next as options, so `count` selects a plural form.
      const i18n = getOrCreateI18n();
      return i18n.exists(key, { lng })
        ? i18n.t(key, { ...params, lng })
        : undefined;
    },
  };
}

/** Gives the editor the app's translations. */
export function patchTranslation() {
  return TranslationExtension(createTranslationService());
}
