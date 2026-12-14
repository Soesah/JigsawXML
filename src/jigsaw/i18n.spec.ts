import { Localization } from './i18n';

it('resolves canonical locale catalogs with language and English fallback', () => {
  const i18n = new Localization();
  i18n.translations = {
    fr: { direction: 'rtl', messages: { attributes: 'Attributs', presenceOfName: 'Présence de {name}' } },
    'fr-CA': { messages: { settings: 'Réglages' } },
    en: { messages: { save: 'Store' } },
  };
  i18n.locale = 'FR-ca';
  expect(i18n.locale).toBe('fr-CA');
  expect(i18n.direction).toBe('rtl');
  expect(i18n.text('settings')).toBe('Réglages');
  expect(i18n.text('attributes')).toBe('Attributs');
  expect(i18n.text('presenceOfName', { name: 'ID' })).toBe('Présence de ID');
  expect(i18n.text('save')).toBe('Store');
  const copy = i18n.translations;
  copy.fr.messages!.attributes = 'Changed';
  expect(i18n.text('attributes')).toBe('Attributs');
  i18n.locale = 'nl-BE';
  expect(i18n.text('settings')).toBe('Instellingen');
  expect(i18n.direction).toBe('ltr');
});

it('rejects invalid locale dictionaries and mismatched interpolation without changing the catalog', () => {
  const i18n = new Localization();
  i18n.translations = { en: { messages: { save: 'Store' } } };
  expect(() => { i18n.locale = 'not a locale'; }).toThrow();
  expect(() => { i18n.translations = { fr: { messages: { editName: 'Modifier' } } }; }).toThrow();
  expect(() => { i18n.translations = JSON.parse('{"fr":{"messages":{"unknown":"x"}}}'); }).toThrow();
  expect(() => { i18n.translations = { en: {}, EN: {} }; }).toThrow();
  expect(i18n.text('save')).toBe('Store');
});
