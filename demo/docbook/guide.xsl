<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:db="http://docbook.org/ns/docbook" xmlns:xlink="http://www.w3.org/1999/xlink"
  exclude-result-prefixes="db xlink">
  <xsl:output method="xml" indent="no"/>
  <xsl:template match="db:article">
    <html><body><article class="standard-document docbook-document"><xsl:apply-templates/></article></body></html>
  </xsl:template>
  <xsl:template match="db:info"><header><xsl:apply-templates/></header></xsl:template>
  <xsl:template match="db:article/db:title | db:info/db:title"><h1><xsl:apply-templates/></h1></xsl:template>
  <xsl:template match="db:subtitle"><p class="metadata"><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="db:author | db:date | db:releaseinfo"><p class="metadata"><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="db:personname"><span><xsl:apply-templates/></span></xsl:template>
  <xsl:template match="db:firstname | db:surname"><span><xsl:apply-templates/></span><xsl:if test="following-sibling::*"><xsl:text> </xsl:text></xsl:if></xsl:template>
  <xsl:template match="db:abstract"><aside class="abstract"><h2>Abstract</h2><xsl:apply-templates/></aside></xsl:template>
  <xsl:template match="db:section">
    <section><xsl:if test="@xml:id"><xsl:attribute name="id"><xsl:value-of select="@xml:id"/></xsl:attribute></xsl:if><xsl:apply-templates/></section>
  </xsl:template>
  <xsl:template match="db:section/db:title">
    <xsl:variable name="level"><xsl:choose><xsl:when test="count(ancestor::db:section) &lt; 5"><xsl:value-of select="count(ancestor::db:section) + 1"/></xsl:when><xsl:otherwise>6</xsl:otherwise></xsl:choose></xsl:variable>
    <xsl:element name="h{$level}"><xsl:apply-templates/></xsl:element>
  </xsl:template>
  <xsl:template match="db:para | db:simpara"><p><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="db:emphasis"><em><xsl:apply-templates/></em></xsl:template>
  <xsl:template match="db:literal | db:code | db:filename | db:command"><code><xsl:apply-templates/></code></xsl:template>
  <xsl:template match="db:programlisting | db:screen"><pre><xsl:apply-templates/></pre></xsl:template>
  <xsl:template match="db:itemizedlist"><ul><xsl:apply-templates/></ul></xsl:template>
  <xsl:template match="db:orderedlist"><ol><xsl:apply-templates/></ol></xsl:template>
  <xsl:template match="db:listitem"><li><xsl:apply-templates/></li></xsl:template>
  <xsl:template match="db:note | db:warning"><aside class="admonition"><xsl:apply-templates/></aside></xsl:template>
  <xsl:template match="db:link"><a href="{@xlink:href}"><xsl:apply-templates/></a></xsl:template>
  <xsl:template match="db:xref"><span class="cross-reference"><xsl:value-of select="@linkend"/></span></xsl:template>
  <xsl:template match="db:informaltable | db:table"><div class="table-scroll"><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="db:table/db:title"><p><strong><xsl:apply-templates/></strong></p></xsl:template>
  <xsl:template match="db:tgroup"><table><xsl:apply-templates/></table></xsl:template>
  <xsl:template match="db:colspec"/>
  <xsl:template match="db:thead"><thead><xsl:apply-templates/></thead></xsl:template>
  <xsl:template match="db:tbody"><tbody><xsl:apply-templates/></tbody></xsl:template>
  <xsl:template match="db:row"><tr><xsl:apply-templates/></tr></xsl:template>
  <xsl:template match="db:entry">
    <xsl:variable name="columns"><xsl:call-template name="cals-colspan"/></xsl:variable>
    <td colspan="{$columns}" rowspan="{number(translate(concat('0', @morerows), '+', '')) + 1}" align="{@align}"><xsl:apply-templates/></td>
  </xsl:template>
  <xsl:template match="db:thead/db:row/db:entry">
    <xsl:variable name="columns"><xsl:call-template name="cals-colspan"/></xsl:variable>
    <th colspan="{$columns}" rowspan="{number(translate(concat('0', @morerows), '+', '')) + 1}" align="{@align}"><xsl:apply-templates/></th>
  </xsl:template>
  <xsl:template name="cals-colspan">
    <xsl:choose>
      <xsl:when test="@namest and @nameend">
        <xsl:variable name="start"><xsl:call-template name="column-number"><xsl:with-param name="column" select="ancestor::db:tgroup[1]/db:colspec[@colname=current()/@namest]"/></xsl:call-template></xsl:variable>
        <xsl:variable name="end"><xsl:call-template name="column-number"><xsl:with-param name="column" select="ancestor::db:tgroup[1]/db:colspec[@colname=current()/@nameend]"/></xsl:call-template></xsl:variable>
        <xsl:value-of select="number($end) - number($start) + 1"/>
      </xsl:when>
      <xsl:otherwise>1</xsl:otherwise>
    </xsl:choose>
  </xsl:template>
  <xsl:template name="column-number">
    <xsl:param name="column"/>
    <xsl:variable name="previous" select="$column/preceding-sibling::db:colspec[@colnum][1]"/>
    <xsl:choose>
      <xsl:when test="$column/@colnum"><xsl:value-of select="number(translate($column/@colnum, '+', ''))"/></xsl:when>
      <xsl:when test="$previous"><xsl:value-of select="number(translate($previous/@colnum, '+', '')) + count($column/preceding-sibling::db:colspec) - count($previous/preceding-sibling::db:colspec)"/></xsl:when>
      <xsl:otherwise><xsl:value-of select="count($column/preceding-sibling::db:colspec) + 1"/></xsl:otherwise>
    </xsl:choose>
  </xsl:template>
  <xsl:template match="db:bibliography"><section class="references"><xsl:apply-templates/></section></xsl:template>
  <xsl:template match="db:bibliography/db:title"><h2><xsl:apply-templates/></h2></xsl:template>
  <xsl:template match="db:bibliomixed"><p><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="db:citetitle"><cite><xsl:apply-templates/></cite></xsl:template>
  <xsl:template match="db:*"><div class="unconfigured-docbook"><xsl:apply-templates/></div></xsl:template>
</xsl:stylesheet>
