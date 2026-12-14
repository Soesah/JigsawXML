type XsltWindow = Window & {
  xsltDontAutoloadXmlDocs?: boolean;
  xsltUsePolyfillOnlyIfNeeded?: boolean;
  xsltPolyfillReady?: () => Promise<void>;
  xsltPolyfillInstalled?: boolean;
};

let initialization: Promise<void> | undefined;

export function ensureXsltProcessor(): Promise<void> {
  if (initialization) return initialization;
  const globals = window as XsltWindow;
  if (globals.xsltPolyfillInstalled && globals.xsltPolyfillReady) {
    initialization = Promise.resolve().then(() => globals.xsltPolyfillReady!()).catch((reason: unknown) => {
      throw new Error(`Failed to initialize XSLT: ${reason instanceof Error ? reason.message : String(reason)}`);
    });
    return initialization;
  }
  if (typeof window.XSLTProcessor === 'function') return Promise.resolve();

  initialization = (async () => {
    try {
      // The polyfill expects an absent property rather than one set to undefined.
      if ('XSLTProcessor' in window && !delete (window as { XSLTProcessor?: typeof XSLTProcessor }).XSLTProcessor) {
        throw new Error('The unavailable XSLTProcessor cannot be replaced.');
      }
      globals.xsltDontAutoloadXmlDocs = true;
      globals.xsltUsePolyfillOnlyIfNeeded = true;
      const { default: url } = await import('xslt-polyfill/xslt-polyfill.min.js?url');
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Could not load the XSLT polyfill script.'));
        document.head.appendChild(script);
      });
      if (globals.xsltPolyfillReady) await globals.xsltPolyfillReady();
      if (typeof window.XSLTProcessor !== 'function') {
        throw new Error('XSLTProcessor is unavailable after loading the polyfill.');
      }
    } catch (reason) {
      throw new Error(`Failed to initialize XSLT: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  })();
  return initialization;
}

export function transformDocument(stylesheet: Document, source: Document, operation: string): Document {
  try {
    const processor = new XSLTProcessor();
    processor.importStylesheet(stylesheet);
    const result = processor.transformToDocument(source);
    if (!result?.documentElement ||
        result.documentElement.localName === 'parsererror' ||
        result.querySelector('body > parsererror')) {
      throw new Error('The processor returned an invalid document.');
    }
    return result;
  } catch (reason) {
    throw new Error(`Failed to ${operation}: ${reason instanceof Error ? reason.message : String(reason)}`);
  }
}
