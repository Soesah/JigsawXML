import { Localization, TranslationKey } from '../i18n';
import { node } from './control-dom';

type Theme = 'system' | 'light' | 'dark';

interface DialogContent {
  dialog: HTMLDialogElement;
  body: HTMLElement;
}

interface EditorSettingsDialogOptions {
  localization: Localization;
  getTheme: () => Theme;
  setTheme: (theme: Theme) => void;
  getSpellcheck: () => boolean;
  setSpellcheck: (enabled: boolean) => void;
  getShowWords: () => boolean;
  setShowWords: (enabled: boolean) => void;
  content: () => HTMLElement | null;
  createDialog: (key: TranslationKey) => DialogContent;
  label: (key: TranslationKey) => string;
  localize: (element: Element, refresh: () => void) => void;
  rememberSelection: () => void;
  applyTheme: () => void;
  update: () => void;
  changeLocale: (locale: string) => void;
}

export class EditorSettingsDialog {
  constructor(private readonly options: EditorSettingsDialogOptions) {}

  open(): void {
    const options = this.options;
    options.rememberSelection();
    const { dialog, body } = options.createDialog('settings');
    const form = node('form', undefined, 'jigsaw-dialog-form');
    form.addEventListener('submit', event => event.preventDefault());
    const themeLabel = node('label');
    const themeText = node('span', options.label('appearance'));
    themeLabel.append(themeText);
    const theme = node('select');
    for (const value of ['system', 'light', 'dark'] as const) {
      const option = node('option', options.label(value));
      option.value = value;
      theme.append(option);
    }
    theme.value = options.getTheme();
    theme.addEventListener('change', () => {
      options.setTheme(theme.value as Theme);
      options.applyTheme();
    });
    themeLabel.append(theme);
    const languageLabel = node('label');
    const languageText = node('span', options.label('language'));
    languageLabel.append(languageText);
    const language = node('select');
    for (const value of options.localization.availableLocales) {
      const name = value === 'en' ? 'English' : value === 'nl' ? 'Nederlands' : value;
      const option = node('option', name);
      option.value = value;
      language.append(option);
    }
    language.value = options.localization.locale;
    languageLabel.append(language);
    const checkbox = (text: string, checked: boolean, update: (value: boolean) => void) => {
      const label = node('label', undefined, 'jigsaw-checkbox-label');
      const input = node('input');
      input.type = 'checkbox';
      input.checked = checked;
      input.addEventListener('change', () => update(input.checked));
      label.append(input, node('span', text));
      return label;
    };
    const spellcheck = checkbox(options.label('enableSpellcheck'), options.getSpellcheck(), value => {
      options.setSpellcheck(value);
      const content = options.content();
      if (content) content.spellcheck = value;
    });
    const wordCount = checkbox(options.label('showWordCount'), options.getShowWords(), value => {
      options.setShowWords(value);
      options.update();
    });
    const refresh = () => {
      const availableLocales = options.localization.availableLocales;
      for (const option of Array.from(language.options)) {
        if (!availableLocales.includes(option.value)) option.remove();
      }
      for (const locale of availableLocales) {
        if (!Array.from(language.options).some(option => option.value === locale)) {
          const option = node('option', locale);
          option.value = locale;
          language.append(option);
        }
      }
      language.value = options.localization.locale;
      const title = options.label('settings');
      dialog.setAttribute('aria-label', title);
      dialog.querySelector('header h3')!.textContent = title;
      const close = dialog.querySelector<HTMLButtonElement>('.jigsaw-dialog-close')!;
      close.title = options.label('close');
      close.setAttribute('aria-label', close.title);
      themeText.textContent = options.label('appearance');
      languageText.textContent = options.label('language');
      const themes = ['system', 'light', 'dark'] as const;
      themes.forEach((key, index) => { theme.options[index].textContent = options.label(key); });
      spellcheck.querySelector('span')!.textContent = options.label('enableSpellcheck');
      wordCount.querySelector('span')!.textContent = options.label('showWordCount');
    };
    options.localize(dialog, refresh);
    language.addEventListener('change', () => options.changeLocale(language.value));
    form.append(themeLabel, languageLabel, spellcheck, wordCount);
    body.append(form);
    dialog.showModal();
    theme.focus();
  }
}
