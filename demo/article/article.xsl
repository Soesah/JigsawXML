<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">

  <xsl:output method="xml" indent="no" />

  <xsl:template match="article">
    <html>
      <head>
        <link rel="stylesheet" type="text/css" href="article.css" />
      </head>
      <body>
        <div class="article-container">
          <xsl:apply-templates />
        </div>
      </body>
    </html>
  </xsl:template>

  <xsl:template match="title">
    <h1>
      <xsl:apply-templates />
    </h1>
  </xsl:template>

  <xsl:template match="intro">
    <p class="intro">
      <xsl:apply-templates />
    </p>
  </xsl:template>

  <xsl:template match="section">
    <div class="container">
      <div class="section">
        <xsl:apply-templates />
      </div>
    </div>
  </xsl:template>

  <xsl:template match="section/heading">
    <h2>
      <xsl:apply-templates />
    </h2>
  </xsl:template>

  <xsl:template match="section/section/heading">
    <h3>
      <xsl:apply-templates />
    </h3>
  </xsl:template>

  <xsl:template match="section/section/section/heading">
    <h4>
      <xsl:apply-templates />
    </h4>
  </xsl:template>

  <xsl:template match="paragraph">
    <p>
      <xsl:apply-templates />
    </p>
  </xsl:template>

  <xsl:template match="bold">
    <strong>
      <xsl:apply-templates />
    </strong>
  </xsl:template>

  <xsl:template match="italic">
    <em>
      <xsl:apply-templates />
    </em>
  </xsl:template>

  <xsl:template match="underline">
    <u>
      <xsl:apply-templates />
    </u>
  </xsl:template>

  <xsl:template match="code">
    <code>
      <xsl:apply-templates />
    </code>
  </xsl:template>

  <xsl:template match="codeblock">
    <pre>
      <xsl:apply-templates />
    </pre>
  </xsl:template>

  <xsl:template match="link">
    <a href="{@href}">
      <xsl:apply-templates />
    </a>
  </xsl:template>

  <xsl:template match="image">
    <div class="image-wrapper">
      <img src="{@src}" />
    </div>
  </xsl:template>

  <xsl:template match="ul">
    <ul>
      <xsl:apply-templates />
    </ul>
  </xsl:template>

  <xsl:template match="ol">
    <ol>
      <xsl:apply-templates />
    </ol>
  </xsl:template>

  <xsl:template match="li">
    <li>
      <xsl:apply-templates />
    </li>
  </xsl:template>

  <xsl:template match="table">
    <table>
      <xsl:apply-templates />
    </table>
  </xsl:template>

  <xsl:template match="thead">
    <thead>
      <xsl:apply-templates />
    </thead>
  </xsl:template>

  <xsl:template match="tbody">
    <tbody>
      <xsl:apply-templates />
    </tbody>
  </xsl:template>

  <xsl:template match="row">
    <tr>
      <xsl:apply-templates />
    </tr>
  </xsl:template>

  <xsl:template match="thcell">
    <th>
      <xsl:copy-of select="@colspan | @rowspan | @align" />
      <xsl:apply-templates />
    </th>
  </xsl:template>

  <xsl:template match="cell">
    <td>
      <xsl:copy-of select="@colspan | @rowspan | @align" />
      <xsl:apply-templates />
    </td>
  </xsl:template>

</xsl:stylesheet>
