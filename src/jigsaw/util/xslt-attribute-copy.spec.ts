import { markAttributeCopyOutputs } from './xslt-attribute-copy';

const XSL = 'http://www.w3.org/1999/XSL/Transform';
const parse = (body: string) => new DOMParser().parseFromString(
  `<xsl:stylesheet xmlns:xsl="${XSL}" xmlns:editor="https://www.front-crafter.nl/jigsaw" version="1.0">${body}</xsl:stylesheet>`,
  'application/xml');

it('marks outputs only after leading explicit attribute copies', () => {
  const stylesheet = parse(`<xsl:template match="cell"><td><xsl:copy-of select="@colspan | @rowspan"/>
    <xsl:apply-templates/></td></xsl:template>`);
  markAttributeCopyOutputs(stylesheet);
  const td = stylesheet.getElementsByTagName('td')[0];
  expect(Array.from(td.children).map(child => child.localName)).toEqual(['copy-of', 'processing-instruction', 'apply-templates']);
  expect(td.children[1].getAttribute('name')).toBe('editor-id');
});

it.each([
  '<xsl:copy-of select="@*"/>',
  '<xsl:copy-of select="@editor:node-id"/>',
  '<xsl:copy-of select="@colspan | child"/>',
  '<xsl:value-of select="."/><xsl:copy-of select="@colspan"/>',
  '<xsl:copy-of select="@colspan"/><xsl:attribute name="x">y</xsl:attribute>',
])('does not inject markers for unsafe output %s', body => {
  const stylesheet = parse(`<xsl:template match="cell"><td>${body}</td></xsl:template>`);
  markAttributeCopyOutputs(stylesheet);
  expect(stylesheet.getElementsByTagNameNS(XSL, 'processing-instruction')).toHaveLength(0);
});

it('does not inject when another template may emit attributes into the caller', () => {
  const stylesheet = parse(`<xsl:template match="cell"><td><xsl:copy-of select="@colspan"/><xsl:apply-templates/></td></xsl:template>
    <xsl:template match="node()"><xsl:attribute name="unsafe">x</xsl:attribute></xsl:template>`);
  markAttributeCopyOutputs(stylesheet);
  expect(stylesheet.getElementsByTagNameNS(XSL, 'processing-instruction')).toHaveLength(0);
});

it('does not infer safety for extension elements', () => {
  const stylesheet = parse(`<xsl:template match="cell"><td><xsl:copy-of select="@colspan"/><xsl:apply-templates/></td></xsl:template>`);
  stylesheet.documentElement.setAttribute('extension-element-prefixes', 'ext');
  markAttributeCopyOutputs(stylesheet);
  expect(stylesheet.getElementsByTagNameNS(XSL, 'processing-instruction')).toHaveLength(0);
});
