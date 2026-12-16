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

it('refuses supplied internal provenance metadata', () => {
  const document = stylesheet(`<xsl:template match="p"><div><p xmlns:editor="${EDITOR_NAMESPACE}"
    editor:text-wrapper="token"><xsl:apply-templates/></p></div></xsl:template>`);
  expect(() => markTextWrappers(document, 'token')).toThrow(/reserved/i);
});
