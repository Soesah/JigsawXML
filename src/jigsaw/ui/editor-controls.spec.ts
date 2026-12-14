import { ComplexDocument } from '../document/complex-document';
import { JigsawEditor } from '../jigsaw';
import { NodeConfiguration } from '../node-config/node-configuration';
import { parseXMLDocument } from '../util/dom.util';
import { EditorControls } from './editor-controls';

jest.mock('../assets/front-crafter.svg', () => 'logo.svg');

const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element ref="p" minOccurs="1" maxOccurs="2"/>
  </xs:sequence><xs:attribute name="id" type="xs:string" use="required"/>
    <xs:attribute name="note" type="xs:string"/></xs:complexType></xs:element>
  <xs:element name="p" type="xs:string"/>
</xs:schema>`;

function setup() {
  const documentModel = new ComplexDocument(
    parseXMLDocument('<doc id="99999999999999999999" note="first&#10;second"><p>hello</p></doc>'),
    parseXMLDocument(schema),
  );
  const editor = Object.assign(Object.create(JigsawEditor.prototype) as JigsawEditor, {
    document: documentModel,
    nodeConfig: new NodeConfiguration([{ node: 'doc', name: 'Document',
      attributes: [{ attribute: 'id', name: 'Identifier' }] }]),
    save: jest.fn(), insertChild: jest.fn(() => false), emit: jest.fn(),
    getInsertableNames: jest.fn((node) => node === documentModel.root ? ['p'] : []),
  });
  const controls = new EditorControls(editor);
  const host = document.createElement('div');
  const content = document.createElement('div');
  const paragraph = document.createElement('p');
  paragraph.textContent = 'hello';
  paragraph.setAttribute('contenteditable', 'true');
  paragraph.dataset.editorNodeId = documentModel.root.firstElementChild.uuid;
  content.append(paragraph);
  host.append(controls.element, content, controls.breadcrumbs, controls.dialogs);
  document.body.append(host);
  controls.connect(content);
  return { editor, controls, host, content, paragraph, documentModel };
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

it('provides save, disabled history and breadcrumb insertion actions', () => {
  const { editor, controls, host } = setup();
  expect(host.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')?.disabled).toBe(true);
  host.querySelector<HTMLButtonElement>('button[aria-label="Save"]')!.click();
  expect(editor.save).toHaveBeenCalledTimes(1);
  const insert = Array.from(host.querySelectorAll<HTMLButtonElement>('.jigsaw-breadcrumbs button'))
    .find((button) => button.textContent?.includes('Add: p'))!;
  insert.click();
  expect(editor.insertChild).toHaveBeenCalledWith(editor.document.root, 'p');
  expect(editor.emit).toHaveBeenCalledWith('editError', expect.stringContaining('no longer allowed'));
  controls.dispose();
});

it('updates theme, spellcheck and host-provided save status', () => {
  const { controls, host, content } = setup();
  controls.setSaveStatus('saving');
  expect(host.querySelector('.jigsaw-status')?.textContent).toBe('Saving');
  Array.from(host.querySelectorAll<HTMLButtonElement>('.jigsaw-brand-menu button'))
    .find((button) => button.textContent === 'Settings')!.click();
  const dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  const theme = dialog.querySelector<HTMLSelectElement>('select')!;
  theme.value = 'dark';
  theme.dispatchEvent(new Event('change'));
  expect(host.dataset.colorScheme).toBe('dark');
  const spellcheck = dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  spellcheck.checked = false;
  spellcheck.dispatchEvent(new Event('change'));
  expect(content.spellcheck).toBe(false);
  controls.dispose();
});

it('labels attributes and protects values containing line breaks', () => {
  const { controls, host, documentModel } = setup();
  controls.openAttributes(documentModel.root);
  const labels = Array.from(host.querySelectorAll<HTMLLabelElement>('dialog label'));
  const identifier = labels.find((label) => label.textContent?.includes('Identifier'))!;
  const note = labels.find((label) => label.textContent?.includes('note'))!;
  expect(identifier.querySelector('input')?.value).toBe('99999999999999999999');
  expect(note.querySelector('input')?.value).toBe('first\\nsecond');
  expect(note.querySelector('input')?.disabled).toBe(true);
  const paste = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'a\nb' } });
  identifier.querySelector('input')!.dispatchEvent(paste);
  expect(paste.defaultPrevented).toBe(true);
  expect(host.querySelector('dialog [role=alert]')?.textContent).toContain('line breaks');
  controls.dispose();
});

it('restores document selection before revalidated context menu actions', () => {
  const { controls, editor, paragraph, host } = setup();
  const range = document.createRange();
  range.setStart(paragraph.firstChild!, 1);
  range.setEnd(paragraph.firstChild!, 4);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const menu = host.querySelector('[role=menu]')!;
  const add = Array.from(menu.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent?.includes('Add: p'))!;
  add.click();
  expect(editor.insertChild).toHaveBeenCalledWith(editor.document.root, 'p');
  expect(editor.emit).toHaveBeenCalledWith('editError', expect.stringContaining('no longer allowed'));
  expect(document.getSelection()?.toString()).toBe('ell');
  controls.dispose();
});

it.each(['.jigsaw-brand-menu', '.jigsaw-breadcrumbs details'])(
  'keeps the %s popup inside the viewport after opening or resizing', (selector) => {
    const { controls, host } = setup();
    const menu = host.querySelector<HTMLDetailsElement>(selector)!;
    const actions = menu.querySelector<HTMLElement>('.jigsaw-menu-actions')!;
    const bounds = jest.spyOn(actions, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(window.innerWidth - 100, 0, 200, 40));
    menu.open = true;
    menu.dispatchEvent(new Event('toggle'));
    expect(actions.style.insetInlineStart).toBe('-108px');
    bounds.mockReturnValue(new DOMRect(2, 0, 200, 40));
    window.dispatchEvent(new Event('resize'));
    expect(actions.style.insetInlineStart).toBe('6px');
    controls.dispose();
  },
);
