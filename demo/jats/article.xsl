<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:xlink="http://www.w3.org/1999/xlink" exclude-result-prefixes="xlink">
  <xsl:output method="xml" indent="no"/>
  <xsl:template match="article">
    <html><body><article class="standard-document jats-document"><xsl:apply-templates/></article></body></html>
  </xsl:template>
  <xsl:template match="front"><header><xsl:apply-templates/></header></xsl:template>
  <xsl:template match="journal-meta"><div class="metadata journal-metadata"><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="journal-id | issn | publisher | article-id | pub-date | volume | issue | elocation-id"/>
  <xsl:template match="journal-title-group | title-group | article-meta"><div><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="journal-title"><p><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="article-title"><h1><xsl:apply-templates/></h1></xsl:template>
  <xsl:template match="subtitle"><p class="metadata"><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="contrib-group"><div class="metadata"><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="contrib | aff"><p class="metadata"><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="name | institution"><span><xsl:apply-templates/></span></xsl:template>
  <xsl:template match="surname | given-names"><span><xsl:apply-templates/></span><xsl:if test="following-sibling::*"><xsl:text> </xsl:text></xsl:if></xsl:template>
  <xsl:template match="abstract"><aside class="abstract"><xsl:apply-templates/></aside></xsl:template>
  <xsl:template match="abstract/title | back/*/title"><h2><xsl:apply-templates/></h2></xsl:template>
  <xsl:template match="kwd-group"><div class="metadata keywords"><strong>Keywords: </strong><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="kwd"><span><xsl:apply-templates/></span><xsl:if test="following-sibling::kwd"><xsl:text>; </xsl:text></xsl:if></xsl:template>
  <xsl:template match="body | back"><div><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="sec"><section><xsl:if test="@id"><xsl:attribute name="id"><xsl:value-of select="@id"/></xsl:attribute></xsl:if><xsl:apply-templates/></section></xsl:template>
  <xsl:template match="sec/title">
    <xsl:variable name="level"><xsl:choose><xsl:when test="count(ancestor::sec) &lt; 5"><xsl:value-of select="count(ancestor::sec) + 1"/></xsl:when><xsl:otherwise>6</xsl:otherwise></xsl:choose></xsl:variable>
    <xsl:element name="h{$level}"><xsl:apply-templates/></xsl:element>
  </xsl:template>
  <xsl:template match="p"><p><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="italic"><em><xsl:apply-templates/></em></xsl:template>
  <xsl:template match="bold"><strong><xsl:apply-templates/></strong></xsl:template>
  <xsl:template match="monospace"><code><xsl:apply-templates/></code></xsl:template>
  <xsl:template match="preformat"><pre><xsl:apply-templates/></pre></xsl:template>
  <!-- Keep default text dispatch provable for empty editable paragraphs. -->
  <xsl:template match="list">
    <xsl:choose>
      <xsl:when test="@list-type='order'"><xsl:call-template name="ordered-list"/></xsl:when>
      <xsl:otherwise><xsl:call-template name="unordered-list"/></xsl:otherwise>
    </xsl:choose>
  </xsl:template>
  <xsl:template name="ordered-list"><ol><xsl:apply-templates/></ol></xsl:template>
  <xsl:template name="unordered-list"><ul><xsl:apply-templates/></ul></xsl:template>
  <xsl:template match="list-item"><li><xsl:apply-templates/></li></xsl:template>
  <xsl:template match="def-list"><dl><xsl:apply-templates/></dl></xsl:template>
  <xsl:template match="def-item"><div><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="term"><dt><xsl:apply-templates/></dt></xsl:template>
  <xsl:template match="def"><dd><xsl:apply-templates/></dd></xsl:template>
  <xsl:template match="disp-quote"><blockquote><xsl:apply-templates/></blockquote></xsl:template>
  <xsl:template match="xref"><span class="cross-reference"><xsl:apply-templates/></span></xsl:template>
  <xsl:template match="ext-link"><a href="{@xlink:href}"><xsl:apply-templates/></a></xsl:template>
  <xsl:template match="table-wrap"><figure><xsl:apply-templates/></figure></xsl:template>
  <xsl:template match="label"><strong><xsl:apply-templates/></strong><xsl:text> </xsl:text></xsl:template>
  <xsl:template match="caption"><figcaption><xsl:apply-templates/></figcaption></xsl:template>
  <xsl:template match="caption/title"><p><strong><xsl:apply-templates/></strong></p></xsl:template>
  <xsl:template match="table"><div class="table-scroll"><table><xsl:apply-templates/></table></div></xsl:template>
  <xsl:template match="thead"><thead><xsl:apply-templates/></thead></xsl:template>
  <xsl:template match="tbody"><tbody><xsl:apply-templates/></tbody></xsl:template>
  <xsl:template match="tfoot"><tfoot><xsl:apply-templates/></tfoot></xsl:template>
  <xsl:template match="tr"><tr><xsl:apply-templates/></tr></xsl:template>
  <xsl:template match="th">
    <xsl:variable name="columns"><xsl:call-template name="span-value"><xsl:with-param name="value" select="@colspan"/></xsl:call-template></xsl:variable>
    <xsl:variable name="rows"><xsl:call-template name="span-value"><xsl:with-param name="value" select="@rowspan"/></xsl:call-template></xsl:variable>
    <th colspan="{$columns}" rowspan="{$rows}" align="{@align}"><xsl:apply-templates/></th>
  </xsl:template>
  <xsl:template match="td">
    <xsl:variable name="columns"><xsl:call-template name="span-value"><xsl:with-param name="value" select="@colspan"/></xsl:call-template></xsl:variable>
    <xsl:variable name="rows"><xsl:call-template name="span-value"><xsl:with-param name="value" select="@rowspan"/></xsl:call-template></xsl:variable>
    <td colspan="{$columns}" rowspan="{$rows}" align="{@align}"><xsl:apply-templates/></td>
  </xsl:template>
  <xsl:template name="span-value">
    <xsl:param name="value"/>
    <xsl:choose><xsl:when test="$value"><xsl:value-of select="$value"/></xsl:when><xsl:otherwise>1</xsl:otherwise></xsl:choose>
  </xsl:template>
  <xsl:template match="table-wrap-foot"><div class="metadata"><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="ack | ref-list"><section class="references"><xsl:apply-templates/></section></xsl:template>
  <xsl:template match="ref"><div class="reference"><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="mixed-citation"><p><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="*"><div class="unconfigured-jats"><xsl:apply-templates/></div></xsl:template>
</xsl:stylesheet>
