import { countBlockNodes } from '../util/block-node-count';
import { countDocumentWords } from '../util/word-count';
import { JigsawEditor } from '../jigsaw-editor';
import { Localization, TranslationKey } from '../i18n';
import { createAboutBrand } from './about-brand';
import { node } from './control-dom';

interface DialogContent {
  dialog: HTMLDialogElement;
  body: HTMLElement;
}

interface EditorInfoDialogOptions {
  editor: JigsawEditor;
  localization: Localization;
  content: () => HTMLElement | null;
  projectUrl: () => string;
  createDialog: (key: TranslationKey) => DialogContent;
  label: (key: TranslationKey) => string;
  translatedNode: <K extends keyof HTMLElementTagNameMap>(
    tag: K, key: TranslationKey,
  ) => HTMLElementTagNameMap[K];
  localize: (element: Element, refresh: () => void) => void;
  rememberSelection: () => void;
}

export class EditorInfoDialogs {
  constructor(private readonly options: EditorInfoDialogOptions) {}

  openHelp(): void {
    const { options } = this;
    options.rememberSelection();
    const { dialog, body } = options.createDialog('editorHelp');
    body.append(options.translatedNode('p', 'schemaLimitation'));
    body.append(options.translatedNode('p', 'extendedAttributeFormats'));
    body.append(options.translatedNode('h4', 'keyboardShortcuts'));
    const shortcuts = node('dl');
    for (const [keys, key] of [
      ['Ctrl/Cmd+Enter', 'save'], ['Ctrl/Cmd+F', 'findAndReplace'],
      ['Alt+F10 / Escape', 'focusToolbarReturnToDocument'], ['Ctrl/Cmd+Z / Shift+Z', 'undoRedo'],
      ['Ctrl/Cmd+B / I / U', 'helpBoldItalicUnderline'], ['Ctrl/Cmd+Shift+X', 'helpStrikethrough'],
      ['Ctrl/Cmd+Shift+7 / 8', 'helpLists'], ['Shift+F10', 'documentContextMenu'],
    ] as const) {
      const term = node('dt');
      term.append(node('code', keys));
      shortcuts.append(term, options.translatedNode('dd', key));
    }
    body.append(shortcuts);
    dialog.showModal();
  }

  openInfo(): void {
    const { editor, localization } = this.options;
    this.options.rememberSelection();
    const { dialog, body } = this.options.createDialog('documentInfo');
    const instructions = editor.nodeConfig.getNodeHelp();
    body.append(this.options.translatedNode('h4', 'nodeInstructions'));
    if (!instructions.length) body.append(this.options.translatedNode('p', 'noNodeInstructionsConfigured'));
    else {
      const list = node('dl');
      for (const entry of instructions) list.append(node('dt', entry.name), node('dd', entry.help));
      body.append(list);
    }
    const count = countDocumentWords(editor.document.root, localization.language);
    const words = node('p');
    const refreshWords = () => {
      words.textContent = `${this.options.label('words')}: ${count.words.toLocaleString(localization.locale)}${count.approximate ? ' ≈' : ''}`;
    };
    this.options.localize(words, refreshWords);
    refreshWords();
    body.append(words);
    const entries = countBlockNodes(editor.document.root, editor.nodeConfig, this.options.content());
    const table = node('table', undefined, 'jigsaw-node-count-table');
    table.append(this.options.translatedNode('caption', 'blockLevelNodes'));
    const head = node('thead');
    const headers = node('tr');
    for (const key of ['node', 'xmlName', 'count'] as const) {
      const cell = this.options.translatedNode('th', key);
      cell.scope = 'col';
      headers.append(cell);
    }
    head.append(headers);
    const rows = node('tbody');
    for (const entry of entries) {
      const row = node('tr');
      const label = node('th', entry.label);
      label.scope = 'row';
      const name = node('td');
      name.append(node('code', entry.namespaceURI ? `{${entry.namespaceURI}}${entry.name}` : entry.name));
      const cellCount = node('td');
      const refreshCount = () => { cellCount.textContent = entry.count.toLocaleString(localization.locale); };
      this.options.localize(cellCount, refreshCount);
      refreshCount();
      row.append(label, name, cellCount);
      rows.append(row);
    }
    if (!entries.length) {
      const cell = this.options.translatedNode('td', 'noBlockLevelNodesIdentified');
      cell.colSpan = 3;
      const row = node('tr');
      row.append(cell);
      rows.append(row);
    }
    const footer = node('tfoot');
    const total = node('tr');
    const label = this.options.translatedNode('th', 'total');
    label.scope = 'row';
    label.colSpan = 2;
    const totalCount = node('td');
    const refreshTotal = () => {
      totalCount.textContent = entries.reduce((sum, entry) => sum + entry.count, 0).toLocaleString(localization.locale);
    };
    this.options.localize(totalCount, refreshTotal);
    refreshTotal();
    total.append(label, totalCount);
    footer.append(total);
    table.append(head, rows, footer);
    body.append(table);
    dialog.showModal();
  }

  openAbout(): void {
    const { localization } = this.options;
    this.options.rememberSelection();
    const { dialog, body } = this.options.createDialog('aboutJigsawXML');
    const closeButton = dialog.querySelector<HTMLButtonElement>('.jigsaw-dialog-close')!;
    body.className = 'jigsaw-about-content';
    const brand = createAboutBrand(localization);
    this.options.localize(brand.element, brand.refresh);
    body.append(closeButton, brand.element, this.options.translatedNode('p', 'createdByFrontCrafterCarlGiesberts'));
    const addLink = (key: TranslationKey, url: string) => {
      const link = this.options.translatedNode('a', key);
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      body.append(link);
    };
    const repository = 'https://github.com/Soesah/JigsawXML';
    addLink('jigsawXMLOnGitHub', repository);
    const projectUrl = this.options.projectUrl();
    if (/^https?:\/\//i.test(projectUrl) && projectUrl !== repository) addLink('projectWebsite', projectUrl);
    dialog.replaceChildren(body);
    dialog.showModal();
    closeButton.focus();
  }
}
