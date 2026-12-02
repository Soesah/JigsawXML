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
      ready = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
      on() {}
    }
    const child = defineComponent({ template: '<div class="child" />' });
    const component = loadComponent('../Jigsaw.vue', {
      './jigsaw': { JigsawEditor: Editor },
      './store': require('../store'),
      '@/jigsaw/components/toolbar/JigsawToolbar.vue': child,
      '@/jigsaw/components/EditableContent.vue': child,
      '@/jigsaw/components/menu/JigsawContextMenu.vue': child,
      '@/jigsaw/components/toolbar/JigsawNodeToolbar.vue': child,
    });
    const mount = () => {
      const store = createStore({ modules: { jigsaw: { ...jigsawStore, state: { editor: null, selection: null, context: null } } } });
      const host = document.createElement('div');
      const app = createApp(component, { xml: 'x', stylesheet: 'x', schema: 'x', config: 'x' });
      app.use(store).mount(host);
      return { app, host };
    };
    const first = mount();
    expect(first.host.querySelector('.child')).toBeNull();
    resolve();
    await Promise.resolve();
    await nextTick();
    expect(first.host.querySelectorAll('.child')).toHaveLength(4);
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
      './JigsawToolbarItem.vue': defineComponent({ template: '<div><slot /></div>' }),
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
});
