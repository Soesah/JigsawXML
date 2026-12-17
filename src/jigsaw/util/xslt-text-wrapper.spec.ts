import { EDITOR_NAMESPACE } from '../core/info';
import { parseXMLDocument } from './dom.util';
import { markTextWrappers } from './xslt-text-wrapper';

const stylesheet = (content: string) => parseXMLDocument(
  `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${content}</xsl:stylesheet>`,
);
const marked = (instruction: string, extra = '') => {
  const document = stylesheet(`<xsl:template match="p"><div><p>${instruction}</p></div></xsl:template>${extra}`);
  markTextWrappers(document, 'token');
  return document.querySelector('div > p')!.getAttributeNS(EDITOR_NAMESPACE, 'text-wrapper');
};

it('marks only proven identity output inside a mapped template root', () => {
  expect(marked('<xsl:apply-templates/>')).toBe('token');
  expect(marked('<xsl:apply-templates select="node()"/>')).toBe('token');
  expect(marked('<xsl:value-of select="."/>')).toBe('token');
  expect(marked('<xsl:text>Hello</xsl:text>')).toBeNull();
  expect(marked('<xsl:value-of select="translate(., \'a\', \'A\')"/>')).toBeNull();
  expect(marked('<xsl:apply-templates mode="alternate"/>')).toBeNull();
  expect(marked('<xsl:apply-templates/>', '<xsl:template match="text()"><xsl:value-of select="."/></xsl:template>')).toBeNull();
  expect(marked('<xsl:apply-templates/>', '<xsl:template match="node()"><xsl:value-of select="."/></xsl:template>')).toBeNull();
});

it('marks a direct template root only for proven identity output', () => {
  const document = stylesheet(`<xsl:template match="heading"><h2><xsl:apply-templates/></h2></xsl:template>
    <xsl:template match="other"><h3><xsl:if test="."><xsl:apply-templates/></xsl:if></h3></xsl:template>
    <xsl:template match="cell"><td><xsl:copy-of select="@colspan | @rowspan"/><xsl:apply-templates/></td></xsl:template>
    <xsl:template match="unsafe"><p><xsl:copy-of select="node()"/><xsl:apply-templates/></p></xsl:template>`);
  markTextWrappers(document, 'token');
  expect(document.querySelector('h2')?.getAttributeNS(EDITOR_NAMESPACE, 'text-wrapper')).toBe('token');
  expect(document.querySelector('h3')?.hasAttributeNS(EDITOR_NAMESPACE, 'text-wrapper')).toBe(false);
  expect(document.querySelector('td')?.getAttributeNS(EDITOR_NAMESPACE, 'text-wrapper')).toBe('token');
  expect(document.querySelector('p')?.hasAttributeNS(EDITOR_NAMESPACE, 'text-wrapper')).toBe(false);
});

it.each(['db:*', 'db:section/db:*', 'db:* | other:*'])(
  'allows element-only namespace wildcard dispatch: %s', match => {
    expect(marked('<xsl:apply-templates/>', `<xsl:template match="${match}"/>`)).toBe('token');
  },
);

it.each(['db:*/text()', 'db:* | text()', 'db:* | node()', 'db:*[@id]'])(
  'does not infer unchanged text dispatch from %s', match => {
    expect(marked('<xsl:apply-templates/>', `<xsl:template match="${match}"/>`)).toBeNull();
  },
);

it('refuses supplied internal provenance metadata', () => {
  const document = stylesheet(`<xsl:template match="p"><div><p xmlns:editor="${EDITOR_NAMESPACE}"
    editor:text-wrapper="token"><xsl:apply-templates/></p></div></xsl:template>`);
  expect(() => markTextWrappers(document, 'token')).toThrow(/reserved/i);
});

it.each(['h2', 'h3', 'h4', 'figcaption'])('marks a nested %s only when it has identity content', tag => {
  const document = stylesheet(`<xsl:template match="heading"><div><section><${tag}>
    <xsl:apply-templates/></${tag}></section></div></xsl:template>`);
  markTextWrappers(document, 'token');
  expect(document.querySelector(tag)?.getAttributeNS(EDITOR_NAMESPACE, 'text-wrapper')).toBe('token');
});

it('does not mark interactive, dynamically transformed or unproven content', () => {
  const document = stylesheet(`<xsl:template match="heading"><div>
    <button><xsl:apply-templates/></button>
    <h3 role="button"><xsl:apply-templates/></h3>
    <h4><xsl:value-of select="translate(., 'a', 'A')"/></h4>
    <section><xsl:if test="."><h2><xsl:apply-templates/></h2></xsl:if></section>
  </div></xsl:template>`);
  markTextWrappers(document, 'token');
  for (const tag of ['button', 'h2', 'h3', 'h4']) {
    expect(document.querySelector(tag)?.hasAttributeNS(EDITOR_NAMESPACE, 'text-wrapper')).toBe(false);
  }
});
