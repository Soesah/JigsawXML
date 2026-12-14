import { EDITOR_NAMESPACE } from '../core/info';
import { parseXMLDocument } from './dom.util';
import { markBuiltinAttributeDispatch } from './xslt-attribute-dispatch';

const XSL = 'http://www.w3.org/1999/XSL/Transform';
const wrap = (templates: string) => parseXMLDocument(`<xsl:stylesheet version="1.0"
  xmlns:xsl="${XSL}" xmlns:a="urn:one" xmlns:b="urn:one">${templates}</xsl:stylesheet>`);
const candidate = `<xsl:template match="@a:kind" mode="label"><span>
  <xsl:apply-templates select="."/></span></xsl:template>`;

function marked(stylesheet: Document): string | null {
  markBuiltinAttributeDispatch(stylesheet);
  return stylesheet.getElementsByTagNameNS(XSL, 'apply-templates')[0]
    ?.getAttributeNS(EDITOR_NAMESPACE, 'dispatch-test') ?? null;
}

it('marks a provably built-in default dispatch with a runtime expanded-name guard', () => {
  const stylesheet = wrap(`<xsl:template match="doc/item|title"><div/></xsl:template>
    <xsl:template match="@other"><span/></xsl:template>${candidate}`);
  const test = marked(stylesheet);
  expect(test).toContain("local-name() = 'kind'");
  expect(test).toContain("namespace-uri() = 'urn:one'");
  expect(test).toContain('count(. | ../@*) = count(../@*)');
});

it.each([
  '<xsl:template match="@b:kind"><b>transformed</b></xsl:template>',
  '<xsl:template match="@kind"><b>transformed</b></xsl:template>',
  '<xsl:template match="@*"><xsl:value-of select="."/></xsl:template>',
  '<xsl:template match="@*[local-name()=\'kind\']"><b/></xsl:template>',
  '<xsl:template match="node()"><b/></xsl:template>',
  '<xsl:template match="key(\'k\', \'v\')"><b/></xsl:template>',
  '<xsl:include href="external.xsl"/>',
  '<xsl:import href="external.xsl"/>',
])('does not infer built-in dispatch when rules can be ambiguous: %s', rule => {
  expect(marked(wrap(rule + candidate))).toBeNull();
});

it('does not mark alternate modes, parameterized calls, wildcard matches or dynamic selection', () => {
  const stylesheet = wrap(`<xsl:template match="@a:kind" mode="label"><span>
    <xsl:apply-templates select="." mode="other"/>
    <xsl:apply-templates select="."><xsl:with-param name="v" select="1"/></xsl:apply-templates>
    <xsl:apply-templates select="@*"/>
  </span></xsl:template>
  <xsl:template match="@*" mode="label"><span><xsl:apply-templates select="."/></span></xsl:template>`);
  markBuiltinAttributeDispatch(stylesheet);
  expect(Array.from(stylesheet.getElementsByTagNameNS(XSL, 'apply-templates'))
    .every(node => !node.hasAttributeNS(EDITOR_NAMESPACE, 'dispatch-test'))).toBe(true);
});
