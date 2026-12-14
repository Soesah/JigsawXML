import { JigsawEditor } from './jigsaw-editor';
import './jigsaw-xml';
import { JigsawElement, JigsawXML } from './index';
import { EditorControls } from './ui/editor-controls';

jest.mock('./jigsaw-xml.css', () => ({}));

jest.mock('./jigsaw-editor', () => ({
  JigsawEditor: jest.fn().mockImplementation(() => ({
    ready: Promise.resolve(),
    document: { root: { attributes: [] } },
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
    connect: jest.fn(), dispose: jest.fn(), update: jest.fn(),
    setSaveStatus: jest.fn(), setProjectUrl: jest.fn(), setContext: jest.fn(), showError: jest.fn(),
  })),
}));

const Editor = jest.mocked(JigsawEditor);

afterEach(() => {
  document.body.replaceChildren();
  Editor.mockClear();
});

it('registers the renamed class and preserves the previous package export', () => {
  expect(customElements.get('jigsaw-xml')).toBe(JigsawXML);
  expect(JigsawElement).toBe(JigsawXML);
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
    detail: { xml: '<doc/>' }, bubbles: true, composed: true,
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
    detail: { xml: '<doc/>' }, bubbles: true, composed: true,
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
  expect(element.querySelector('[role=alert]')?.textContent).toContain('bad stylesheet');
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
  expect(ready).not.toHaveBeenCalled();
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
  const ready = jest.fn();
  element.addEventListener('ready', ready);
  element.xml = '<second/>';
  await Promise.resolve();
  await Promise.resolve();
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
