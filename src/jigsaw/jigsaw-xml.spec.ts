import { JigsawEditor } from './jigsaw-editor';
import './jigsaw-xml';
import { JigsawElement, JigsawXML } from './index';
import { EditorControls } from './ui/editor-controls';

jest.mock('./jigsaw-xml.css', () => '');
jest.mock('./assets/front-crafter.svg', () => 'logo.svg');

jest.mock('./jigsaw-editor', () => ({
  JigsawEditor: jest.fn().mockImplementation(() => ({
    ready: Promise.resolve(),
    document: { root: { attributes: [] }, getXML: () => new DOMParser().parseFromString('<doc/>', 'application/xml') },
    getXHTML: () => new DOMParser().parseFromString('<html/>', 'text/xml'),
    on: jest.fn(),
    save: jest.fn(),
    handleDomEvent: jest.fn(), handleInput: jest.fn(), handlePaste: jest.fn(),
    handleBeforeInput: jest.fn(), handleCompositionStart: jest.fn(), handleCompositionEnd: jest.fn(),
  })),
}));
jest.mock('./renderer/dom-renderer', () => ({
  DOMRenderer: jest.fn().mockImplementation(() => ({
    render: () => {
      const element = document.createElement('article');
      element.dataset.editorNodeId = 'same-id';
      element.tabIndex = 0;
      element.textContent = 'text';
      return element;
    },
  })),
}));
jest.mock('./ui/editor-controls', () => ({
  EditorControls: jest.fn().mockImplementation(() => ({
    element: document.createElement('nav'),
    breadcrumbs: document.createElement('nav'),
    dialogs: document.createElement('div'),
    connect: jest.fn(), dispose: jest.fn(), update: jest.fn(), dismissPopup: jest.fn(), relocalize: jest.fn(),
    setSaveStatus: jest.fn(), setProjectUrl: jest.fn(), setContext: jest.fn(), showError: jest.fn(),
    setValidationErrors: jest.fn(),
  })),
}));

const Editor = jest.mocked(JigsawEditor);

afterEach(() => {
  document.body.replaceChildren();
  Editor.mockClear();
});

it('accepts validation feedback only for the current revision and clears it on a model change', async () => {
  const element = document.createElement('jigsaw-xml');
  const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
  element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  document.body.append(element);
  await ready;
  const editor = Editor.mock.results[0].value;
  const controls = jest.mocked(EditorControls).mock.results.at(-1)!.value;
  const save = jest.fn();
  element.addEventListener('save', save);
  const handler = (name: string) => editor.on.mock.calls.find(([event]: [string]) => event === name)[1];
  handler('save')({ data: '<doc/>' });
  const revision = save.mock.calls[0][0].detail.revision;
  const child = { elementChildNodes: [] };
  editor.document.root.elementChildNodes = [child];
  expect(element.setValidationErrors(revision, [{ message: 'Bad title', path: [0] }, { message: 'Try again' }])).toBe(true);
  expect(controls.setValidationErrors).toHaveBeenLastCalledWith([
    { message: 'Bad title', target: child }, { message: 'Try again', target: null },
  ]);
  expect(() => element.setValidationErrors(revision, [{ message: 'Bad', path: [1] }])).toThrow(RangeError);
  expect(() => element.setValidationErrors(revision, [{ message: '', path: [] }])).toThrow(TypeError);
  editor.document.getXML = () => new DOMParser().parseFromString('<doc>new</doc>', 'application/xml');
  handler('changedContent')();
  expect(controls.setValidationErrors).toHaveBeenLastCalledWith([]);
  expect(element.setValidationErrors(revision, [{ message: 'Stale' }])).toBe(false);
  expect(controls.setValidationErrors).toHaveBeenLastCalledWith([]);
  handler('save')({ data: '<doc>new</doc>' });
  const current = save.mock.calls[1][0].detail.revision;
  const reloaded = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
  element.schema = '<other-schema/>';
  expect(element.setValidationErrors(current, [{ message: 'Superseded' }])).toBe(false);
  await reloaded;
  expect(element.setValidationErrors(current, [{ message: 'Superseded' }])).toBe(false);
});

it('registers the renamed class and preserves the previous package export', () => {
  expect(customElements.get('jigsaw-xml')).toBe(JigsawXML);
  expect(JigsawElement).toBe(JigsawXML);
});

it('keeps canonical locale and copied translation catalogs isolated by instance', () => {
  const first = document.createElement('jigsaw-xml');
  const second = document.createElement('jigsaw-xml');
  first.locale = 'nl-be';
  first.translations = { nl: { messages: { save: 'Bewaar' } } };
  expect(first.locale).toBe('nl-BE');
  expect(first.getAttribute('locale')).toBe('nl-BE');
  expect(second.locale).toBe('en');
  const copy = first.translations;
  copy.nl.messages!.save = 'Changed';
  expect(first.translations.nl.messages!.save).toBe('Bewaar');
  first.removeAttribute('locale');
  expect(first.locale).toBe('en');
  expect(first.hasAttribute('locale')).toBe(false);
  expect(() => { first.locale = 'not a locale'; }).toThrow();
  expect(first.locale).toBe('en');
});

it('keeps validated picker search capabilities isolated and copied', () => {
  const first = document.createElement('jigsaw-xml');
  const second = document.createElement('jigsaw-xml');
  const flags = { link: true, image: false };
  first.pickerCapabilities = flags;
  flags.link = false;
  const copy = first.pickerCapabilities;
  copy.link = false;
  expect(first.pickerCapabilities).toEqual({ link: true, image: false });
  expect(second.pickerCapabilities).toEqual({});
  expect(() => Reflect.set(first, 'pickerCapabilities', { image: 'yes' })).toThrow(TypeError);
  expect(() => Reflect.set(first, 'pickerCapabilities', { other: true })).toThrow(TypeError);
  expect(first.pickerCapabilities).toEqual({ link: true, image: false });
});

it('copies and validates host-supplied schema includes', async () => {
  const element = document.createElement('jigsaw-xml');
  const includes = { 'common.xsd': '<schema/>' };
  element.schemaIncludes = includes;
  includes['common.xsd'] = 'changed';
  const copy = element.schemaIncludes as Record<string, string>;
  copy['common.xsd'] = 'changed again';
  expect(element.schemaIncludes).toEqual({ 'common.xsd': '<schema/>' });
  expect(() => Reflect.set(element, 'schemaIncludes', { invalid: 4 })).toThrow(TypeError);
  const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
  element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  document.body.append(element);
  await ready;
  expect(Editor).toHaveBeenCalledWith(expect.objectContaining({ schema: '<schema/>' }));
  const reloaded = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
  element.schemaIncludes = undefined;
  await reloaded;
  expect(Editor).toHaveBeenCalledTimes(2);
  expect(element.schemaIncludes).toEqual({});
});

it('updates change hooks without reinitializing the editor', async () => {
  const element = document.createElement('jigsaw-xml');
  const hook = { element: { name: 'doc' }, child: { name: 'title' }, apply: () => [] };
  const hooks = [hook];
  element.changeHooks = hooks;
  const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
  document.body.append(element);
  element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  await ready;
  const editor = Editor.mock.results[0].value;
  expect(editor.changeHooks).toHaveLength(1);
  expect(element.changeHooks).not.toBe(hooks);
  element.changeHooks = [];
  expect(editor.changeHooks).toEqual([]);
  expect(Editor).toHaveBeenCalledTimes(1);
});

it('coalesces document properties and dispatches a typed save event', async () => {
  const element = document.createElement('jigsaw-xml');
  const ready = new Promise<void>((resolve) => element.addEventListener('ready', () => resolve(), { once: true }));
  const saved = jest.fn();
  document.body.addEventListener('save', saved, { once: true });
  document.body.append(element);
  element.xml = '<doc/>';
  element.schema = '<schema/>';
  element.stylesheet = '<stylesheet/>';
  element.config = [{ node: 'doc', name: 'Document' }];
  await ready;
  expect(Editor).toHaveBeenCalledTimes(1);
  expect(Editor).toHaveBeenCalledWith({
    xml: '<doc/>', schema: '<schema/>', stylesheet: '<stylesheet/>',
    config: [{ node: 'doc', name: 'Document' }],
  });
  const editor = Editor.mock.results[0].value;
  const saveHandler = editor.on.mock.calls.find(([name]: [string]) => name === 'save')[1];
  saveHandler({ data: '<doc/>' });
  expect(saved).toHaveBeenCalledWith(expect.objectContaining({
    detail: { xml: '<doc/>', revision: expect.any(Number) }, bubbles: true, composed: true,
  }));
  element.save();
  expect(editor.save).toHaveBeenCalledTimes(1);
});

it('bubbles public save and error events through an enclosing shadow root', async () => {
  const wrapper = document.createElement('div');
  const shadow = wrapper.attachShadow({ mode: 'open' });
  const element = document.createElement('jigsaw-xml');
  const ready = new Promise<void>((resolve) => element.addEventListener('ready', () => resolve(), { once: true }));
  const saved = jest.fn();
  const failed = jest.fn();
  wrapper.addEventListener('save', saved);
  wrapper.addEventListener('error', failed);
  element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  shadow.append(element);
  document.body.append(wrapper);
  await ready;
  const editor = Editor.mock.results[0].value;
  editor.on.mock.calls.find(([name]: [string]) => name === 'save')[1]({ data: '<doc/>' });
  editor.on.mock.calls.find(([name]: [string]) => name === 'editError')[1]({ data: 'invalid edit' });
  expect(saved).toHaveBeenCalledWith(expect.objectContaining({
    detail: { xml: '<doc/>', revision: expect.any(Number) }, bubbles: true, composed: true,
  }));
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({
    detail: { message: 'invalid edit', error: 'invalid edit', phase: 'edit' }, bubbles: true, composed: true,
  }));
  const controls = jest.mocked(EditorControls).mock.results.at(-1)!.value;
  expect(controls.showError).toHaveBeenLastCalledWith('invalid edit', 'warning');
  const failure = new Error('Clipboard unavailable.');
  editor.on.mock.calls.find(([name]: [string]) => name === 'editError')[1]({ data: failure });
  expect(controls.showError).toHaveBeenLastCalledWith('Clipboard unavailable.', 'error');
  expect(failed).toHaveBeenLastCalledWith(expect.objectContaining({
    detail: { message: 'Clipboard unavailable.', error: failure, phase: 'edit' },
  }));
});

it('tracks live XML, undo and save acknowledgements without accepting stale saves', async () => {
  const element = document.createElement('jigsaw-xml');
  expect(() => element.getCurrentXML()).toThrow('not ready');
  const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
  element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  document.body.append(element);
  await ready;
  const editor = Editor.mock.results[0].value;
  let xml = '<doc/>';
  editor.document.getXML = () => new DOMParser().parseFromString(xml, 'application/xml');
  const handler = (name: string) => editor.on.mock.calls.find(([event]: [string]) => event === name)[1];
  const change = jest.fn();
  const dirty = jest.fn();
  const save = jest.fn();
  element.addEventListener('documentchange', change);
  element.addEventListener('dirtychange', dirty);
  element.addEventListener('save', save);
  expect(element.getCurrentXML()).toBe('<doc/>');
  expect(element.dirty).toBe(false);
  xml = '<doc>one</doc>';
  handler('changedContent')();
  expect(element.getCurrentXML()).toBe(xml);
  expect(change).toHaveBeenLastCalledWith(expect.objectContaining({
    detail: { xml, revision: expect.any(Number), dirty: true }, bubbles: true, composed: true,
  }));
  expect(dirty).toHaveBeenCalledTimes(1);
  handler('save')({ data: xml });
  const first = save.mock.calls[0][0].detail.revision;
  xml = '<doc>two</doc>';
  handler('changedContent')();
  handler('save')({ data: xml });
  const second = save.mock.calls[1][0].detail.revision;
  expect(second).toBeGreaterThan(first);
  expect(element.markSaved(first)).toBe(true);
  expect(element.dirty).toBe(true);
  expect(element.markSaved(second)).toBe(true);
  expect(element.dirty).toBe(false);
  expect(element.markSaved(first)).toBe(false);
  xml = '<doc>one</doc>';
  handler('changedDocument')({ data: { id: 'same-id', offset: 0 } });
  expect(element.dirty).toBe(true);
  xml = '<doc>two</doc>';
  handler('changedDocument')({ data: { id: 'same-id', offset: 0 } });
  expect(element.dirty).toBe(false);
  expect(dirty.mock.calls.map(([event]) => event.detail.dirty)).toEqual([true, false, true, false]);
  const count = change.mock.calls.length;
  handler('changedDocument')({ data: { id: 'same-id', offset: 0 } });
  expect(change).toHaveBeenCalledTimes(count);
  expect(save).toHaveBeenCalledTimes(2);
  handler('save')({ data: xml });
  const pending = save.mock.calls[2][0].detail.revision;
  const reloaded = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
  element.schema = '<other-schema/>';
  await reloaded;
  expect(element.markSaved(pending)).toBe(false);
  expect(element.dirty).toBe(false);
});

it('reports initialization errors and does not signal readiness', async () => {
  const failure = new Error('bad stylesheet');
  Editor.mockImplementationOnce(() => ({ ready: Promise.reject(failure) }) as JigsawEditor);
  const element = document.createElement('jigsaw-xml');
  const ready = jest.fn();
  const error = new Promise<CustomEvent>((resolve) => element.addEventListener('error', (event) => {
    if (event instanceof CustomEvent) resolve(event);
  }, { once: true }));
  element.addEventListener('ready', ready);
  document.body.append(element);
  element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  const event = await error;
  expect(event.detail).toEqual({ message: 'bad stylesheet', error: failure, phase: 'initialize' });
  expect(element.shadowRoot!.querySelector('[role=alert]')?.textContent).toContain('bad stylesheet');
  expect(element.shadowRoot!.querySelector('.jigsaw-loading')).toBeNull();
  expect(ready).not.toHaveBeenCalled();
});

it('reports an initial rendering failure instead of announcing readiness', async () => {
  const failure = new Error('transform failed');
  Editor.mockImplementationOnce(() => Object.assign(Object.create(JigsawEditor.prototype) as JigsawEditor, {
    ready: Promise.resolve(), document: { root: { attributes: [] } }, on: jest.fn(),
    getXHTML: () => { throw failure; },
  }));
  const element = document.createElement('jigsaw-xml');
  const ready = jest.fn();
  const error = new Promise<CustomEvent>((resolve) => element.addEventListener('error', resolve, { once: true }));
  element.addEventListener('ready', ready);
  element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  document.body.append(element);
  const event = await error;
  expect(event.detail).toEqual({ message: 'transform failed', error: failure, phase: 'render' });
  expect(element.shadowRoot!.querySelector('.jigsaw-loading')).toBeNull();
  expect(ready).not.toHaveBeenCalled();
});

it('shows localized, independent loading statuses until each editor is ready', async () => {
  const finish: (() => void)[] = [];
  for (let i = 0; i < 2; i++) {
    Editor.mockImplementationOnce(() => Object.assign(Object.create(JigsawEditor.prototype) as JigsawEditor, {
      ready: new Promise<void>(resolve => finish.push(resolve)),
      document: { root: { attributes: [] }, getXML: () => new DOMParser().parseFromString('<doc/>', 'application/xml') },
      getXHTML: () => new DOMParser().parseFromString('<html/>', 'text/xml'),
      on: jest.fn(), handleDomEvent: jest.fn(), handleInput: jest.fn(), handlePaste: jest.fn(),
      handleBeforeInput: jest.fn(), handleCompositionStart: jest.fn(), handleCompositionEnd: jest.fn(),
    }));
  }
  const first = document.createElement('jigsaw-xml');
  const second = document.createElement('jigsaw-xml');
  for (const element of [first, second]) {
    element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  }
  const ready = [first, second].map(element =>
    new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true })));
  document.body.append(first, second);
  await Promise.resolve();
  await Promise.resolve();
  expect(first.shadowRoot!.querySelector('[role=status]')?.textContent).toBe('Loading...');
  expect(second.shadowRoot!.querySelector('[role=status]')?.textContent).toBe('Loading...');
  expect(first.shadowRoot!.querySelector('.jigsaw-about-name')?.textContent).toBe('JigsawXML');
  first.locale = 'nl';
  expect(first.shadowRoot!.querySelector('[role=status]')?.textContent).toBe('Laden...');
  expect(first.shadowRoot!.querySelector('.jigsaw-about-name')?.textContent).toBe('JigsawXML');
  first.translations = { nl: { messages: { loading: 'Even wachten' } } };
  expect(first.shadowRoot!.querySelector('[role=status]')?.textContent).toBe('Even wachten');
  expect(second.shadowRoot!.querySelector('[role=status]')?.textContent).toBe('Loading...');
  finish[0]();
  await ready[0];
  expect(first.shadowRoot!.querySelector('.jigsaw-loading')).toBeNull();
  expect(second.shadowRoot!.querySelector('.jigsaw-loading')).not.toBeNull();
  finish[1]();
  await ready[1];
  expect(second.shadowRoot!.querySelector('.jigsaw-loading')).toBeNull();
});

it('does not let a stale initialization remove the replacement loading panel', async () => {
  const finish: (() => void)[] = [];
  for (let i = 0; i < 2; i++) {
    Editor.mockImplementationOnce(() => ({
      ready: new Promise<void>(resolve => finish.push(resolve)),
    }) as JigsawEditor);
  }
  const element = document.createElement('jigsaw-xml');
  element.xml = '<first/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  document.body.append(element);
  await Promise.resolve(); await Promise.resolve();
  element.xml = '<second/>';
  await Promise.resolve(); await Promise.resolve();
  expect(finish).toHaveLength(2);
  const panel = element.shadowRoot!.querySelector('.jigsaw-loading');
  finish[0]();
  await Promise.resolve();
  expect(element.shadowRoot!.querySelector('.jigsaw-loading')).toBe(panel);
  element.remove();
  expect(element.shadowRoot!.querySelector('.jigsaw-loading')).toBeNull();
  finish[1]();
});

it('attempts initialization and reports an error for an explicitly empty document', async () => {
  const failure = new Error('Invalid XML document.');
  Editor.mockImplementationOnce(() => ({ ready: Promise.reject(failure) }) as JigsawEditor);
  const element = document.createElement('jigsaw-xml');
  const error = new Promise<CustomEvent>((resolve) => element.addEventListener('error', resolve, { once: true }));
  element.xml = ''; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  document.body.append(element);
  expect((await error).detail.message).toBe('Invalid XML document.');
  expect(Editor).toHaveBeenCalledWith(expect.objectContaining({ xml: '' }));
});

it('ignores a stale initialization when inputs are replaced', async () => {
  let finish!: () => void;
  const first = new Promise<void>((resolve) => { finish = resolve; });
  Editor.mockImplementationOnce(() => ({ ready: first }) as JigsawEditor);
  const element = document.createElement('jigsaw-xml');
  element.xml = '<first/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  document.body.append(element);
  await Promise.resolve();
  await Promise.resolve();
  const ready = jest.fn();
  element.addEventListener('ready', ready);
  element.xml = '<second/>';
  await new Promise(resolve => setTimeout(resolve, 0));
  finish();
  await Promise.resolve();
  expect(Editor).toHaveBeenCalledTimes(2);
  expect(ready).toHaveBeenCalledTimes(1);
  expect(element.querySelector('article')).not.toBeNull();
});

it('does not mount an editor after the element is disconnected', async () => {
  let finish!: () => void;
  Editor.mockImplementationOnce(() => ({
    ready: new Promise<void>((resolve) => { finish = resolve; }),
  }) as JigsawEditor);
  const element = document.createElement('jigsaw-xml');
  element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  const ready = jest.fn();
  element.addEventListener('ready', ready);
  document.body.append(element);
  await Promise.resolve();
  await Promise.resolve();
  element.remove();
  finish();
  await Promise.resolve();
  expect(ready).not.toHaveBeenCalled();
  expect(element.children).toHaveLength(0);
});

it('restores a changed selection only within its own editor', async () => {
  const first = document.createElement('jigsaw-xml');
  const second = document.createElement('jigsaw-xml');
  for (const element of [first, second]) {
    element.xml = '<doc/>'; element.schema = '<schema/>'; element.stylesheet = '<stylesheet/>';
  }
  const firstReady = new Promise<void>((resolve) => first.addEventListener('ready', () => resolve(), { once: true }));
  const secondReady = new Promise<void>((resolve) => second.addEventListener('ready', () => resolve(), { once: true }));
  document.body.append(first, second);
  await Promise.all([firstReady, secondReady]);
  const editor = Editor.mock.results[1].value;
  const changed = editor.on.mock.calls.find(([name]: [string]) => name === 'changedDocument')[1];
  changed({ data: { id: 'same-id', offset: 2 } });
  expect(document.activeElement).toBe(second.querySelector('article'));
  expect(document.getSelection()?.anchorNode).toBe(second.querySelector('article')?.firstChild);
  expect(document.getSelection()?.anchorOffset).toBe(2);
});

describe('component-owned resources', () => {
  const originalFetch = globalThis.fetch;
  const contents: Record<string, string> = {
    'doc.xml': '<remote/>', 'schema.xsd': '<schema/>', 'style.xsl': '<stylesheet/>',
    'config.json': '[{"node":"doc","name":"Document"}]',
  };
  const response = (text: string, status = 200) =>
    ({ ok: status >= 200 && status < 300, status, text: async () => text }) as Response;
  const fetcher = jest.fn(async (url: RequestInfo | URL, _options?: RequestInit): Promise<Response> =>
    response(contents[String(url).split('/').pop()!] ?? ''));
  const elementWithURLs = () => {
    const element = document.createElement('jigsaw-xml');
    element.xmlUrl = './doc.xml';
    element.schemaUrl = './schema.xsd';
    element.stylesheetUrl = './style.xsl';
    return element;
  };
  const event = (element: JigsawXML, name: 'ready' | 'error') =>
    new Promise<CustomEvent>((resolve) => element.addEventListener(name, resolve, { once: true }));

  beforeEach(() => {
    fetcher.mockClear();
    globalThis.fetch = fetcher;
  });
  afterEach(() => { globalThis.fetch = originalFetch; });

  it('loads relative resources and optional editor config with a copied header snapshot', async () => {
    const element = elementWithURLs();
    element.configUrl = './config.json';
    const headers = { 'X-Editor-Test': 'first' };
    element.requestHeaders = headers;
    headers['X-Editor-Test'] = 'mutated';
    element.requestHeaders.set('X-Editor-Test', 'also-mutated');
    const ready = event(element, 'ready');
    document.body.append(element);
    await ready;
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(
      ['doc.xml', 'schema.xsd', 'style.xsl', 'config.json'].map(url => new URL(url, document.baseURI).href));
    for (const [, options] of fetcher.mock.calls) {
      expect((options!.headers as Headers).get('X-Editor-Test')).toBe('first');
      expect(options!.signal?.aborted).toBe(false);
      expect(options).not.toHaveProperty('credentials');
      expect(options).not.toHaveProperty('mode');
    }
    expect(Editor).toHaveBeenLastCalledWith({
      xml: '<remote/>', schema: '<schema/>', stylesheet: '<stylesheet/>', config: [{ node: 'doc', name: 'Document' }],
    });
    expect(element.xml).toBe('<remote/>');
    expect(element.config).toEqual([{ node: 'doc', name: 'Document' }]);
    expect(element.getAttribute('xml-url')).toBe('./doc.xml');
  });

  it('defaults config to an empty array and lets explicit contents override URLs until cleared', async () => {
    const element = elementWithURLs();
    element.xml = '<direct/>';
    let ready = event(element, 'ready');
    document.body.append(element);
    await ready;
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(Editor).toHaveBeenLastCalledWith(expect.objectContaining({ xml: '<direct/>', config: [] }));
    element.configUrl = './never.json';
    element.config = [];
    ready = event(element, 'ready');
    element.xml = null;
    await ready;
    expect(Editor).toHaveBeenLastCalledWith(expect.objectContaining({ xml: '<remote/>', config: [] }));
    expect(fetcher.mock.calls.some(([url]) => String(url).endsWith('never.json'))).toBe(false);
    ready = event(element, 'ready');
    element.configUrl = './config.json';
    element.config = undefined;
    await ready;
    expect(element.config).toEqual([{ node: 'doc', name: 'Document' }]);
  });

  it.each(['http', 'network', 'json'] as const)('reports a resource-specific %s failure without exposing headers, URLs or response contents', async failure => {
    const element = elementWithURLs();
    element.configUrl = './config.json';
    element.requestHeaders = { Authorization: 'private-test-value' };
    if (failure === 'http') element.schemaUrl = './missing?private-test-value';
    fetcher.mockImplementationOnce(async () => {
      if (failure === 'network') throw new Error('private-test-value');
      return response('<remote/>');
    });
    fetcher.mockImplementationOnce(async () => response('<schema/>', failure === 'http' ? 403 : 200));
    fetcher.mockImplementationOnce(async () => response('<stylesheet/>'));
    fetcher.mockImplementationOnce(async () => response(failure === 'json' ? '{"private-test-value":' : '[]'));
    const failed = event(element, 'error');
    const ready = jest.fn();
    element.addEventListener('ready', ready);
    document.body.append(element);
    const detail = (await failed).detail;
    expect(detail).toMatchObject({
      phase: 'initialize', resource: failure === 'http' ? 'schema' : failure === 'json' ? 'config' : 'xml',
    });
    if (failure === 'http') expect(detail.status).toBe(403);
    expect(detail.message).not.toContain('private-test-value');
    expect(String(detail.error)).not.toContain('private-test-value');
    expect(element.shadowRoot!.querySelector('[role=alert]')?.textContent).toBe(`Editor initialize failed: ${detail.message}`);
    expect(ready).not.toHaveBeenCalled();
    expect(Editor).not.toHaveBeenCalled();
  });

  it('aborts stale loading after header/config changes and never initializes from a late response', async () => {
    let finish!: (value: Response) => void;
    fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const element = elementWithURLs();
    element.configUrl = './config.json';
    document.body.append(element);
    await Promise.resolve();
    const oldSignal = fetcher.mock.calls[0][1]!.signal!;
    const ready = event(element, 'ready');
    element.requestHeaders = { 'X-Editor-Test': 'new' };
    element.config = [{ node: 'doc', name: 'New config' }];
    expect(oldSignal.aborted).toBe(true);
    await ready;
    finish(response('<old/>'));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(Editor).toHaveBeenCalledTimes(1);
    expect(Editor).toHaveBeenCalledWith(expect.objectContaining({
      xml: '<remote/>', config: [{ node: 'doc', name: 'New config' }],
    }));
    expect((fetcher.mock.calls.at(-1)![1]!.headers as Headers).get('X-Editor-Test')).toBe('new');
  });

  it('cancels on disconnect, suppresses stale errors and reloads on reconnect', async () => {
    let fail!: (reason: Error) => void;
    fetcher.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    const element = elementWithURLs();
    const failed = jest.fn();
    const ready = jest.fn();
    element.addEventListener('error', failed);
    element.addEventListener('ready', ready);
    document.body.append(element);
    await Promise.resolve();
    const signal = fetcher.mock.calls[0][1]!.signal!;
    element.remove();
    expect(signal.aborted).toBe(true);
    fail(new Error('late response'));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(failed).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
    expect(Editor).not.toHaveBeenCalled();
    const reconnected = event(element, 'ready');
    document.body.append(element);
    await reconnected;
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid headers before making requests without revealing their values', async () => {
    const element = elementWithURLs();
    element.requestHeaders = { Authorization: 'private-test-value\nbad' };
    const failed = event(element, 'error');
    document.body.append(element);
    expect((await failed).detail.message).toBe('Invalid request headers.');
    expect(fetcher).not.toHaveBeenCalled();
  });
});
