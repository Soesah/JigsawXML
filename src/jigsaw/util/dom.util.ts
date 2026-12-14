import { EDITOR_NAMESPACE } from '../core/info';

export const parseXMLDocument = (contents: string): Document => {
  const markup = contents.match(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE\b/g);
  if (markup?.includes('<!DOCTYPE')) {
    throw new Error('XML document types and entity declarations are not supported by the editor.');
  }
  const parser = new DOMParser();
  const document = parser.parseFromString(contents, 'text/xml');
  if (document.getElementsByTagName('parsererror').length) {
    throw new Error('Invalid XML document.');
  }
  return document;
};

export const getElementsByXpath = (doc: Document, xpath: string): Node[] => {
  const result = doc.evaluate(
    xpath,
    doc,
    {
      lookupNamespaceURI: (prefix) => (prefix ? EDITOR_NAMESPACE : ''),
    },
    XPathResult.UNORDERED_NODE_SNAPSHOT_TYPE,
    null,
  );

  let item = result.snapshotItem(0);
  let items: Node[] = item ? [item] : [];

  while (items.length < result.snapshotLength) {
    item = result.snapshotItem(items.length);
    items = item ? [...items, item] : items;
  }

  items = items.filter((node) => node);

  if (items.length === 0) {
    throw new Error(`Node not found '${xpath}'`);
  }

  return items;
};

export const getElementByXpath = (doc: Document, xpath: string): Node =>
  getElementsByXpath(doc, xpath)[0];
