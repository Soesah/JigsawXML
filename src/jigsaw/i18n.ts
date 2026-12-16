const english = Object.freeze({
  system: "System",
  light: "Light",
  dark: "Dark",
  bold: "Bold",
  italic: "Italic",
  underline: "Underline",
  strikethrough: "Strikethrough",
  inlineCode: "Inline code",
  link: "Link",
  insertLink: "Insert link",
  editLink: "Edit link",
  removeLink: "Remove link",
  linkText: "Link text",
  linkUrl: "URL",
  insertImage: "Insert image",
  editImage: "Edit image",
  imageUrl: "Image URL",
  browsePicker: "Choose from CMS",
  searchPicker: "Search CMS",
  searchPickerAction: "Search",
  pickerUnavailable: "No CMS picker responded.",
  pickerFailed: "The CMS picker failed.",
  pickerInvalid: "The CMS picker returned an invalid result.",
  pickerNoResults: "No results found.",
  linkTextProtected: "Link text contains nested markup or XML content and cannot be changed here.",
  superscript: "Superscript",
  subscript: "Subscript",
  paragraph: "Paragraph",
  blockQuote: "Block quote",
  codeBlock: "Code block",
  bulletedList: "Bulleted list",
  numberedList: "Numbered list",
  focusToolbarReturnToDocument: "Focus toolbar / return to document",
  undoRedo: "Undo / redo",
  helpBoldItalicUnderline: "Bold / italic / underline (when configured)",
  helpStrikethrough: "Strikethrough (when configured)",
  helpLists: "Numbered / bulleted list (when configured)",
  documentContextMenu: "Document context menu",
  node: "Node",
  xmlName: "XML name",
  count: "Count",
  noAttributesHere: "No attributes are available here.",
  editFailed: "Edit failed",
  editNotAllowed: "Edit not allowed",
  words: "Words",
  saving: "Saving",
  saved: "Saved",
  saveFailed: "Save failed",
  help: "Help",
  documentActions: "Document actions",
  thisAttributeIsNoLongerAvailable: "This attribute is no longer available.",
  currentValue: "Current value: {value}",
  attributes: "Attributes",
  close: "Close",
  noAttributesAvailable: "No attributes available.",
  value: "Value",
  lineBreaksAreNotSupported: "Line breaks are not supported.",
  pastingLineBreaksIsNotSupported: "Pasting line breaks is not supported.",
  droppingTextIntoThisFieldIsNotSupported: "Dropping text into this field is not supported.",
  attributeReadOnlyNotice: "This attribute is read-only in the editor configuration.",
  presenceOfName: "Presence of {name}",
  setInTheDocument: "Set in the document",
  notSetInTheDocument: "Not set in the document",
  helpForName: "Help for {name}",
  attributeLineBreakNotice: "Values containing line breaks cannot be edited here.",
  settings: "Settings",
  about: "About",
  appearance: "Appearance",
  language: "Language",
  enableSpellcheck: "Enable spellcheck",
  showWordCount: "Show word count",
  enterFullscreen: "Enter fullscreen",
  exitFullscreen: "Exit fullscreen",
  fullscreenUnavailable: "Fullscreen is unavailable in this browser or embedding context.",
  fullscreenFailed: "Could not enter fullscreen.",
  editorHelp: "Editor help",
  schemaLimitation: "String, integer and boolean values and supported restrictions are checked; full XSD validation is not available.",
  extendedAttributeFormats: "Decimal, float, duration, date and time attribute formats are also checked.",
  keyboardShortcuts: "Keyboard shortcuts",
  documentInfo: "Document info",
  nodeInstructions: "Node instructions",
  noNodeInstructionsConfigured: "No node instructions configured.",
  blockLevelNodes: "Block-level nodes",
  noBlockLevelNodesIdentified: "No block-level nodes identified.",
  total: "Total",
  aboutJigsawXML: "About JigsawXML",
  loading: "Loading...",
  version: "Version",
  createdByFrontCrafterCarlGiesberts: "Created by Front Crafter · Carl Giesberts",
  jigsawXMLOnGitHub: "JigsawXML on GitHub",
  projectWebsite: "Project website",
  findAndReplace: "Find and replace",
  findText: "Find text",
  replaceWith: "Replace with",
  matchCase: "Match case",
  matches: "matches",
  findNext: "Find next",
  replace: "Replace",
  replaceAll: "Replace all",
  searchIsLimitedToIndividualXMLTextNodes: "Search is limited to individual XML text nodes.",
  editorTools: "Editor tools",
  editorMenu: "Editor menu",
  blockStyle: "Block style",
  listCannotConvert: "This list cannot become paragraphs without losing content or violating the schema.",
  undo: "Undo",
  redo: "Redo",
  insert: "Insert",
  delete: "Delete",
  remove: "Remove",
  inlineCannotRemove: "This inline element cannot be removed without losing metadata or violating the schema.",
  section: "Section",
  indentSection: "Indent section",
  outdentSection: "Outdent section",
  moveUp: "Move block up",
  moveDown: "Move block down",
  moveBlockUnavailable: "This block cannot be moved here without changing protected content or violating the schema.",
  sectionContext: "Place the cursor inside a section.",
  sectionBoundary: "Indent under the preceding section or outdent the last nested section; XML metadata, inherited XML context or significant whitespace can prevent the move.",
  sectionSchema: "This section move is not allowed by the schema or configured values.",
  table: "Table",
  insertTable: "Insert table",
  tableSize: "Table size: {rows} rows by {columns} columns",
  addRowBefore: "Add row before",
  addRowAfter: "Add row after",
  deleteRow: "Delete row",
  addColumnBefore: "Add column before",
  addColumnAfter: "Add column after",
  deleteColumn: "Delete column",
  tableContext: "Place the cursor in a table cell to edit rows or columns.",
  tableSpans: "The spanning cells cannot be adjusted for this operation.",
  tableStructure: "Row and column commands require a rectangular table with supported structure.",
  tableSchema: "This operation is not allowed by the schema or table configuration.",
  tableMetadata: "This operation would remove XML metadata and is unavailable.",
  mergeLeft: "Merge with cell on the left",
  mergeRight: "Merge with cell on the right",
  mergeUp: "Merge with cell above",
  mergeDown: "Merge with cell below",
  splitCell: "Split cell",
  mergeCells: "Merge cells",
  splitRows: "Split into rows",
  splitColumns: "Split into columns",
  tableBoundary: "No adjacent cell is available, or the cell has no span to split.",
  tableAttributes: "The other cell has attributes that cannot be preserved by merging.",
  tableGeometry: "Adjacent cells must have matching edges to merge safely.",
  tableSizeLimit: "Cell operations support up to 100 columns, 100 rows per section and 1,000 new cells per split.",
  save: "Save",
  validationErrors: "Publication errors",
  validationTargetUnavailable: "The affected element is no longer available.",
  heading: "Heading",
  add: "Add:",
  documentContext: "Document context",
  unlistedValueNotice: "This value is not in the configured choices and is preserved until you choose another.",
  onlyPlainTextIsSupported: "Only plain text is supported.",
  selectOnlyPlainTextWithinThisAttribute: "Select only plain text within this attribute.",
  theInvalidAttributeValueWasNotApplied: "The invalid attribute value was not applied.",
  finishComposingTextBeforePasting: "Finish composing text before pasting.",
  selectOnlyTextWithinThisAttribute: "Select only text within this attribute.",
  editName: "Edit {name}",
} as const);

export type TranslationKey = keyof typeof english;

/** Immutable English source messages, including interpolation placeholders. */
export const englishMessages: Readonly<Record<TranslationKey, string>> = english;

const dutch: Readonly<Record<TranslationKey, string>> = Object.freeze({
  system: "Systeem",
  light: "Licht",
  dark: "Donker",
  bold: "Vet",
  italic: "Cursief",
  underline: "Onderstrepen",
  strikethrough: "Doorhalen",
  inlineCode: "Inline code",
  link: "Link",
  insertLink: "Link invoegen",
  editLink: "Link bewerken",
  removeLink: "Link verwijderen",
  linkText: "Linktekst",
  linkUrl: "URL",
  insertImage: "Afbeelding invoegen",
  editImage: "Afbeelding bewerken",
  imageUrl: "Afbeeldings-URL",
  browsePicker: "Kiezen uit CMS",
  searchPicker: "CMS doorzoeken",
  searchPickerAction: "Zoeken",
  pickerUnavailable: "Geen CMS-kiezer beschikbaar.",
  pickerFailed: "De CMS-kiezer is mislukt.",
  pickerInvalid: "De CMS-kiezer gaf een ongeldig resultaat.",
  pickerNoResults: "Geen resultaten gevonden.",
  linkTextProtected: "De linktekst bevat opmaak of XML-inhoud en kan hier niet worden gewijzigd.",
  superscript: "Superscript",
  subscript: "Subscript",
  paragraph: "Alinea",
  blockQuote: "Citaat",
  codeBlock: "Codeblok",
  bulletedList: "Opsomming",
  numberedList: "Genummerde lijst",
  focusToolbarReturnToDocument: "Werkbalk activeren / terug naar document",
  undoRedo: "Ongedaan maken / opnieuw",
  helpBoldItalicUnderline: "Vet / cursief / onderstrepen (indien ingesteld)",
  helpStrikethrough: "Doorhalen (indien ingesteld)",
  helpLists: "Genummerde lijst / opsomming (indien ingesteld)",
  documentContextMenu: "Documentcontextmenu",
  node: "Element",
  xmlName: "XML-naam",
  count: "Aantal",
  noAttributesHere: "Hier zijn geen attributen beschikbaar.",
  editFailed: "Bewerking mislukt",
  editNotAllowed: "Bewerking niet toegestaan",
  words: "Woorden",
  saving: "Bezig met opslaan",
  saved: "Opgeslagen",
  saveFailed: "Opslaan mislukt",
  help: "Hulp",
  documentActions: "Documentacties",
  thisAttributeIsNoLongerAvailable: "Dit attribuut is niet meer beschikbaar.",
  currentValue: "Huidige waarde: {value}",
  attributes: "Attributen",
  close: "Sluiten",
  noAttributesAvailable: "Geen attributen beschikbaar.",
  value: "Waarde",
  lineBreaksAreNotSupported: "Regeleinden worden niet ondersteund.",
  pastingLineBreaksIsNotSupported: "Plakken met regeleinden wordt niet ondersteund.",
  droppingTextIntoThisFieldIsNotSupported: "Slepen naar dit veld wordt niet ondersteund.",
  attributeReadOnlyNotice: "Dit attribuut is alleen-lezen in de editorconfiguratie.",
  presenceOfName: "Aanwezigheid van {name}",
  setInTheDocument: "Ingesteld in het document",
  notSetInTheDocument: "Niet ingesteld in het document",
  helpForName: "Hulp voor {name}",
  attributeLineBreakNotice: "Waarden met regeleinden kunnen hier niet worden bewerkt.",
  settings: "Instellingen",
  about: "Over",
  appearance: "Weergave",
  language: "Taal",
  enableSpellcheck: "Spellingcontrole inschakelen",
  showWordCount: "Aantal woorden tonen",
  enterFullscreen: "Volledig scherm openen",
  exitFullscreen: "Volledig scherm sluiten",
  fullscreenUnavailable: "Volledig scherm is niet beschikbaar in deze browser of ingebedde omgeving.",
  fullscreenFailed: "Volledig scherm kon niet worden geopend.",
  editorHelp: "Bewerkingshulp",
  schemaLimitation: "Tekst, gehele getallen, booleaanse waarden en ondersteunde beperkingen worden gecontroleerd; volledige XSD-validatie is niet beschikbaar.",
  extendedAttributeFormats: "Ook de notatie van decimale getallen, floats, duren, datums en tijden in attributen wordt gecontroleerd.",
  keyboardShortcuts: "Sneltoetsen",
  documentInfo: "Documentinformatie",
  nodeInstructions: "Elementinstructies",
  noNodeInstructionsConfigured: "Geen instructies voor elementen ingesteld.",
  blockLevelNodes: "Blokniveau-elementen",
  noBlockLevelNodesIdentified: "Geen blokniveau-elementen gevonden.",
  total: "Totaal",
  aboutJigsawXML: "Over JigsawXML",
  loading: "Laden...",
  version: "Versie",
  createdByFrontCrafterCarlGiesberts: "Gemaakt door Front Crafter · Carl Giesberts",
  jigsawXMLOnGitHub: "JigsawXML op GitHub",
  projectWebsite: "Projectwebsite",
  findAndReplace: "Zoeken en vervangen",
  findText: "Zoek tekst",
  replaceWith: "Vervang door",
  matchCase: "Hoofdlettergevoelig",
  matches: "resultaten",
  findNext: "Volgende zoeken",
  replace: "Vervangen",
  replaceAll: "Alles vervangen",
  searchIsLimitedToIndividualXMLTextNodes: "Zoeken is beperkt tot afzonderlijke XML-tekstknooppunten.",
  editorTools: "Bewerkingshulpmiddelen",
  editorMenu: "Bewerkingsmenu",
  blockStyle: "Blokstijl",
  listCannotConvert: "Deze lijst kan niet in alinea's worden omgezet zonder inhoud te verliezen of het schema te schenden.",
  undo: "Ongedaan maken",
  redo: "Opnieuw",
  insert: "Invoegen",
  delete: "Verwijder",
  remove: "Verwijder opmaak",
  inlineCannotRemove: "Dit inline-element kan niet worden verwijderd zonder metadata te verliezen of het schema te schenden.",
  section: "Sectie",
  indentSection: "Sectie inspringen",
  outdentSection: "Sectie uitspringen",
  moveUp: "Blok omhoog verplaatsen",
  moveDown: "Blok omlaag verplaatsen",
  moveBlockUnavailable: "Dit blok kan hier niet worden verplaatst zonder beschermde inhoud te wijzigen of het schema te schenden.",
  sectionContext: "Plaats de cursor in een sectie.",
  sectionBoundary: "Spring in onder de vorige sectie of spring de laatste geneste sectie uit; XML-metadata, overgeërfde XML-context of betekenisvolle witruimte kunnen de verplaatsing verhinderen.",
  sectionSchema: "Deze sectieverplaatsing is niet toegestaan door het schema of de ingestelde waarden.",
  table: "Tabel",
  insertTable: "Tabel invoegen",
  tableSize: "Tabelgrootte: {rows} rijen bij {columns} kolommen",
  addRowBefore: "Rij ervoor toevoegen",
  addRowAfter: "Rij erna toevoegen",
  deleteRow: "Rij verwijderen",
  addColumnBefore: "Kolom ervoor toevoegen",
  addColumnAfter: "Kolom erna toevoegen",
  deleteColumn: "Kolom verwijderen",
  tableContext: "Plaats de cursor in een tabelcel om rijen of kolommen te bewerken.",
  tableSpans: "De samengevoegde cellen kunnen voor deze bewerking niet worden aangepast.",
  tableStructure: "Rij- en kolombewerkingen vereisen een rechthoekige tabel met een ondersteunde structuur.",
  tableSchema: "Deze bewerking is niet toegestaan door het schema of de tabelconfiguratie.",
  tableMetadata: "Deze bewerking zou XML-metadata verwijderen en is niet beschikbaar.",
  mergeLeft: "Samenvoegen met cel links",
  mergeRight: "Samenvoegen met cel rechts",
  mergeUp: "Samenvoegen met cel erboven",
  mergeDown: "Samenvoegen met cel eronder",
  splitCell: "Cel splitsen",
  mergeCells: "Cellen samenvoegen",
  splitRows: "Splitsen in rijen",
  splitColumns: "Splitsen in kolommen",
  tableBoundary: "Er is geen aangrenzende cel, of de cel is niet samengevoegd.",
  tableAttributes: "De andere cel heeft attributen die bij samenvoegen niet behouden kunnen blijven.",
  tableGeometry: "Aangrenzende cellen moeten passende randen hebben om veilig samen te voegen.",
  tableSizeLimit: "Celbewerkingen ondersteunen maximaal 100 kolommen, 100 rijen per sectie en 1.000 nieuwe cellen per splitsing.",
  save: "Opslaan",
  validationErrors: "Publicatiefouten",
  validationTargetUnavailable: "Het betreffende element is niet meer beschikbaar.",
  heading: "Kop",
  add: "Voeg toe:",
  documentContext: "Documentcontext",
  unlistedValueNotice: "Deze waarde staat niet in de keuzelijst en blijft behouden totdat u een andere kiest.",
  onlyPlainTextIsSupported: "Alleen platte tekst wordt ondersteund.",
  selectOnlyPlainTextWithinThisAttribute: "Selecteer alleen tekst binnen dit attribuut.",
  theInvalidAttributeValueWasNotApplied: "De ongeldige attribuutwaarde is niet toegepast.",
  finishComposingTextBeforePasting: "Rond eerst de tekstinvoer af.",
  selectOnlyTextWithinThisAttribute: "Selecteer alleen tekst binnen dit attribuut.",
  editName: "Bewerk {name}",
});

export interface TranslationDictionary {
  direction?: 'ltr' | 'rtl';
  messages?: Partial<Record<TranslationKey, string>>;
}

export type TranslationCatalog = Record<string, TranslationDictionary>;

function placeholders(text: string): string {
  return [...new Set(Array.from(text.matchAll(/\{([a-zA-Z0-9_]+)\}/g), match => match[1]))].sort().join('\0');
}

export class Localization {
  private current = 'en';
  private catalog: TranslationCatalog = {};

  get locale(): string { return this.current; }
  set locale(value: string) {
    if (typeof value !== 'string' || !value.trim()) throw new TypeError('Locale must be a nonempty language tag.');
    try { this.current = Intl.getCanonicalLocales(value)[0]; }
    catch { throw new RangeError('Locale must be a valid language tag.'); }
  }

  get language(): 'en' | 'nl' { return new Intl.Locale(this.current).language === 'nl' ? 'nl' : 'en'; }

  get translations(): TranslationCatalog {
    return Object.fromEntries(Object.entries(this.catalog).map(([locale, dictionary]) =>
      [locale, { ...dictionary, messages: { ...dictionary.messages } }]));
  }
  set translations(value: TranslationCatalog) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Translations must be an object.');
    const catalog: TranslationCatalog = {};
    for (const [tag, dictionary] of Object.entries(value)) {
      let locale: string;
      try { locale = Intl.getCanonicalLocales(tag)[0]; }
      catch { throw new TypeError('Translation locale must be a valid language tag.'); }
      if (!locale || Object.hasOwn(catalog, locale) || !dictionary || typeof dictionary !== 'object' ||
          Array.isArray(dictionary) || Object.keys(dictionary).some(key => key !== 'direction' && key !== 'messages') ||
          (dictionary.direction !== undefined && dictionary.direction !== 'ltr' && dictionary.direction !== 'rtl') ||
          (dictionary.messages !== undefined && (!dictionary.messages || typeof dictionary.messages !== 'object' ||
            Array.isArray(dictionary.messages) ||
            Object.entries(dictionary.messages).some(([key, text]) => !Object.hasOwn(english, key) ||
              typeof text !== 'string' || !text.trim() ||
              placeholders(text) !== placeholders(english[key as TranslationKey]))))) {
        throw new TypeError(`Invalid translation dictionary for '${tag}'.`);
      }
      catalog[locale] = { direction: dictionary.direction, messages: { ...dictionary.messages } };
    }
    this.catalog = catalog;
  }

  get availableLocales(): string[] { return [...new Set(['en', 'nl', ...Object.keys(this.catalog), this.current])]; }

  get direction(): 'ltr' | 'rtl' {
    const locale = new Intl.Locale(this.current);
    const explicit = this.catalog[this.current]?.direction ?? this.catalog[locale.language]?.direction;
    if (explicit) return explicit;
    return ['Arab', 'Hebr', 'Thaa', 'Nkoo', 'Adlm', 'Syrc'].includes(locale.maximize().script ?? '') ? 'rtl' : 'ltr';
  }

  text(key: TranslationKey, values: Record<string, string> = {}): string {
    const language = new Intl.Locale(this.current).language;
    const text = this.catalog[this.current]?.messages?.[key] ?? this.catalog[language]?.messages?.[key] ??
      (language === 'nl' ? dutch[key] : this.catalog.en?.messages?.[key] ?? english[key]);
    return text.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) =>
      Object.hasOwn(values, key) ? values[key] : match);
  }
}
