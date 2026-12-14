/// <reference types="node" />
import { parseXMLDocument } from './dom.util';

jest.mock('xslt-polyfill/xslt-polyfill.min.js?url', () => ({ default: '/polyfill.js' }), { virtual: true });

describe('XSLT initialization and transformation', () => {
  const originalProcessor = Object.getOwnPropertyDescriptor(window, 'XSLTProcessor');
  const globals = window as Window & {
    xsltPolyfillInstalled?: boolean;
    xsltPolyfillReady?: () => Promise<void>;
    xsltDontAutoloadXmlDocs?: boolean;
    xsltUsePolyfillOnlyIfNeeded?: boolean;
  };
  const setProcessor = (value: unknown) =>
    Object.defineProperty(window, 'XSLTProcessor', { configurable: true, writable: true, value });

  beforeEach(() => {
    jest.resetModules();
    delete globals.xsltPolyfillInstalled;
    delete globals.xsltPolyfillReady;
    delete globals.xsltDontAutoloadXmlDocs;
    delete globals.xsltUsePolyfillOnlyIfNeeded;
    delete (window as { XSLTProcessor?: typeof XSLTProcessor }).XSLTProcessor;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalProcessor) Object.defineProperty(window, 'XSLTProcessor', originalProcessor);
    else delete (window as { XSLTProcessor?: typeof XSLTProcessor }).XSLTProcessor;
    delete globals.xsltPolyfillInstalled;
    delete globals.xsltPolyfillReady;
    delete globals.xsltDontAutoloadXmlDocs;
    delete globals.xsltUsePolyfillOnlyIfNeeded;
  });

  it('leaves a native processor untouched without loading the polyfill', async () => {
    const native = jest.fn();
    setProcessor(native);
    const append = jest.spyOn(document.head, 'appendChild');
    const { ensureXsltProcessor } = require('./xslt');
    await ensureXsltProcessor();
    expect(window.XSLTProcessor).toBe(native);
    expect(append).not.toHaveBeenCalled();
  });

  it('loads once, handles an undefined property, and waits for WASM readiness', async () => {
    setProcessor(undefined);
    let resolveReady!: () => void;
    const ready = new Promise<void>((resolve) => { resolveReady = resolve; });
    const append = jest.spyOn(document.head, 'appendChild').mockImplementation((node) => {
      expect('XSLTProcessor' in window).toBe(false);
      expect(globals.xsltDontAutoloadXmlDocs).toBe(true);
      expect(globals.xsltUsePolyfillOnlyIfNeeded).toBe(true);
      setProcessor(jest.fn());
      globals.xsltPolyfillReady = () => ready;
      (node as HTMLScriptElement).onload!(new Event('load'));
      return node;
    });
    const { ensureXsltProcessor } = require('./xslt');
    const first = ensureXsltProcessor();
    expect(ensureXsltProcessor()).toBe(first);
    let completed = false;
    first.then(() => { completed = true; });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(completed).toBe(false);
    resolveReady();
    await first;
    expect(append).toHaveBeenCalledTimes(1);
  });

  it.each(['script', 'wasm'])('reports %s failures to all callers', async (failure) => {
    jest.spyOn(document.head, 'appendChild').mockImplementation((node) => {
      if (failure === 'script') (node as HTMLScriptElement).onerror!(new Event('error'));
      else {
        setProcessor(jest.fn());
        globals.xsltPolyfillReady = () => Promise.reject(new Error('WASM blocked'));
        (node as HTMLScriptElement).onload!(new Event('load'));
      }
      return node;
    });
    const { ensureXsltProcessor } = require('./xslt');
    const first = ensureXsltProcessor();
    await expect(first).rejects.toThrow(failure === 'script' ? 'Could not load' : 'WASM blocked');
    await expect(ensureXsltProcessor()).rejects.toThrow('Failed to initialize XSLT');
  });

  it('waits for an already-installed polyfill and reports readiness failures', async () => {
    setProcessor(jest.fn());
    globals.xsltPolyfillInstalled = true;
    globals.xsltPolyfillReady = () => Promise.reject(new Error('WASM blocked'));
    const { ensureXsltProcessor } = require('./xslt');
    await expect(ensureXsltProcessor()).rejects.toThrow('Failed to initialize XSLT: WASM blocked');
  });

  it('rejects null, parser-error and thrown transformation results', () => {
    const { transformDocument } = require('./xslt');
    const source = parseXMLDocument('<doc/>');
    const transform = jest.fn();
    setProcessor(jest.fn().mockImplementation(() => ({
      importStylesheet: jest.fn(), transformToDocument: transform,
    })));
    transform.mockReturnValueOnce(null)
      .mockReturnValueOnce(new DOMParser().parseFromString('<html><body><parsererror>bad</parsererror></body></html>', 'text/xml'))
      .mockImplementationOnce(() => { throw new Error('bad stylesheet'); })
      .mockReturnValueOnce(source);
    expect(() => transformDocument(source, source, 'render')).toThrow('Failed to render');
    expect(() => transformDocument(source, source, 'render')).toThrow('invalid document');
    expect(() => transformDocument(source, source, 'render')).toThrow('bad stylesheet');
    expect(transformDocument(source, source, 'render')).toBe(source);
  });
});
