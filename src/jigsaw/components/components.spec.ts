/// <reference types="node" />
import { readFileSync } from 'fs';
import { join } from 'path';
import { compileScript, parse } from '@vue/compiler-sfc';
import { createApp, defineComponent, h, nextTick, ref } from 'vue';
import { createStore } from 'vuex';
import * as ts from 'typescript';
import { jigsawStore } from '../store';

function loadComponent(file: string, modules: Record<string, unknown>) {
  const source = readFileSync(join(__dirname, file), 'utf8');
  const descriptor = parse(source, { filename: file }).descriptor;
  const script = compileScript(descriptor, { id: file, inlineTemplate: true });
  const code = ts.transpileModule(script.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const localRequire = (name: string) => {
    if (name in modules) return modules[name];
    return require(name);
  };
  new Function('require', 'module', 'exports', code)(localRequire, module, module.exports);
  return (module.exports as { default: ReturnType<typeof defineComponent> }).default;
}

describe('Jigsaw components', () => {
  it('waits for initialization and displays load errors', async () => {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    class Editor {
      static latest: Editor;
      document = { root: { attributes: [] } };
      save = jest.fn();
      ready = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
      handlers: Record<string, (event: { data: unknown }) => void> = {};
      constructor() { Editor.latest = this; }
      on(name: string, handler: (event: { data: unknown }) => void) { this.handlers[name] = handler; }
    }
    const child = defineComponent({ template: '<div class="child" />' });
    const component = loadComponent('../Jigsaw.vue', {
      './jigsaw': { JigsawEditor: Editor },
      './store': require('../store'),
      '@/jigsaw/components/toolbar/JigsawToolbar.vue': child,
      '@/jigsaw/components/EditableContent.vue': child,
      '@/jigsaw/components/toolbar/JigsawNodeToolbar.vue': child,
      './components/JigsawAttributeDialog.vue': child,
      './components/JigsawDocumentMenu.vue': child,
    });
    const saved = jest.fn();
    const mount = () => {
      const store = createStore({ modules: { jigsaw: { ...jigsawStore, state: { editor: null, selection: null, context: null } } } });
      const host = document.createElement('div');
      const app = createApp(component, { xml: 'x', stylesheet: 'x', schema: 'x', config: 'x', onSave: saved });
      app.use(store).mount(host);
      return { app, host };
    };
    const first = mount();
    expect(first.host.querySelector('.child')).toBeNull();
    resolve();
    await Promise.resolve();
    await nextTick();
    expect(first.host.querySelectorAll('.child')).toHaveLength(5);
    first.host.querySelector('.child')!.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true,
    }));
    expect(Editor.latest.save).toHaveBeenCalledTimes(1);
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    first.host.querySelector('.jigsaw-shell')!.appendChild(dialog);
    first.host.querySelector('.child')!.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true,
    }));
    expect(Editor.latest.save).toHaveBeenCalledTimes(1);
    dialog.remove();
    Editor.latest.handlers.save({ data: '<doc/>' });
    expect(saved).toHaveBeenCalledWith('<doc/>');
    first.app.unmount();

    const second = mount();
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    reject(new Error('load failed'));
    await Promise.resolve();
    await nextTick();
    await nextTick();
    expect(second.host.querySelector('[role=alert]')?.textContent).toContain('load failed');
    expect(second.host.querySelector('.child')).toBeNull();
    log.mockRestore();
    second.app.unmount();
  });

  it('reads the namespaced toolbar context and handles a missing editor', async () => {
    const component = loadComponent('toolbar/JigsawNodeToolbar.vue', {
      '../../store': require('../store'),
      './JigsawContextActions.vue': defineComponent({ template: '<span />' }),
    });
    const store = createStore({ modules: { jigsaw: { ...jigsawStore, state: { editor: null, selection: null, context: null } } } });
    const host = document.createElement('div');
    const app = createApp(component);
    app.use(store).mount(host);
    expect(host.textContent).toBe('');
    store.commit('jigsaw/SetEditor', {
      getPath: () => [{ name: 'root' }],
      nodeConfig: { getNodePrettyName: (name: string) => `Pretty ${name}` },
      off: jest.fn(),
    });
    await nextTick();
    expect(host.textContent).toContain('Pretty root');
    store.commit('jigsaw/SetContext', { getPath: () => [{ name: 'child' }] });
    await nextTick();
    expect(host.textContent).toContain('Pretty child');
    app.unmount();
  });

  it('uses the document menu target and parent, restoring selection before revalidated actions', async () => {
    const component = loadComponent('JigsawDocumentMenu.vue', {
      './toolbar/JigsawContextActions.vue': loadComponent('toolbar/JigsawContextActions.vue', {}),
    });
    const parent = { uuid: 'parent', name: 'parent', parentNode: null, canBeRemoved: () => false };
    const node = { uuid: 'child', name: 'child', parentNode: parent, canBeRemoved: () => true };
    let live = true;
    const editor = {
      document: { root: { getComplexNode: (id: string) => live && id === node.uuid ? node : parent } },
      nodeConfig: { getNodePrettyName: (name: string) => name },
      getInsertableNames: (item: { uuid: string }) => item.uuid === parent.uuid ? ['child'] : [],
      insertChild: jest.fn(() => false), emit: jest.fn(), on: jest.fn(), off: jest.fn(),
    };
    const host = document.createElement('div');
    const content = document.createElement('div');
    content.contentEditable = 'true';
    content.setAttribute('contenteditable', 'true');
    content.textContent = 'hello';
    document.body.append(host, content);
    content.focus();
    const range = document.createRange();
    range.setStart(content.firstChild!, 1);
    range.setEnd(content.firstChild!, 4);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    const menu = ref<{ open: (target: object, x: number, y: number, content: HTMLElement) => Promise<void> } | null>(null);
    const app = createApp(defineComponent({
      setup: () => () => h(component, { ref: menu, editor, locale: 'en' }),
    }));
    app.mount(host);
    await menu.value!.open(node, 20, 20, content);
    await nextTick();
    expect(Array.from(host.querySelectorAll('section strong')).map((heading) => heading.textContent))
      .toEqual(['child', 'Parent: parent']);
    const insert = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Add: child'))!;
    insert.click();
    expect(editor.insertChild).toHaveBeenCalledWith(parent, 'child');
    expect(editor.emit).toHaveBeenCalledWith('editError', expect.stringContaining('no longer allowed'));
    expect(document.getSelection()?.toString()).toBe('ell');
    await nextTick();
    await menu.value!.open(node, 20, 20, content);
    live = false;
    host.querySelector('button')!.click();
    expect(editor.emit).toHaveBeenCalledWith('editError', expect.stringContaining('no longer available'));
    app.unmount();
    host.remove();
    content.remove();
  });

  it('displays a subsequent render failure without discarding the editor', () => {
    const component = loadComponent('EditableContent.vue', {});
    const editor = {
      getRenderer: () => ({}),
      getXHTML: () => { throw new Error('transform failed'); },
      on: jest.fn(), off: jest.fn(),
    };
    const store = createStore({ modules: { jigsaw: {
      ...jigsawStore, state: { editor, selection: null, context: null },
    } } });
    const host = document.createElement('div');
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const app = createApp(component);
    app.use(store).mount(host);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('transform failed');
    expect(editor.on).toHaveBeenCalledWith('changedDocument', expect.any(Function));
    app.unmount();
    log.mockRestore();
  });

  it('exposes supported toolbar actions and saves through the editor', async () => {
    const component = loadComponent('toolbar/JigsawToolbar.vue', {
      '../../util/word-count': { countDocumentWords: () => ({ words: 0, approximate: false }) },
      '../../document/elements/complex-node-base': require('../document/elements/complex-node-base'),
      '../../node-config/node-configuration': require('../node-config/node-configuration'),
      './JigsawIcon.vue': defineComponent({ template: '<span />' }),
      '../../assets/front-crafter.svg': 'logo.svg',
      '../../../../package.json': { version: 'test-version' },
      './JigsawContextActions.vue': loadComponent('toolbar/JigsawContextActions.vue', {}),
    });
    const context = { name: 'doc', uuid: 'doc', canBeRemoved: () => false, getPath: () => [context] };
    const editor = {
      document: { root: context },
      nodeConfig: { getNodePrettyName: (name: string) => name, getMapping: () => undefined, getNodeHelp: () => [] },
      getInsertableNames: () => ['p'],
      findText: () => [],
      insertChild: jest.fn(() => true), emit: jest.fn(), save: jest.fn(), undo: jest.fn(), redo: jest.fn(),
      on: jest.fn(), off: jest.fn(), canUndo: false, canRedo: false,
    };
    const store = createStore({ modules: { jigsaw: {
      ...jigsawStore, state: { editor, selection: null, context },
    } } });
    const host = document.createElement('div');
    const app = createApp(component);
    app.use(store).mount(host);
    const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    expect(button('Undo').disabled).toBe(true);
    host.querySelector<HTMLButtonElement>('button.save')!.click();
    expect(editor.save).toHaveBeenCalledTimes(1);
    const add = [...host.querySelectorAll<HTMLButtonElement>('.insert-popup button')]
      .find((item) => item.textContent?.includes('Add: p'))!;
    add.click();
    expect(editor.insertChild).toHaveBeenCalledWith(context, 'p');
    app.unmount();
  });

  it('updates settings and displays host save status without claiming persistence', async () => {
    const component = loadComponent('toolbar/JigsawToolbar.vue', {
      '../../util/word-count': { countDocumentWords: () => ({ words: 12, approximate: false }) },
      '../../document/elements/complex-node-base': require('../document/elements/complex-node-base'),
      '../../node-config/node-configuration': require('../node-config/node-configuration'),
      './JigsawIcon.vue': defineComponent({ template: '<span />' }),
      '../../assets/front-crafter.svg': 'logo.svg',
      '../../../../package.json': { version: 'test-version' },
      './JigsawContextActions.vue': defineComponent({ template: '<span />' }),
    });
    const context = { name: 'doc', uuid: 'doc', canBeRemoved: () => false, getPath: () => [context] };
    const editor = {
      document: { root: context }, nodeConfig: { getNodePrettyName: (name: string) => name, getMapping: () => undefined, getNodeHelp: () => [{ node: 'doc', name: 'Document', help: '<plain text>' }] },
      getInsertableNames: () => [], findText: () => [], on: jest.fn(), off: jest.fn(),
      canUndo: false, canRedo: false,
    };
    const store = createStore({ modules: { jigsaw: {
      ...jigsawStore, state: { editor, selection: null, context },
    } } });
    const settings = { theme: jest.fn(), spellcheck: jest.fn(), showWordCount: jest.fn(), locale: jest.fn() };
    const host = document.createElement('div');
    const app = createApp(component, {
      showWordCount: true, saveStatus: 'saving', projectUrl: 'https://example.com/jigsaw',
      'onUpdate:theme': settings.theme, 'onUpdate:spellcheck': settings.spellcheck,
      'onUpdate:showWordCount': settings.showWordCount, 'onUpdate:locale': settings.locale,
    });
    app.use(store).mount(host);
    expect(host.querySelector('.live-count')?.textContent).toContain('12');
    expect(host.querySelector('.save-status')?.textContent).toBe('Saving');
    expect(host.querySelector('dialog[aria-label="Editor help"]')?.textContent).toContain('<plain text>');
    expect(host.querySelector('dialog[aria-label="Editor help"] b')).toBeNull();
    expect(host.querySelector('.brand-menu')?.textContent).toContain('Settings');
    expect(host.querySelector('.brand-menu')?.textContent).toContain('Document information');
    expect(host.querySelector('.brand-menu')?.textContent).toContain('About');
    expect(host.querySelector('dialog[aria-label="About Jigsaw"]')?.textContent).toContain('Application version test-version');
    expect(host.querySelector('dialog[aria-label="About Jigsaw"] a')?.getAttribute('href')).toBe('https://example.com/jigsaw');
    const selects = host.querySelectorAll('dialog select');
    (selects[0] as HTMLSelectElement).value = 'dark';
    selects[0].dispatchEvent(new Event('change'));
    (selects[1] as HTMLSelectElement).value = 'nl';
    selects[1].dispatchEvent(new Event('change'));
    const checkbox = host.querySelector<HTMLInputElement>('dialog input[type=checkbox]')!;
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change'));
    expect(settings.theme).toHaveBeenCalledWith('dark');
    expect(settings.locale).toHaveBeenCalledWith('nl');
    expect(settings.spellcheck).toHaveBeenCalledWith(false);
    app.unmount();
  });

  it('uses configured attribute labels and preserves values that cannot fit a single-line input', async () => {
    const component = loadComponent('JigsawAttributeDialog.vue', {
      '../document/attribute-edit': {
        attributeFields: () => [
          { name: 'id', namespaceURI: null, qualifiedName: 'id', required: true,
            editable: true, reason: null, type: 1, present: true, value: '99999999999999999999' },
          { name: 'note', namespaceURI: null, qualifiedName: 'note', required: false,
            editable: true, reason: null, type: 0, present: true, value: 'first\nsecond' },
        ],
        attributeSignature: () => 'original',
      },
      '../schema/definition/schema-definition': require('../schema/definition/schema-definition'),
    });
    const editor = {
      captureSelection: () => null,
      nodeConfig: { getNodePrettyName: () => 'Document',
        getAttributePrettyName: (_node: string, _ns: string, name: string) => name === 'id' ? 'Identifier' : name },
      editAttributes: jest.fn(() => null),
    };
    const host = document.createElement('div');
    const mounted = ref<{ open: (node: object) => Promise<void> } | null>(null);
    const app = createApp(defineComponent({
      setup: () => () => h(component, { ref: mounted, editor, locale: 'en' }),
    }));
    app.mount(host);
    const dialog = host.querySelector('dialog')!;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    await mounted.value!.open({ name: 'doc', namespaceURI: null });
    await nextTick();
    const fields = host.querySelectorAll('fieldset');
    expect(fields[0].querySelector('legend')?.textContent).toContain('Identifier');
    expect(fields[0].querySelector<HTMLInputElement>('input[type=text]')?.value).toBe('99999999999999999999');
    expect(fields[1].querySelector<HTMLInputElement>('input[type=text]')?.disabled).toBe(true);
    expect(fields[1].querySelector<HTMLInputElement>('input[type=text]')?.value).toBe('first\\nsecond');
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'a\nb' } });
    fields[0].querySelector('input[type=text]')!.dispatchEvent(paste);
    await nextTick();
    expect(paste.defaultPrevented).toBe(true);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('line breaks');
    app.unmount();
  });
});
