import { ComplexDocument } from '../document/complex-document';
import { EditorSelection, JigsawEditor } from '../jigsaw-editor';
import { NodeConfiguration } from '../node-config/node-configuration';
import { parseXMLDocument } from '../util/dom.util';
import { EditorControls } from './editor-controls';
import { EditorToolbar } from './editor-toolbar';
import { version } from '../../../package.json';
import { attributeFields, attributeSignature } from '../document/attribute-edit';
import { menuActionHelp } from './control-dom';
import { appendContextActions } from './editor-breadcrumbs';

jest.mock('../assets/front-crafter.svg', () => 'logo.svg');

function openMenu(menu: HTMLDetailsElement): void {
  menu.open = true;
  menu.dispatchEvent(new Event('toggle'));
}

const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="doc"><xs:complexType><xs:sequence>
    <xs:element ref="p" minOccurs="1" maxOccurs="2"/>
  </xs:sequence><xs:attribute name="id" type="xs:string" use="required"/>
    <xs:attribute name="note" type="xs:string"/><xs:attribute name="count" type="xs:integer"/></xs:complexType></xs:element>
  <xs:element name="p" type="xs:string"/>
</xs:schema>`;

function setup(restoreSelection?: (selection: EditorSelection) => boolean) {
  const documentModel = new ComplexDocument(
    parseXMLDocument('<doc id="99999999999999999999" note="first&#10;second" count="4"><p>hello</p></doc>'),
    parseXMLDocument(schema),
  );
  const editor = Object.assign(Object.create(JigsawEditor.prototype) as JigsawEditor, {
    document: documentModel,
    nodeConfig: new NodeConfiguration([{ node: 'doc', name: 'Document',
      attributes: [{ attribute: 'id', name: 'Identifier' }, { attribute: 'note', name: 'note' },
        { attribute: 'count', name: 'count' }, { attribute: 'flag', name: 'flag' }] }]),
    save: jest.fn(), insertChild: jest.fn(() => false), emit: jest.fn(),
    getInsertableNames: jest.fn((node) => node === documentModel.root ? ['p'] : []),
  });
  const controls = new EditorControls(editor, restoreSelection);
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

afterEach(async () => {
  document.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(menu => { menu.open = false; });
  // Drain jsdom's queued native toggle events before tearing down the document.
  await new Promise(resolve => setTimeout(resolve, 0));
});

it('keeps boolean value, optional presence and configured help independent', () => {
  const { editor, controls, host } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'flag', name: 'Flag', help: 'Flag help.' },
    { attribute: 'required', name: 'Required' },
  ] }]);
  editor.document = new ComplexDocument(parseXMLDocument('<doc flag="1" required="false"/>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="doc"><xs:complexType>
      <xs:attribute name="flag" type="xs:boolean"/><xs:attribute name="required" type="xs:boolean" use="required"/>
    </xs:complexType></xs:element></xs:schema>`));
  controls.openAttributes(editor.document.root);
  const flag = host.querySelector<HTMLInputElement>('.jigsaw-attribute-field input[type=checkbox]')!;
  const presence = host.querySelector<HTMLInputElement>('.jigsaw-attribute-presence')!;
  const required = Array.from(host.querySelectorAll<HTMLInputElement>('.jigsaw-attribute-boolean input'))[1];
  expect(flag.checked).toBe(true);
  expect(presence.title).toBe('Set in the document');
  expect(presence.getAttribute('aria-label')).toBe('Presence of Flag');
  expect(required.checked).toBe(false);
  expect(required.required).toBe(false);
  expect(Array.from(host.querySelectorAll<HTMLInputElement>('.jigsaw-attribute-presence'))).toHaveLength(1);
  expect(editor.canUndo).toBe(false);
  host.querySelector<HTMLButtonElement>('[aria-label="Help for Flag"]')!.click();
  expect(host.querySelector('.jigsaw-inline-help')?.textContent).toBe('Flag help.');
  flag.click();
  expect(editor.document.getXML().documentElement.getAttribute('flag')).toBe('false');
  presence.click();
  expect(editor.document.getXML().documentElement.hasAttribute('flag')).toBe(false);
  expect(presence.title).toBe('Not set in the document');
  expect(presence.getAttribute('aria-description')).toBe('Not set in the document');
  expect(flag.disabled).toBe(true);
  presence.click();
  expect(editor.document.getXML().documentElement.getAttribute('flag')).toBe('false');
  controls.dispose();
});

it('localizes optional attribute presence descriptions', () => {
  const { controls, host, documentModel } = setup();
  host.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click();
  const settings = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  const language = settings.querySelectorAll('select')[1];
  language.value = 'nl';
  language.dispatchEvent(new Event('change'));
  expect(settings.getAttribute('aria-label')).toBe('Instellingen');
  expect(settings.querySelector('h3')!.textContent).toBe('Instellingen');
  expect(settings.querySelector('[aria-label="Sluiten"]')).not.toBeNull();
  expect(settings.textContent).toContain('Spellingcontrole inschakelen');
  expect(language.value).toBe('nl');
  settings.close();
  controls.openAttributes(documentModel.root);
  const presence = host.querySelector<HTMLInputElement>('[aria-label="Aanwezigheid van count"]')!;
  expect(presence.title).toBe('Ingesteld in het document');
  presence.click();
  expect(presence.title).toBe('Niet ingesteld in het document');
  expect(presence.getAttribute('aria-description')).toBe('Niet ingesteld in het document');
  controls.dispose();
});

it.each([
  ['en', 'This attribute is read-only in the editor configuration.'],
  ['nl', 'Dit attribuut is alleen-lezen in de editorconfiguratie.'],
])('shows a focusable localized read-only icon in %s', (locale, explanation) => {
  const { editor, controls, host, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'id', name: 'Identifier', readOnly: true, help: 'Help text.' },
  ] }]);
  if (locale === 'nl') {
    host.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click();
    const settings = host.querySelector<HTMLDialogElement>('dialog[open]')!;
    const language = settings.querySelectorAll('select')[1];
    language.value = 'nl';
    language.dispatchEvent(new Event('change'));
    settings.close();
  }
  controls.openAttributes(documentModel.root);
  const indicator = host.querySelector<HTMLElement>('.jigsaw-attribute-readonly')!;
  expect(indicator.title).toBe(explanation);
  expect(indicator.getAttribute('aria-label')).toBe(explanation);
  expect(indicator.getAttribute('role')).toBe('img');
  expect(indicator.parentElement?.querySelector('.jigsaw-help-toggle')).not.toBeNull();
  expect(host.querySelector('.jigsaw-attribute-panel')!.textContent).not.toContain(explanation);
  indicator.focus();
  expect(document.activeElement).toBe(indicator);
  controls.dispose();
});

it('adds absent numeric and boolean attributes with valid initial values and supports undo', () => {
  const { editor, controls, host } = setup();
  editor.document = new ComplexDocument(parseXMLDocument('<doc/>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="doc"><xs:complexType>
      <xs:attribute name="count" type="xs:integer"/><xs:attribute name="flag" type="xs:boolean"/>
    </xs:complexType></xs:element></xs:schema>`));
  controls.openAttributes(editor.document.root);
  host.querySelector<HTMLInputElement>('[aria-label="Presence of count"]')!.click();
  expect(editor.document.getXML().documentElement.getAttribute('count')).toBe('0');
  expect(host.querySelector<HTMLInputElement>('input[id^="jigsaw-attribute-input-"]')!.value).toBe('0');
  host.querySelector<HTMLInputElement>('[aria-label="Presence of flag"]')!.click();
  expect(editor.document.getXML().documentElement.getAttribute('flag')).toBe('false');
  editor.undo();
  expect(editor.document.getXML().documentElement.hasAttribute('flag')).toBe(false);
  editor.undo();
  expect(editor.document.getXML().documentElement.hasAttribute('count')).toBe(false);
  editor.redo();
  expect(editor.document.getXML().documentElement.getAttribute('count')).toBe('0');
  controls.dispose();
});

it('adjusts integer fields precisely with arrow keys, constraints, and history', () => {
  const { editor, controls, host } = setup();
  editor.document = new ComplexDocument(parseXMLDocument('<doc count="9007199254740993"/>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="doc"><xs:complexType>
      <xs:attribute name="count" use="required"><xs:simpleType><xs:restriction base="xs:integer">
        <xs:minInclusive value="9007199254740993"/><xs:maxInclusive value="9007199254740994"/>
      </xs:restriction></xs:simpleType></xs:attribute></xs:complexType></xs:element></xs:schema>`));
  controls.openAttributes(editor.document.root);
  const input = host.querySelector<HTMLInputElement>('.jigsaw-attribute-panel input[type=text]')!;
  const press = (key: string, extra: KeyboardEventInit = {}) => input.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }));
  expect(press('ArrowUp')).toBe(false);
  expect(input.value).toBe('9007199254740994');
  expect(editor.document.getXML().documentElement.getAttribute('count')).toBe(input.value);
  expect(press('ArrowUp')).toBe(false);
  expect(input.value).toBe('9007199254740994');
  expect(host.querySelector('[role=alert]')!.textContent).toContain('at most');
  expect(press('ArrowDown', { shiftKey: true })).toBe(true);
  expect(input.value).toBe('9007199254740994');
  editor.undo();
  expect(editor.document.getXML().documentElement.getAttribute('count')).toBe('9007199254740993');
  editor.redo();
  expect(editor.document.getXML().documentElement.getAttribute('count')).toBe('9007199254740994');
  controls.dispose();
});

it('keeps the panel open and document focus when the new context has no attributes', () => {
  const { editor, controls, host, paragraph } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'p', name: 'p', attributes: [{ attribute: 'id', name: 'id' }] }]);
  editor.document = new ComplexDocument(parseXMLDocument('<doc><p id="a">hello</p></doc>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="p"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="p"><xs:complexType><xs:simpleContent><xs:extension base="xs:string">
        <xs:attribute name="id" type="xs:string"/></xs:extension></xs:simpleContent></xs:complexType></xs:element>
    </xs:schema>`));
  const child = editor.document.root.firstElementChild;
  controls.openAttributes(child);
  paragraph.tabIndex = 0;
  paragraph.focus();
  controls.setContext(editor.document.root);
  expect(document.activeElement).toBe(paragraph);
  expect(host.querySelector('.jigsaw-attribute-panel')?.textContent).toContain('No attributes available.');
  controls.setContext(child);
  expect(document.activeElement).toBe(paragraph);
  expect(host.querySelector('.jigsaw-attribute-section')?.textContent).toContain('id');
  controls.dispose();
});

it('shows the schema limitation and marked-up shortcuts in localized editor help', () => {
  const { controls, host, documentModel } = setup();
  controls.openAttributes(documentModel.root);
  expect(host.querySelector('.jigsaw-attribute-panel')!.textContent).not.toContain('full XSD validation');
  host.querySelector<HTMLButtonElement>('.jigsaw-attribute-panel [aria-label="Close"]')!.click();
  host.querySelector<HTMLButtonElement>('[aria-label="Editor help"]')!.click();
  let dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  expect(dialog.textContent).toContain(
    'String, integer and boolean values and supported restrictions are checked; full XSD validation is not available.');
  expect(Array.from(dialog.querySelectorAll('dt code'), code => code.textContent)).toContain('Ctrl/Cmd+Enter');
  expect(dialog.querySelectorAll('dt code')).toHaveLength(8);
  dialog.close();
  host.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click();
  dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  const language = dialog.querySelectorAll('select')[1];
  language.value = 'nl';
  language.dispatchEvent(new Event('change'));
  dialog.close();
  host.querySelector<HTMLButtonElement>('[aria-label="Bewerkingshulp"]')!.click();
  dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  expect(dialog.textContent).toContain('volledige XSD-validatie is niet beschikbaar.');
  expect(dialog.querySelectorAll('dt code')).toHaveLength(8);
  controls.dispose();
});

it('opens an exclusive keyboard-accessible choice menu and the owning attributes panel', () => {
  const { editor, controls, host, content, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'count', name: 'Count', values: [{ name: 'Two', value: 2 }, { name: 'Three', value: 3 }] },
  ] }]);
  const field = attributeFields(documentModel.root, editor.nodeConfig).find(value => value.name === 'count')!;
  const opener = document.createElement('button');
  opener.setAttribute('aria-label', 'Edit Count');
  content.append(opener);
  opener.focus();
  const choose = jest.fn();
  controls.openAttributeChoices(documentModel.root, field, opener, choose);
  const menu = host.querySelector<HTMLElement>('[role="menu"]')!;
  expect(opener.getAttribute('aria-expanded')).toBe('true');
  const choices = menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
  expect(choices[0].disabled).toBe(true);
  expect(choices[0].getAttribute('aria-checked')).toBe('true');
  expect(document.activeElement).toBe(choices[1]);
  choices[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  expect(document.activeElement).toBe(choices[2]);
  choices[2].click();
  expect(choose).toHaveBeenCalledWith('3');
  expect(opener.getAttribute('aria-expanded')).toBe('false');
  controls.openAttributeChoices(documentModel.root, field, opener, choose);
  const action = host.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
  action.click();
  expect(host.querySelector('[role="menu"]')).toBeNull();
  expect(host.querySelector<HTMLSelectElement>('.jigsaw-attribute-panel select')?.value).toBe('4');
  controls.dispose();
});

it('toggles configured attribute help as plain text in the panel and choice menu', () => {
  const { editor, controls, host, content, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'count', name: 'Count', help: 'Use <b>whole</b> numbers.',
      values: [{ name: 'Two', value: 2 }, { name: 'Three', value: 3 }] },
    { attribute: 'id', name: 'ID', help: '   ' },
  ] }]);
  controls.openAttributes(documentModel.root);
  const toggle = host.querySelector<HTMLButtonElement>('[aria-label="Help for Count"]')!;
  const help = host.querySelector<HTMLElement>(`#${toggle.getAttribute('aria-controls')}`)!;
  expect(help.hidden).toBe(true);
  expect(host.querySelector('[aria-label="Help for ID"]')).toBeNull();
  toggle.click();
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(help.hidden).toBe(false);
  expect(help.textContent).toBe('Use <b>whole</b> numbers.');
  expect(help.querySelector('b')).toBeNull();
  toggle.click();
  expect(help.hidden).toBe(true);
  host.querySelector<HTMLButtonElement>('.jigsaw-attribute-panel [aria-label="Close"]')!.click();

  const opener = document.createElement('button');
  opener.setAttribute('aria-label', 'Edit Count');
  content.append(opener);
  const field = attributeFields(documentModel.root, editor.nodeConfig).find(value => value.name === 'count')!;
  controls.openAttributeChoices(documentModel.root, field, opener, jest.fn());
  const menu = host.querySelector<HTMLElement>('[role="menu"]')!;
  const menuHelp = menu.querySelector<HTMLButtonElement>('[aria-label="Help"]')!;
  menuHelp.click();
  expect(menuHelp.getAttribute('aria-expanded')).toBe('true');
  expect(menu.querySelector<HTMLElement>('.jigsaw-inline-help')?.textContent).toBe('Use <b>whole</b> numbers.');
  expect(menu.isConnected).toBe(true);
  controls.dispose();
});

it('shows only the targeted element help in its labeled context group', () => {
  const { editor, controls, paragraph, host } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'p', name: 'Paragraph', help: 'Write <steps> here.' },
    { node: 'doc', name: 'Document' }]);
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const menu = host.querySelector<HTMLElement>('.jigsaw-context-menu')!;
  const group = Array.from(menu.querySelectorAll<HTMLElement>('[aria-label="Paragraph"]'))
    .find(item => item.querySelector('[aria-label="Help"]'))!;
  const help = group.querySelector<HTMLButtonElement>('[aria-label="Help"]')!;
  expect(group.querySelector('.jigsaw-vertical-label')?.textContent).toBe('Paragraph');
  expect(group.querySelector('.jigsaw-vertical-label')?.getAttribute('aria-hidden')).toBe('true');
  help.click();
  expect(help.getAttribute('aria-expanded')).toBe('true');
  expect(group.querySelector('.jigsaw-inline-help')?.textContent).toBe('Write <steps> here.');
  expect(group.querySelector('.jigsaw-inline-help steps')).toBeNull();
  expect(menu.querySelector('[aria-label="Document"] [aria-label="Help"]')).toBeNull();
  expect(menu.querySelector('h2, h3, h4')).toBeNull();
  controls.dispose();
});

it('places attributes before applicable section and block movement actions', () => {
  const { editor, controls, paragraph, host, documentModel } = setup();
  jest.spyOn(editor, 'sectionMoveTarget').mockImplementation(action => action === 'indentSection' ? documentModel.root : null);
  jest.spyOn(editor, 'moveBlockTarget').mockImplementation((_context, direction) => direction === 'down' ? documentModel.root : null);
  jest.spyOn(editor, 'editSection').mockReturnValue('boundary');
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const menu = host.querySelector<HTMLElement>('.jigsaw-context-menu')!;
  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role=menuitem]'));
  expect(items.slice(0, 3).map(item => item.getAttribute('aria-label')))
    .toEqual(['Attributes', 'Indent section', 'Move block down']);
  expect(items.some(item => item.getAttribute('aria-label') === 'Outdent section')).toBe(false);
  expect(items.some(item => item.getAttribute('aria-label') === 'Move block up')).toBe(false);
  items[1].click();
  expect(editor.editSection).toHaveBeenCalledWith('indentSection', documentModel.root.firstElementChild);
  expect(editor.emit).toHaveBeenCalledWith('editError', expect.stringContaining('preceding section'));
  controls.dispose();
});

it('starts with applicable movement when no attributes are available', () => {
  const { editor, controls, host, documentModel } = recipeControls('<recipe><title>Food</title></recipe>');
  const content = document.createElement('div');
  const title = document.createElement('p');
  title.dataset.editorNodeId = documentModel.root.firstElementChild.uuid;
  title.setAttribute('contenteditable', 'true');
  content.append(title);
  host.append(content);
  controls.connect(content);
  jest.spyOn(editor, 'sectionMoveTarget').mockReturnValue(null);
  jest.spyOn(editor, 'moveBlockTarget').mockImplementation((_context, direction) => direction === 'up' ? documentModel.root.firstElementChild : null);
  title.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const menu = host.querySelector<HTMLElement>('.jigsaw-context-menu')!;
  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role=menuitem]'));
  expect(items[0].getAttribute('aria-label')).toBe('Move block up');
  expect(items.some(item => item.getAttribute('aria-label') === 'Attributes')).toBe(false);
  expect(items.some(item => item.getAttribute('aria-label') === 'Move block down')).toBe(false);
  controls.dispose();
});

it('labels movement groups with each action’s actual ancestor target', () => {
  const { editor, controls, paragraph, host, documentModel } = setup();
  const child = documentModel.root.firstElementChild;
  jest.spyOn(editor, 'sectionMoveTarget').mockReturnValue(documentModel.root);
  jest.spyOn(editor, 'moveBlockTarget').mockImplementation((_context, direction) =>
    direction === 'up' ? child : documentModel.root);
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const menu = host.querySelector<HTMLElement>('.jigsaw-context-menu')!;
  const section = Array.from(menu.querySelectorAll<HTMLElement>('[role="group"]'))
    .find(group => group.querySelector('[aria-label="Indent section"]'))!;
  const moveUp = Array.from(menu.querySelectorAll<HTMLElement>('[role="group"]'))
    .find(group => group.querySelector('[aria-label="Move block up"]'))!;
  expect(section.getAttribute('aria-label')).toBe('Document');
  expect(section.querySelector('[aria-label="Move block down"]')).not.toBeNull();
  expect(moveUp.getAttribute('aria-label')).toBe('p');
  controls.dispose();
});

it('refuses a context movement if its labeled target changes before activation', () => {
  const { editor, controls, paragraph, host, documentModel } = setup();
  jest.spyOn(editor, 'sectionMoveTarget').mockReturnValue(null);
  const target = jest.spyOn(editor, 'moveBlockTarget').mockImplementation((_context, direction) =>
    direction === 'up' ? documentModel.root.firstElementChild : null);
  const move = jest.spyOn(editor, 'moveBlock');
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  target.mockReturnValue(documentModel.root);
  host.querySelector<HTMLButtonElement>('[role="menuitem"][aria-label="Move block up"]')!.click();
  expect(move).not.toHaveBeenCalled();
  expect(editor.emit).toHaveBeenCalledWith('editError', expect.stringContaining('schema'));
  controls.dispose();
});

it('places localized block movement beside section indentation and updates availability', () => {
  const { editor, controls, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration([
    { node: 'doc', name: 'Document', roles: ['section'] },
    { node: 'p', name: 'Paragraph', roles: ['sectionHeading'] },
  ]);
  const canMove = jest.spyOn(editor, 'canMoveBlock').mockImplementation(direction => direction === 'down');
  const toolbar = document.createElement('jigsaw-editor-toolbar') as EditorToolbar;
  const actions = jest.fn();
  toolbar.addEventListener('jigsaw-toolbar-action', actions);
  toolbar.render(editor, 'nl');
  toolbar.update(editor, documentModel.root.firstElementChild);
  const up = toolbar.querySelector<HTMLButtonElement>('[data-move-block="up"]')!;
  const down = toolbar.querySelector<HTMLButtonElement>('[data-move-block="down"]')!;
  expect(Array.from(up.parentElement!.children).map(element =>
    (element as HTMLElement).dataset.sectionAction ?? (element as HTMLElement).dataset.moveBlock))
    .toEqual(['indentSection', 'outdentSection', 'up', 'down']);
  expect(up.disabled).toBe(true);
  expect(up.getAttribute('aria-label')).toBe('Blok omhoog verplaatsen');
  expect(up.getAttribute('aria-description')).toContain('schema');
  expect(down.disabled).toBe(false);
  down.click();
  expect((actions.mock.calls[0][0] as CustomEvent).detail).toEqual({ type: 'move', direction: 'down' });
  canMove.mockReturnValue(true);
  toolbar.update(editor, documentModel.root.firstElementChild);
  expect(up.disabled).toBe(false);
  expect(up.hasAttribute('aria-description')).toBe(false);
  controls.dispose();
});

it('clears stale action help when the action becomes available', () => {
  const action = document.createElement('button');
  const help = menuActionHelp(action, true);
  help.update('Help for Delete row', 'A spanning cell prevents deletion.');
  help.toggle.click();
  expect(help.content.hidden).toBe(false);
  help.update('Help for Delete row', null);
  expect(help.toggle.hidden).toBe(true);
  expect(help.content.hidden).toBe(true);
  expect(help.toggle.getAttribute('aria-expanded')).toBe('false');
  expect(action.hasAttribute('aria-description')).toBe(false);
});

it('uses labeled selects for restricted integer attributes and preserves unknown values while editing other fields', () => {
  const { editor, controls, host, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'count', name: 'Count', values: [{ name: 'Two', value: 2 }, { name: 'Three', value: 3 }] },
    { attribute: 'id', name: 'Identifier' },
  ] }]);
  controls.openAttributes(documentModel.root, { name: 'count', namespaceURI: null });
  const select = host.querySelector<HTMLSelectElement>('.jigsaw-attribute-panel select')!;
  expect(document.activeElement).toBe(select);
  expect(select.value).toBe('4');
  expect(select.selectedOptions[0].disabled).toBe(true);
  expect(select.textContent).toContain('Two');
  const notice = document.getElementById(select.getAttribute('aria-describedby')!)!;
  expect(notice.textContent).toContain('preserved');
  const inputs = host.querySelectorAll<HTMLInputElement>('.jigsaw-attribute-panel input[type=text]');
  inputs[0].value = 'updated';
  inputs[0].dispatchEvent(new Event('input'));
  expect(editor.document.root.attributes.find(attribute => attribute.name === 'count')?.value).toBe('4');
  select.value = '2';
  select.dispatchEvent(new Event('change'));
  expect(editor.document.root.attributes.find(attribute => attribute.name === 'count')?.value).toBe('2');
  expect(notice.textContent).toBe('');
  controls.dispose();
});

it('offers non-restricting suggestions and a node value picker without changing XML on opening', () => {
  const { editor, controls, host, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'id', name: 'ID', restrictValues: false, values: [{ name: 'Suggested', value: 'suggestion' }] },
  ] }, { node: 'p', name: 'Paragraph', values: [{ name: 'Greeting', value: 'hello' }, { name: 'Farewell', value: 'bye' }] }]);
  controls.openAttributes(documentModel.root);
  expect(host.querySelector('input[list]')).not.toBeNull();
  expect(host.querySelector('datalist option')?.textContent).toBe('Suggested');
  expect(editor.canUndo).toBe(false);
  controls.openAttributes(documentModel.root.firstElementChild);
  const select = host.querySelector<HTMLSelectElement>('.jigsaw-attribute-panel select')!;
  expect(select.value).toBe('hello');
  select.value = 'bye';
  select.dispatchEvent(new Event('change'));
  expect(editor.textValue(documentModel.root.firstElementChild)).toBe('bye');
  editor.undo();
  expect(editor.textValue(editor.document.root.firstElementChild)).toBe('hello');
  controls.dispose();
});

it('orders panel fields by configuration declaration without changing serialized attributes', () => {
  const { editor, controls, host, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'count', name: 'Count' },
    { attribute: 'id', name: 'Identifier' },
  ] }]);
  const before = new XMLSerializer().serializeToString(documentModel.getXML());
  controls.openAttributes(documentModel.root);
  const labels = Array.from(host.querySelectorAll('.jigsaw-attribute-panel .jigsaw-attribute-field-heading > label'))
    .map(label => label.querySelector('span')?.textContent).filter(Boolean);
  expect(labels).toEqual(['Count', 'Identifier', 'note']);
  expect(new XMLSerializer().serializeToString(documentModel.getXML())).toBe(before);
  expect(editor.canUndo).toBe(false);
  controls.dispose();
});

it('preserves present unconfigured attributes through visible edits', () => {
  const { editor, controls, host, documentModel, paragraph } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'count', name: 'Count' },
  ] }]);
  controls.setContext(documentModel.root);
  controls.openAttributes(documentModel.root);
  const panel = host.querySelector<HTMLElement>('.jigsaw-attribute-panel')!;
  expect(panel.querySelectorAll('.jigsaw-attribute-field')).toHaveLength(3);
  expect(panel.textContent).toContain('Count');
  expect(panel.textContent).not.toContain('Identifier');
  const input = panel.querySelector<HTMLInputElement>('input[type=text]')!;
  input.value = '7';
  input.dispatchEvent(new Event('input'));
  let xml = editor.document.getXML().documentElement;
  expect(xml.getAttribute('id')).toBe('99999999999999999999');
  expect(xml.getAttribute('note')).toBe('first\nsecond');
  expect(xml.getAttribute('count')).toBe('7');
  editor.undo();
  expect(editor.document.getXML().documentElement.getAttribute('count')).toBe('4');
  editor.redo();
  xml = editor.document.getXML().documentElement;
  expect(xml.getAttribute('count')).toBe('7');
  expect(xml.getAttribute('note')).toBe('first\nsecond');
  panel.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click();

  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document' }]);
  controls.setContext(editor.document.root);
  expect(host.querySelector<HTMLButtonElement>('[data-action="attributes"]')!.disabled).toBe(false);
  paragraph.dataset.editorNodeId = editor.document.root.firstElementChild.uuid;
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  expect(host.querySelector('[role=menu] [data-context-action="attributes"]')).not.toBeNull();
  expect(host.querySelector('.jigsaw-breadcrumbs [data-context-action="attributes"]')).not.toBeNull();
  controls.dispose();
});

it('groups configured and present attributes while keeping absent unconfigured fields behind one toggle', () => {
  const { editor, controls, host } = setup();
  editor.document = new ComplexDocument(
    parseXMLDocument('<doc equal="default" empty="" secret="kept" locked="read"/>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType>
        <xs:attribute name="configured" type="xs:string"/>
        <xs:attribute name="equal" type="xs:string" default="default"/>
        <xs:attribute name="empty" type="xs:string"/>
        <xs:attribute name="defaulted" type="xs:string" default="default"/>
        <xs:attribute name="optional" type="xs:string"/>
        <xs:attribute name="secret" type="xs:string"/>
        <xs:attribute name="locked" type="xs:string"/>
      </xs:complexType></xs:element></xs:schema>`));
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'configured', name: 'Configured' },
    { attribute: 'secret', name: 'Secret', hidden: true },
    { attribute: 'locked', name: 'Locked', readOnly: true },
  ] }]);
  const before = new XMLSerializer().serializeToString(editor.document.getXML());
  controls.openAttributes(editor.document.root);
  const panel = host.querySelector<HTMLElement>('.jigsaw-attribute-panel')!;
  const main = panel.querySelector<HTMLElement>('form > .jigsaw-attribute-fields:not(.jigsaw-attribute-extra-fields)')!;
  const more = panel.querySelector<HTMLElement>('.jigsaw-attribute-extra-fields')!;
  const toggle = panel.querySelector<HTMLButtonElement>('.jigsaw-attribute-more-toggle')!;
  const section = panel.querySelector<HTMLElement>('.jigsaw-attribute-section')!;
  expect(section.querySelector<HTMLElement>('.jigsaw-vertical-label')!.hidden).toBe(true);
  expect(section.classList.contains('jigsaw-vertical-group')).toBe(false);
  expect(toggle.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  const labels = (container: HTMLElement) => Array.from(container.querySelectorAll('.jigsaw-attribute-field-heading > label span'))
    .map(label => label.textContent);
  expect(labels(main)).toEqual(['Configured', 'Locked', 'equal', 'empty']);
  expect(labels(more)).toEqual(['defaulted', 'optional']);
  expect(more.hidden).toBe(true);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(panel.textContent).not.toContain('Secret');
  expect(new XMLSerializer().serializeToString(editor.document.getXML())).toBe(before);
  expect(editor.canUndo).toBe(false);
  expect(main.querySelector<HTMLInputElement>('[aria-label="Presence of Locked"]')).toBeNull();
  toggle.click();
  expect(more.hidden).toBe(false);
  expect(section.querySelector<HTMLElement>('.jigsaw-vertical-label')!.hidden).toBe(true);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  const presence = more.querySelector<HTMLInputElement>('[aria-label="Presence of defaulted"]')!;
  presence.focus();
  presence.click();
  controls.update();
  expect(main.contains(presence)).toBe(true);
  expect(document.activeElement).toBe(presence);
  expect(editor.document.getXML().documentElement.getAttribute('defaulted')).toBe('');
  editor.undo();
  controls.update();
  expect(more.contains(presence)).toBe(true);
  expect(editor.document.getXML().documentElement.hasAttribute('defaulted')).toBe(false);
  editor.redo();
  controls.update();
  expect(main.contains(presence)).toBe(true);
  expect(editor.document.getXML().documentElement.getAttribute('defaulted')).toBe('');
  expect(editor.document.getXML().documentElement.getAttribute('secret')).toBe('kept');
  controls.dispose();
});

it('toggles unconfigured fields in every ancestor section together', () => {
  const { editor, controls, host } = setup();
  editor.document = new ComplexDocument(parseXMLDocument('<root><child/></root>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="root"><xs:complexType><xs:sequence><xs:element ref="child"/></xs:sequence>
        <xs:attribute name="rootOptional" type="xs:string"/></xs:complexType></xs:element>
      <xs:element name="child"><xs:complexType><xs:attribute name="childOptional" type="xs:string"/>
      </xs:complexType></xs:element></xs:schema>`));
  editor.nodeConfig = new NodeConfiguration([]);
  controls.openAttributes(editor.document.root.firstElementChild);
  const panel = host.querySelector<HTMLElement>('.jigsaw-attribute-panel')!;
  const groups = Array.from(panel.querySelectorAll<HTMLElement>('.jigsaw-attribute-extra-fields'));
  const sections = Array.from(panel.querySelectorAll<HTMLElement>('.jigsaw-attribute-section'));
  expect(groups).toHaveLength(2);
  expect(sections.map(section => section.querySelector('.jigsaw-vertical-label')?.textContent)).toEqual(['child', 'root']);
  expect(sections.every(section => section.querySelector('.jigsaw-vertical-label')?.getAttribute('aria-hidden') === 'true')).toBe(true);
  expect(sections.every(section => section.hidden)).toBe(true);
  expect(groups.every(group => group.hidden)).toBe(true);
  expect(panel.querySelectorAll('.jigsaw-attribute-more-toggle')).toHaveLength(1);
  const toggle = panel.querySelector<HTMLButtonElement>('.jigsaw-attribute-more-toggle')!;
  toggle.click();
  expect(groups.every(group => !group.hidden)).toBe(true);
  expect(sections.every(section => !section.hidden)).toBe(true);
  controls.update();
  expect(groups.every(group => !group.hidden)).toBe(true);
  toggle.click();
  expect(groups.every(group => group.hidden)).toBe(true);
  expect(sections.every(section => section.hidden)).toBe(true);
  controls.dispose();
});

it('updates grouping labels with the number of visible sections without replacing focused fields', () => {
  const { editor, controls, host } = setup();
  editor.document = new ComplexDocument(parseXMLDocument('<root actual=""><child/></root>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="root"><xs:complexType><xs:sequence><xs:element ref="child"/></xs:sequence>
        <xs:attribute name="actual" type="xs:string"/></xs:complexType></xs:element>
      <xs:element name="child"><xs:complexType><xs:attribute name="optional" type="xs:string"/>
      </xs:complexType></xs:element></xs:schema>`));
  editor.nodeConfig = new NodeConfiguration([]);
  controls.openAttributes(editor.document.root.firstElementChild);
  const panel = host.querySelector<HTMLElement>('.jigsaw-attribute-panel')!;
  const sections = Array.from(panel.querySelectorAll<HTMLElement>('.jigsaw-attribute-section'));
  const labels = sections.map(section => section.querySelector<HTMLElement>('.jigsaw-vertical-label')!);
  const input = panel.querySelector<HTMLInputElement>('input[type="text"]:not(:disabled)')!;
  const toggle = panel.querySelector<HTMLButtonElement>('.jigsaw-attribute-more-toggle')!;
  expect(sections.map(section => section.hidden)).toEqual([true, false]);
  expect(labels.every(label => label.hidden)).toBe(true);
  input.focus();
  toggle.click();
  expect(sections.every(section => !section.hidden)).toBe(true);
  expect(labels.every(label => !label.hidden)).toBe(true);
  expect(sections.every(section => section.classList.contains('jigsaw-vertical-group'))).toBe(true);
  expect(document.activeElement).toBe(input);
  toggle.click();
  expect(labels.every(label => label.hidden)).toBe(true);
  expect(document.activeElement).toBe(input);
  controls.update();
  expect(labels.every(label => label.hidden)).toBe(true);
  controls.dispose();
});

it('offers a focusable toggle when all available attributes are unconfigured and absent', () => {
  const { editor, controls, host } = setup();
  editor.document = new ComplexDocument(parseXMLDocument('<doc/>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:attribute name="optional" type="xs:string"/>
      </xs:complexType></xs:element></xs:schema>`));
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document' }]);
  controls.setContext(editor.document.root);
  expect(host.querySelector<HTMLButtonElement>('[data-action="attributes"]')!.disabled).toBe(false);
  controls.openAttributes(editor.document.root);
  const toggle = host.querySelector<HTMLButtonElement>('.jigsaw-attribute-more-toggle')!;
  expect(toggle.hidden).toBe(false);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(toggle);
  expect(toggle.textContent).toBe('More attributes');
  controls.dispose();
});

it('opens find with editor shortcuts, leaves IME and dialog fields alone, and restores toolbar focus', () => {
  const { controls, host, paragraph } = setup();
  const press = (target: HTMLElement, key: string, extra: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  paragraph.focus();
  const range = document.createRange();
  range.setStart(paragraph.firstChild!, 2); range.collapse(true);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
  expect(press(paragraph, 'f', { ctrlKey: true, isComposing: true })).toBe(false);
  expect(host.querySelector('dialog[open]')).toBeNull();
  expect(press(paragraph, 'F10', { altKey: true })).toBe(true);
  const toolbarMenu = host.querySelector<HTMLElement>('.jigsaw-brand-menu summary')!;
  expect(document.activeElement).toBe(toolbarMenu);
  expect(press(toolbarMenu, 'Escape')).toBe(true);
  expect(document.activeElement).toBe(paragraph);
  expect(document.getSelection()!.anchorOffset).toBe(2);
  expect(press(paragraph, 'f', { metaKey: true })).toBe(true);
  const find = host.querySelector<HTMLInputElement>('dialog[open] input')!;
  expect(document.activeElement).toBe(find);
  expect(press(find, 'Enter', { ctrlKey: true })).toBe(false);
  expect(press(find, 'f', { ctrlKey: true })).toBe(false);
  controls.dispose();
});

it('dispatches only configured list and strikethrough shortcuts without Alt/browser combinations', () => {
  const { controls, editor, paragraph } = setup();
  const block = jest.spyOn(editor, 'convertBlock').mockReturnValue(true);
  const inline = jest.spyOn(editor, 'applyInline').mockReturnValue(true);
  const press = (code: string, extra: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'x', code, ctrlKey: true, shiftKey: true,
      bubbles: true, cancelable: true, ...extra });
    paragraph.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(press('KeyX')).toBe(false);
  editor.nodeConfig = new NodeConfiguration({ nodes: [
    { node: 'p', name: 'P', roles: ['strikethrough'] },
    { node: 'doc', name: 'Document', roles: ['bulletList', 'orderedList'] },
  ] });
  expect(press('KeyX', { altKey: true })).toBe(false);
  expect(press('KeyX')).toBe(true);
  expect(inline).toHaveBeenCalledWith('strikethrough');
  expect(press('Digit8')).toBe(true);
  expect(block).toHaveBeenCalledWith('bulletList', editor.document.root);
  expect(press('Digit7', { ctrlKey: false, metaKey: true })).toBe(true);
  expect(block).toHaveBeenCalledWith('orderedList', editor.document.root);
  controls.dispose();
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
  openMenu(host.querySelector<HTMLDetailsElement>('.jigsaw-breadcrumbs details')!);
  const insert = Array.from(host.querySelectorAll<HTMLButtonElement>('.jigsaw-breadcrumbs button'))
    .find((button) => button.textContent === 'p')!;
  insert.click();
  expect(editor.insertChild).toHaveBeenCalledWith(editor.document.root, 'p');
  controls.dispose();
});

it('shows icons alongside the logo menu labels', () => {
  const { controls, host } = setup();
  const items = Array.from(host.querySelectorAll('.jigsaw-brand-menu .jigsaw-menu-actions button'));
  expect(items.map((item) => item.textContent)).toEqual(['Settings', 'Editor help', 'Document info', 'About']);
  expect(items.every((item) => item.querySelector('svg[aria-hidden="true"]'))).toBe(true);
  controls.dispose();
});

it('matches the branded About layout and focuses the close control', () => {
  const { controls, host } = setup();
  host.querySelector<HTMLButtonElement>('.jigsaw-brand-menu [aria-label="About"]')!.click();
  const dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  expect(dialog.getAttribute('aria-label')).toBe('About JigsawXML');
  expect(dialog.querySelector('header')).toBeNull();
  expect(dialog.querySelectorAll('h3')).toHaveLength(1);
  expect(dialog.querySelector('.jigsaw-about-version')?.textContent).toBe(`Version ${version}`);
  const image = dialog.querySelector('img')!;
  expect(image.alt).toBe('Front Crafter');
  expect([image.width, image.height]).toEqual([56, 56]);
  expect(dialog.textContent).toContain('Created by Front Crafter');
  const link = dialog.querySelector<HTMLAnchorElement>('a')!;
  expect(link.href).toBe('https://github.com/Soesah/JigsawXML');
  expect(link.rel).toBe('noopener noreferrer');
  expect(document.activeElement).toBe(dialog.querySelector('[aria-label="Close"]'));
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  expect(dialog.isConnected).toBe(false);
  controls.dispose();
});

it.each([['https://example.com/project', 2], ['javascript:alert(1)', 1]])(
  'retains the repository link and safely handles the project URL %s', (url, linkCount) => {
    const { controls, host } = setup();
    controls.setProjectUrl(url);
    host.querySelector<HTMLButtonElement>('.jigsaw-brand-menu [aria-label="About"]')!.click();
    expect(host.querySelectorAll('.jigsaw-about-content a')).toHaveLength(linkCount);
    controls.dispose();
  },
);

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

it('keeps Settings checkboxes in labeled rows and applies their values immediately', () => {
  const { controls, host, content } = setup();
  host.querySelector<HTMLButtonElement>('.jigsaw-brand-menu [aria-label="Settings"]')!.click();
  const dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  expect(document.activeElement).toBe(dialog.querySelector('select'));
  const rows = Array.from(dialog.querySelectorAll<HTMLLabelElement>('.jigsaw-checkbox-label'));
  expect(rows).toHaveLength(2);
  expect(rows.every((label) => label.querySelector('span') && label.querySelector('input[type=checkbox]'))).toBe(true);
  rows[0].querySelector('input')!.click();
  expect(content.spellcheck).toBe(false);
  rows[1].querySelector('input')!.click();
  expect(host.querySelector('.jigsaw-breadcrumbs .jigsaw-word-count')?.textContent).toContain('Words: 1');
  expect(host.querySelector('.jigsaw-status')?.textContent).toBe('');
  controls.dispose();
});

it('restores viewport layout on exit and reports failed requests', () => {
  const { controls, host, editor } = setup();
  host.showPopover = jest.fn();
  controls.relocalize();
  const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const toggle = () => host.querySelector<HTMLButtonElement>('[data-action="viewport"]')!;
  try {
    expect(toggle().disabled).toBe(false);
    expect(toggle().parentElement?.lastElementChild).toBe(toggle());
    expect(toggle().parentElement?.parentElement?.lastElementChild).toBe(toggle().parentElement);
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    const enterIcon = toggle().querySelector('path')?.getAttribute('d');
    toggle().click();
    expect(host.hasAttribute('data-jigsaw-viewport')).toBe(true);
    expect(host.previousElementSibling?.getAttribute('aria-hidden')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('Exit fullscreen');
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(toggle().querySelector('path')?.getAttribute('d')).not.toBe(enterIcon);
    controls.relocalize();
    expect(toggle().getAttribute('aria-label')).toBe('Exit fullscreen');
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    toggle().click();
    expect(host.hasAttribute('data-jigsaw-viewport')).toBe(false);
    expect(host.previousElementSibling).toBeNull();
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(toggle().querySelector('path')?.getAttribute('d')).toBe(enterIcon);
    expect(scroll).toHaveBeenCalled();
    host.showPopover = jest.fn(() => { throw new Error('Permission denied'); });
    toggle().click();
    expect(editor.emit).toHaveBeenCalledWith('editError', expect.objectContaining({
      message: 'Could not enter fullscreen. Permission denied',
    }));
    expect(toggle().getAttribute('aria-label')).toBe('Enter fullscreen');
  } finally {
    controls.dispose();
    scroll.mockRestore();
  }
});

it('does not replace a host-owned popover', () => {
  const { controls, host } = setup();
  host.showPopover = jest.fn();
  host.setAttribute('popover', 'auto');
  controls.relocalize();
  const toggle = host.querySelector<HTMLButtonElement>('[data-action="viewport"]')!;
  expect(toggle.disabled).toBe(true);
  expect(toggle.getAttribute('aria-description')).toContain('unavailable');
  controls.dispose();
  expect(host.getAttribute('popover')).toBe('auto');
});

it('localizes both fullscreen action labels while retaining the current state', () => {
  const { controls, host } = setup();
  host.showPopover = jest.fn();
  controls.relocalize();
  const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
  host.querySelector<HTMLButtonElement>('[data-action="viewport"]')!.click();
  host.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click();
  const language = host.querySelectorAll<HTMLSelectElement>('dialog[open] select')[1];
  language.value = 'nl';
  language.dispatchEvent(new Event('change'));
  expect(host.querySelector<HTMLButtonElement>('[data-action="viewport"]')!.getAttribute('aria-label'))
    .toBe('Volledig scherm sluiten');
  host.querySelector<HTMLButtonElement>('dialog[open] [aria-label="Sluiten"]')!.click();
  host.querySelector<HTMLButtonElement>('[data-action="viewport"]')!.click();
  expect(host.querySelector<HTMLButtonElement>('[data-action="viewport"]')!.getAttribute('aria-label'))
    .toBe('Volledig scherm openen');
  controls.dispose();
  scroll.mockRestore();
});

it('cleans up viewport mode when controls are disposed', () => {
  const { controls, host } = setup();
  host.showPopover = jest.fn();
  controls.relocalize();
  const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
  host.querySelector<HTMLButtonElement>('[data-action="viewport"]')!.click();
  controls.dispose();
  expect(host.previousElementSibling).toBeNull();
  expect(host.hasAttribute('popover')).toBe(false);
  expect(host.hasAttribute('data-jigsaw-viewport')).toBe(false);
  scroll.mockRestore();
});

it('updates localized word count in the breadcrumb bar without losing focused menus or save status', () => {
  const { controls, editor, documentModel, host } = setup();
  const count = host.querySelector<HTMLElement>('.jigsaw-breadcrumbs .jigsaw-word-count')!;
  expect(count.hidden).toBe(true);
  host.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click();
  const settings = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  settings.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1].click();
  expect(count.hidden).toBe(false);
  expect(count.textContent).toBe('Words: 1');
  expect(count.getAttribute('aria-live')).toBe('polite');
  expect(count.getAttribute('aria-atomic')).toBe('true');
  const language = settings.querySelectorAll('select')[1];
  language.value = 'nl'; language.dispatchEvent(new Event('change'));
  expect(count.textContent).toBe('Woorden: 1');
  settings.querySelector<HTMLButtonElement>('[aria-label="Sluiten"]')!.click();
  const summary = host.querySelector<HTMLElement>('.jigsaw-breadcrumbs summary')!;
  summary.focus();
  editor.replaceAllText('hello', 'hello world');
  controls.update();
  expect(count.textContent).toBe('Woorden: 2');
  expect(document.activeElement).toBe(summary);
  expect(host.querySelector('.jigsaw-breadcrumbs .jigsaw-word-count')).toBe(count);
  controls.setSaveStatus('saving');
  expect(host.querySelector('.jigsaw-status')?.textContent).toBe('Bezig met opslaan');
  expect(count.textContent).toBe('Woorden: 2');
  host.querySelector<HTMLButtonElement>('[aria-label="Instellingen"]')!.focus();
  controls.setContext(documentModel.root.firstElementChild);
  expect(host.querySelector('.jigsaw-breadcrumbs [aria-current]')?.textContent).toBe('p');
  expect(host.querySelector('.jigsaw-breadcrumbs .jigsaw-word-count')).toBe(count);
  expect(count.textContent).toBe('Woorden: 2');
  host.querySelector<HTMLButtonElement>('[aria-label="Instellingen"]')!.click();
  host.querySelectorAll<HTMLInputElement>('dialog[open] input[type=checkbox]')[1].click();
  expect(count.hidden).toBe(true);
  expect(count.textContent).toBe('');
  controls.dispose();
});

it('keeps Find checkboxes and grouped actions functional', () => {
  const { controls, editor, host } = setup();
  host.querySelector<HTMLButtonElement>('[aria-label="Find and replace"]')!.click();
  const dialog = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  const [find, replacement] = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type=text]'));
  expect(document.activeElement).toBe(find);
  find.value = 'HELLO'; find.dispatchEvent(new Event('input'));
  expect(dialog.querySelector('[role=status]')?.textContent).toContain('1 matches');
  const checkbox = dialog.querySelector<HTMLInputElement>('.jigsaw-checkbox-label input')!;
  expect(checkbox.parentElement?.querySelector('span')?.textContent).toBe('Match case');
  checkbox.click();
  expect(dialog.querySelector('[role=status]')?.textContent).toContain('0 matches');
  checkbox.click();
  replacement.value = 'World';
  const actions = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.jigsaw-dialog-buttons button'));
  expect(actions.map((button) => button.textContent)).toEqual(['Find next', 'Replace', 'Replace all']);
  actions[2].click();
  expect(new XMLSerializer().serializeToString(editor.document.getXML())).toContain('<p>World</p>');
  controls.dispose();
});

it('uses Document info consistently in the menu and dialog while retaining Dutch labels', () => {
  const { controls, host } = setup();
  host.querySelector<HTMLButtonElement>('[aria-label="Document info"]')!.click();
  const dialog = host.querySelector('dialog[open]')!;
  expect(dialog.getAttribute('aria-label')).toBe('Document info');
  expect(dialog.querySelector('table caption')?.textContent).toBe('Block-level nodes');
  expect(Array.from(dialog.querySelectorAll('thead th')).map(cell => [cell.textContent, cell.getAttribute('scope')]))
    .toEqual([['Node', 'col'], ['XML name', 'col'], ['Count', 'col']]);
  expect(dialog.querySelector('tbody tr')?.textContent).toBe('pp1');
  expect(dialog.querySelector('tfoot')?.textContent).toBe('Total1');
  expect(dialog.textContent).toContain('Words: 1');
  expect(dialog.textContent).not.toContain('Heading outline');
  host.querySelector<HTMLButtonElement>('dialog[open] [aria-label="Close"]')!.click();
  host.querySelector<HTMLButtonElement>('[aria-label="Settings"]')!.click();
  const language = host.querySelectorAll<HTMLSelectElement>('dialog[open] select')[1];
  language.value = 'nl'; language.dispatchEvent(new Event('change'));
  expect(host.querySelector('[aria-label="Documentinformatie"]')).not.toBeNull();
  host.querySelector<HTMLButtonElement>('dialog[open] [aria-label="Sluiten"]')!.click();
  host.querySelector<HTMLButtonElement>('[aria-label="Documentinformatie"]')!.click();
  expect(host.querySelector('dialog[open] caption')?.textContent).toBe('Blokniveau-elementen');
  expect(host.querySelector('dialog[open] thead')?.textContent).toBe('ElementXML-naamAantal');
  expect(host.querySelector('dialog[open] tfoot')?.textContent).toBe('Totaal1');
  expect(host.querySelector('dialog[open]')?.textContent).toContain('Woorden: 1');
  controls.dispose();
});

it('shows configured node instructions above document counts, not in editor help', () => {
  const { editor, controls, host } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'p', name: 'Paragraph', help: 'Write <steps> here.' }]);
  host.querySelector<HTMLButtonElement>('[aria-label="Document info"]')!.click();
  const info = host.querySelector<HTMLDialogElement>('dialog[open]')!;
  expect(info.textContent!.indexOf('Write <steps> here.')).toBeLessThan(info.textContent!.indexOf('Words:'));
  expect(info.querySelector('dl')?.textContent).toBe('ParagraphWrite <steps> here.');
  expect(info.querySelector('steps')).toBeNull();
  info.close();
  host.querySelector<HTMLButtonElement>('[aria-label="Editor help"]')!.click();
  expect(host.querySelector('dialog[open]')?.textContent).not.toContain('Write <steps> here.');
  controls.dispose();
});

it('announces edit warnings without moving focus and dismisses them after exactly two seconds', () => {
  jest.useFakeTimers();
  const { controls, host, paragraph } = setup();
  paragraph.focus();
  controls.showError('This edit is not allowed.');
  const toast = host.querySelector<HTMLElement>('.jigsaw-edit-notification')!;
  expect(toast.dataset.severity).toBe('warning');
  expect(toast.getAttribute('role')).toBe('status');
  expect(toast.getAttribute('aria-live')).toBe('polite');
  expect(toast.getAttribute('aria-atomic')).toBe('true');
  expect(toast.textContent).toContain('Edit not allowed: This edit is not allowed.');
  expect(document.activeElement).toBe(paragraph);
  jest.advanceTimersByTime(1999);
  expect(toast.textContent).not.toBe('');
  jest.advanceTimersByTime(1);
  expect(toast.textContent).toBe('');
  controls.dispose();
  jest.useRealTimers();
});

it('restarts notification timers, distinguishes failures and cleans up on disposal', () => {
  jest.useFakeTimers();
  const { controls, host } = setup();
  const toast = host.querySelector<HTMLElement>('.jigsaw-edit-notification')!;
  controls.showError('A blocked edit.');
  jest.advanceTimersByTime(1000);
  controls.showError('Clipboard unavailable.', 'error');
  expect(toast.dataset.severity).toBe('error');
  expect(toast.getAttribute('role')).toBe('alert');
  expect(toast.getAttribute('aria-live')).toBe('assertive');
  expect(toast.textContent).toContain('Edit failed: Clipboard unavailable.');
  jest.advanceTimersByTime(1000);
  expect(toast.textContent).not.toBe('');
  jest.advanceTimersByTime(1000);
  expect(toast.textContent).toBe('');
  controls.showError('Another edit.');
  controls.showError('');
  expect(toast.textContent).toBe('');
  expect(jest.getTimerCount()).toBe(0);
  controls.showError('Last edit.');
  controls.dispose();
  expect(toast.textContent).toBe('');
  expect(jest.getTimerCount()).toBe(0);
  jest.useRealTimers();
});

it('labels attributes and protects values containing line breaks', () => {
  const { controls, host, documentModel } = setup();
  controls.openAttributes(documentModel.root);
  const labels = Array.from(host.querySelectorAll<HTMLLabelElement>('.jigsaw-attribute-panel label'));
  const identifier = labels.find((label) => label.textContent?.includes('Identifier'))!;
  const note = labels.find((label) => label.textContent?.includes('note'))!;
  expect((identifier.control as HTMLInputElement).value).toBe('99999999999999999999');
  expect((note.control as HTMLInputElement).value).toBe('first\\nsecond');
  expect((note.control as HTMLInputElement).disabled).toBe(true);
  const paste = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'a\nb' } });
  identifier.control!.dispatchEvent(paste);
  expect(paste.defaultPrevented).toBe(true);
  expect(host.querySelector('.jigsaw-attribute-panel [role=alert]')?.textContent).toContain('line breaks');
  controls.dispose();
});

it('applies valid attributes immediately, rejects incomplete values and retains undo', () => {
  const { controls, editor, host, documentModel } = setup();
  controls.openAttributes(documentModel.root);
  const panel = host.querySelector<HTMLElement>('.jigsaw-attribute-panel')!;
  expect(host.hasAttribute('data-attributes-open')).toBe(true);
  expect(panel.getAttribute('role')).toBe('dialog');
  expect(panel.querySelector('button[type=submit]')).toBeNull();
  expect(panel.textContent).not.toContain('Cancel');
  const count = Array.from(panel.querySelectorAll<HTMLLabelElement>('label'))
    .find((label) => label.textContent?.includes('count'))!.control as HTMLInputElement;
  const current = () => editor.document.root.attributes.find((attribute) => attribute.name === 'count')?.value;
  count.value = '5'; count.dispatchEvent(new Event('input', { bubbles: true }));
  expect(current()).toBe('5');
  expect(document.activeElement).toBe(count);
  expect(editor.emit).toHaveBeenCalledWith('changedDocument', expect.anything());
  count.value = '-'; count.dispatchEvent(new Event('input', { bubbles: true }));
  expect(current()).toBe('5');
  expect(panel.querySelector('[role=alert]')?.textContent).toContain('integer');
  const identifier = Array.from(panel.querySelectorAll<HTMLLabelElement>('label'))
    .find((label) => label.textContent?.includes('Identifier'))!.control as HTMLInputElement;
  identifier.value = 'changed'; identifier.dispatchEvent(new Event('input', { bubbles: true }));
  expect(editor.document.root.attributes.find((attribute) => attribute.name === 'id')?.value).toBe('changed');
  expect(panel.querySelector('[role=alert]')?.textContent).toContain('integer');
  count.value = '6'; count.dispatchEvent(new Event('input', { bubbles: true }));
  expect(current()).toBe('6');
  expect(panel.querySelector('[role=alert]')?.textContent).toBe('');
  count.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(host.querySelector('.jigsaw-attribute-panel')).toBeNull();
  expect(host.hasAttribute('data-attributes-open')).toBe(false);
  expect(current()).toBe('6');
  editor.undo();
  expect(current()).toBe('5');
  controls.dispose();
});

it('offers ancestor attribute actions but not actions for ineligible elements', () => {
  const { controls, documentModel, paragraph, host } = setup();
  controls.setContext(documentModel.root.firstElementChild);
  const current = host.querySelector('.jigsaw-breadcrumbs [aria-current]')!;
  expect(current.closest('details')?.textContent).toContain('Attributes');
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const groups = Array.from(host.querySelectorAll('[role=menu] [role=group]'));
  expect(groups.find((group) => group.getAttribute('aria-label') === 'p')?.textContent).toContain('Attributes');
  expect(host.querySelectorAll('[role=menu] [data-context-action="attributes"]')).toHaveLength(1);
  controls.dispose();
});

it('toggles the attribute panel and reopens it for the current context', () => {
  const { controls, documentModel, host } = setup();
  const toggle = host.querySelector<HTMLButtonElement>('[data-action="attributes"]')!;
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  toggle.click();
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(host.querySelector('.jigsaw-attribute-panel')?.textContent).toContain('Identifier');
  toggle.click();
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(host.querySelector('.jigsaw-attribute-panel')).toBeNull();
  controls.setContext(documentModel.root.firstElementChild);
  expect(toggle.disabled).toBe(false);
  toggle.click();
  expect(host.querySelector('.jigsaw-attribute-panel')?.textContent).toContain('Identifier');
  toggle.click();
  controls.setContext(documentModel.root);
  expect(toggle.disabled).toBe(false);
  toggle.click();
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  controls.setContext(documentModel.root.firstElementChild);
  expect(toggle.disabled).toBe(false);
  toggle.click();
  expect(toggle.disabled).toBe(false);
  controls.dispose();
});

it('disables the toolbar action when no eligible ancestor exists', () => {
  const { editor, controls, host } = setup();
  editor.document = new ComplexDocument(parseXMLDocument('<empty/>'), parseXMLDocument(
    '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="empty" type="xs:string"/></xs:schema>'));
  controls.setContext(editor.document.root);
  expect(host.querySelector<HTMLButtonElement>('[data-action="attributes"]')!.disabled).toBe(true);
  controls.dispose();
});

it('refuses an ancestor action whose target is no longer live', () => {
  const { editor, controls, documentModel, paragraph, host } = setup();
  controls.setContext(documentModel.root.firstElementChild);
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const action = host.querySelector<HTMLButtonElement>('[role=menu] [data-context-action="attributes"]')!;
  editor.document = new ComplexDocument(parseXMLDocument('<doc id="new"><p>hello</p></doc>'), parseXMLDocument(schema));
  action.click();
  expect(host.querySelector('.jigsaw-attribute-panel')).toBeNull();
  expect(editor.emit).toHaveBeenCalledWith('editError', expect.stringContaining('no longer available'));
  controls.dispose();
});

it('omits the block selector while keeping eligible formatting controls', () => {
  const { editor, controls, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration({ nodes: [
    { node: 'p', name: 'P', roles: ['bold', 'paragraph', 'heading1', 'bulletList'] },
    { node: 'missing', name: 'Missing', roles: ['italic'] },
    { node: 'p', name: 'Other', namespaceURI: 'urn:other', roles: ['underline'] },
    { node: 'doc', name: 'Document', roles: ['heading2'] },
  ] });
  editor.canApplyInline = jest.fn(() => false);
  editor.isInlineActive = jest.fn(() => false);
  editor.canConvertBlock = jest.fn((_role, context) => context === documentModel.root.firstElementChild);
  const toolbar = document.createElement('jigsaw-editor-toolbar') as EditorToolbar;
  toolbar.render(editor, 'en');
  toolbar.update(editor, documentModel.root);
  expect(toolbar.querySelector<HTMLButtonElement>('[data-inline="bold"]')?.disabled).toBe(true);
  expect(toolbar.querySelector('[data-inline="italic"]')).toBeNull();
  expect(toolbar.querySelector('[data-inline="underline"]')).toBeNull();
  expect(toolbar.querySelector('[data-block="heading2"]')).toBeNull();
  expect(toolbar.querySelector('[data-block="paragraph"]')).toBeNull();
  expect(toolbar.querySelector('[data-list]')).toBeNull();
  expect(toolbar.querySelector('[data-action="block-style"]')).toBeNull();
  toolbar.update(editor, documentModel.root.firstElementChild);
  expect(toolbar.querySelector('[data-action="block-style"]')).toBeNull();
  controls.dispose();
});

it('omits the block selector when paragraph is the only mapped block role', () => {
  const { editor, controls, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration({ nodes: [{ node: 'p', name: 'P', roles: ['paragraph'] }] });
  const toolbar = document.createElement('jigsaw-editor-toolbar') as EditorToolbar;
  toolbar.render(editor, 'en');
  toolbar.update(editor, documentModel.root.firstElementChild);
  expect(toolbar.querySelector('[data-action="block-style"]')).toBeNull();
  controls.dispose();
});

it('omits repeated table context help but retains specific failure explanations', () => {
  const { editor, controls, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration({ nodes: [
    { node: 'table', name: 'Table', roles: ['table'] },
    { node: 'head', name: 'Head', roles: ['tableHeader'] },
    { node: 'body', name: 'Body', roles: ['tableBody'] },
    { node: 'row', name: 'Row', roles: ['tableRow'] },
    { node: 'th', name: 'Header cell', roles: ['tableHeaderCell'] },
    { node: 'td', name: 'Cell', roles: ['tableCell'] },
  ] });
  editor.tableFailure = jest.fn(action => action === 'insert' ? null : 'context');
  const toolbar = document.createElement('jigsaw-editor-toolbar') as EditorToolbar;
  toolbar.render(editor, 'en');
  toolbar.update(editor, documentModel.root);
  expect(editor.tableFailure).not.toHaveBeenCalled();
  openMenu(toolbar.querySelector<HTMLDetailsElement>('[data-action="table"]')!);
  const tableGroups = toolbar.querySelectorAll<HTMLElement>('[data-action="table"] > .jigsaw-menu-actions > .jigsaw-context-group');
  expect(tableGroups).toHaveLength(3);
  expect(tableGroups[1].getAttribute('aria-label')).toBe('Row actions');
  expect(tableGroups[2].getAttribute('aria-label')).toBe('Column actions');
  expect(Array.from(toolbar.querySelectorAll<HTMLButtonElement>('[data-table-action]'))
    .every(control => control.querySelector('svg[aria-hidden="true"]'))).toBe(true);
  expect(toolbar.querySelector('[data-group="history"] [aria-label="Find and replace"]')).toBeNull();
  expect(toolbar.querySelector('[data-group="search"] [aria-label="Find and replace"]')).not.toBeNull();
  const row = toolbar.querySelector<HTMLButtonElement>('[data-table-action="deleteRow"]')!;
  const help = row.parentElement!.querySelector<HTMLButtonElement>('.jigsaw-help-toggle')!;
  expect(row.disabled).toBe(true);
  expect(help.hidden).toBe(true);
  expect(row.title).not.toContain('Place the cursor');
  expect(row.hasAttribute('aria-description')).toBe(false);

  editor.tableFailure = jest.fn(action => action === 'deleteRow' ? 'spans' : null);
  toolbar.update(editor, documentModel.root);
  expect(help.hidden).toBe(false);
  expect(row.getAttribute('aria-description')).toContain('spanning cells');
  help.click();
  expect(row.parentElement!.querySelector('.jigsaw-inline-help')?.textContent).toContain('spanning cells');
  controls.dispose();
});

it('explains why an active list cannot be converted', () => {
  const { editor, controls, documentModel } = setup();
  editor.nodeConfig = new NodeConfiguration({ nodes: [
    { node: 'p', name: 'P', roles: ['listItem'] }, { node: 'p', name: 'List', roles: ['bulletList'] },
  ] });
  editor.canConvertBlock = jest.fn(() => false);
  editor.isListActive = jest.fn(() => true);
  const toolbar = document.createElement('jigsaw-editor-toolbar') as EditorToolbar;
  toolbar.render(editor, 'nl');
  toolbar.update(editor, documentModel.root.firstElementChild);
  const toggle = toolbar.querySelector<HTMLButtonElement>('[data-list="bulletList"]')!;
  expect(toggle.disabled).toBe(true);
  expect(toggle.getAttribute('aria-pressed')).toBe('true');
  expect(toggle.getAttribute('aria-description')).toContain('zonder inhoud te verliezen');
  controls.dispose();
});

it('plans only opened breadcrumb table actions and refreshes their disabled reasons on reopening', () => {
  const { editor, controls, host } = setup();
  editor.document = new ComplexDocument(parseXMLDocument('<doc><table><body><row><td>Cell</td></row></body></table></doc>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="table"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="table"><xs:complexType><xs:sequence>
        <xs:element ref="head" minOccurs="0"/><xs:element ref="body"/>
      </xs:sequence></xs:complexType></xs:element>
      ${['head', 'body'].map(name => `<xs:element name="${name}"><xs:complexType><xs:sequence>
        <xs:element ref="row" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>`).join('')}
      <xs:element name="row"><xs:complexType><xs:choice maxOccurs="unbounded">
        <xs:element ref="th"/><xs:element ref="td"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="th" type="xs:string"/><xs:element name="td" type="xs:string"/>
    </xs:schema>`));
  editor.nodeConfig = new NodeConfiguration({ nodes: [
    { node: 'table', name: 'Table', roles: ['table'] },
    { node: 'head', name: 'Head', roles: ['tableHeader'] },
    { node: 'body', name: 'Body', roles: ['tableBody'] },
    { node: 'row', name: 'Row', roles: ['tableRow'] },
    { node: 'th', name: 'Header cell', roles: ['tableHeaderCell'] },
    { node: 'td', name: 'Cell', roles: ['tableCell'] },
  ] });
  editor.getInsertableNames.mockReturnValue([]);
  const failure = jest.spyOn(editor, 'tableFailure').mockImplementation(action => action === 'deleteColumn' ? 'spans' : null);
  const execute = jest.spyOn(editor, 'editTable').mockReturnValue(null);
  const row = editor.document.root.firstElementChild.firstElementChild.firstElementChild;
  const cell = row.firstElementChild;
  controls.setContext(cell);
  for (let index = 0; index < 5; index++) controls.update();
  expect(failure).not.toHaveBeenCalled();
  const menus = Array.from(host.querySelectorAll<HTMLDetailsElement>('.jigsaw-breadcrumbs details'));
  const rowMenu = menus.find(menu => menu.querySelector('summary')!.textContent === 'Row')!;
  const cellMenu = menus.find(menu => menu.querySelector('summary')!.textContent === 'Cell')!;
  openMenu(rowMenu);
  expect(failure.mock.calls).toEqual([
    ['addRowBefore', row], ['addRowAfter', row], ['deleteRow', row],
  ]);
  failure.mockClear();
  openMenu(cellMenu);
  expect(rowMenu.open).toBe(false);
  expect(failure.mock.calls).toEqual([
    ['addColumnBefore', cell], ['addColumnAfter', cell], ['deleteColumn', cell],
  ]);
  const remove = Array.from(cellMenu.querySelectorAll('button')).find(control => control.textContent === 'Delete column')!;
  expect(remove.disabled).toBe(true);
  expect(remove.getAttribute('aria-description')).toContain('spanning cells');
  cellMenu.open = false;
  failure.mockClear().mockReturnValue(null);
  openMenu(cellMenu);
  expect(failure).toHaveBeenCalledTimes(3);
  expect(remove.disabled).toBe(false);
  expect(remove.title).toBe('Delete column');
  expect(remove.hasAttribute('aria-description')).toBe(false);
  expect(remove.parentElement!.querySelector<HTMLButtonElement>('.jigsaw-help-toggle')!.hidden).toBe(true);
  expect(cellMenu.querySelectorAll('.jigsaw-menu-action-help')).toHaveLength(3);
  remove.click();
  expect(execute).toHaveBeenCalledWith('deleteColumn', cell);
  expect(cellMenu.open).toBe(false);
  controls.dispose();
});

it('shows schema-valid insertions for the current context and ancestors in the toolbar', () => {
  const { controls, editor, documentModel, host } = setup();
  controls.setContext(documentModel.root.firstElementChild);
  const menu = host.querySelector<HTMLDetailsElement>('[data-action="insert"]')!;
  expect(menu.hidden).toBe(false);
  openMenu(menu);
  const more = menu.querySelector<HTMLButtonElement>('.jigsaw-submenu-trigger')!;
  expect(more.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  const add = menu.querySelector<HTMLButtonElement>('.jigsaw-submenu-panel button')!;
  expect(more.textContent).toBe('More');
  expect(add.textContent).toBe('p');
  expect(add.getAttribute('aria-label')).toBe('p (Document)');
  more.click();
  expect(more.getAttribute('aria-expanded')).toBe('true');
  add.click();
  expect(menu.open).toBe(false);
  expect(editor.insertChild).toHaveBeenCalledWith(documentModel.root, 'p');
  editor.getInsertableNames.mockReturnValue([]);
  openMenu(menu);
  controls.update();
  expect(menu.hidden).toBe(false);
  expect(menu.querySelector('button')).toBeNull();
  expect(menu.textContent).toContain('No actions are available here.');
  controls.dispose();
});

it('does not rebuild closed insertion menus while typing and refreshes choices on opening', () => {
  const { controls, editor, documentModel, host } = setup();
  controls.setContext(documentModel.root.firstElementChild);
  editor.getInsertableNames.mockClear();
  for (let index = 0; index < 5; index++) controls.update();
  expect(editor.getInsertableNames).not.toHaveBeenCalled();

  const insert = host.querySelector<HTMLDetailsElement>('[data-action="insert"]')!;
  openMenu(insert);
  expect(editor.getInsertableNames).toHaveBeenCalledWith(documentModel.root);
  expect(insert.querySelector('[aria-label="p (Document)"]')).not.toBeNull();
  insert.open = false;
  editor.getInsertableNames.mockReturnValue([]);
  controls.update();
  openMenu(insert);
  expect(insert.querySelector('button')).toBeNull();
  expect(insert.textContent).toContain('No actions are available here.');

  insert.open = false;
  const breadcrumb = host.querySelector<HTMLDetailsElement>('.jigsaw-breadcrumbs details')!;
  openMenu(breadcrumb);
  expect(breadcrumb.querySelector('[data-context-action="insert"]')).toBeNull();
  breadcrumb.open = false;
  editor.getInsertableNames.mockImplementation(target => target === documentModel.root ? ['p'] : []);
  openMenu(breadcrumb);
  expect(breadcrumb.querySelector('[aria-label="p"]')).not.toBeNull();
  expect(breadcrumb.querySelector('p')).toBeNull();
  controls.dispose();
});

it('keeps an unavailable breadcrumb menu informative without duplicating its empty status', () => {
  const { controls, host } = recipeControls(
    '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient></ingredients></recipe>');
  const menu = host.querySelector<HTMLDetailsElement>('.jigsaw-breadcrumbs details')!;
  openMenu(menu);
  expect(menu.textContent).toContain('No actions are available here.');
  expect(menu.querySelector('button')).toBeNull();
  menu.open = false;
  openMenu(menu);
  expect(menu.querySelectorAll('p')).toHaveLength(1);
  controls.dispose();
});

it('separates Insert choices by current and ancestor element, including inside More', () => {
  const { controls, editor, host } = setup();
  editor.document = new ComplexDocument(parseXMLDocument('<doc><section><p>Text</p></section></doc>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:choice maxOccurs="unbounded">
        <xs:element ref="section"/><xs:element ref="top"/><xs:element ref="topExtra"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="section"><xs:complexType><xs:choice maxOccurs="unbounded">
        <xs:element ref="p"/><xs:element ref="inner"/><xs:element ref="innerExtra"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="p" type="xs:string"/><xs:element name="top" type="xs:string"/>
      <xs:element name="topExtra" type="xs:string"/><xs:element name="inner" type="xs:string"/>
      <xs:element name="innerExtra" type="xs:string"/></xs:schema>`));
  editor.nodeConfig = new NodeConfiguration([
    { node: 'doc', name: 'Document' }, { node: 'section', name: 'Section' },
    { node: 'top', name: 'Top' }, { node: 'inner', name: 'Inner' },
  ]);
  editor.getInsertableNames = jest.fn(target => target.name === 'doc' ? ['top', 'topExtra'] :
    target.name === 'section' ? ['inner', 'innerExtra'] : []);
  controls.setContext(editor.document.root.firstElementChild.firstElementChild);
  openMenu(host.querySelector<HTMLDetailsElement>('[data-action="insert"]')!);
  const menu = host.querySelector<HTMLElement>('[data-action="insert"] .jigsaw-menu-actions')!;
  const groups = Array.from(menu.children) as HTMLElement[];
  expect(groups.map(group => group.getAttribute('aria-label'))).toEqual(['Section', 'Document', null]);
  expect(groups[0].querySelector('.jigsaw-vertical-label')?.textContent).toBe('Section');
  expect(groups[0].querySelector('button')?.textContent).toBe('Inner');
  expect(groups[0].querySelector('button')?.getAttribute('aria-label')).toBe('Inner (Section)');
  expect(groups[1].querySelector('.jigsaw-vertical-label')?.textContent).toBe('Document');
  expect(groups[1].querySelector('button')?.textContent).toBe('Top');
  expect(groups[1].querySelector('button')?.getAttribute('aria-label')).toBe('Top (Document)');
  const moreGroups = groups[2].querySelectorAll<HTMLElement>('.jigsaw-submenu-panel > .jigsaw-context-group');
  expect(Array.from(moreGroups, group => group.getAttribute('aria-label'))).toEqual(['Section', 'Document']);
  controls.dispose();
});

it('groups unconfigured breadcrumb insertions and omits them from context menus', () => {
  const { controls, editor, documentModel } = setup();
  const breadcrumb = document.createElement('div');
  const contextMenu = document.createElement('div');
  document.body.append(breadcrumb, contextMenu);
  const action = jest.fn();
  appendContextActions(breadcrumb, editor, documentModel.root, 'nl', action);
  const sections = breadcrumb.querySelectorAll<HTMLElement>(':scope > .jigsaw-context-group');
  expect(sections).toHaveLength(2);
  expect(breadcrumb.querySelector('.jigsaw-vertical-label')).toBeNull();
  expect(sections[0].querySelector('[data-context-action="attributes"]')).not.toBeNull();
  expect(sections[1].querySelector('.jigsaw-submenu')).not.toBeNull();
  const trigger = breadcrumb.querySelector<HTMLButtonElement>('.jigsaw-submenu-trigger')!;
  expect(trigger.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  const panel = breadcrumb.querySelector<HTMLElement>('.jigsaw-submenu-panel')!;
  expect(trigger.getAttribute('aria-label')).toBe('Meer');
  trigger.click();
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  expect(panel.querySelector('button')!.getAttribute('aria-label')).toBe('p');
  expect(panel.querySelector('button')!.textContent).toBe('p');
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(panel.hidden).toBe(true);
  expect(document.activeElement).toBe(trigger);
  appendContextActions(contextMenu, editor, documentModel.root, 'en', action, 'menuitem');
  expect(contextMenu.querySelector('.jigsaw-submenu')).toBeNull();
  expect(contextMenu.querySelector('[aria-label="p"]')).toBeNull();

  editor.nodeConfig = new NodeConfiguration([{ node: 'p', name: 'Paragraph' }]);
  breadcrumb.replaceChildren();
  contextMenu.replaceChildren();
  appendContextActions(breadcrumb, editor, documentModel.root, 'en', action);
  appendContextActions(contextMenu, editor, documentModel.root, 'en', action, 'menuitem');
  expect(breadcrumb.querySelector('.jigsaw-submenu')).toBeNull();
  expect(breadcrumb.querySelector('[aria-label="Paragraph"]')).not.toBeNull();
  expect(contextMenu.querySelector('[aria-label="Paragraph"]')!.textContent).toBe('Paragraph');
  contextMenu.querySelector<HTMLButtonElement>('[aria-label="Paragraph"]')!.click();
  expect(action).toHaveBeenCalledWith({ type: 'insert', target: documentModel.root, name: 'p' });
  breadcrumb.remove();
  contextMenu.remove();
  controls.dispose();
});

it('omits toolbar inline actions from breadcrumbs while preserving context menu behavior', () => {
  const { editor, controls } = setup();
  const documentModel = new ComplexDocument(parseXMLDocument('<doc><p>A<b>bold</b><a>link</a></p></doc>'),
    parseXMLDocument(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="p"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="p"><xs:complexType mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
        <xs:element ref="b"/><xs:element ref="a"/>
      </xs:choice></xs:complexType></xs:element>
      <xs:element name="b" type="xs:string"/><xs:element name="a" type="xs:string"/>
    </xs:schema>`));
  editor.document = documentModel;
  editor.nodeConfig = new NodeConfiguration([
    { node: 'b', name: 'Bold', roles: ['bold'] }, { node: 'a', name: 'Link', roles: ['link'] },
  ]);
  const paragraph = documentModel.root.firstElementChild;
  const bold = paragraph.firstElementChild;
  editor.getInsertableNames = jest.fn(target => target === paragraph ? ['b', 'a'] : []);
  const contextMenu = document.createElement('div');
  const breadcrumb = document.createElement('div');
  appendContextActions(contextMenu, editor, paragraph, 'en', jest.fn(), 'menuitem');
  expect(contextMenu.querySelector('[aria-label="Bold"]')).toBeNull();
  expect(contextMenu.querySelector('[aria-label="Link"]')).not.toBeNull();
  appendContextActions(breadcrumb, editor, paragraph, 'en', jest.fn());
  expect(breadcrumb.querySelector('[aria-label="Bold"]')).toBeNull();
  expect(breadcrumb.querySelector('[aria-label="Link"]')).toBeNull();
  contextMenu.replaceChildren();
  appendContextActions(contextMenu, editor, bold, 'en', jest.fn(), 'menuitem');
  expect(contextMenu.querySelector('[data-context-action="unwrap"]')).toBeNull();
  breadcrumb.replaceChildren();
  appendContextActions(breadcrumb, editor, bold, 'en', jest.fn());
  expect(breadcrumb.querySelector('[data-context-action="unwrap"]')).toBeNull();

  const linkNode = paragraph.elementChildNodes[1];
  breadcrumb.replaceChildren();
  appendContextActions(breadcrumb, editor, linkNode, 'en', jest.fn());
  expect(breadcrumb.querySelector('[data-context-action="link"]')).toBeNull();

  documentModel.schema.elements = documentModel.schema.elements.filter(element => element.name !== 'b');
  breadcrumb.replaceChildren();
  appendContextActions(breadcrumb, editor, paragraph, 'en', jest.fn());
  expect(breadcrumb.querySelector('[aria-label="Bold"]')).not.toBeNull();
  breadcrumb.replaceChildren();
  appendContextActions(breadcrumb, editor, bold, 'en', jest.fn());
  expect(breadcrumb.querySelector('[data-context-action="unwrap"]')).not.toBeNull();

  const otherSchema = documentModel.schema.elements.find(element => element.name === 'a')!;
  const originalName = otherSchema.name;
  const originalNamespace = otherSchema.namespaceURI;
  otherSchema.name = 'b';
  otherSchema.namespaceURI = 'urn:other';
  editor.nodeConfig = new NodeConfiguration([
    { node: 'b', namespaceURI: 'urn:other', name: 'Other Bold', roles: ['bold'] },
    { node: 'b', name: 'Bold' },
  ]);
  editor.getInsertableNames = jest.fn(target => target === paragraph ? ['b'] : []);
  breadcrumb.replaceChildren();
  appendContextActions(breadcrumb, editor, paragraph, 'en', jest.fn());
  expect(breadcrumb.querySelector('[aria-label="Bold"]')).not.toBeNull();
  otherSchema.name = originalName;
  otherSchema.namespaceURI = originalNamespace;
  controls.dispose();
});

const recipeSchema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:element name="recipe"><xs:complexType><xs:sequence>
    <xs:element ref="title"/><xs:element ref="ingredients" minOccurs="0"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="title" type="xs:string"/>
  <xs:element name="ingredients"><xs:complexType><xs:sequence>
    <xs:element ref="ingredient" maxOccurs="unbounded"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="ingredient"><xs:complexType><xs:sequence>
    <xs:element ref="name"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="name" type="xs:string"/>
</xs:schema>`;

function recipeControls(xml: string) {
  const documentModel = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(recipeSchema));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, {
    document: documentModel, subscribers: [],
    nodeConfig: new NodeConfiguration([{ node: 'ingredients', name: 'Ingredients' },
      { node: 'ingredient', name: 'Ingredient' }, { node: 'recipe', name: 'Recipe' }]),
  });
  const controls = new EditorControls(editor);
  const host = document.createElement('div');
  host.append(controls.element, controls.breadcrumbs, controls.dialogs);
  document.body.append(host);
  editor.on('changedFocus', (event) => controls.setContext(event.data));
  editor.on('changedDocument', () => controls.update());
  editor.on('changedHistory', () => controls.update());
  return { editor, controls, host, documentModel };
}

it('refreshes focused breadcrumbs after deleting ingredients', () => {
  const { controls, host, documentModel } = recipeControls(
    '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient></ingredients></recipe>');
  controls.setContext(documentModel.root.elementChildNodes[1].firstElementChild);
  const remove = host.querySelector<HTMLButtonElement>('[aria-label="Delete Ingredients"]')!;
  remove.focus();
  remove.click();
  expect(host.querySelector('.jigsaw-breadcrumbs [aria-current]')?.textContent).toBe('Recipe');
  expect(host.querySelector('[aria-label="Delete Ingredients"]')).toBeNull();
  openMenu(host.querySelector<HTMLDetailsElement>('.jigsaw-breadcrumbs details')!);
  expect(host.querySelector('[aria-label="Ingredients"]')).not.toBeNull();
  expect(document.activeElement?.textContent).toBe('Recipe');
  controls.dispose();
});

it('offers a direct schema-valid add action when an empty ingredients section opens', () => {
  const { controls, host, documentModel } = recipeControls('<recipe><title>Food</title><ingredients/></recipe>');
  expect(host.querySelector('.jigsaw-breadcrumbs [aria-current]')?.textContent).toBe('Ingredients');
  const add = host.querySelector<HTMLButtonElement>('.jigsaw-breadcrumb-path > button[aria-label="Ingredient"]')!;
  expect(add).not.toBeNull();
  add.click();
  expect(documentModel.root.elementChildNodes[1].firstElementChild.name).toBe('ingredient');
  expect(documentModel.root.elementChildNodes[1].firstElementChild.firstElementChild.name).toBe('name');
  controls.dispose();
});

it('inserts a schema-valid ingredient from the toolbar without losing the target', () => {
  const { controls, host, documentModel } = recipeControls(
    '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient></ingredients></recipe>');
  controls.setContext(documentModel.root.elementChildNodes[1].firstElementChild.firstElementChild);
  openMenu(host.querySelector<HTMLDetailsElement>('[data-action="insert"]')!);
  host.querySelector<HTMLButtonElement>('[data-action="insert"] [aria-label="Ingredient (Ingredients)"]')!.click();
  expect(documentModel.root.elementChildNodes[1].elementChildNodes).toHaveLength(2);
  expect(documentModel.root.elementChildNodes[1].elementChildNodes[1].firstElementChild.name).toBe('name');
  controls.dispose();
});

it('rebinds reopened insertion choices to live nodes after undo', () => {
  const { controls, editor, host, documentModel } = recipeControls(
    '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient></ingredients></recipe>');
  controls.setContext(documentModel.root.elementChildNodes[1]);
  const menu = host.querySelector<HTMLDetailsElement>('[data-action="insert"]')!;
  openMenu(menu);
  const previous = menu.querySelector('[aria-label="Ingredient (Ingredients)"]')!;
  expect(previous).not.toBeNull();
  menu.open = false;
  expect(editor.insertChild(documentModel.root.elementChildNodes[1], 'ingredient')).toBe(true);
  editor.undo();
  controls.setContext(documentModel.root.elementChildNodes[1]);
  openMenu(menu);
  const current = menu.querySelector<HTMLButtonElement>('[aria-label="Ingredient (Ingredients)"]')!;
  expect(current).not.toBe(previous);
  current.click();
  expect(documentModel.root.elementChildNodes[1].elementChildNodes).toHaveLength(2);
  controls.dispose();
});

it('lists only schema-removable toolbar targets and preserves deletion history', () => {
  const { controls, editor, host, documentModel } = recipeControls(
    '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient>' +
    '<ingredient><name>Pepper</name></ingredient></ingredients></recipe>');
  const menu = host.querySelector<HTMLDetailsElement>('[data-action="delete"]')!;
  controls.setContext(documentModel.root.firstElementChild);
  expect(menu.hidden).toBe(true);
  expect(host.querySelector('[aria-label="Delete title"]')).toBeNull();
  controls.setContext(documentModel.root.elementChildNodes[1].firstElementChild.firstElementChild);
  expect(menu.hidden).toBe(false);
  expect(Array.from(menu.querySelectorAll('button')).map((button) => button.textContent))
    .toEqual(['Ingredient', 'Ingredients']);
  menu.querySelector<HTMLButtonElement>('[aria-label="Ingredient"]')!.click();
  expect(documentModel.root.elementChildNodes[1].elementChildNodes).toHaveLength(1);
  expect(host.querySelector('.jigsaw-breadcrumbs [aria-current]')?.textContent).toBe('Ingredients');
  controls.setContext(documentModel.root.elementChildNodes[1].firstElementChild.firstElementChild);
  expect(menu.querySelector('[aria-label="Ingredient"]')).toBeNull();
  expect(host.querySelector('.jigsaw-breadcrumbs [aria-label="Delete Ingredient"]')).toBeNull();
  editor.undo();
  expect(documentModel.root.elementChildNodes[1].elementChildNodes).toHaveLength(2);
  editor.redo();
  expect(documentModel.root.elementChildNodes[1].elementChildNodes).toHaveLength(1);
  controls.dispose();
});

it('revalidates a stale Delete action against minOccurs and hides refused context actions', () => {
  const { controls, editor, host, documentModel } = recipeControls(
    '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient>' +
    '<ingredient><name>Pepper</name></ingredient></ingredients></recipe>');
  const ingredients = documentModel.root.elementChildNodes[1];
  const first = ingredients.firstElementChild;
  controls.setContext(first.firstElementChild);
  const stale = host.querySelector<HTMLButtonElement>('[data-action="delete"] [aria-label="Ingredient"]')!;
  expect(editor.removeNode(ingredients.elementChildNodes[1])).toBe(true);
  const report = jest.fn();
  editor.on('editError', report);
  stale.click();
  expect(ingredients.elementChildNodes).toHaveLength(1);
  expect(report).toHaveBeenCalledWith(expect.objectContaining({ data: expect.stringContaining('Deletion is no longer allowed') }));
  const content = document.createElement('div');
  const rendered = document.createElement('span');
  rendered.style.display = 'inline';
  rendered.dataset.editorNodeId = first.firstElementChild.uuid;
  content.append(rendered); host.append(content); controls.connect(content);
  rendered.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  expect(host.querySelector('.jigsaw-context-menu [aria-label="Delete Ingredient"]')).toBeNull();
  expect(host.querySelector('.jigsaw-context-menu [aria-label="Delete Ingredients"]')).not.toBeNull();
  controls.dispose();
});

it.each([['inline', true], ['block', false]])(
  'includes grandparent context actions only for %s content', (display, includeGrandparent) => {
    const { controls, host, documentModel } = recipeControls(
      '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient>' +
      '<ingredient><name>Pepper</name></ingredient></ingredients></recipe>');
    const content = document.createElement('div');
    const name = document.createElement('span');
    name.style.display = display;
    name.dataset.editorNodeId = documentModel.root.elementChildNodes[1].firstElementChild.firstElementChild.uuid;
    name.textContent = 'Salt';
    content.append(name);
    host.append(content);
    controls.connect(content);
    name.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const menu = host.querySelector<HTMLElement>('.jigsaw-context-menu')!;
    expect(!!menu.querySelector('[data-context-action="insert"][aria-label="Ingredient"]')).toBe(includeGrandparent);
    expect(menu.querySelector('strong, h2, h3, h4')).toBeNull();
    controls.dispose();
  },
);

it('closes toolbar menus on editing-view pointerdown without intercepting the event', () => {
  const { controls, host } = recipeControls(
    '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient></ingredients></recipe>');
  const content = document.createElement('div');
  const editable = document.createElement('span');
  editable.contentEditable = 'true';
  content.append(editable);
  host.append(content);
  controls.connect(content);
  const menu = host.querySelector<HTMLDetailsElement>('details[data-action="insert"]')!;
  menu.open = true;
  menu.querySelector('summary')!.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
  expect(menu.open).toBe(true);
  const event = new Event('pointerdown', { bubbles: true, cancelable: true });
  editable.dispatchEvent(event);
  expect(menu.open).toBe(false);
  expect(event.defaultPrevented).toBe(false);
  menu.open = true;
  controls.dispose();
  editable.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(menu.open).toBe(true);
});

it('keeps breadcrumb menus exclusive and dismisses them on Escape, outside click or focus', () => {
  const { controls, host, documentModel } = recipeControls(
    '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient>' +
    '<ingredient><name>Pepper</name></ingredient></ingredients></recipe>');
  controls.setContext(documentModel.root.elementChildNodes[1].firstElementChild);
  const menus = Array.from(host.querySelectorAll<HTMLDetailsElement>('.jigsaw-breadcrumbs details'));
  expect(menus).toHaveLength(3);
  const first = menus[0].querySelector<HTMLElement>('summary')!;
  const second = menus[1].querySelector<HTMLElement>('summary')!;
  first.click();
  expect(menus[0].open).toBe(true);
  second.click();
  expect(menus[0].open).toBe(false);
  expect(menus[1].open).toBe(true);
  second.focus();
  second.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(menus[1].open).toBe(false);
  expect(document.activeElement).toBe(second);
  first.click();
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
  expect(menus[0].open).toBe(false);
  second.click();
  second.focus();
  const outside = document.createElement('button');
  document.body.append(outside);
  outside.focus();
  expect(menus[1].open).toBe(false);
  controls.dispose();
});

it('keeps clicks inside a breadcrumb menu open in a closed shadow root', () => {
  const { controls, host, documentModel } = recipeControls(
    '<recipe><title>Food</title><ingredients><ingredient><name>Salt</name></ingredient></ingredients></recipe>');
  const wrapper = document.createElement('div');
  const shadow = wrapper.attachShadow({ mode: 'closed' });
  shadow.append(host);
  document.body.append(wrapper);
  controls.setContext(documentModel.root.elementChildNodes[1]);
  const menu = host.querySelectorAll<HTMLDetailsElement>('.jigsaw-breadcrumbs details')[1];
  menu.querySelector('summary')!.click();
  menu.querySelector('button')!.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
  expect(menu.open).toBe(true);
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
  expect(menu.open).toBe(false);
  controls.dispose();
});

it('restores the logical selection when a document render replaces the selected node', () => {
  const restore = jest.fn(() => true);
  const { controls, documentModel, paragraph, host } = setup(restore);
  const range = document.createRange();
  range.setStart(paragraph.firstChild!, 1);
  range.setEnd(paragraph.firstChild!, 4);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  controls.openAttributes(documentModel.root);
  paragraph.replaceWith(paragraph.cloneNode(true));
  host.querySelector<HTMLElement>('.jigsaw-attribute-panel [aria-label="Close"]')!.click();
  expect(restore).toHaveBeenCalledWith({
    id: documentModel.root.firstElementChild.uuid, offset: 1, selectionEnd: 4,
  });
  controls.dispose();
});

it('refreshes an open attribute panel after undo and redo', () => {
  const { controls, editor, documentModel, host } = setup();
  controls.openAttributes(documentModel.root);
  const field = () => Array.from(host.querySelectorAll<HTMLLabelElement>('.jigsaw-attribute-panel label'))
    .find((label) => label.textContent?.includes('count'))!.control as HTMLInputElement;
  field().value = '8'; field().dispatchEvent(new Event('input', { bubbles: true }));
  controls.update();
  host.querySelector<HTMLButtonElement>('[data-action=undo]')!.click();
  expect(field().value).toBe('4');
  controls.update();
  host.querySelector<HTMLButtonElement>('[data-action=redo]')!.click();
  expect(field().value).toBe('8');
  expect(editor.document.root.attributes.find((attribute) => attribute.name === 'count')?.value).toBe('8');
  controls.dispose();
});

it('retains a conflicting invalid draft without overwriting an external attribute change', () => {
  const { controls, editor, documentModel, host } = setup();
  controls.openAttributes(documentModel.root);
  const count = Array.from(host.querySelectorAll<HTMLLabelElement>('.jigsaw-attribute-panel label'))
    .find(label => label.textContent?.includes('count'))!.control as HTMLInputElement;
  count.value = 'invalid';
  count.dispatchEvent(new Event('input', { bubbles: true }));
  const values = attributeFields(documentModel.root, editor.nodeConfig).filter(field => field.editable)
    .map(field => ({ name: field.name, namespaceURI: field.namespaceURI, present: field.present,
      value: field.name === 'count' ? '5' : field.value }));
  expect(editor.editAttributes(documentModel.root, values, attributeSignature(documentModel.root), null)).toBeNull();
  count.focus();
  count.setSelectionRange(2, 4);
  controls.update();
  expect(document.activeElement).toBe(count);
  expect([count.selectionStart, count.selectionEnd]).toEqual([2, 4]);
  expect(count.value).toBe('invalid');
  count.value = '8';
  count.dispatchEvent(new Event('input', { bubbles: true }));
  expect(host.querySelector('.jigsaw-attribute-panel [role=alert]')?.textContent).toContain('Reopen the panel');
  expect(editor.document.getXML().documentElement.getAttribute('count')).toBe('5');
  editor.undo();
  controls.update();
  count.value = '8';
  count.dispatchEvent(new Event('input', { bubbles: true }));
  expect(editor.document.getXML().documentElement.getAttribute('count')).toBe('8');
  controls.dispose();
});

it('restores document selection before revalidated context menu actions', () => {
  const { controls, editor, paragraph, host } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document' }, { node: 'p', name: 'p' }]);
  const range = document.createRange();
  range.setStart(paragraph.firstChild!, 1);
  range.setEnd(paragraph.firstChild!, 4);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const menu = host.querySelector('[role=menu]')!;
  const add = Array.from(menu.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => button.textContent === 'p')!;
  add.click();
  expect(editor.insertChild).toHaveBeenCalledWith(editor.document.root, 'p');
  expect(document.getSelection()?.toString()).toBe('ell');
  controls.dispose();
});

it('positions grouped context menus inside viewport edges and readjusts on resize', () => {
  const { controls, paragraph, host } = setup();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 200, 160));
  paragraph.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, clientX: window.innerWidth, clientY: window.innerHeight,
  }));
  const menu = host.querySelector<HTMLElement>('.jigsaw-context-menu')!;
  expect(menu.style.left).toBe(`${window.innerWidth - 204}px`);
  expect(menu.style.top).toBe(`${window.innerHeight - 164}px`);
  expect(menu.querySelector('strong, h2, h3, h4')).toBeNull();
  expect(menu.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('p');
  bounds.mockReturnValue(new DOMRect(0, 0, 240, 180));
  window.dispatchEvent(new Event('resize'));
  expect(menu.style.left).toBe(`${window.innerWidth - 244}px`);
  expect(menu.style.top).toBe(`${window.innerHeight - 184}px`);
  bounds.mockRestore();
  controls.dispose();
});

it('navigates grouped context menus with the keyboard inside a shadow root', () => {
  const { controls, editor, paragraph, host } = setup();
  editor.nodeConfig = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
    { attribute: 'id', name: 'Identifier' },
  ] }, { node: 'p', name: 'p' }]);
  const wrapper = document.createElement('div');
  const shadow = wrapper.attachShadow({ mode: 'closed' });
  shadow.append(host);
  document.body.append(wrapper);
  const range = document.createRange();
  range.selectNodeContents(paragraph);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const menu = host.querySelector<HTMLElement>('.jigsaw-context-menu')!;
  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)'));
  expect(shadow.activeElement).toBe(items[0]);
  menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  expect(shadow.activeElement).toBe(items[1]);
  menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
  expect(shadow.activeElement).toBe(items[0]);
  items[0].dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
  expect(menu.isConnected).toBe(true);
  menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(menu.isConnected).toBe(false);
  paragraph.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const reopened = host.querySelector<HTMLElement>('.jigsaw-context-menu')!;
  const outside = document.createElement('button');
  shadow.append(outside);
  outside.focus();
  expect(reopened.isConnected).toBe(false);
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

it('emits composed toolbar and breadcrumb actions from native controls', () => {
  const { controls, editor, documentModel } = setup();
  const wrapper = document.createElement('div');
  const shadow = wrapper.attachShadow({ mode: 'open' });
  const toolbar = document.createElement('jigsaw-editor-toolbar');
  const breadcrumbs = document.createElement('jigsaw-editor-breadcrumbs');
  toolbar.render(editor, 'en');
  breadcrumbs.render(editor, documentModel.root, 'en');
  shadow.append(toolbar, breadcrumbs);
  document.body.append(wrapper);
  const toolbarAction = jest.fn();
  const contextAction = jest.fn();
  wrapper.addEventListener('jigsaw-toolbar-action', toolbarAction);
  wrapper.addEventListener('jigsaw-context-action', contextAction);
  toolbar.querySelector<HTMLButtonElement>('[aria-label="Save"]')!.click();
  openMenu(breadcrumbs.querySelector<HTMLDetailsElement>('details')!);
  Array.from(breadcrumbs.querySelectorAll<HTMLButtonElement>('button'))
    .find((control) => control.textContent === 'p')!.click();
  expect(toolbarAction).toHaveBeenCalledWith(expect.objectContaining({
    detail: { type: 'save' }, bubbles: true, composed: true,
  }));
  expect(contextAction).toHaveBeenCalledWith(expect.objectContaining({
    detail: { type: 'insert', target: documentModel.root, name: 'p' }, bubbles: true, composed: true,
  }));
  controls.dispose();
});

it('preserves a focused breadcrumb when the editor is inside a shadow root', () => {
  const { controls, host } = setup();
  const wrapper = document.createElement('div');
  const shadow = wrapper.attachShadow({ mode: 'open' });
  shadow.append(host);
  document.body.append(wrapper);
  const summary = controls.breadcrumbs.querySelector<HTMLElement>('summary')!;
  summary.focus();
  expect(shadow.activeElement).toBe(summary);
  controls.update();
  expect(controls.breadcrumbs.querySelector('summary')).toBe(summary);
  controls.dispose();
});

it('routes toolbar formatting actions to the editor with the current context', () => {
  const { controls, editor, host, documentModel } = setup();
  editor.applyInline = jest.fn();
  editor.convertBlock = jest.fn();
  const toolbar = host.querySelector('jigsaw-editor-toolbar')!;
  toolbar.dispatchEvent(new CustomEvent('jigsaw-toolbar-action', {
    detail: { type: 'inline', role: 'bold' }, bubbles: true, composed: true,
  }));
  controls.setContext(documentModel.root.firstElementChild);
  toolbar.dispatchEvent(new CustomEvent('jigsaw-toolbar-action', {
    detail: { type: 'block', role: 'paragraph' }, bubbles: true, composed: true,
  }));
  expect(editor.applyInline).toHaveBeenCalledWith('bold');
  expect(editor.convertBlock).toHaveBeenCalledWith('paragraph', documentModel.root.firstElementChild);
  controls.dispose();
});
