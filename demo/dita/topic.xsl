<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="xml" indent="no"/>
  <xsl:template match="topic">
    <html>
      <head><link rel="stylesheet" type="text/css" href="../article/article.css"/></head>
      <body><div class="article-container"><xsl:apply-templates/></div></body>
    </html>
  </xsl:template>
  <xsl:template match="topic/title"><h1><xsl:apply-templates/></h1></xsl:template>
  <xsl:template match="shortdesc"><p class="intro"><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="body"><div class="topic-body"><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="section"><div class="section"><xsl:apply-templates/></div></xsl:template>
  <xsl:template match="section/title"><h2><xsl:apply-templates/></h2></xsl:template>
  <xsl:template match="p"><p><xsl:apply-templates/></p></xsl:template>
  <xsl:template match="b"><strong><xsl:apply-templates/></strong></xsl:template>
  <xsl:template match="i"><em><xsl:apply-templates/></em></xsl:template>
  <xsl:template match="u"><u><xsl:apply-templates/></u></xsl:template>
  <xsl:template match="ul"><ul><xsl:apply-templates/></ul></xsl:template>
  <xsl:template match="ol"><ol><xsl:apply-templates/></ol></xsl:template>
  <xsl:template match="li"><li><xsl:apply-templates/></li></xsl:template>
</xsl:stylesheet>
