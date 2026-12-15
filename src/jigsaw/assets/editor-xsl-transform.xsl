<xsl:stylesheet
  version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:editor="https://www.front-crafter.nl/jigsaw">

  <xsl:output method="xml" indent="no"/>

  <xsl:template match="xsl:apply-templates[@editor:dispatch-test]" priority="4">
    <xsl:variable name="parent" select="ancestor::*[namespace-uri() != 'http://www.w3.org/1999/XSL/Transform'][1]"/>
    <xsl:choose>
      <xsl:when test="not(ancestor::xsl:attribute or ancestor::xsl:variable or ancestor::xsl:param or
            ancestor::xsl:comment or ancestor::xsl:processing-instruction or ancestor::xsl:message or
            ancestor::xsl:with-param or ancestor::xsl:element or ancestor::xsl:copy or
            ancestor::*[@data-jigsaw-edit-attribute]) and
        ($parent[namespace-uri() = '' or namespace-uri() = 'http://www.w3.org/1999/xhtml']) and
        contains('|span|div|p|h1|h2|h3|h4|h5|h6|li|td|th|strong|em|b|i|u|s|small|label|',
          concat('|', local-name($parent), '|'))">
        <xsl:element name="xsl:choose" namespace="http://www.w3.org/1999/XSL/Transform">
          <xsl:element name="xsl:when" namespace="http://www.w3.org/1999/XSL/Transform">
            <xsl:attribute name="test"><xsl:value-of select="@editor:dispatch-test"/></xsl:attribute>
            <xsl:call-template name="attribute-output"><xsl:with-param name="parent" select="$parent"/></xsl:call-template>
          </xsl:element>
          <xsl:element name="xsl:otherwise" namespace="http://www.w3.org/1999/XSL/Transform"><xsl:copy-of select="."/></xsl:element>
        </xsl:element>
      </xsl:when>
      <xsl:otherwise><xsl:copy-of select="."/></xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <!-- Only raw attribute value-of instructions in text-bearing HTML output are
       wrapped. Attribute construction and dynamic/compound XPath stay untouched. -->
  <xsl:template match="xsl:value-of" priority="3">
    <xsl:variable name="select" select="normalize-space(@select)"/>
    <xsl:variable name="parent" select="ancestor::*[namespace-uri() != 'http://www.w3.org/1999/XSL/Transform'][1]"/>
    <xsl:variable name="raw" select="$select = '.' or
      (starts-with($select, '@') and string-length($select) &gt; 1 and
       not(translate(substring($select, 2), 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.:-', '')))"/>
    <xsl:choose>
      <xsl:when test="$raw and not(@disable-output-escaping = 'yes') and
        not(ancestor::xsl:attribute or ancestor::xsl:variable or ancestor::xsl:param or
            ancestor::xsl:comment or ancestor::xsl:processing-instruction or ancestor::xsl:message or
            ancestor::xsl:with-param or ancestor::xsl:element or ancestor::xsl:copy or
            ancestor::*[@data-jigsaw-edit-attribute]) and
        ($parent[namespace-uri() = '' or namespace-uri() = 'http://www.w3.org/1999/xhtml']) and
        contains('|span|div|p|h1|h2|h3|h4|h5|h6|li|td|th|strong|em|b|i|u|s|small|label|',
          concat('|', local-name($parent), '|'))">
        <xsl:choose>
          <xsl:when test="$select = '.'">
            <xsl:element name="xsl:choose" namespace="http://www.w3.org/1999/XSL/Transform">
              <xsl:element name="xsl:when" namespace="http://www.w3.org/1999/XSL/Transform">
                <xsl:attribute name="test">count(. | ../@*) = count(../@*) and namespace-uri() != 'https://www.front-crafter.nl/jigsaw'</xsl:attribute>
                <xsl:call-template name="attribute-output"><xsl:with-param name="parent" select="$parent"/></xsl:call-template>
              </xsl:element>
              <xsl:element name="xsl:otherwise" namespace="http://www.w3.org/1999/XSL/Transform"><xsl:copy-of select="."/></xsl:element>
            </xsl:element>
          </xsl:when>
          <xsl:otherwise>
            <xsl:element name="xsl:for-each" namespace="http://www.w3.org/1999/XSL/Transform">
              <xsl:copy-of select="namespace::*"/>
              <xsl:attribute name="select"><xsl:value-of select="$select"/></xsl:attribute>
              <xsl:if test="contains($select, ':')">
                <xsl:variable name="prefix" select="substring-before(substring($select, 2), ':')"/>
                <xsl:attribute name="editor:select-prefix" namespace="https://www.front-crafter.nl/jigsaw"><xsl:value-of select="$prefix"/></xsl:attribute>
                <xsl:attribute name="editor:select-namespace" namespace="https://www.front-crafter.nl/jigsaw"><xsl:value-of select="@editor:source-namespace"/></xsl:attribute>
              </xsl:if>
              <xsl:element name="xsl:choose" namespace="http://www.w3.org/1999/XSL/Transform">
                <xsl:element name="xsl:when" namespace="http://www.w3.org/1999/XSL/Transform">
                  <xsl:attribute name="test">namespace-uri() != 'https://www.front-crafter.nl/jigsaw'</xsl:attribute>
                  <xsl:call-template name="attribute-output"><xsl:with-param name="parent" select="$parent"/></xsl:call-template>
                </xsl:element>
                <xsl:element name="xsl:otherwise" namespace="http://www.w3.org/1999/XSL/Transform">
                  <xsl:element name="xsl:value-of" namespace="http://www.w3.org/1999/XSL/Transform"><xsl:attribute name="select">.</xsl:attribute></xsl:element>
                </xsl:element>
              </xsl:element>
            </xsl:element>
          </xsl:otherwise>
        </xsl:choose>
      </xsl:when>
      <xsl:otherwise><xsl:copy-of select="."/></xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <xsl:template name="attribute-output">
    <xsl:param name="parent"/>
    <xsl:element name="span" namespace="{namespace-uri($parent)}">
      <xsl:attribute name="data-jigsaw-auto-source"><xsl:value-of select="generate-id()"/></xsl:attribute>
      <xsl:element name="xsl:attribute" namespace="http://www.w3.org/1999/XSL/Transform">
        <xsl:attribute name="name">data-jigsaw-auto-owner</xsl:attribute>
        <xsl:element name="xsl:value-of" namespace="http://www.w3.org/1999/XSL/Transform"><xsl:attribute name="select">../@editor:node-id</xsl:attribute></xsl:element>
      </xsl:element>
      <xsl:element name="xsl:attribute" namespace="http://www.w3.org/1999/XSL/Transform">
        <xsl:attribute name="name">data-jigsaw-auto-name</xsl:attribute>
        <xsl:element name="xsl:value-of" namespace="http://www.w3.org/1999/XSL/Transform"><xsl:attribute name="select">local-name()</xsl:attribute></xsl:element>
      </xsl:element>
      <xsl:element name="xsl:attribute" namespace="http://www.w3.org/1999/XSL/Transform">
        <xsl:attribute name="name">data-jigsaw-auto-namespace</xsl:attribute>
        <xsl:element name="xsl:value-of" namespace="http://www.w3.org/1999/XSL/Transform"><xsl:attribute name="select">namespace-uri()</xsl:attribute></xsl:element>
      </xsl:element>
      <xsl:element name="xsl:value-of" namespace="http://www.w3.org/1999/XSL/Transform"><xsl:attribute name="select">.</xsl:attribute></xsl:element>
    </xsl:element>
  </xsl:template>

  <xsl:template match="*[parent::xsl:template and namespace-uri() != 'http://www.w3.org/1999/XSL/Transform']">
    <xsl:copy>
      <xsl:apply-templates select="@*[not(namespace-uri() = 'https://www.front-crafter.nl/jigsaw' and local-name() = 'attribute-copy-output')]"/>
      <xsl:if test="not(@editor:attribute-copy-output) and not(descendant::xsl:attribute or descendant::xsl:copy-of or descendant::xsl:copy) and
        not((descendant::xsl:apply-templates or descendant::xsl:call-template) and
            (/*//xsl:attribute[not(ancestor::*[namespace-uri() != 'http://www.w3.org/1999/XSL/Transform'])] or
             /*//xsl:copy-of[not(ancestor::*[namespace-uri() != 'http://www.w3.org/1999/XSL/Transform'])] or
             /*//xsl:copy[not(ancestor::*[namespace-uri() != 'http://www.w3.org/1999/XSL/Transform'])] or
             ((/*[@extension-element-prefixes or @xsl:extension-element-prefixes] or
               /*//*[@extension-element-prefixes or @xsl:extension-element-prefixes]) and
              (/*//xsl:attribute or /*//xsl:copy-of or /*//xsl:copy))))">
        <xsl:element name="xsl:processing-instruction" namespace="http://www.w3.org/1999/XSL/Transform">
          <xsl:attribute name="name">editor-id</xsl:attribute>
          <xsl:element name="xsl:apply-templates" namespace="http://www.w3.org/1999/XSL/Transform">
            <xsl:attribute name="select">@editor:node-id</xsl:attribute>
          </xsl:element>
        </xsl:element>
      </xsl:if>
      <xsl:apply-templates select="node()"/>
    </xsl:copy>
  </xsl:template>

  <xsl:template match="@*|node()">
    <xsl:copy>
      <xsl:apply-templates select="@*|node()"/>
    </xsl:copy>
  </xsl:template>

  <xsl:template match="xsl:stylesheet|xsl:transform" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:copy>
      <xsl:attribute name="editor:editor" namespace="https://www.front-crafter.nl/jigsaw">https://www.front-crafter.nl/jigsaw</xsl:attribute>
      <xsl:apply-templates select="@*"/>
      <xsl:apply-templates select="node()"/>
    </xsl:copy>
  </xsl:template>


  <xsl:template match="xsl:*" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:copy>
      <xsl:apply-templates select="@*|node()"/>
    </xsl:copy>
  </xsl:template>

</xsl:stylesheet>
