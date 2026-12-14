/// <reference types="node" />
import { readFileSync } from 'fs';
import { join } from 'path';
import { compileScript, parse } from '@vue/compiler-sfc';
import { createApp, defineComponent, nextTick } from 'vue';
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
    expect(first.host.querySelectorAll('.child')).toHaveLength(3);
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
    });
    const store = createStore({ modules: { jigsaw: { ...jigsawStore, state: { editor: null, selection: null, context: null } } } });
    const host = document.createElement('div');
    const app = createApp(component);
    app.use(store).mount(host);
    expect(host.textContent).toBe('');
    store.commit('jigsaw/SetEditor', {
      getPath: () => [{ name: 'root' }],
      nodeConfig: { getNodePrettyName: (name: string) => `Pretty ${name}` },
    });
    await nextTick();
    expect(host.textContent).toContain('Pretty root');
    store.commit('jigsaw/SetContext', { getPath: () => [{ name: 'child' }] });
    await nextTick();
    expect(host.textContent).toContain('Pretty child');
    app.unmount();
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
    const component = loadComponent('toolbar/JigsawToolbar.vue', {});
    const context = { name: 'doc', canBeRemoved: () => false };
    const editor = {
      document: { root: context },
      nodeConfig: { getNodePrettyName: (name: string) => name },
      getInsertableNames: () => ['p'],
      insertChild: jest.fn(), save: jest.fn(), undo: jest.fn(), redo: jest.fn(),
      on: jest.fn(), off: jest.fn(), canUndo: false, canRedo: false,
    };
    const store = createStore({ modules: { jigsaw: {
      ...jigsawStore, state: { editor, selection: null, context },
    } } });
    const host = document.createElement('div');
    const app = createApp(component);
    app.use(store).mount(host);
    const buttons = host.querySelectorAll('button');
    expect(buttons[1].disabled).toBe(true);
    buttons[0].click();
    expect(editor.save).toHaveBeenCalledTimes(1);
    const select = host.querySelector('select')!;
    select.value = 'p';
    select.dispatchEvent(new Event('change'));
    await nextTick();
    buttons[3].click();
    expect(editor.insertChild).toHaveBeenCalledWith(context, 'p');
    app.unmount();
  });
});
