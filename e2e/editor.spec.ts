import { expect, test as base, type Locator, type Page } from '@playwright/test';
import type { JigsawXML } from '../src/jigsaw/jigsaw-xml';

type Harness = {
  saves: { xml: string; bubbles: boolean; composed: boolean }[];
  errors: { message: string; phase: string; resource?: string; status?: number }[];
  readyCount: number;
  mount(overrides?: { xml?: string; schema?: string; stylesheet?: string; config?: unknown;
    schemaIncludes?: Record<string, string>; requestHeaders?: Record<string, string> }): Promise<'ready' | 'error'>;
  mountURLs(overrides?: { xmlUrl?: string; schemaUrl?: string; stylesheetUrl?: string; configUrl?: string;
    requestHeaders?: Record<string, string>; xml?: string; stylesheet?: string; config?: unknown }): Promise<'ready' | 'error'>;
};

declare global {
  interface Window {
    harness: Harness;
    hadNativeXslt: boolean;
    xsltPolyfillInstalled?: boolean;
    hookCalls?: number;
  }
}

const test = base.extend<{ localPage: Page }>({
  localPage: async ({ page, baseURL }, use) => {
    const unexpected: string[] = [];
    const errors: string[] = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== baseURL || url.pathname === '/editor-xsl-transform.xsl') {
        unexpected.push(url.href);
        return route.abort();
      }
      return route.continue();
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await use(page);
    expect(unexpected, 'No external services or host-provided enrichment stylesheet').toEqual([]);
    expect(errors, 'No uncaught browser errors').toEqual([]);
  },
});

async function mount(page: Page, overrides?: Parameters<Harness['mount']>[0]): Promise<void> {
  const initialized = await page.evaluate(async (overrides) => ({
    outcome: await window.harness.mount(overrides),
    errors: window.harness.errors,
  }), overrides);
  expect(initialized).toEqual({ outcome: 'ready', errors: [] });
}

async function save(page: Page): Promise<string> {
  return page.locator('jigsaw-xml').evaluate((element) => {
    (element as JigsawXML).save();
    return window.harness.saves.at(-1)!.xml;
  });
}

async function chooseValue(page: Page, control: Locator, label: string): Promise<void> {
  await control.click();
  await page.getByRole('menu').getByRole('menuitemradio', { name: label, exact: true }).click();
}

async function selectText(locator: Locator, start: number, end: number): Promise<void> {
  await locator.evaluate((element, offsets) => {
    (element as HTMLElement).focus();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    const boundary = (offset: number): [Node, number] => {
      if (!texts.length && offset === 0) return [element, 0];
      for (const text of texts) {
        if (offset <= text.length) return [text, offset];
        offset -= text.length;
      }
      throw new Error('Selection offset exceeds rendered text');
    };
    const range = document.createRange();
    range.setStart(...boundary(offsets.start));
    range.setEnd(...boundary(offsets.end));
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }, { start, end });
}

const recipe = (paragraph: string): string =>
  '<recipe id="1" slug="soup" servings="2" preparation_time="3" category_id="4">' +
  `<title>Soup</title><description><paragraph>${paragraph}</paragraph></description></recipe>`;

const wordFormats = [
  { role: 'bold', name: 'Bold', tag: 'strong', shortcut: 'ControlOrMeta+B' },
  { role: 'italic', name: 'Italic', tag: 'em', shortcut: 'ControlOrMeta+I' },
  { role: 'underline', name: 'Underline', tag: 'u', shortcut: 'ControlOrMeta+U' },
  { role: 'strikethrough', name: 'Strikethrough', tag: 's', shortcut: 'ControlOrMeta+Shift+X' },
  { role: 'code', name: 'Inline code', tag: 'code', shortcut: null },
  { role: 'superscript', name: 'Superscript', tag: 'sup', shortcut: null },
  { role: 'subscript', name: 'Subscript', tag: 'sub', shortcut: null },
] as const;

function wordFixture(content: string): Parameters<Harness['mount']>[0] {
  return {
    xml: `<doc><p>${content}</p></doc>`,
    schema: `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="p"/></xs:sequence></xs:complexType></xs:element>
      <xs:element name="p" type="inlineText"/><xs:element name="a" type="inlineText"/>
      <xs:complexType name="inlineText" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
        ${wordFormats.map(format => `<xs:element ref="${format.role}"/>`).join('')}
        <xs:element ref="a"/>
      </xs:choice><xs:attribute name="href" type="xs:string"/></xs:complexType>
      ${wordFormats.map(format => `<xs:element name="${format.role}" type="inlineText"/>`).join('')}
    </xs:schema>`,
    stylesheet: `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
      <xsl:template match="/"><main><xsl:apply-templates/></main></xsl:template>
      <xsl:template match="doc"><xsl:apply-templates/></xsl:template>
      <xsl:template match="p"><p><xsl:apply-templates/></p></xsl:template>
      <xsl:template match="a"><a href="{@href}"><xsl:apply-templates/></a></xsl:template>
      ${wordFormats.map(format => `<xsl:template match="${format.role}"><${format.tag}><xsl:apply-templates/></${format.tag}></xsl:template>`).join('')}
    </xsl:stylesheet>`,
    config: { nodes: [
      { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
      ...wordFormats.map(format => ({ node: format.role, name: format.name, roles: [format.role] })),
    ] },
  };
}

for (const processor of ['fallback', 'native'] as const) {
  test.describe(`${processor} XSLT`, () => {
    test.beforeEach(async ({ localPage: page }) => {
      await page.addInitScript((forceFallback) => {
        window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
        if (forceFallback) {
          Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
        }
      }, processor === 'fallback');
      await page.goto('/e2e/fixture.html');
      test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
        'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    });

    test('retains single and repeated spaces through typing, caret restoration and history', async ({ localPage: page }) => {
      await mount(page, { xml: recipe('Alpha<strong>Bold</strong>') });
      const paragraph = page.locator('.description p');
      const title = page.locator('.jigsaw-content h2');
      for (const [target, text, tag] of [
        [title, 'Soup', 'title'], [paragraph, 'AlphaBold', 'paragraph'],
      ] as const) {
        await selectText(target, text.length, text.length);
        await page.keyboard.press('Space');
        await expect(target).toHaveText(`${text} `, { useInnerText: false });
        expect(await target.evaluate(element => {
          const selection = document.getSelection()!;
          const range = document.createRange();
          range.selectNodeContents(element);
          range.setEnd(selection.anchorNode!, selection.anchorOffset);
          return range.toString().length;
        })).toBe(text.length + 1);
        await page.keyboard.type('x  y');
        expect(await target.textContent()).toBe(`${text} x  y`);
        const after = await save(page);
        expect(after).toContain(tag === 'paragraph'
          ? '<paragraph>Alpha<strong>Bold x  y</strong></paragraph>' : '<title>Soup x  y</title>');
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        expect(await target.textContent()).toBe(`${text} x  `);
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
        expect(await save(page)).toBe(after);
      }
    });

    test('enforces fixed element values through typing and undo', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType><xs:sequence>
          <xs:element name="p" type="xs:string" fixed="fixed"/>
        </xs:sequence></xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="/"><main><xsl:apply-templates/></main></xsl:template>
        <xsl:template match="doc"><xsl:apply-templates/></xsl:template>
        <xsl:template match="p"><p><xsl:apply-templates/></p></xsl:template>
      </xsl:stylesheet>`;
      await mount(page, { schema, stylesheet, config: [], xml: '<doc><p>fixed</p></doc>' });
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]');
      await selectText(paragraph, 5, 5);
      await page.keyboard.type('x');
      expect(await save(page)).toContain('<p>fixed</p>');
      await selectText(paragraph, 0, 5);
      await page.keyboard.press('Backspace');
      expect(await save(page)).toContain('<p/>');
      await page.keyboard.press('ControlOrMeta+z');
      expect(await save(page)).toContain('<p>fixed</p>');
      await page.keyboard.press('ControlOrMeta+Shift+z');
      expect(await save(page)).toContain('<p/>');
    });

    test('updates insertion options after typing, insertion and history', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType><xs:sequence>
          <xs:element name="p" type="xs:string" maxOccurs="2"/>
        </xs:sequence></xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="/"><main><xsl:apply-templates/></main></xsl:template>
        <xsl:template match="doc"><xsl:apply-templates/></xsl:template>
        <xsl:template match="p"><p><xsl:apply-templates/></p></xsl:template>
      </xsl:stylesheet>`;
      await mount(page, { schema, stylesheet, xml: '<doc><p>A</p></doc>',
        config: { nodes: [{ node: 'doc', name: 'Document' }, { node: 'p', name: 'Paragraph' }] } });
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]').first();
      await selectText(paragraph, 1, 1);
      await page.keyboard.type('B');
      await page.locator('[data-action="insert"] summary').click();
      await page.getByRole('button', { name: 'Paragraph (Document)', exact: true }).click();
      expect(await save(page)).toContain('<doc><p>AB</p><p/></doc>');
      const insert = page.locator('[data-action="insert"]');
      await insert.locator('summary').click();
      await expect(insert.getByText('No actions are available here.')).toBeVisible();
      await expect(insert.getByRole('button', { name: 'Paragraph (Document)', exact: true })).toHaveCount(0);
      await insert.locator('summary').click();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<doc><p>AB</p></doc>');
      await insert.locator('summary').click();
      await expect(insert.getByRole('button', { name: 'Paragraph (Document)', exact: true })).toBeVisible();
      await insert.locator('summary').click();
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<doc><p>AB</p><p/></doc>');
      await insert.locator('summary').click();
      await expect(insert.getByText('No actions are available here.')).toBeVisible();
      await expect(insert.getByRole('button', { name: 'Paragraph (Document)', exact: true })).toHaveCount(0);
    });

    test('formats the cursor word through every mapped toolbar action and formatting shortcut', async ({ localPage: page }) => {
      test.setTimeout(60000);
      for (const format of wordFormats) {
        for (const offset of [0, 2, 5]) {
          await mount(page, wordFixture('hello world'));
          const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]');
          await selectText(paragraph, offset, offset);
          await page.getByRole('button', { name: format.name, exact: true }).click();
          await expect(paragraph.locator(format.tag)).toHaveText('hello');
          expect(await save(page)).toBe(`<doc><p><${format.role}>hello</${format.role}> world</p></doc>`);
          expect(await paragraph.evaluate(() => ({
            text: document.getSelection()!.anchorNode?.textContent,
            offset: document.getSelection()!.anchorOffset,
            collapsed: document.getSelection()!.isCollapsed,
          }))).toEqual({ text: 'hello', offset, collapsed: true });
          if (offset === 2) {
            await page.getByRole('button', { name: 'Undo', exact: true }).click();
            expect(await save(page)).toBe('<doc><p>hello world</p></doc>');
            await page.getByRole('button', { name: 'Redo', exact: true }).click();
            await expect(paragraph.locator(format.tag)).toHaveText('hello');
          }
        }
        if (format.shortcut) {
          await mount(page, wordFixture('hello world'));
          const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]');
          await selectText(paragraph, 2, 2);
          await page.keyboard.press(format.shortcut);
          await expect(paragraph.locator(format.tag)).toHaveText('hello');
        }
      }
    });

    test('does not create empty inline formats or history without an unambiguous cursor word', async ({ localPage: page }) => {
      test.setTimeout(60000);
      for (const [content, offset] of [['', 0], ['foo  bar', 4], ['...', 1], ['hello世界', 5], ['😀', 1]] as const) {
        await mount(page, wordFixture(content));
        const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]');
        for (const format of wordFormats) {
          await selectText(paragraph, offset, offset);
          await expect(page.getByRole('button', { name: format.name, exact: true })).toBeDisabled();
          if (format.shortcut) await page.keyboard.press(format.shortcut);
          expect(await save(page)).toBe(content ? `<doc><p>${content}</p></doc>` : '<doc><p/></doc>');
        }
        await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
        expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
      }
    });

    test('keeps nested formatting, links, Unicode words and the original cursor through history', async ({ localPage: page }) => {
      test.setTimeout(60000);
      for (const format of wordFormats) {
        const other = format.role === 'italic' ? 'bold' : 'italic';
        const content = `un<${other}>believ</${other}>able <a href="/friend">café</a>`;
        await mount(page, wordFixture(content));
        const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]');
        await selectText(paragraph, 5, 5);
        await page.getByRole('button', { name: format.name, exact: true }).click();
        const formatted = `<doc><p><${format.role}>un<${other}>believ</${other}>able</${format.role}> <a href="/friend">café</a></p></doc>`;
        expect(await save(page)).toBe(formatted);
        await expect(paragraph.locator('a')).toHaveAttribute('href', '/friend');
        const caret = () => paragraph.evaluate(() => ({
          text: document.getSelection()!.anchorNode?.textContent,
          offset: document.getSelection()!.anchorOffset,
          collapsed: document.getSelection()!.isCollapsed,
        }));
        expect(await caret()).toEqual({ text: 'believ', offset: 3, collapsed: true });
        await page.keyboard.press('ControlOrMeta+z');
        expect(await save(page)).toBe(`<doc><p>${content}</p></doc>`);
        expect(await caret()).toEqual({ text: 'believ', offset: 3, collapsed: true });
        await page.keyboard.press('ControlOrMeta+Shift+z');
        expect(await save(page)).toBe(formatted);
        expect(await caret()).toEqual({ text: 'believ', offset: 3, collapsed: true });
      }
      for (const word of ['café', 'élan', '𐐀word', '42']) {
        await mount(page, wordFixture(`${word} next`));
        const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]');
        await selectText(paragraph, 2, 2);
        await page.keyboard.press('ControlOrMeta+B');
        await expect(paragraph.locator('strong')).toHaveText(word);
      }
      await page.evaluate(() => { Reflect.deleteProperty(Intl, 'Segmenter'); });
      await mount(page, wordFixture('élan 42'));
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]');
      await selectText(paragraph, 2, 2);
      await page.getByRole('button', { name: 'Italic', exact: true }).click();
      await expect(paragraph.locator('em')).toHaveText('élan');
    });

    test('edits and formats text through safe presentation wrappers', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="p"/></xs:sequence></xs:complexType></xs:element>
        <xs:element name="p"><xs:complexType mixed="true"><xs:sequence>
          <xs:element ref="b" minOccurs="0" maxOccurs="unbounded"/>
        </xs:sequence></xs:complexType></xs:element>
        <xs:element name="b" type="xs:string"/>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="/"><xsl:apply-templates/></xsl:template>
        <xsl:template match="doc"><main><xsl:apply-templates/></main></xsl:template>
        <xsl:template match="p"><p><xsl:for-each select="node()"><xsl:choose>
          <xsl:when test="self::b"><span class="wrapper"><xsl:apply-templates select="."/></span></xsl:when>
          <xsl:otherwise><xsl:apply-templates select="."/></xsl:otherwise>
        </xsl:choose></xsl:for-each></p></xsl:template>
        <xsl:template match="b"><strong><xsl:apply-templates/></strong></xsl:template>
      </xsl:stylesheet>`;
      await mount(page, { schema, stylesheet, xml: '<doc><p>Hello <b>world</b></p></doc>',
        config: { nodes: [{ node: 'b', name: 'Bold', roles: ['bold'] }] } });
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]');
      await expect(paragraph.locator('.wrapper strong')).toHaveText('world');
      await selectText(paragraph, 5, 5);
      await page.keyboard.type('!');
      expect(await save(page)).toContain('<p>Hello! <b>world</b></p>');
      await selectText(paragraph, 0, 5);
      await page.keyboard.press('ControlOrMeta+b');
      expect(await save(page)).toContain('<p><b>Hello</b>! <b>world</b></p>');
      await page.keyboard.press('ControlOrMeta+z');
      expect(await save(page)).toContain('<p>Hello! <b>world</b></p>');
      await page.keyboard.press('ControlOrMeta+Shift+z');
      expect(await save(page)).toContain('<p><b>Hello</b>! <b>world</b></p>');
      await selectText(paragraph, 2, 2);
      await page.keyboard.press('ControlOrMeta+b');
      await page.keyboard.type('X');
      expect(await save(page)).toContain('<p>HeXllo! <b>world</b></p>');
      await page.keyboard.press('ControlOrMeta+z');
      expect(await save(page)).toContain('<p>Hello! <b>world</b></p>');
    });

    test('edits a paragraph rendered as a div containing a text-bearing p', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="paragraph"/></xs:sequence></xs:complexType></xs:element>
        <xs:element name="paragraph"><xs:complexType mixed="true"><xs:sequence>
          <xs:element ref="b" minOccurs="0" maxOccurs="unbounded"/>
        </xs:sequence></xs:complexType></xs:element>
        <xs:element name="b" type="xs:string"/>
      </xs:schema>`;
      const stylesheet = (body: string, extra = '') => `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="/"><xsl:apply-templates/></xsl:template>
        <xsl:template match="doc"><main><xsl:apply-templates/></main></xsl:template>
        <xsl:template match="paragraph"><div class="paragraph"><p>${body}</p></div></xsl:template>
        <xsl:template match="b"><strong><xsl:apply-templates/></strong></xsl:template>${extra}
      </xsl:stylesheet>`;
      const config = { nodes: [
        { node: 'paragraph', name: 'Paragraph', placeholder: 'Write here' },
        { node: 'b', name: 'Bold', roles: ['bold'] },
      ] };
      await mount(page, { schema, stylesheet: stylesheet('<xsl:apply-templates/>'), config,
        xml: '<doc><paragraph>Hello <b>world</b></paragraph></doc>' });
      const block = page.locator('.jigsaw-content div.paragraph');
      const surface = block.locator('p');
      await expect(surface).toHaveAttribute('contenteditable', 'true');
      await expect(surface.locator('strong')).toHaveText('world');
      expect(await surface.evaluate(element =>
        element.hasAttributeNS('https://www.front-crafter.nl/jigsaw', 'text-wrapper'))).toBe(false);
      await surface.click();
      await selectText(surface, 5, 5);
      await page.keyboard.type('!');
      expect(await save(page)).toContain('<paragraph>Hello! <b>world</b></paragraph>');
      await selectText(surface, 0, 5);
      await page.keyboard.press('ControlOrMeta+b');
      expect(await save(page)).toContain('<paragraph><b>Hello</b>! <b>world</b></paragraph>');
      await page.keyboard.press('ControlOrMeta+z');
      expect(await save(page)).toContain('<paragraph>Hello! <b>world</b></paragraph>');
      await page.keyboard.press('ControlOrMeta+Shift+z');
      expect(await save(page)).toContain('<paragraph><b>Hello</b>! <b>world</b></paragraph>');

      await mount(page, { schema, stylesheet: stylesheet('<xsl:apply-templates/>'), config,
        xml: '<doc><paragraph/></doc>' });
      await expect(surface).toHaveAttribute('contenteditable', 'true');
      await expect(surface).toHaveAttribute('data-jigsaw-placeholder-active', '');
      await surface.evaluate(element => {
        (element as HTMLElement).focus();
        const range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(true);
        const selection = document.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      });
      await page.keyboard.type('A');
      expect(await save(page)).toContain('<paragraph>A</paragraph>');

      await mount(page, { schema, stylesheet: stylesheet('<xsl:apply-templates/>'), config,
        xml: '<doc><paragraph>Hello</paragraph></doc>' });
      await selectText(surface, 2, 2);
      const interim = await surface.evaluate(element => {
        const text = element.firstChild as Text;
        element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        element.dispatchEvent(new InputEvent('beforeinput', {
          inputType: 'insertCompositionText', data: '字', isComposing: true, bubbles: true, cancelable: true,
        }));
        text.data = 'He字llo';
        document.getSelection()!.collapse(text, 3);
        element.dispatchEvent(new InputEvent('input', {
          inputType: 'insertCompositionText', data: '字', isComposing: true, bubbles: true,
        }));
        (document.querySelector('jigsaw-xml') as JigsawXML).save();
        const xml = window.harness.saves.at(-1)!.xml;
        if (!element.isConnected || element.firstChild !== text) throw new Error('Composition DOM was replaced');
        element.dispatchEvent(new CompositionEvent('compositionend', { data: '字', bubbles: true }));
        return xml;
      });
      expect(interim).toContain('<paragraph>Hello</paragraph>');
      expect(await save(page)).toContain('<paragraph>He字llo</paragraph>');
      await page.keyboard.press('ControlOrMeta+z');
      expect(await save(page)).toContain('<paragraph>Hello</paragraph>');

      for (const unsafe of [
        stylesheet('<xsl:text>Hello</xsl:text>'),
        stylesheet('<xsl:value-of select="translate(., \'H\', \'H\')"/>'),
        stylesheet('<xsl:apply-templates/>', '<xsl:template match="text()"><xsl:value-of select="."/></xsl:template>'),
      ]) {
        await mount(page, { schema, stylesheet: unsafe, config, xml: '<doc><paragraph>Hello</paragraph></doc>' });
        await expect(block).toHaveAttribute('contenteditable', 'false');
      }
      await mount(page, { schema, config, xml: '<doc><paragraph/></doc>',
        stylesheet: stylesheet('<xsl:if test="."><xsl:apply-templates/></xsl:if>') });
      await expect(block).toHaveAttribute('contenteditable', 'false');
      await expect(surface).not.toHaveAttribute('contenteditable', 'true');
      expect(await save(page)).toContain('<paragraph/>');
      await mount(page, { schema, stylesheet: stylesheet('<xsl:value-of select="."/>'), config,
        xml: '<doc><paragraph>Hello</paragraph></doc>' });
      await expect(surface).toHaveAttribute('contenteditable', 'true');
      await selectText(surface, 5, 5);
      await page.keyboard.type('!');
      expect(await save(page)).toContain('<paragraph>Hello!</paragraph>');

      await mount(page, { schema, stylesheet: stylesheet('<xsl:apply-templates/>'), config,
        xml: '<doc><paragraph>A&#160;B</paragraph></doc>' });
      await selectText(surface, 1, 1);
      await page.keyboard.type('x');
      const saved = await save(page);
      expect(await page.evaluate(xml => new DOMParser().parseFromString(xml, 'application/xml')
        .querySelector('paragraph')?.textContent, saved)).toBe('Ax\u00a0B');
    });

    test('inserts and edits nested section headings on their presentation surfaces', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType><xs:sequence>
          <xs:element ref="section" maxOccurs="unbounded"/>
        </xs:sequence></xs:complexType></xs:element>
        <xs:element name="section"><xs:complexType><xs:sequence>
          <xs:element name="heading" type="xs:string"/>
          <xs:element name="paragraph" type="xs:string" maxOccurs="unbounded"/>
          <xs:element ref="section" minOccurs="0" maxOccurs="unbounded"/>
        </xs:sequence></xs:complexType></xs:element>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="/"><xsl:apply-templates/></xsl:template>
        <xsl:template match="doc"><main><xsl:apply-templates/></main></xsl:template>
        <xsl:template match="section"><div class="shell"><div class="section"><xsl:apply-templates/></div></div></xsl:template>
        <xsl:template match="section/heading"><div class="heading"><h2><xsl:apply-templates/></h2></div></xsl:template>
        <xsl:template match="section/section/heading"><div class="heading"><h3><xsl:apply-templates/></h3></div></xsl:template>
        <xsl:template match="section/section/section/heading"><div class="heading"><h4><xsl:value-of select="."/></h4></div></xsl:template>
        <xsl:template match="paragraph"><p><xsl:apply-templates/></p></xsl:template>
      </xsl:stylesheet>`;
      const config = { nodes: [
        { node: 'doc', name: 'Document' },
        { node: 'section', name: 'Section', roles: ['section'] },
        { node: 'heading', name: 'Heading', roles: ['sectionHeading'], placeholder: 'Heading' },
        { node: 'paragraph', name: 'Paragraph', roles: ['paragraph'] },
      ] };
      await mount(page, { schema, stylesheet, config,
        xml: '<doc><section><heading>Parent</heading><paragraph>Body</paragraph></section>' +
          '<section><heading>Sibling</heading><paragraph>Other</paragraph></section></doc>' });
      await expect(page.locator('.jigsaw-content h2')).toHaveText(['Parent', 'Sibling']);
      await expect(page.locator('.jigsaw-content h2').first()).toHaveAttribute('contenteditable', 'true');
      await page.locator('.jigsaw-content p').first().click();
      const insert = page.locator('[data-action="insert"]');
      await insert.locator('summary').click();
      await insert.getByRole('button', { name: 'Section (Section)', exact: true }).click();
      const heading = page.locator('.jigsaw-content h3');
      await expect(heading).toBeFocused();
      await expect(heading).toHaveAttribute('data-jigsaw-placeholder-active', '');
      const empty = await save(page);
      expect(empty).toContain('<section><heading/><paragraph/></section>');
      await mount(page, { schema, stylesheet, config, xml: empty });
      await expect(heading).toHaveAttribute('contenteditable', 'true');
      await expect(heading).toBeEmpty();
      await heading.click();
      await page.keyboard.insertText('Child');
      expect(await save(page)).toContain('<heading>Child</heading>');
      await page.locator('.jigsaw-content h2').last().click();
      await expect(page.locator('.jigsaw-content h2').last()).toHaveText('Sibling');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<heading/>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<heading>Child</heading>');
      await heading.click();
      await page.keyboard.press('End');
      await page.keyboard.type('!');
      expect(await save(page)).toContain('<heading>Child!</heading>');
      await heading.locator('..').locator('..').locator(':scope > p').click();
      await insert.locator('summary').click();
      await insert.getByRole('button', { name: 'Section (Section)', exact: true }).first().click();
      const deepHeading = page.locator('.jigsaw-content h4');
      await expect(deepHeading).toBeFocused();
      await page.keyboard.insertText('Grand');
      expect(await save(page)).toContain('<heading>Grand</heading>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).not.toContain('<heading>Grand</heading>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<heading>Grand</heading>');
      await expect(page.locator('.jigsaw-content h2').last()).toHaveText('Sibling');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('edits text in an unused optional wildcard without accepting wildcard elements', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType><xs:sequence><xs:element ref="foreign"/></xs:sequence></xs:complexType></xs:element>
        <xs:element name="foreign"><xs:complexType mixed="true"><xs:sequence>
          <xs:any processContents="skip" minOccurs="0" maxOccurs="unbounded"/>
        </xs:sequence></xs:complexType></xs:element>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="/"><xsl:apply-templates/></xsl:template>
        <xsl:template match="doc"><div><xsl:apply-templates/></div></xsl:template>
        <xsl:template match="foreign"><p><xsl:apply-templates/></p></xsl:template>
      </xsl:stylesheet>`;
      await mount(page, { schema, stylesheet, config: { nodes: [] }, xml: '<doc><foreign>Text</foreign></doc>' });
      const text = page.locator('.jigsaw-content p[contenteditable="true"]');
      await selectText(text, 4, 4);
      await page.keyboard.type('!');
      expect(await save(page)).toContain('<foreign>Text!</foreign>');
      await page.keyboard.press('ControlOrMeta+z');
      expect(await save(page)).toContain('<foreign>Text</foreign>');
      await page.keyboard.press('ControlOrMeta+Shift+z');
      expect(await save(page)).toContain('<foreign>Text!</foreign>');
      const result = await page.evaluate(async ({ schema, stylesheet }) => ({
        outcome: await window.harness.mount({ schema, stylesheet, config: { nodes: [] }, xml: '<doc><foreign><x/></foreign></doc>' }),
        errors: window.harness.errors,
      }), { schema, stylesheet });
      expect(result.outcome).toBe('error');
      expect(result.errors.some(error => /wildcard/i.test(error.message))).toBe(true);
    });

    test('pastes nested lists when the schema supports them', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType><xs:choice maxOccurs="unbounded">
          <xs:element ref="p"/><xs:element ref="ul"/><xs:element ref="ol"/>
        </xs:choice></xs:complexType></xs:element>
        <xs:element name="p" type="xs:string"/>
        <xs:element name="ul" type="listType"/><xs:element name="ol" type="listType"/>
        <xs:complexType name="listType"><xs:sequence><xs:element ref="li" maxOccurs="unbounded"/></xs:sequence></xs:complexType>
        <xs:element name="li"><xs:complexType mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
          <xs:element ref="ul"/><xs:element ref="ol"/>
        </xs:choice></xs:complexType></xs:element>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="/"><xsl:apply-templates/></xsl:template>
        <xsl:template match="doc"><div><xsl:apply-templates/></div></xsl:template>
        <xsl:template match="p"><p><xsl:apply-templates/></p></xsl:template>
        <xsl:template match="ul"><ul><xsl:apply-templates/></ul></xsl:template>
        <xsl:template match="ol"><ol><xsl:apply-templates/></ol></xsl:template>
        <xsl:template match="li"><li><xsl:apply-templates/></li></xsl:template>
      </xsl:stylesheet>`;
      const config = { nodes: [
        { node: 'p', name: 'Paragraph', roles: ['paragraph'] },
        { node: 'ul', name: 'Bullets', roles: ['bulletList'] },
        { node: 'ol', name: 'Numbers', roles: ['orderedList'] },
        { node: 'li', name: 'Item', roles: ['listItem'] },
      ] };
      await mount(page, { schema, stylesheet, config, xml: '<doc><p>BeforeAfter</p></doc>' });
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]').first();
      await selectText(paragraph, 6, 6);
      await paragraph.evaluate(element => {
        const data = new DataTransfer();
        data.setData('text/plain', 'Parent\nChild\nLast');
        data.setData('text/html', '<ul><li><p>Parent</p><ol><li>Child</li></ol></li><li>Last</li></ul>');
        const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: data });
        element.dispatchEvent(event);
      });
      const expected = '<p>Before</p><ul><li>Parent<ol><li>Child</li></ol></li><li>Last</li></ul><p>After</p>';
      expect(await save(page)).toContain(expected);
      await expect(page.locator('.jigsaw-content ul > li > ol > li')).toHaveText('Child');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<p>BeforeAfter</p>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain(expected);
    });

    test('converts typed recipe list markers with undo and redo', async ({ localPage: page }) => {
      await mount(page, { xml: recipe('Hello <strong>bold</strong>') });
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]').first();
      await selectText(paragraph, 0, 0);
      await page.keyboard.type('1. ');
      const item = page.locator('.jigsaw-content ol > li').first();
      await expect(item).toHaveText('Hello bold');
      await expect(item).toBeFocused();
      expect(await save(page)).toContain('<ordered-list><item>Hello <strong>bold</strong></item></ordered-list>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<paragraph>1.Hello <strong>bold</strong></paragraph>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<ordered-list><item>Hello <strong>bold</strong></item></ordered-list>');
    });

    test('protects nested links, validates destinations and localizes the dialog', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
          <xs:element ref="link"/><xs:element ref="strong"/>
        </xs:choice></xs:complexType></xs:element>
        <xs:element name="strong" type="xs:string"/>
        <xs:element name="link"><xs:complexType mixed="true"><xs:sequence>
          <xs:element ref="strong" minOccurs="0"/>
        </xs:sequence><xs:attribute name="href" use="required"><xs:simpleType>
          <xs:restriction base="xs:string"><xs:minLength value="3"/></xs:restriction>
        </xs:simpleType></xs:attribute></xs:complexType></xs:element>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="/"><xsl:apply-templates/></xsl:template>
        <xsl:template match="doc"><p><xsl:apply-templates/></p></xsl:template>
        <xsl:template match="link"><a><xsl:apply-templates/></a></xsl:template>
        <xsl:template match="strong"><strong><xsl:apply-templates/></strong></xsl:template>
      </xsl:stylesheet>`;
      await mount(page, { schema, stylesheet, xml: '<doc><link href="old">Hello <strong>world</strong></link></doc>',
        config: { nodes: [{ node: 'link', name: 'Link', roles: ['link'] }] } });
      const link = page.locator('.jigsaw-content a');
      await selectText(link.locator('strong'), 2, 2);
      await page.getByRole('button', { name: 'Edit link', exact: true }).click();
      let dialog = page.getByRole('dialog', { name: 'Edit link' });
      await expect(dialog.getByLabel('URL')).toBeFocused();
      await expect(dialog.getByLabel('Link text')).toBeDisabled();
      await expect(dialog).toContainText('nested markup or XML content');
      await dialog.getByLabel('URL').fill('x');
      await dialog.getByRole('button', { name: 'Edit link', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('at least');
      expect(await save(page)).toContain('<link href="old">Hello <strong>world</strong></link>');
      expect(await page.evaluate(() => window.harness.errors.at(-1)))
        .toMatchObject({ phase: 'edit', message: expect.stringContaining('at least') });
      await dialog.getByLabel('URL').fill('new');
      await dialog.getByRole('button', { name: 'Edit link', exact: true }).click();
      expect(await save(page)).toContain('<link href="new">Hello <strong>world</strong></link>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<link href="old">Hello <strong>world</strong></link>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await selectText(link.locator('strong'), 1, 1);
      await page.locator('jigsaw-xml').evaluate(element => element.setAttribute('locale', 'nl'));
      await page.getByRole('button', { name: 'Attributen', exact: true }).click();
      dialog = page.getByRole('dialog', { name: 'Link bewerken' });
      await expect(dialog.getByLabel('Linktekst')).toBeDisabled();
      await expect(dialog).toContainText('opmaak of XML-inhoud');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      expect(await link.locator('strong').evaluate(element => {
        const anchor = document.getSelection()?.anchorNode;
        return !!anchor && element.contains(anchor) && !!document.activeElement?.contains(element);
      })).toBe(true);
      await link.locator('strong').click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Link bewerken' }).click();
      dialog = page.getByRole('dialog', { name: 'Link bewerken' });
      await dialog.getByRole('button', { name: 'Link verwijderen' }).click();
      expect(await save(page)).toBe('<doc>Hello <strong>world</strong></doc>');
      await page.getByRole('button', { name: 'Ongedaan maken', exact: true }).click();
      expect(await save(page)).toContain('<link href="new">Hello <strong>world</strong></link>');
    });

    test('applies host-derived readonly attributes atomically with text edits', async ({ localPage: page }) => {
      await mount(page);
      await page.locator('jigsaw-xml').evaluate(element => {
        window.hookCalls = 0;
        (element as JigsawXML).changeHooks = [{
          element: { name: 'recipe' }, child: { name: 'title' },
          apply: ({ before, after }) => {
            window.hookCalls!++;
            if (!Object.isFrozen(before) || !Object.isFrozen(before.element.attributes) ||
                !Object.isFrozen(after.child)) throw new Error('Snapshots must be immutable.');
            return [{ type: 'setAttribute', name: 'slug', value: after.child.text.toLowerCase().replace(/ /g, '-') }];
          },
        }];
      });
      const title = page.locator('.jigsaw-content h2');
      await selectText(title, 0, 'Tomato soup'.length);
      await page.keyboard.insertText('New title');
      await expect(title).toHaveText('New title');
      await expect(title).toBeFocused();
      expect(await title.evaluate(element => {
        const range = document.getSelection()!.getRangeAt(0);
        const prefix = range.cloneRange();
        prefix.selectNodeContents(element);
        prefix.setEnd(range.startContainer, range.startOffset);
        return [range.collapsed, prefix.toString()];
      })).toEqual([true, 'New title']);
      expect(await save(page)).toContain('slug="new-title"');
      expect(await page.evaluate(() => window.hookCalls)).toBe(1);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('slug="tomato-soup"');
      await expect(title).toHaveText('Tomato soup');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('slug="new-title"');
      expect(await page.evaluate(() => window.hookCalls)).toBe(1);
      await selectText(title, 0, 'New title'.length);
      await page.locator('jigsaw-xml').evaluate(element => {
        (element as JigsawXML).changeHooks = [{
          element: { name: 'recipe' }, child: { name: 'title' },
          apply: () => [{ type: 'setAttribute', name: 'category_id', value: 'invalid' }],
        }];
      });
      await page.keyboard.insertText('Rejected');
      await expect(title).toHaveText('New title');
      expect(await save(page)).toContain('slug="new-title"');
      expect(await page.evaluate(() => window.harness.errors.at(-1)))
        .toMatchObject({ phase: 'edit', message: expect.stringContaining('Change hook failed:') });
    });

    test('refreshes an open attributes panel for derived changes and history without losing drafts', async ({ localPage: page }) => {
      const schema = await page.evaluate(async () => (await (await fetch('/recipe/recipe.xsd')).text())
        .replace('name="servings" type="xs:string"', 'name="servings" type="xs:integer"'));
      await mount(page, { schema });
      await page.locator('jigsaw-xml').evaluate(element => {
        (element as JigsawXML).changeHooks = [{
          element: { name: 'recipe' }, child: { name: 'title' },
          apply: ({ after }) => [
            { type: 'setAttribute', name: 'slug', value: after.child.text.toLowerCase().replace(/ /g, '-') },
            { type: 'setAttribute', name: 'category_id', value: '2' },
            { type: 'removeAttribute', name: 'published' },
          ],
        }];
      });
      const title = page.locator('.jigsaw-content h2');
      await selectText(title, 0, 'Tomato soup'.length);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const slug = panel.getByLabel('URL name', { exact: true });
      const servings = panel.getByLabel('Servings', { exact: true });
      const category = panel.getByLabel('Category', { exact: true });
      const published = panel.getByRole('checkbox', { name: 'Presence of Published' });
      await expect(slug).toHaveValue('tomato-soup');
      await expect(category).toHaveValue('1');
      await expect(published).toBeChecked();
      await servings.fill('invalid');
      await expect(servings).toHaveAttribute('aria-invalid', 'true');
      await selectText(title, 0, 'Tomato soup'.length);
      await page.keyboard.insertText('New title');
      await expect(title).toBeFocused();
      await expect(slug).toHaveValue('new-title');
      await expect(category).toHaveValue('2');
      await expect(published).not.toBeChecked();
      await expect(servings).toHaveValue('invalid');
      await expect(servings).toHaveAttribute('aria-invalid', 'true');
      expect(await save(page)).toContain('slug="new-title"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(slug).toHaveValue('tomato-soup');
      await expect(category).toHaveValue('1');
      await expect(published).toBeChecked();
      await expect(servings).toHaveValue('invalid');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(slug).toHaveValue('new-title');
      await expect(category).toHaveValue('2');
      await expect(published).not.toBeChecked();
      await expect(servings).toHaveValue('invalid');
      await servings.fill('8');
      await expect(servings).not.toHaveAttribute('aria-invalid', 'true');
      expect(await save(page)).toContain('servings="8"');
      expect(await page.evaluate(() => window.harness.errors.filter(error => error.phase !== 'edit'))).toEqual([]);
    });

    for (const { field, parentSplit } of [
      { field: 'name', parentSplit: false }, { field: 'amount', parentSplit: false },
      { field: 'remark', parentSplit: false }, { field: 'remark', parentSplit: true },
    ] as const) {
      test(`splits ingredient ${parentSplit ? 'parent from unmapped ' : ''}${field} with correct focus and exact history`, async ({ localPage: page }) => {
        const config = await page.evaluate(async parentSplit => {
          const response = await fetch('/recipe/config.json');
          if (!response.ok) throw new Error('Recipe configuration could not be loaded');
          const value = await response.json();
          value.splitItems = (parentSplit ? ['name', 'amount'] : ['name', 'amount', 'remark']).map(name => ({
            container: { name: 'ingredients' }, item: { name: 'ingredient' }, content: { name },
          }));
          return value;
        }, parentSplit);
        const values = { name: 'Name', amount: '1 kg', remark: 'Note' };
        const item = (fields: { name: string; amount: string; remark?: string }): string =>
          `<ingredient>${(['name', 'amount', 'remark'] as const)
            .filter(name => fields[name] !== undefined)
            .map(name => `<${name}>${fields[name]}</${name}>`).join('')}</ingredient>`;
        const originalItem = item(values);
        const xml = recipe('Alpha').replace('</recipe>', `<ingredients>${originalItem}</ingredients></recipe>`);
        for (const offset of [0, 2, 4]) {
          await mount(page, { xml, config });
          const before = await save(page);
          await selectText(page.locator(`.ingredient .${field}`), offset, offset);
          await page.keyboard.press('Enter');
          await expect(page.locator('.ingredient')).toHaveCount(2);
          const continuation = !parentSplit || offset < values[field].length;
          const next = page.locator('.ingredient').nth(1).locator(`.${continuation ? field : 'name'}`);
          if (!continuation) await expect(page.locator('.ingredient').nth(1).locator('.remark')).toHaveCount(0);
          await expect(next).toHaveText(values[field].slice(offset));
          expect(await next.evaluate(element => {
            const selection = document.getSelection()!;
            return { within: element.contains(selection.anchorNode), offset: selection.anchorOffset };
          })).toEqual({ within: true, offset: 0 });
          const firstFields: { name: string; amount: string; remark?: string } =
            { ...values, [field]: values[field].slice(0, offset) };
          if (parentSplit && offset === 0) delete firstFields.remark;
          const nextFields: { name: string; amount: string; remark?: string } = { name: '', amount: '' };
          if (continuation) nextFields[field] = values[field].slice(offset);
          const expected = xml.replace(originalItem, item(firstFields) + item(nextFields));
          const normalized = await page.evaluate(value => new XMLSerializer().serializeToString(
            new DOMParser().parseFromString(value, 'application/xml')), expected);
          const split = await save(page);
          expect(split).toBe(normalized);
          await page.keyboard.type('!');
          await expect(next).toHaveText(`!${values[field].slice(offset)}`);
          const typed = await save(page);
          await page.keyboard.press('ControlOrMeta+Z');
          expect(await save(page)).toBe(split);
          await page.keyboard.press('ControlOrMeta+Z');
          expect(await save(page)).toBe(before);
          await page.keyboard.press('ControlOrMeta+Shift+Z');
          expect(await save(page)).toBe(split);
          await page.keyboard.press('ControlOrMeta+Shift+Z');
          expect(await save(page)).toBe(typed);
          expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
        }
      });
    }

    for (const sides of ['original', 'new', 'both'] as const) {
      test(`cleans template-created amounts on ${sides} sides of field and parent splits`, async ({ localPage: page }) => {
        const config = await page.evaluate(async sides => {
          const response = await fetch('/recipe/config.json');
          if (!response.ok) throw new Error('Recipe configuration could not be loaded');
          const value = await response.json();
          value.splitItems[0].cleanupEmpty.sides = sides;
          value.splitItems.push({
            container: { name: 'ingredients' }, item: { name: 'ingredient' }, content: { name: 'amount' },
          });
          return value;
        }, sides);
        for (const field of ['name', 'remark', 'amount'] as const) {
          await mount(page, { config });
          const ingredients = page.locator('.ingredient');
          await selectText(ingredients.first().locator('.name'), 0, 0);
          await page.locator('[data-action="insert"] summary').click();
          await page.getByRole('button', { name: 'Ingredient (Ingredients)', exact: true }).click();
          await expect(ingredients).toHaveCount(4);
          const original = ingredients.first();
          await expect(original.locator('.amount')).toBeEmpty();
          await page.keyboard.type('Salt');
          if (field === 'remark') {
            await page.locator('[data-action="insert"] summary').click();
            await page.getByRole('button', { name: 'Remark (Ingredient)', exact: true }).click();
            await expect(original.locator('.remark')).toBeFocused();
            await page.keyboard.type('Fresh');
          } else if (field === 'amount') {
            await selectText(original.locator('.amount'), 0, 0);
            await page.keyboard.type('10');
          }
          const before = await save(page);
          await selectText(original.locator(`.${field}`), 2, 2);
          await page.keyboard.press('Enter');
          await expect(ingredients).toHaveCount(5);
          const next = ingredients.nth(1);
          await expect(original.locator('.amount')).toHaveCount(field === 'amount' || sides === 'new' ? 1 : 0);
          await expect(next.locator('.amount')).toHaveCount(sides === 'original' ? 1 : 0);
          const focusField = field === 'amount' && sides !== 'original' ? 'name' : field;
          const target = next.locator(`.${focusField}`);
          await expect(target).toBeFocused();
          await expect(target).toHaveText(field === 'name' ? 'lt' : field === 'remark' ? 'esh' : '');
          const split = await save(page);
          const originalAmount = field === 'amount' ? '<amount>10</amount>' : sides === 'new' ? '<amount/>' : '';
          const nextAmount = sides === 'original' ? '<amount/>' : '';
          expect(split).toContain(
            `<ingredient><name>${field === 'name' ? 'Sa' : 'Salt'}</name>${originalAmount}` +
            `${field === 'remark' ? '<remark>Fr</remark>' : ''}</ingredient>` +
            `<ingredient>${field === 'name' ? '<name>lt</name>' : '<name/>'}${nextAmount}` +
            `${field === 'remark' ? '<remark>esh</remark>' : ''}</ingredient>`);
          await page.keyboard.type('!');
          await expect(target).toHaveText(`!${field === 'name' ? 'lt' : field === 'remark' ? 'esh' : ''}`);
          const typed = await save(page);
          expect(typed).not.toBe(split);
          await page.keyboard.press('ControlOrMeta+Z');
          expect(await save(page)).toBe(split);
          await page.keyboard.press('ControlOrMeta+Z');
          expect(await save(page)).toBe(before);
          await page.keyboard.press('ControlOrMeta+Shift+Z');
          expect(await save(page)).toBe(split);
          await page.keyboard.press('ControlOrMeta+Shift+Z');
          expect(await save(page)).toBe(typed);
          expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
        }
      });
    }

    test('inserts and splits ingredients using the configured template with atomic history', async ({ localPage: page }) => {
      await mount(page);
      const ingredients = page.locator('.jigsaw-content li.ingredient');
      const onion = ingredients.nth(1).locator('.name[contenteditable="true"]');
      await selectText(onion, 2, 2);
      await page.keyboard.press('Enter');
      await expect(ingredients).toHaveCount(4);
      const splitName = ingredients.nth(2).locator('.name[contenteditable="true"]');
      await expect(splitName).toHaveText('ion');
      await expect(splitName).toBeFocused();
      expect(await save(page)).toContain('<ingredient><name>ion</name><amount/></ingredient>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(ingredients).toHaveCount(3);
      expect(await save(page)).toContain('<ingredient><name>Onion</name><amount>1</amount></ingredient>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(ingredients).toHaveCount(4);
      expect(await save(page)).toContain('<ingredient><name>ion</name><amount/></ingredient>');

      await selectText(ingredients.first().locator('.name[contenteditable="true"]'), 0, 0);
      await page.locator('[data-action="insert"] summary').click();
      await page.getByRole('button', { name: 'Ingredient (Ingredients)', exact: true }).click();
      await expect(ingredients).toHaveCount(5);
      const insertedName = ingredients.first().locator('.name[contenteditable="true"]');
      await expect(insertedName).toBeFocused();
      await page.keyboard.insertText('Salt');
      expect(await save(page)).toContain('<ingredient><name>Salt</name><amount/></ingredient>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<ingredient><name/><amount/></ingredient>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(ingredients).toHaveCount(4);
    });

    test('shows localized visual-only hints for empty ingredient fields and history', async ({ localPage: page }) => {
      const xml = await page.evaluate(async () => (await (await fetch('/recipe/recipe.xml')).text())
        .replace('<name>Onion</name>', '<name/>'));
      await mount(page, { xml });
      const ingredients = page.locator('.jigsaw-content li.ingredient');
      const existing = ingredients.nth(1).locator('.name[contenteditable="true"]');
      await expect(existing).toHaveAttribute('data-jigsaw-placeholder-active', '');
      await expect(existing).toHaveAccessibleDescription('e.g. Flour');
      expect(await existing.evaluate(element => getComputedStyle(element, '::before').content)).toContain('e.g. Flour');
      expect(await existing.evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = document.getSelection()!;
        selection.removeAllRanges(); selection.addRange(range);
        return selection.toString();
      })).toBe('');
      expect(await save(page)).not.toContain('e.g. Flour');
      await existing.dispatchEvent('compositionstart');
      await expect(existing).not.toHaveAttribute('data-jigsaw-placeholder-active', '');
      await existing.dispatchEvent('compositionend', { data: '' });
      await expect(existing).toHaveAttribute('data-jigsaw-placeholder-active', '');
      await existing.click();
      await page.keyboard.insertText('Salt');
      await expect(existing).not.toHaveAttribute('data-jigsaw-placeholder-active', '');
      expect(await save(page)).toContain('<name>Salt</name>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(existing).toHaveAttribute('data-jigsaw-placeholder-active', '');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(existing).toHaveText('Salt');
      await selectText(existing, 0, 4);
      await page.keyboard.press('Backspace');
      await expect(existing).toHaveAttribute('data-jigsaw-placeholder-active', '');
      expect(await save(page)).toContain('<name/>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(existing).toHaveText('Salt');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(existing).toHaveAttribute('data-jigsaw-placeholder-active', '');

      await selectText(ingredients.first().locator('.name[contenteditable="true"]'), 0, 0);
      await page.locator('[data-action="insert"] summary').click();
      await page.getByRole('button', { name: 'Ingredient (Ingredients)', exact: true }).click();
      const inserted = ingredients.first();
      const name = inserted.locator('.name[contenteditable="true"]');
      const amount = inserted.locator('.amount[contenteditable="true"]');
      await expect(name).toHaveAttribute('data-jigsaw-placeholder-active', '');
      await expect(amount).toHaveAttribute('data-jigsaw-placeholder-active', '');
      await expect(name).toBeFocused();
      expect(await name.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThan(0);
      expect(await save(page)).toContain('<ingredient><name/><amount/></ingredient>');
      await page.locator('jigsaw-xml').evaluate(element => { (element as JigsawXML).locale = 'nl-BE'; });
      await expect(name).toHaveAccessibleDescription('bijv. Bloem');
      await expect(amount).toHaveAttribute('data-jigsaw-placeholder', 'bijv. 200 g');
      await page.emulateMedia({ colorScheme: 'dark', forcedColors: 'active' });
      expect(await name.evaluate(element => getComputedStyle(element, '::before').opacity)).toBe('1');
      await page.emulateMedia({ colorScheme: 'light', forcedColors: 'none' });
      await page.keyboard.insertText('Zout');
      await expect(name).not.toHaveAttribute('data-jigsaw-placeholder-active', '');
      expect(await save(page)).toContain('<ingredient><name>Zout</name><amount/></ingredient>');
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      const split = ingredients.nth(1);
      await expect(split.locator('.name[contenteditable="true"]')).toHaveAttribute('data-jigsaw-placeholder-active', '');
      await expect(split.locator('.amount[contenteditable="true"]')).toHaveAttribute('data-jigsaw-placeholder-active', '');
    });

    test('navigates editable values and structured items with unmodified cursor keys', async ({ localPage: page }) => {
      await mount(page);
      const before = await save(page);
      const title = page.locator('.jigsaw-content h2');
      const servings = page.getByRole('textbox', { name: 'Edit Servings', exact: true }).first();
      await selectText(title, 'Tomato soup'.length, 'Tomato soup'.length);
      await page.keyboard.press('ArrowRight');
      await expect(servings).toBeFocused();
      expect(await servings.evaluate(element => {
        const range = document.getSelection()!.getRangeAt(0);
        const prefix = range.cloneRange(); prefix.selectNodeContents(element); prefix.setEnd(range.startContainer, range.startOffset);
        return prefix.toString();
      })).toBe('');
      await page.keyboard.press('ArrowLeft');
      await expect(title).toBeFocused();

      const ingredients = page.locator('.jigsaw-content li.ingredient');
      const firstName = ingredients.nth(0).locator('.name[contenteditable="true"]');
      const secondAmount = ingredients.nth(1).locator('.amount[contenteditable="true"]');
      const secondName = ingredients.nth(1).locator('.name[contenteditable="true"]');
      await selectText(firstName, (await firstName.innerText()).length, (await firstName.innerText()).length);
      await page.keyboard.press('ArrowRight');
      await expect(secondAmount).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await expect(secondName).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expect(secondAmount).toBeFocused();
      await selectText(secondName, 1, 1);
      await page.keyboard.press('ArrowRight');
      await expect(secondName).toBeFocused();
      expect(await secondName.evaluate(() => document.getSelection()!.anchorOffset)).toBe(2);
      await selectText(secondName, 0, 0);
      await page.keyboard.press('Shift+ArrowLeft');
      await expect(secondName).toBeFocused();
      expect(await save(page)).toBe(before);
    });

    test('uses the nearest horizontal position on the adjacent visual line', async ({ localPage: page }) => {
      await mount(page);
      await page.addStyleTag({ content: `
        .jigsaw-content li.ingredient { display: flex; align-items: baseline; margin-block: 12px; }
        .jigsaw-content li.ingredient .amount { display: inline-block; width: 120px; }
        .jigsaw-content li.ingredient .name { display: inline-block; }
      ` });
      const items = page.locator('.jigsaw-content li.ingredient');
      const firstName = items.nth(0).locator('.name[contenteditable="true"]');
      const secondName = items.nth(1).locator('.name[contenteditable="true"]');
      await selectText(firstName, 2, 2);
      await page.keyboard.press('ArrowDown');
      await expect(secondName).toBeFocused();
      expect(await secondName.evaluate(() => document.getSelection()!.anchorOffset)).toBeGreaterThan(0);
      await page.keyboard.press('ArrowUp');
      await expect(firstName).toBeFocused();
    });

    test('preserves native movement within wrapped content and during composition', async ({ localPage: page }) => {
      await mount(page);
      await page.addStyleTag({ content: '.jigsaw-content p[contenteditable="true"] { width: 90px; }' });
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]').first();
      const secondLine = await paragraph.evaluate(element => {
        const text = element.firstChild!;
        const range = document.createRange();
        range.setStart(text, 0); range.collapse(true);
        const firstTop = range.getBoundingClientRect().top;
        for (let offset = 1; offset <= (text.textContent ?? '').length; offset++) {
          range.setStart(text, offset); range.collapse(true);
          if (range.getBoundingClientRect().top > firstTop + 1) return offset;
        }
        throw new Error('Expected wrapped text');
      });
      await selectText(paragraph, secondLine, secondLine);
      await page.keyboard.press('ArrowUp');
      await expect(paragraph).toBeFocused();
      const lineAfter = await paragraph.evaluate(() => document.getSelection()!.getRangeAt(0).getBoundingClientRect().top);
      const firstLine = await paragraph.evaluate(element => {
        const range = document.createRange(); range.setStart(element.firstChild!, 0); range.collapse(true);
        return range.getBoundingClientRect().top;
      });
      expect(Math.abs(lineAfter - firstLine)).toBeLessThan(2);
      const name = page.locator('.jigsaw-content li.ingredient .name[contenteditable="true"]').first();
      await selectText(name, 0, 0);
      await name.dispatchEvent('compositionstart');
      await page.keyboard.press('ArrowLeft');
      await expect(name).toBeFocused();
      await name.dispatchEvent('compositionend', { data: '' });
    });

    test('falls back to document order when there is no target on another visual line', async ({ localPage: page }) => {
      await mount(page);
      const names = page.locator('.jigsaw-content li.ingredient .name[contenteditable="true"]');
      await page.locator('.jigsaw-content').evaluate(content => {
        const keep = Array.from(content.querySelectorAll<HTMLElement>('li.ingredient .name[contenteditable="true"]')).slice(0, 2);
        content.querySelectorAll<HTMLElement>('[data-editor-node-id][contenteditable="true"], [data-jigsaw-attribute-owner], [data-jigsaw-attribute-action]')
          .forEach(element => { if (!keep.includes(element)) element.style.display = 'none'; });
        keep.forEach((element, index) => {
          element.style.position = 'fixed'; element.style.top = '250px'; element.style.left = `${100 + index * 200}px`;
        });
      });
      await selectText(names.nth(0), 2, 2);
      await page.keyboard.press('ArrowDown');
      await expect(names.nth(1)).toBeFocused();
      expect(await names.nth(1).evaluate(() => document.getSelection()!.anchorOffset)).toBe(0);
      await page.keyboard.press('ArrowUp');
      await expect(names.nth(0)).toBeFocused();
      expect(await names.nth(0).evaluate(element => document.getSelection()!.anchorOffset === element.textContent!.length)).toBe(true);
    });

    test('defers host-derived updates until synthetic composition completes', async ({ localPage: page }) => {
      await mount(page);
      await page.locator('jigsaw-xml').evaluate(element => {
        window.hookCalls = 0;
        (element as JigsawXML).changeHooks = [{
          element: { name: 'recipe' }, child: { name: 'title' },
          apply: ({ after }) => {
            window.hookCalls!++;
            return [{ type: 'setAttribute', name: 'slug', value: after.child.text }];
          },
        }];
      });
      const title = page.locator('.jigsaw-content h2');
      await selectText(title, 0, 'Tomato soup'.length);
      await title.evaluate(element => {
        element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        element.dispatchEvent(new InputEvent('beforeinput', {
          inputType: 'insertCompositionText', data: '字', isComposing: true, bubbles: true, cancelable: true,
        }));
        element.textContent = '字';
        document.getSelection()!.collapse(element.firstChild!, 1);
        element.dispatchEvent(new InputEvent('input', {
          inputType: 'insertCompositionText', data: '字', isComposing: true, bubbles: true,
        }));
        if (!element.isConnected || window.hookCalls !== 0) throw new Error('Composition was interrupted');
        element.dispatchEvent(new CompositionEvent('compositionend', { data: '字', bubbles: true }));
      });
      await expect(title).toHaveText('字');
      expect(await save(page)).toContain('slug="字"');
      expect(await page.evaluate(() => window.hookCalls)).toBe(1);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('slug="tomato-soup"');
      await expect(title).toHaveText('Tomato soup');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('backspacing the last character removes an otherwise empty item and selects the previous rendered field', async ({ localPage: page }) => {
      const { xml, schema } = await page.evaluate(async () => ({
        xml: (await (await fetch('/recipe/recipe.xml')).text())
          .replace('<ingredient><name>Onion</name><amount>1</amount></ingredient>',
            '<ingredient><name>😀</name></ingredient>'),
        schema: (await (await fetch('/recipe/recipe.xsd')).text()).replace(
          '<xs:element name="name" type="xs:string" />',
          '<xs:simpleType name="nonempty"><xs:restriction base="xs:string"><xs:minLength value="1"/></xs:restriction></xs:simpleType><xs:element name="name" type="nonempty"/>'),
      }));
      await mount(page, { xml, schema });
      const item = page.locator('.jigsaw-content li.ingredient');
      const name = item.nth(1).locator('.name[contenteditable="true"]');
      await selectText(name, 2, 2);
      await page.keyboard.press('Backspace');
      await expect(item).toHaveCount(2);
      const previousName = item.first().locator('.name[contenteditable="true"]');
      await expect(previousName).toBeFocused();
      expect(await previousName.evaluate(element => {
        const range = document.getSelection()!.getRangeAt(0);
        const prefix = range.cloneRange();
        prefix.selectNodeContents(element);
        prefix.setEnd(range.startContainer, range.startOffset);
        return [range.collapsed, prefix.toString()];
      })).toEqual([true, 'Tomatoes']);
      expect(await save(page)).not.toContain('<ingredient><name>😀</name></ingredient>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(item).toHaveCount(3);
      await expect(item.nth(1).locator('.name')).toHaveText('😀');
      expect(await save(page)).toContain('<ingredient><name>😀</name></ingredient>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(item).toHaveCount(2);
      await expect(item.first().locator('.name')).toBeFocused();
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('keeps an item when deleting its name would discard another child, comment, or CDATA', async ({ localPage: page }) => {
      const original = await page.evaluate(async () => (await (await fetch('/recipe/recipe.xml')).text()));
      for (const [ingredient, retained] of [
        ['<ingredient><name>x</name><amount>1</amount></ingredient>', '<amount>1</amount>'],
        ['<ingredient><name>x</name><!--keep--></ingredient>', '<!--keep-->'],
        ['<ingredient><name><![CDATA[x]]></name></ingredient>', '<![CDATA[]]>'],
      ]) {
        await mount(page, { xml: original.replace('<ingredient><name>Onion</name><amount>1</amount></ingredient>', ingredient) });
        const name = page.locator('.jigsaw-content li.ingredient').nth(1).locator('.name[contenteditable="true"]');
        await selectText(name, 1, 1);
        await page.keyboard.press('Backspace');
        await expect(page.locator('.jigsaw-content li.ingredient')).toHaveCount(3);
        expect(await save(page)).toContain(retained);
      }
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('respects minimum occurrences and preserves item attributes during backward deletion', async ({ localPage: page }) => {
      const { xml, schema } = await page.evaluate(async () => ({
        xml: await (await fetch('/recipe/recipe.xml')).text(),
        schema: await (await fetch('/recipe/recipe.xsd')).text(),
      }));
      const second = '<ingredient><name>Onion</name><amount>1</amount></ingredient>';
      const third = '<ingredient><name>Vegetable stock</name><amount>500 ml</amount></ingredient>';
      const cases = [
        {
          xml: xml.replace(second, '<ingredient><name>x</name></ingredient>').replace(third, ''),
          schema: schema.replace('<xs:element ref="ingredient" maxOccurs="unbounded"/>',
            '<xs:element ref="ingredient" minOccurs="2" maxOccurs="unbounded"/>'),
          retained: '<ingredient><name/></ingredient>',
        },
        {
          xml: xml.replace(second, '<ingredient tag="keep"><name>x</name></ingredient>'),
          schema: schema.replace('<xs:element ref="remark" minOccurs="0"/>\n      </xs:sequence>',
            '<xs:element ref="remark" minOccurs="0"/>\n      </xs:sequence><xs:attribute name="tag" type="xs:string"/>'),
          retained: '<ingredient tag="keep"><name/></ingredient>',
        },
      ];
      for (const fixture of cases) {
        await mount(page, fixture);
        const name = page.locator('.jigsaw-content li.ingredient').nth(1).locator('.name[contenteditable="true"]');
        await selectText(name, 1, 1);
        await page.keyboard.press('Backspace');
        expect(await save(page)).toContain(fixture.retained);
      }
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('cleans an already empty namespaced item on backward beforeinput', async ({ localPage: page }) => {
      const xml = '<t:list xmlns:t="urn:test"><t:item><t:name>one</t:name><t:note>last</t:note></t:item>' +
        '<t:item xmlns:x="urn:unused"><t:name/></t:item></t:list>';
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:test" targetNamespace="urn:test">
        <xs:element name="list"><xs:complexType><xs:sequence><xs:element ref="t:item" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element>
        <xs:element name="item"><xs:complexType><xs:sequence><xs:element ref="t:name"/><xs:element ref="t:note" minOccurs="0"/></xs:sequence></xs:complexType></xs:element>
        <xs:element name="name" type="xs:string"/><xs:element name="note" type="xs:string"/>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:t="urn:test">
        <xsl:template match="t:list"><ul><xsl:apply-templates/></ul></xsl:template>
        <xsl:template match="t:item"><li><xsl:apply-templates select="t:note"/><xsl:apply-templates select="t:name"/></li></xsl:template>
        <xsl:template match="t:name"><span class="name"><xsl:apply-templates/></span></xsl:template>
        <xsl:template match="t:note"><span class="note"><xsl:apply-templates/></span></xsl:template>
      </xsl:stylesheet>`;
      await mount(page, { xml, schema, stylesheet, config: [] });
      const items = page.locator('.jigsaw-content li');
      const empty = items.nth(1).locator('.name');
      await empty.evaluate((element: HTMLElement) => {
        element.focus();
        const range = document.createRange();
        range.setStart(element, 0);
        range.collapse(true);
        const selection = document.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      });
      expect(await empty.evaluate(element => element.dispatchEvent(new InputEvent('beforeinput', {
        inputType: 'deleteContentBackward', bubbles: true, cancelable: true,
      })))).toBe(false);
      await expect(items).toHaveCount(1);
      await expect(items.first().locator('.name')).toBeFocused();
      expect(await save(page)).toContain('<t:item><t:name>one</t:name><t:note>last</t:note></t:item>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<t:item xmlns:x="urn:unused"><t:name/></t:item>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(items).toHaveCount(1);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(items).toHaveCount(2);
      await page.keyboard.press('Backspace');
      await expect(items).toHaveCount(1);
      await expect(items.first().locator('.name')).toBeFocused();
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('refuses cleanup when the previous item has ambiguous displays', async ({ localPage: page }) => {
      const { xml, stylesheet } = await page.evaluate(async () => ({
        xml: await (await fetch('/recipe/recipe.xml')).text(),
        stylesheet: await (await fetch('/recipe/recipe.xsl')).text(),
      }));
      const second = '<ingredient><name>Onion</name><amount>1</amount></ingredient>';
      const duplicate = stylesheet.replace('<xsl:apply-templates select="name"/>',
        '<xsl:apply-templates select="name"/><xsl:if test="not(preceding-sibling::ingredient)"><xsl:apply-templates select="name"/></xsl:if>');
      await mount(page, { xml: xml.replace(second, '<ingredient><name>x</name></ingredient>'), stylesheet: duplicate });
      const name = page.locator('.jigsaw-content li.ingredient').nth(1).locator('.name[contenteditable="true"]');
      await selectText(name, 1, 1);
      await page.keyboard.press('Backspace');
      await expect(page.locator('.jigsaw-content li.ingredient')).toHaveCount(3);
      expect(await save(page)).toContain('<ingredient><name/></ingredient>');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('edits the recipe, saves model XML, and undoes/redoes browser input', async ({ localPage: page }) => {
      await mount(page);
      if (processor === 'fallback') {
        expect(await page.evaluate(() => window.xsltPolyfillInstalled)).toBe(true);
      } else {
        expect(await page.evaluate(() => !!window.xsltPolyfillInstalled)).toBe(false);
      }
      const title = page.locator('.jigsaw-content h2');
      await expect(title).toHaveAttribute('contenteditable', 'true');
      await selectText(title, 0, 'Tomato soup'.length);
      await page.keyboard.insertText('Roasted tomato soup');
      await expect(title).toHaveText('Roasted tomato soup');
      const edited = await save(page);
      expect(edited).toContain('<title>Roasted tomato soup</title>');
      expect(edited).toContain('<strong>fresh tomatoes</strong>');
      expect(edited).toContain('xml:lang="en"');
      expect(edited).not.toContain('node-id');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(title).toHaveText('Tomato soup');
      expect(await save(page)).toContain('<title>Tomato soup</title>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(title).toHaveText('Roasted tomato soup');
      expect(await save(page)).toContain('<title>Roasted tomato soup</title>');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('outlines only the focused document target without layout or selection-color changes', async ({ localPage: page, browserName }) => {
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 375, height: 812 });
      await mount(page);
      const title = page.locator('.jigsaw-content h2');
      const servings = page.getByRole('textbox', { name: 'Edit Servings', exact: true }).first();
      const before = await title.boundingBox();
      const appearance = await title.evaluate(element => ({
        background: getComputedStyle(element).backgroundColor,
        selection: getComputedStyle(element, '::selection').backgroundColor,
      }));
      await title.focus();
      await expect(title).toHaveCSS('outline-style', 'dashed');
      await expect(title).toHaveCSS('outline-width', '1px');
      await expect(title).toHaveCSS('outline-offset', '2px');
      await expect(title).toHaveCSS('border-radius', '4px');
      expect(await title.boundingBox()).toEqual(before);
      await expect(title).toHaveCSS('background-color', appearance.background);
      expect(await title.evaluate(element => getComputedStyle(element, '::selection').backgroundColor)).toBe(appearance.selection);
      const lightColor = await title.evaluate(element => getComputedStyle(element).outlineColor);
      await servings.focus();
      await expect(servings).toHaveCSS('outline-style', 'dashed');
      await expect(servings).toHaveCSS('outline-width', '1px');
      await expect(servings).toHaveCSS('border-radius', '4px');
      await expect(title).toHaveCSS('outline-style', 'none');
      const bounds = await servings.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(4);
      expect(bounds!.x + bounds!.width + 4).toBeLessThanOrEqual(375);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator('jigsaw-xml')).toHaveAttribute('data-color-scheme', colorScheme);
        const contrast = await servings.evaluate(element => {
          const channels = (color: string) => color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
          const luminance = (color: string) => channels(color).map(channel => {
            const value = channel / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
          const outline = luminance(getComputedStyle(element).outlineColor);
          const background = luminance(getComputedStyle(element.closest('jigsaw-xml')!).backgroundColor);
          return (Math.max(outline, background) + 0.05) / (Math.min(outline, background) + 0.05);
        });
        expect(contrast).toBeGreaterThanOrEqual(3);
      }
      expect(await servings.evaluate(element => getComputedStyle(element).outlineColor)).not.toBe(lightColor);
      if (browserName === 'chromium') {
        await page.emulateMedia({ forcedColors: 'active' });
        await expect(servings).toHaveCSS('outline-style', 'dashed');
        await expect(servings).toHaveCSS('outline-width', '2px');
        const highlight = await page.evaluate(() => {
          const probe = document.createElement('span');
          probe.style.color = 'Highlight'; document.body.append(probe);
          const color = getComputedStyle(probe).color;
          probe.remove(); return color;
        });
        await expect(servings).toHaveCSS('outline-color', highlight);
      }
    });

    test('shows independent, localized loading while resources are pending, then clears on failure or readiness', async ({ localPage: page }) => {
      let releaseFailure!: () => void;
      let releaseSuccess!: () => void;
      const failure = new Promise<void>(resolve => { releaseFailure = resolve; });
      const success = new Promise<void>(resolve => { releaseSuccess = resolve; });
      await page.route('**/delayed-failure.xml', async route => {
        await failure;
        await route.fulfill({ status: 503, body: 'unavailable' });
      });
      await page.route('**/delayed-success.xml', async route => {
        await success;
        await route.fulfill({ contentType: 'application/xml', body: recipe('Loaded content.') });
      });
      await page.evaluate(() => {
        const main = document.querySelector('main')!;
        const outside = document.createElement('button');
        outside.textContent = 'Outside editor';
        main.append(outside);
        for (const [id, url] of [['first', '../delayed-failure.xml'], ['second', '../delayed-success.xml']]) {
          const element = document.createElement('jigsaw-xml');
          element.id = id;
          element.xmlUrl = url;
          element.schemaUrl = '../recipe/recipe.xsd';
          element.stylesheetUrl = '../recipe/recipe.xsl';
          element.addEventListener('ready', () => { element.dataset.result = 'ready'; });
          element.addEventListener('error', () => { element.dataset.result = 'error'; });
          main.append(element);
        }
      });
      const first = page.locator('#first');
      const second = page.locator('#second');
      await expect(first.getByRole('status')).toHaveText('Loading...');
      await expect(second.getByRole('status')).toHaveText('Loading...');
      await expect(first.locator('.jigsaw-about-name')).toHaveText('JigsawXML');
      await first.evaluate(element => { (element as JigsawXML).locale = 'nl'; });
      await expect(first.getByRole('status')).toHaveText('Laden...');
      await expect(first.locator('.jigsaw-about-name')).toHaveText('JigsawXML');
      await page.getByRole('button', { name: 'Outside editor' }).focus();
      await expect(page.getByRole('button', { name: 'Outside editor' })).toBeFocused();
      releaseFailure();
      await expect(first).toHaveAttribute('data-result', 'error');
      await expect(first.locator('.jigsaw-loading')).toHaveCount(0);
      await expect(first.getByRole('alert')).toContainText('HTTP 503');
      await expect(second.getByRole('status')).toHaveText('Loading...');
      releaseSuccess();
      await expect(second).toHaveAttribute('data-result', 'ready');
      await expect(second.locator('.jigsaw-loading')).toHaveCount(0);
      await expect(second.locator('.jigsaw-content')).toContainText('Loaded content.');
    });

    test('loads relative resources with shared headers/config and retains optional config/content overrides', async ({ localPage: page }) => {
      const requests: { file: string; header: string | undefined }[] = [];
      page.on('request', request => {
        const file = new URL(request.url()).pathname;
        if (['/recipe/recipe.xml', '/recipe/recipe.xsd', '/recipe/recipe.xsl', '/recipe/config.json'].includes(file)) {
          requests.push({ file, header: request.headers()['x-editor-test'] });
        }
      });
      expect(await page.evaluate(() => window.harness.mountURLs({ requestHeaders: { 'X-Editor-Test': 'local-fixture' } }))).toBe('ready');
      expect(requests.map(request => request.file).sort()).toEqual(
        ['/recipe/recipe.xml', '/recipe/recipe.xsd', '/recipe/recipe.xsl', '/recipe/config.json'].sort());
      expect(requests.every(request => request.header === 'local-fixture')).toBe(true);
      await page.getByRole('textbox', { name: 'Edit Servings', exact: true }).first().fill('6');
      expect(await save(page)).toContain('servings="6"');
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Attributes', exact: true }).getByRole('combobox', { name: 'Category', exact: true }))
        .toHaveValue('1');
      expect(await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).xml)).toContain('<title>Tomato soup</title>');

      requests.length = 0;
      expect(await page.evaluate(() => window.harness.mountURLs({ configUrl: '' }))).toBe('ready');
      expect(requests.map(request => request.file).sort()).toEqual(['/recipe/recipe.xml', '/recipe/recipe.xsd', '/recipe/recipe.xsl'].sort());
      expect(await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).config)).toEqual([]);

      requests.length = 0;
      expect(await page.evaluate(xml => window.harness.mountURLs({
        xml, xmlUrl: '../must-not-fetch.xml', config: [], configUrl: '../must-not-fetch.json',
      }), recipe('Direct contents.'))).toBe('ready');
      expect(requests.map(request => request.file).sort()).toEqual(['/recipe/recipe.xsd', '/recipe/recipe.xsl'].sort());
      expect(await save(page)).toContain('<paragraph>Direct contents.</paragraph>');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('reports HTTP and malformed editor-config resource failures without leaking request data', async ({ localPage: page }) => {
      await page.route('**/missing-schema.xsd?*', route => route.fulfill({ status: 403, body: 'private-test-value' }));
      expect(await page.evaluate(() => window.harness.mountURLs({
        schemaUrl: '../missing-schema.xsd?private-test-value', requestHeaders: { Authorization: 'private-test-value' },
      }))).toBe('error');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([{
        phase: 'initialize', resource: 'schema', status: 403, message: 'Failed to load schema resource: HTTP 403.',
      }]);
      await expect(page.getByRole('alert')).toContainText('schema resource: HTTP 403');
      await page.route('**/invalid-config.json', route => route.fulfill({ contentType: 'application/json', body: '{"private-test-value":' }));
      expect(await page.evaluate(() => window.harness.mountURLs({ configUrl: '../invalid-config.json' }))).toBe('error');
      expect(await page.evaluate(() => window.harness.errors.at(-1))).toEqual({
        phase: 'initialize', resource: 'config', message: 'Failed to load editor config resource: Invalid JSON.',
      });
      await expect(page.getByRole('alert')).not.toContainText('private-test-value');
      expect(await page.evaluate(() => window.harness.readyCount)).toBe(0);
    });

    test('ignores a delayed resource after changing URL inputs', async ({ localPage: page }) => {
      let release!: () => void;
      let finish!: () => void;
      const delayed = new Promise<void>(resolve => { release = resolve; });
      const completed = new Promise<void>(resolve => { finish = resolve; });
      await page.route('**/slow.xml', async route => {
        await delayed;
        await route.fulfill({ contentType: 'application/xml', body: recipe('Old contents.') });
        finish();
      });
      await Promise.all([
        page.waitForRequest('**/slow.xml'),
        page.evaluate(() => { void window.harness.mountURLs({ xmlUrl: '../slow.xml' }); }),
      ]);
      await page.locator('jigsaw-xml').evaluate(element => {
        (element as JigsawXML).xmlUrl = '../recipe/recipe.xml';
      });
      await expect.poll(() => page.evaluate(() => window.harness.readyCount)).toBe(1);
      expect(await save(page)).toContain('<title>Tomato soup</title>');
      release();
      await completed;
      await page.unroute('**/slow.xml');
      expect(await page.evaluate(() => window.harness.readyCount)).toBe(1);
      expect(await save(page)).not.toContain('Old contents.');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('formats a real selection and restores keyboard focus before shortcut save/find', async ({ localPage: page }) => {
      await mount(page);
      const paragraph = page.locator('.description p').nth(1);
      await selectText(paragraph, 0, 5);
      await expect(page.getByRole('button', { name: 'Bold', exact: true })).toBeEnabled();
      await page.getByRole('button', { name: 'Bold', exact: true }).click();
      expect(await save(page)).toContain('<paragraph><strong>Serve</strong> with crusty bread.</paragraph>');
      expect(await page.evaluate(() => document.getSelection()?.toString())).toBe('Serve');
      await page.keyboard.press('Alt+F10');
      await expect(page.locator('summary[aria-label="Editor menu"]')).toBeFocused();
      await page.keyboard.press('Escape');
      expect(await paragraph.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      expect(await page.evaluate(() => document.getSelection()?.toString())).toBe('Serve');
      const before = await page.evaluate(() => window.harness.saves.length);
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect.poll(() => page.evaluate(() => window.harness.saves.length)).toBe(before + 1);
      expect(await page.evaluate(() => window.harness.saves.at(-1))).toMatchObject({ bubbles: true, composed: true });
      await page.keyboard.press('ControlOrMeta+f');
      const dialog = page.getByRole('dialog', { name: 'Find and replace', exact: true });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel('Find text', { exact: true })).toBeFocused();
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('edits displayed servings/time directly with draft validation, caret history and shortcut save', async ({ localPage: page }) => {
      const schema = await page.evaluate(async () => (await (await fetch('/recipe/recipe.xsd')).text())
        .replace(/name="(servings|preparation_time)" type="xs:string"/g, 'name="$1" type="xs:integer"'));
      await mount(page, { xml: recipe('Fresh.'), schema });
      const servings = page.getByRole('textbox', { name: 'Edit Servings', exact: true }).first();
      const time = page.getByRole('textbox', { name: 'Edit Preparation time', exact: true }).first();
      await expect(servings).toHaveText('2');
      await expect(servings).toHaveAttribute('contenteditable', 'plaintext-only');
      await expect(servings).toHaveCSS('border-top-width', '0px');
      await expect(servings).toHaveCSS('padding-left', '0px');
      await servings.fill('24');
      await expect(servings).toBeFocused();
      expect(await servings.evaluate(() => document.getSelection()!.anchorOffset)).toBe(2);
      expect(await save(page)).toContain('servings="24"');
      await servings.press('ArrowLeft');
      await page.keyboard.type('0');
      await expect(servings).toHaveText('204');
      expect(await servings.evaluate(() => document.getSelection()!.anchorOffset)).toBe(2);
      await servings.press('ControlOrMeta+z');
      await expect(servings).toHaveText('24');
      expect(await servings.evaluate(() => document.getSelection()!.anchorOffset)).toBe(1);
      await servings.press('ControlOrMeta+Shift+z');
      await expect(servings).toHaveText('204');
      expect(await servings.evaluate(() => document.getSelection()!.anchorOffset)).toBe(2);
      const beforeSave = await page.evaluate(() => window.harness.saves.length);
      await servings.press('ControlOrMeta+Enter');
      expect(await page.evaluate(() => window.harness.saves.length)).toBe(beforeSave + 1);
      await servings.fill('-');
      await expect(servings).toHaveAttribute('aria-invalid', 'true');
      await expect(servings).toHaveCSS('outline-color', 'rgb(180, 35, 24)');
      expect(await save(page)).toContain('servings="204"');
      const rejectedSave = await page.evaluate(() => window.harness.saves.length);
      await servings.press('ControlOrMeta+Enter');
      expect(await page.evaluate(() => window.harness.saves.length)).toBe(rejectedSave);
      await servings.press('Escape');
      await expect(servings).toHaveText('204');
      await time.fill('45');
      expect(await save(page)).toContain('preparation_time="45"');
      await expect(page.locator('.jigsaw-attribute-panel')).toHaveCount(0);
      await expect(time).toBeFocused();
      await time.fill('bad');
      await servings.focus();
      await expect(time).toHaveText('45');
      const errors = await page.evaluate(() => window.harness.errors);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.every(error => error.phase === 'edit' && /integer|not applied/.test(error.message))).toBe(true);
    });

    test('pastes plain attribute text without markup or line breaks and keeps empty values editable', async ({ localPage: page }) => {
      await mount(page, { xml: recipe('Fresh.') });
      const servings = page.getByRole('textbox', { name: 'Edit Servings', exact: true }).first();
      await selectText(servings, 0, 1);
      const paste = async (text: string) => servings.evaluate((element, value) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', value);
        clipboardData.setData('text/html', `<strong>${value}</strong>`);
        const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
        // Firefox clears constructor-supplied data for untrusted clipboard events.
        Object.defineProperty(event, 'clipboardData', { value: clipboardData });
        element.dispatchEvent(event);
      }, text);
      await paste('four & more');
      await expect(servings).toHaveText('four & more');
      expect(await servings.locator('*').count()).toBe(0);
      expect(await save(page)).toContain('servings="four &amp; more"');
      await servings.press('ControlOrMeta+z');
      await expect(servings).toHaveText('2');
      expect(await page.evaluate(() => document.getSelection()!.toString())).toBe('2');
      await page.keyboard.type('5');
      expect(await save(page)).toContain('servings="5"');
      await paste('a\nb');
      await expect(servings).toHaveText('5');
      expect(await save(page)).toContain('servings="5"');
      await servings.fill('');
      expect(await save(page)).toContain('servings=""');
      await expect(servings).toBeVisible();
      await page.keyboard.type('6');
      await expect(servings).toHaveText('6');
      await servings.press('Enter');
      await expect(servings).not.toBeFocused();
      expect(await save(page)).toContain('servings="6"');
      expect(await page.evaluate(() => window.harness.errors.every(error =>
        error.phase === 'edit' && /line breaks/.test(error.message)))).toBe(true);
    });

    test('maps recipe summary attributes in modes and synchronizes repeated values and cook', async ({ localPage: page }) => {
      await mount(page, { xml: recipe('Fresh.').replace('</title>', '</title><cook>Sam</cook>') });
      const servings = page.getByRole('textbox', { name: 'Edit Servings', exact: true });
      const time = page.getByRole('textbox', { name: 'Edit Preparation time', exact: true });
      await expect(servings).toHaveCount(2);
      await expect(time).toHaveCount(2);
      const summaryText = page.locator('.summary-text');
      const category = summaryText.getByRole('button', { name: 'Edit Category', exact: true });
      await expect(category).toHaveText('Current value: 4');
      expect(await save(page)).toContain('category_id="4"');
      await expect(summaryText).toContainText('van Sam voor 2 personen. De bereidingstijd bedraagt 3.');
      await category.click();
      const current = page.getByRole('menu').getByRole('menuitemradio', { name: 'Current value: 4' });
      await expect(current).toBeDisabled();
      await expect(current).toHaveAttribute('aria-checked', 'true');
      expect(await save(page)).toContain('category_id="4"');
      await page.getByRole('menu').getByRole('menuitemradio', { name: 'Soup', exact: true }).click();
      await expect(category).toBeFocused();
      expect(await save(page)).toContain('category_id="1"');
      await category.press('ControlOrMeta+z');
      await expect(category).toHaveText('Current value: 4');
      await category.press('ControlOrMeta+Shift+z');
      await expect(category).toHaveText('Soup');
      await servings.nth(1).fill('5');
      await expect(servings.nth(0)).toHaveText('5');
      await expect(servings.nth(1)).toBeFocused();
      await expect(summaryText).toContainText('voor 5 personen');
      await servings.nth(1).press('ControlOrMeta+z');
      await expect(servings.nth(1)).toBeFocused();
      await expect(servings.nth(0)).toHaveText('2');
      await servings.nth(1).press('ControlOrMeta+Shift+z');
      await expect(servings.nth(1)).toHaveText('5');
      await time.first().fill('45');
      await expect(time.nth(1)).toHaveText('45');
      const cook = summaryText.locator('.cook');
      await expect(cook).toHaveAttribute('contenteditable', 'true');
      await cook.fill('Alex');
      const xml = await save(page);
      expect(xml).toContain('<cook>Alex</cook>');
      expect(xml).toContain('servings="5"');
      expect(xml).toContain('preparation_time="45"');
      expect(xml).not.toContain('jigsaw-auto');
      expect(xml).not.toContain('node-id');
      expect(xml).toContain('category_id="1"');
    });

    test('maps raw namespaced attributes without exposing transformed expressions or XSL attribute output', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:direct">
        <xs:element name="doc"><xs:complexType>
          <xs:attribute name="value" type="xs:string" form="qualified" use="required"/>
          <xs:attribute name="value" type="xs:string" use="required"/>
        </xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
        xmlns:d="urn:direct" xmlns="http://www.w3.org/1999/xhtml">
        <xsl:output method="xml"/>
        <xsl:template match="d:doc"><main>
          <div class="summary"><xsl:apply-templates select="@d:value" mode="read"/><xsl:apply-templates select="@d:value" mode="read"/></div>
          <p class="inline">Value: <xsl:value-of xmlns:n="urn:direct" select="@n:value"/> / <xsl:value-of select="@value"/></p>
          <p class="transformed"><xsl:value-of select="concat(@d:value, '!')"/></p>
          <p class="same-value-expression"><xsl:value-of select="concat(@d:value, '')"/></p>
          <p class="dynamic"><xsl:attribute name="title"><xsl:value-of xmlns:z="urn:direct" select="@z:value"/></xsl:attribute>Title</p>
          <xsl:variable name="v"><xsl:value-of xmlns:z="urn:direct" select="@z:value"/></xsl:variable><p class="variable"><xsl:value-of select="$v"/></p>
        </main></xsl:template>
        <xsl:template match="@d:value" mode="read"><span class="raw"><xsl:value-of select="."/></span></xsl:template>
      </xsl:stylesheet>`;
      await mount(page, { xml: '<d:doc xmlns:d="urn:direct" d:value="one" value="other"/>', schema, stylesheet,
        config: [{ node: 'doc', namespaceURI: 'urn:direct', name: 'Document', attributes: [
          { attribute: 'value', namespaceURI: 'urn:direct', name: 'Qualified' },
          { attribute: 'value', name: 'Unqualified' },
        ] }] });
      const qualified = page.getByRole('textbox', { name: 'Edit Qualified', exact: true });
      const unqualified = page.getByRole('textbox', { name: 'Edit Unqualified', exact: true });
      await expect(qualified).toHaveCount(3);
      await expect(unqualified).toHaveCount(1);
      await expect(page.locator('.transformed')).toHaveText('one!');
      await expect(page.locator('.transformed [role="textbox"]')).toHaveCount(0);
      await expect(page.locator('.same-value-expression')).toHaveText('one');
      await expect(page.locator('.same-value-expression [role="textbox"]')).toHaveCount(0);
      await expect(page.locator('.variable')).toHaveText('one');
      await expect(page.locator('.dynamic')).toHaveAttribute('title', 'one');
      await qualified.nth(1).fill('two');
      await expect(qualified.nth(1)).toBeFocused();
      await expect(qualified.nth(0)).toHaveText('two');
      await expect(qualified.nth(2)).toHaveText('two');
      await expect(unqualified).toHaveText('other');
      await expect(page.locator('.transformed')).toHaveText('two!');
      await expect(page.locator('.dynamic')).toHaveAttribute('title', 'two');
      await qualified.nth(1).press('ControlOrMeta+z');
      await expect(qualified.nth(1)).toBeFocused();
      await expect(qualified.nth(2)).toHaveText('one');
      expect(await save(page)).toContain('d:value="one"');
    });

    test('automatically maps raw restricted attribute values to configured menus', async ({ localPage: page }) => {
      const stylesheet = await page.evaluate(async () => (await (await fetch('/recipe/recipe.xsl')).text())
        .replace('<xsl:apply-templates select="."/>', '<xsl:value-of select="."/>'));
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="1"'), stylesheet });
      const category = page.getByRole('button', { name: 'Edit Category', exact: true });
      await expect(category).toHaveText('Soup');
      await chooseValue(page, category, 'Dessert');
      expect(await save(page)).toContain('category_id="3"');
      await category.press('ControlOrMeta+z');
      await expect(category).toHaveText('Soup');
    });

    test('isolates chrome from host CSS while leaving transformed content in light DOM', async ({ localPage: page }) => {
      await mount(page);
      const host = page.locator('jigsaw-xml');
      const saveButton = page.getByRole('button', { name: 'Save', exact: true });
      const snapshot = () => saveButton.evaluate(element => {
        const style = getComputedStyle(element);
        return { width: style.width, margin: style.margin, position: style.position, padding: style.padding };
      });
      const original = await snapshot();
      await page.addStyleTag({ content: `
        button { width: 100%; margin: 30px; position: relative; top: 20px; padding: 25px; }
        label { width: 150px; margin-bottom: 8px; text-align: right; position: relative; top: .5em; }
        .jigsaw-content p { color: rgb(18, 52, 86); }
      ` });
      expect(await snapshot()).toEqual(original);
      expect(await host.evaluate(element => ({
        shadowToolbar: !!element.shadowRoot?.querySelector('jigsaw-editor-toolbar'),
        lightToolbar: !!element.querySelector('jigsaw-editor-toolbar'),
        lightContent: !!element.querySelector('.jigsaw-content p'),
        assigned: element.shadowRoot!.querySelector('slot')!.assignedElements()[0] === element.querySelector('.jigsaw-content'),
      }))).toEqual({ shadowToolbar: true, lightToolbar: false, lightContent: true, assigned: true });
      const paragraph = page.locator('.description p').first();
      await expect(paragraph).toHaveCSS('color', 'rgb(18, 52, 86)');
      await selectText(paragraph, 0, 0);
      await page.keyboard.press('Alt+F10');
      await expect(page.locator('.jigsaw-brand-menu summary')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(paragraph).toBeFocused();
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      await expect(panel.locator('label').first()).toHaveCSS('position', 'static');
      await panel.getByLabel('Servings', { exact: true }).fill('8');
      expect(await save(page)).toContain('servings="8"');
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      await page.locator('.jigsaw-brand-menu summary').click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
      await expect(settings.locator('label').first()).toHaveCSS('position', 'static');
      await settings.getByRole('button', { name: 'Close', exact: true }).click();
    });

    test('keeps direct attribute buttons inline despite global host button styles', async ({ localPage: page }) => {
      await page.addStyleTag({ content: `
        button { width: 100%; margin: 30px; position: relative; top: 20px; padding: 25px; }
        label { width: 150px; margin-bottom: 8px; text-align: right; position: relative; top: .5em; }
      ` });
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="1"') });
      const category = page.getByRole('button', { name: 'Edit Category', exact: true });
      await expect(category).toHaveCSS('position', 'static');
      await expect(category).toHaveCSS('margin', '0px');
      await expect(category).toHaveCSS('padding', '0px');
      const width = await category.evaluate(element => ({
        control: element.getBoundingClientRect().width, text: element.querySelector('span')!.getBoundingClientRect().width,
      }));
      expect(width.control).toBeCloseTo(width.text, 0);
      await category.focus();
      await category.press('Enter');
      await page.getByRole('menu', { name: 'Edit Category' }).getByRole('menuitemradio', { name: 'Dessert' }).click();
      expect(await save(page)).toContain('category_id="3"');
      await category.press('ControlOrMeta+z');
      await expect(category).toHaveText('Soup');
    });

    test('opens the category menu with keyboard navigation and the owning attributes panel', async ({ localPage: page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="1"') });
      const category = page.getByRole('button', { name: 'Edit Category', exact: true });
      await category.focus();
      await category.press('Enter');
      const menu = page.getByRole('menu', { name: 'Edit Category' });
      const soup = menu.getByRole('menuitemradio', { name: 'Soup', exact: true });
      await expect(category).toHaveAttribute('aria-expanded', 'true');
      await expect(soup).toHaveAttribute('aria-checked', 'true');
      await expect(soup).toBeFocused();
      const box = await menu.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(4);
      expect(box!.x + box!.width).toBeLessThanOrEqual(371);
      await soup.press('ArrowDown');
      const main = menu.getByRole('menuitemradio', { name: 'Main course', exact: true });
      await expect(main).toBeFocused();
      await main.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(category).toBeFocused();
      await category.press('ArrowDown');
      await menu.getByRole('menuitem', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const panelCategory = panel.getByRole('combobox', { name: 'Category', exact: true });
      await expect(panelCategory).toBeFocused();
      await expect(panelCategory).toHaveValue('1');
      await panelCategory.selectOption('2');
      expect(await save(page)).toContain('category_id="2"');
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(category).toHaveText('Main course');
      await expect(category).toBeFocused();
      await category.click();
      await menu.getByRole('menuitemradio', { name: 'Main course' }).press('ControlOrMeta+z');
      await expect(category).toHaveText('Soup');
      await expect(category).toBeFocused();
      await category.click();
      await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
      await expect(menu).toHaveCount(0);
      await expect(category).toBeFocused();
      await category.click();
      await category.locator('span').click();
      await expect(menu).toHaveCount(0);
      await category.click();
      await page.locator('h1, h2').first().click();
      await expect(menu).toHaveCount(0);
      await page.locator('jigsaw-xml').evaluate(element => { element.setAttribute('dir', 'rtl'); });
      await page.emulateMedia({ colorScheme: 'dark' });
      await category.click();
      const rtlBox = await menu.boundingBox();
      expect(rtlBox!.x).toBeGreaterThanOrEqual(4);
      expect(rtlBox!.x + rtlBox!.width).toBeLessThanOrEqual(371);
      await page.keyboard.press('Escape');
      await expect(category).toBeFocused();
    });

    test('shows configured attribute and element help without narrowing panel fields or losing selection', async ({ localPage: page }) => {
      await page.setViewportSize({ width: 320, height: 812 });
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="1"') });
      await page.addStyleTag({ content: 'label { display: block; font-weight: 600; margin-bottom: .5rem; }' });
      await page.locator('summary[aria-label="Editor menu"]').click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const settingsLabel = page.getByRole('dialog', { name: 'Settings' }).locator('label').filter({ hasText: 'Appearance' });
      const settingsGeometry = await settingsLabel.evaluate(label => {
        const range = document.createRange();
        range.selectNodeContents(label.firstChild!);
        const input = label.querySelector('select')!;
        return {
          gap: input.getBoundingClientRect().top - range.getBoundingClientRect().bottom,
          weight: getComputedStyle(label).fontWeight,
        };
      });
      await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close', exact: true }).click();
      const category = page.getByRole('button', { name: 'Edit Category', exact: true });
      await category.click();
      const categoryMenu = page.getByRole('menu', { name: 'Edit Category' });
      await expect(categoryMenu.locator('.jigsaw-context-group')).toHaveCSS('border-top-width', '1px');
      const categoryHelp = categoryMenu.getByRole('menuitem', { name: 'Help', exact: true });
      const originalMenuWidth = (await categoryMenu.boundingBox())!.width;
      await categoryHelp.focus();
      await categoryHelp.press('Enter');
      await expect(categoryHelp).toHaveAttribute('aria-expanded', 'true');
      await expect(categoryMenu.getByText('Choose the category that best describes this recipe.')).toBeVisible();
      const menuBox = await categoryMenu.boundingBox();
      expect(menuBox!.width).toBeCloseTo(originalMenuWidth, 1);
      expect(menuBox!.x).toBeGreaterThanOrEqual(4);
      expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(316);
      await categoryHelp.press('Escape');
      await expect(category).toBeFocused();

      const servings = page.getByRole('textbox', { name: 'Edit Servings', exact: true }).first();
      await selectText(servings, 0, 1);
      await servings.press('Shift+F10');
      const servingsMenu = page.getByRole('menu', { name: 'Edit Servings' });
      const servingsHelp = servingsMenu.getByRole('menuitem', { name: 'Help', exact: true });
      await servingsHelp.press('Enter');
      await expect(servingsMenu.getByText('Enter the number of people this recipe serves.')).toBeVisible();
      await servingsHelp.press('Escape');
      await expect(servings).toBeFocused();
      expect(await page.evaluate(() => document.getSelection()!.toString())).toBe('2');
      await servings.click({ button: 'right' });
      await page.getByRole('menu', { name: 'Edit Servings' }).getByRole('menuitem', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const servingsToggle = panel.getByRole('button', { name: 'Help for Servings', exact: true });
      const categoryToggle = panel.getByRole('button', { name: 'Help for Category', exact: true });
      await expect(panel.getByRole('button', { name: 'Help for Preparation time', exact: true })).toHaveCount(0);
      const servingsInput = panel.getByRole('textbox', { name: 'Servings', exact: true });
      const timeInput = panel.getByRole('textbox', { name: 'Preparation time', exact: true });
      const categoryInput = panel.getByRole('combobox', { name: 'Category', exact: true });
      const before = await Promise.all([servingsInput.boundingBox(), timeInput.boundingBox(), categoryInput.boundingBox()]);
      expect(before[0]!.width).toBeCloseTo(before[1]!.width, 1);
      expect(before[2]!.width).toBeCloseTo(before[1]!.width, 1);
      const servingsLabel = await panel.locator('label').filter({ hasText: 'Servings' }).boundingBox();
      expect(servingsLabel!.y - (before[2]!.y + before[2]!.height)).toBeGreaterThanOrEqual(10);
      const servingsGeometry = await servingsInput.evaluate(input => {
        const label = input.closest('.jigsaw-attribute-field')!.querySelector('label')!;
        const range = document.createRange();
        range.selectNodeContents(label.querySelector('span')!);
        return {
          gap: input.getBoundingClientRect().top - range.getBoundingClientRect().bottom,
          weight: getComputedStyle(label).fontWeight,
        };
      });
      expect(servingsGeometry.gap).toBeCloseTo(settingsGeometry.gap, 1);
      expect(servingsGeometry.weight).toBe(settingsGeometry.weight);
      const gap = async (control: Locator) => {
        const field = control.locator('xpath=ancestor::div[contains(@class, "jigsaw-attribute-field")][1]');
        const label = await field.locator('label').boundingBox();
        return (await control.boundingBox())!.y - (label!.y + label!.height);
      };
      expect(await gap(servingsInput)).toBeCloseTo(await gap(timeInput), 1);
      expect(await gap(servingsInput)).toBeCloseTo(4, 1);
      await servingsToggle.focus();
      await servingsToggle.press('Enter');
      await expect(servingsToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(panel.getByText('Enter the number of people this recipe serves.')).toBeVisible();
      const helpBox = await panel.getByText('Enter the number of people this recipe serves.').boundingBox();
      const inputBox = await servingsInput.boundingBox();
      expect(helpBox!.y - (inputBox!.y + inputBox!.height)).toBeGreaterThanOrEqual(8);
      const timeLabel = await panel.locator('label').filter({ hasText: 'Preparation time' }).boundingBox();
      expect(timeLabel!.y - (helpBox!.y + helpBox!.height)).toBeGreaterThanOrEqual(10);
      expect(await gap(servingsInput)).toBeCloseTo(await gap(timeInput), 1);
      await categoryToggle.click();
      await expect(panel.getByText('Choose the category that best describes this recipe.')).toBeVisible();
      expect((await servingsInput.boundingBox())!.width).toBeCloseTo(before[0]!.width, 1);
      expect((await categoryInput.boundingBox())!.width).toBeCloseTo(before[2]!.width, 1);
      await panel.getByRole('button', { name: 'Close', exact: true }).click();

      const paragraph = page.locator('.jigsaw-content p').filter({ hasText: 'Fresh.' });
      await selectText(paragraph, 0, 5);
      await paragraph.press('Shift+F10');
      const context = page.getByRole('menu', { name: 'Document actions' });
      await expect(context.locator('.jigsaw-context-group').first()).toHaveCSS('border-top-width', '0px');
      await expect(context.locator('.jigsaw-context-group').nth(1)).toHaveCSS('border-top-width', '1px');
      const paragraphGroup = context.getByRole('group', { name: 'Paragraph' });
      const elementHelp = paragraphGroup.getByRole('menuitem', { name: 'Help', exact: true });
      const originalContextWidth = (await context.boundingBox())!.width;
      await elementHelp.click();
      expect((await context.boundingBox())!.width).toBeCloseTo(originalContextWidth, 1);
      await expect(paragraphGroup.getByText('Write text and use the formatting controls where appropriate.')).toBeVisible();
      await expect(context.getByRole('group', { name: 'Recipe' }).getByRole('menuitem', { name: 'Help', exact: true })).toHaveCount(0);
      await elementHelp.press('Escape');
      expect(await page.evaluate(() => document.getSelection()!.toString())).toBe('Fresh');
      expect(await save(page)).toContain('category_id="1"');
    });

    test('styles breadcrumb Delete like other context menus in both themes', async ({ localPage: page }) => {
      await mount(page);
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]').first();
      await selectText(paragraph, 0, 4);
      for (const [scheme, color] of [['light', 'rgb(180, 35, 24)'], ['dark', 'rgb(255, 171, 168)']] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.locator('jigsaw-editor-breadcrumbs summary[aria-current="location"]').click();
        const breadcrumb = page.locator('jigsaw-editor-breadcrumbs details[open]');
        await expect(breadcrumb.locator('[data-context-action="delete"]')).toHaveCSS('color', color);
        await page.keyboard.press('Escape');
        await selectText(paragraph, 0, 4);
        await paragraph.press('Shift+F10');
        const menu = page.getByRole('menu', { name: 'Document actions' });
        await expect(menu.locator('[data-context-action="delete"]').first()).toHaveCSS('color', color);
        await page.keyboard.press('Escape');
      }
    });

    test('wraps long contextual help without changing menu width', async ({ localPage: page }) => {
      const config = await page.evaluate(async () => {
        const config = await (await fetch('/recipe/config.json')).json();
        config.nodes.find((entry: { node: string }) => entry.node === 'recipe').attributes
          .find((entry: { attribute: string }) => entry.attribute === 'category_id').help = 'Hint: ' + 'x'.repeat(500);
        config.nodes.find((entry: { node: string }) => entry.node === 'paragraph').help = 'Hint: ' + 'y'.repeat(500);
        return config;
      });
      await page.setViewportSize({ width: 320, height: 812 });
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="1"'), config });
      await page.getByRole('button', { name: 'Edit Category', exact: true }).click();
      const menu = page.getByRole('menu', { name: 'Edit Category' });
      const width = (await menu.boundingBox())!.width;
      const help = menu.getByRole('menuitem', { name: 'Help', exact: true });
      await help.click();
      expect((await menu.boundingBox())!.width).toBeCloseTo(width, 1);
      const content = menu.locator('.jigsaw-inline-help');
      await expect(content).toBeVisible();
      expect(await content.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      const bounds = await menu.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(4);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(316);
      await help.click();
      expect((await menu.boundingBox())!.width).toBeCloseTo(width, 1);
      await page.keyboard.press('Escape');

      const paragraph = page.locator('.jigsaw-content p').filter({ hasText: 'Fresh.' });
      await selectText(paragraph, 0, 5);
      const breadcrumb = page.getByRole('navigation', { name: 'Document context' })
        .locator('details').filter({ has: page.locator('summary', { hasText: 'Paragraph' }) });
      await breadcrumb.locator('summary').click();
      const actions = breadcrumb.locator('.jigsaw-menu-actions');
      await expect.poll(() => actions.evaluate(element => (element as HTMLElement).style.width)).not.toBe('');
      const breadcrumbWidth = (await actions.boundingBox())!.width;
      const breadcrumbHelp = actions.getByRole('button', { name: 'Help', exact: true });
      await breadcrumbHelp.click();
      expect((await actions.boundingBox())!.width).toBeCloseTo(breadcrumbWidth, 1);
      const breadcrumbContent = actions.locator('.jigsaw-inline-help');
      expect(await breadcrumbContent.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    });

    test('keeps contextual help independent between editor instances', async ({ localPage: page }) => {
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="1"') });
      await page.evaluate(async () => {
        const first = document.querySelector('jigsaw-xml') as JigsawXML;
        const second = document.createElement('jigsaw-xml') as JigsawXML;
        const ready = new Promise<void>((resolve, reject) => {
          second.addEventListener('ready', () => resolve(), { once: true });
          second.addEventListener('error', () => reject(new Error('Second editor failed')), { once: true });
        });
        Object.assign(second, { xml: first.xml, schema: first.schema, stylesheet: first.stylesheet, config: first.config });
        document.querySelector('main')!.append(second);
        await ready;
      });
      const first = page.locator('jigsaw-xml').nth(0);
      const second = page.locator('jigsaw-xml').nth(1);
      await first.getByRole('button', { name: 'Edit Category', exact: true }).click();
      await first.getByRole('menuitem', { name: 'Help', exact: true }).click();
      await expect(first.getByText('Choose the category that best describes this recipe.')).toBeVisible();
      await second.getByRole('button', { name: 'Edit Category', exact: true }).click();
      await expect(first.getByRole('menu')).toHaveCount(0);
      const help = second.getByRole('menuitem', { name: 'Help', exact: true });
      await expect(help).toHaveAttribute('aria-expanded', 'false');
      await help.click();
      await expect(second.getByText('Choose the category that best describes this recipe.')).toBeVisible();
    });

    test('preserves equivalent integer lexical values until a different choice is made', async ({ localPage: page }) => {
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="01"') });
      const category = page.getByRole('button', { name: 'Edit Category', exact: true });
      await expect(category).toHaveText('Soup');
      await chooseValue(page, category, 'Soup');
      expect(await save(page)).toContain('category_id="01"');
      await chooseValue(page, category, 'Dessert');
      expect(await save(page)).toContain('category_id="3"');
      await category.press('ControlOrMeta+z');
      expect(await save(page)).toContain('category_id="01"');
      await expect(category).toHaveText('Soup');
    });

    test('maps built-in category dispatch repeatedly and independently across editors', async ({ localPage: page }) => {
      const stylesheet = await page.evaluate(async () => (await (await fetch('/recipe/recipe.xsl')).text())
        .replace('<xsl:apply-templates select="@category_id" mode="text"/>',
          '<xsl:apply-templates select="@category_id" mode="text"/><xsl:apply-templates select="@category_id" mode="text"/>'));
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="1"'), stylesheet });
      await page.evaluate(async () => {
        const first = document.querySelector('jigsaw-xml') as JigsawXML;
        const second = document.createElement('jigsaw-xml') as JigsawXML;
        const ready = new Promise<void>((resolve, reject) => {
          second.addEventListener('ready', () => resolve(), { once: true });
          second.addEventListener('error', () => reject(new Error('Second editor failed')), { once: true });
        });
        Object.assign(second, { xml: first.xml, schema: first.schema, stylesheet: first.stylesheet, config: first.config });
        document.querySelector('main')!.append(second);
        await ready;
      });
      const first = page.locator('jigsaw-xml').nth(0);
      const second = page.locator('jigsaw-xml').nth(1);
      const categories = first.getByRole('button', { name: 'Edit Category', exact: true });
      await expect(categories).toHaveCount(2);
      await expect(categories.first()).toHaveText('Soup');
      await chooseValue(page, categories.nth(1), 'Dessert');
      await expect(categories.nth(1)).toBeFocused();
      await expect(categories.first()).toHaveText('Dessert');
      await expect(second.getByRole('button', { name: 'Edit Category', exact: true }).first()).toHaveText('Soup');
      await categories.nth(1).press('ControlOrMeta+z');
      await expect(categories.first()).toHaveText('Soup');
      await expect(categories.nth(1)).toBeFocused();
      await categories.nth(1).press('ControlOrMeta+Shift+z');
      const xml = await first.evaluate(element => {
        (element as JigsawXML).save();
        return window.harness.saves.at(-1)!.xml;
      });
      expect(xml).toContain('category_id="3"');
    });

    test('maps built-in dispatch by expanded name and preserves custom and changed-context output', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:direct">
        <xs:element name="doc"><xs:complexType>
          <xs:attribute name="value" type="xs:string" form="qualified" use="required"/>
          <xs:attribute name="other" type="xs:string" use="required"/>
        </xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
        xmlns:d="urn:direct" xmlns:a="urn:direct" xmlns="http://www.w3.org/1999/xhtml">
        <xsl:template match="d:doc"><main>
          <div class="summary"><xsl:apply-templates select="@d:value" mode="read"/><xsl:apply-templates select="@d:value" mode="read"/></div>
        </main></xsl:template>
        <xsl:template match="@other"><xsl:text>custom:</xsl:text><xsl:value-of select="."/></xsl:template>
        <xsl:template match="@a:value" mode="read"><span class="raw"><xsl:apply-templates select="."/>
          <xsl:for-each select="../@other"><span class="other"><xsl:apply-templates select="."/></span></xsl:for-each>
          <xsl:variable name="v"><xsl:apply-templates select="."/></xsl:variable><span class="variable"><xsl:value-of select="$v"/></span>
          <span class="dynamic"><xsl:attribute name="title"><xsl:apply-templates select="."/></xsl:attribute></span>
        </span></xsl:template></xsl:stylesheet>`;
      await mount(page, { xml: '<d:doc xmlns:d="urn:direct" d:value="one" other="other"/>', schema, stylesheet,
        config: [{ node: 'doc', namespaceURI: 'urn:direct', name: 'Document', attributes: [
          { attribute: 'value', namespaceURI: 'urn:direct', name: 'Qualified' },
          { attribute: 'other', name: 'Unqualified' },
        ] }] });
      const qualified = page.getByRole('textbox', { name: 'Edit Qualified', exact: true });
      await expect(qualified).toHaveCount(2);
      await expect(page.locator('.other').first()).toHaveText('custom:other');
      await expect(page.locator('.other [role="textbox"]')).toHaveCount(0);
      await expect(page.locator('.variable').first()).toHaveText('one');
      await expect(page.locator('.dynamic').first()).toHaveAttribute('title', 'one');
      await qualified.nth(1).fill('two');
      await expect(qualified.first()).toHaveText('two');
      await expect(page.locator('.other').first()).toHaveText('custom:other');
      expect(await save(page)).toContain('d:value="two"');
      await qualified.nth(1).press('ControlOrMeta+z');
      await expect(qualified.first()).toHaveText('one');

      const custom = stylesheet.replace('<xsl:template match="@other">', '<xsl:template match="@a:value">');
      await mount(page, { xml: '<d:doc xmlns:d="urn:direct" d:value="one" other="other"/>', schema,
        stylesheet: custom, config: [] });
      await expect(page.locator('.raw').first()).toContainText('custom:one');
      await expect(page.locator('.raw [role="textbox"]')).toHaveCount(0);

      const sameLocal = stylesheet.replace('<xsl:template match="@other">', '<xsl:template match="@value">');
      await mount(page, { xml: '<d:doc xmlns:d="urn:direct" d:value="one" other="other"/>', schema,
        stylesheet: sameLocal, config: [] });
      await expect(page.locator('.raw [role="textbox"]')).toHaveCount(0);
      const expected = await page.locator('.variable').first().textContent();
      expect(['one', 'custom:one']).toContain(expected);
      await expect(page.locator('.variable').first()).toHaveText(expected!);
      await expect(page.locator('.dynamic').first()).toHaveAttribute('title', expected!);
      await expect(page.locator('.raw').first()).toContainText(expected!);

      for (const match of ['value', '*']) {
        const elementRule = stylesheet.replace('<xsl:template match="@other">', `<xsl:template match="${match}">`);
        await mount(page, { xml: '<d:doc xmlns:d="urn:direct" d:value="one" other="other"/>', schema,
          stylesheet: elementRule, config: [] });
        await expect(page.locator('.variable').first()).toHaveText('one');
        await expect(page.locator('.dynamic').first()).toHaveAttribute('title', 'one');
      }
    });

    test('preserves computed XSL attribute ordering while mapping raw text', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="doc"><xs:complexType><xs:attribute name="value" type="xs:string" use="required"/>
        </xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="doc"><main>
          <xsl:variable name="v" select="@value"/>
          <xsl:if test="@value"><xsl:attribute name="title"><xsl:value-of select="$v"/></xsl:attribute></xsl:if>
          <span><xsl:value-of select="@value"/></span>
        </main></xsl:template></xsl:stylesheet>`;
      await mount(page, { xml: '<doc value="original"/>', schema, stylesheet, config: [] });
      await expect(page.locator('.jigsaw-content main')).toHaveAttribute('title', 'original');
      const value = page.getByRole('textbox', { name: 'Edit value', exact: true });
      await value.fill('changed');
      await expect(page.locator('.jigsaw-content main')).toHaveAttribute('title', 'changed');
      expect(await save(page)).toContain('value="changed"');
      for (const [prefix, template, attribute] of [
        ['<xsl:call-template name="attrs"/>',
          '<xsl:template name="attrs"><xsl:attribute name="title"><xsl:value-of select="@value"/></xsl:attribute></xsl:template>', 'title'],
        ['<xsl:apply-templates select="." mode="attrs"/>',
          '<xsl:template match="doc" mode="attrs"><xsl:attribute name="title"><xsl:value-of select="@value"/></xsl:attribute></xsl:template>', 'title'],
        ['<xsl:copy-of select="@value"/>', '', 'value'],
      ]) {
        const indirect = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
          <xsl:template match="doc"><main>${prefix}<span><xsl:value-of select="@value"/></span></main></xsl:template>
          ${template}</xsl:stylesheet>`;
        await mount(page, { xml: '<doc value="original"/>', schema, stylesheet: indirect, config: [] });
        await expect(page.locator('.jigsaw-content main')).toHaveAttribute(attribute, 'original');
        await page.getByRole('textbox', { name: 'Edit value', exact: true }).fill('changed');
        await expect(page.locator('.jigsaw-content main')).toHaveAttribute(attribute, 'changed');
      }
    });

    test('direct attribute composition commits once and namespaced choices use labels without changing other attributes', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:direct">
        <xs:element name="doc"><xs:complexType>
          <xs:attribute name="value" type="xs:integer" form="qualified" use="required"/>
          <xs:attribute name="value" type="xs:integer" use="required"/>
        </xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
        xmlns:d="urn:direct" xmlns="http://www.w3.org/1999/xhtml">
        <xsl:output method="xml"/>
        <xsl:template match="d:doc"><main>
          <span data-jigsaw-edit-attribute="value" data-jigsaw-edit-attribute-namespace="urn:direct"><xsl:value-of select="@d:value"/></span>
          <span data-jigsaw-edit-attribute="value"><xsl:value-of select="@value"/></span>
        </main></xsl:template></xsl:stylesheet>`;
      await mount(page, { xml: '<d:doc xmlns:d="urn:direct" d:value="99" value="12"/>', schema, stylesheet,
        config: [{ node: 'doc', namespaceURI: 'urn:direct', name: 'Document', attributes: [
          { attribute: 'value', namespaceURI: 'urn:direct', name: 'Choice', values: [{ name: 'One', value: 1 }, { name: 'Two', value: 2 }] },
          { attribute: 'value', name: 'Count' },
        ] }] });
      const select = page.getByRole('button', { name: 'Edit Choice', exact: true });
      await expect(select).toHaveText('Current value: 99');
      expect(await save(page)).toContain('d:value="99"');
      await chooseValue(page, select, 'Two');
      await expect(select).toBeFocused();
      expect(await save(page)).toContain('d:value="2"');
      const input = page.getByRole('textbox', { name: 'Edit Count', exact: true });
      await selectText(input, 0, 2);
      await input.evaluate(element => {
        const input = element as HTMLElement;
        input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        input.textContent = '34';
        document.getSelection()!.collapse(input.firstChild!, 2);
        input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
      });
      expect(await save(page)).toContain('value="12"');
      await input.dispatchEvent('compositionend', { data: '34' });
      expect(await save(page)).toContain('value="34"');
      await input.press('ControlOrMeta+z');
      await expect(input).toHaveText('12');
      await input.press('ControlOrMeta+z');
      await expect(select).toHaveText('Current value: 99');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('preserves XML metadata, namespaces and edited CDATA through history', async ({ localPage: page }) => {
      const xml = '<?before one?><!--before--><recipe xmlns:q="urn:metadata" id="1" slug="soup" servings="2" preparation_time="3" category_id="4" xml:lang="en">' +
        '<title><![CDATA[Tomato <soup>]]></title><!--inside--><?note data?><description><paragraph>Fresh.</paragraph></description>' +
        '</recipe><!--after--><?after two?>';
      await mount(page, { xml });
      const original = await save(page);
      const title = page.locator('.jigsaw-content h2');
      await selectText(title, 0, 'Tomato <soup>'.length);
      await page.keyboard.insertText('Fresh <soup>');
      const changed = await save(page);
      expect(changed).toContain('<title><![CDATA[Fresh <soup>]]></title>');
      for (const metadata of ['<?before one?>', '<!--before-->', '<!--inside-->', '<?note data?>',
        '<!--after-->', '<?after two?>', 'xmlns:q="urn:metadata"', 'xml:lang="en"']) {
        expect(changed).toContain(metadata);
      }
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(original);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toBe(changed);
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('shows XML block counts by expanded name and refreshes after deletion/history', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:d="urn:blocks" targetNamespace="urn:blocks">
        <xs:element name="doc"><xs:complexType><xs:sequence>
          <xs:element ref="d:p" minOccurs="0" maxOccurs="unbounded"/>
          <xs:element name="p" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>
          <xs:element ref="d:em" minOccurs="0"/><xs:element name="unknown" type="xs:string" minOccurs="0"/>
        </xs:sequence></xs:complexType></xs:element>
        <xs:element name="p" type="xs:string"/><xs:element name="em" type="xs:string"/>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:d="urn:blocks">
        <xsl:template match="d:doc"><article><h1>Generated heading</h1><xsl:apply-templates/></article></xsl:template>
        <xsl:template match="d:p"><div class="qualified"><xsl:apply-templates/></div></xsl:template>
        <xsl:template match="p"><section><xsl:apply-templates/></section></xsl:template>
        <xsl:template match="d:em"><div><xsl:apply-templates/></div></xsl:template>
        <xsl:template match="unknown"><span><xsl:apply-templates/></span></xsl:template>
      </xsl:stylesheet>`;
      await mount(page, { schema, stylesheet,
        xml: '<d:doc xmlns:d="urn:blocks"><d:p>First</d:p><d:p>Second</d:p><p>Third</p><d:em>Inline</d:em><unknown>Unknown</unknown></d:doc>',
        config: { nodes: [
          { node: 'doc', namespaceURI: 'urn:blocks', name: 'Document' },
          { node: 'p', namespaceURI: 'urn:blocks', name: 'Paragraph', roles: ['paragraph'], help: 'Write paragraph text.' },
          { node: 'p', namespaceURI: null, name: 'Paragraph' },
          { node: 'em', namespaceURI: 'urn:blocks', name: 'Emphasis', roles: ['bold'] },
        ] },
      });
      const dialog = page.getByRole('dialog', { name: 'Document info', exact: true });
      const open = async () => {
        await page.locator('summary[aria-label="Editor menu"]').click();
        await page.getByRole('button', { name: 'Document info', exact: true }).click();
        await expect(dialog.getByRole('table', { name: 'Block-level nodes' })).toBeVisible();
      };
      const namespaced = dialog.locator('tbody tr').filter({ has: page.getByText('{urn:blocks}p', { exact: true }) });
      const local = dialog.locator('tbody tr').filter({ has: page.getByText('p', { exact: true }) });
      await open();
      const infoText = await dialog.textContent();
      expect(infoText!.indexOf('Write paragraph text.')).toBeLessThan(infoText!.indexOf('Words:'));
      await expect(namespaced.getByRole('cell').last()).toHaveText('2');
      await expect(local.getByRole('cell').last()).toHaveText('1');
      await expect(dialog.locator('tbody tr')).toHaveCount(3);
      await expect(dialog.locator('tfoot')).toHaveText('Total4');
      await expect(dialog).toContainText('Words:');
      await expect(dialog).not.toContainText('Heading outline');
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await selectText(page.locator('.qualified').first(), 0, 0);
      await page.locator('summary[aria-label="Delete"]').click();
      await page.locator('.jigsaw-toolbar [data-context-action="delete"]').first().click();
      await open();
      await expect(namespaced.getByRole('cell').last()).toHaveText('1');
      await expect(dialog.locator('tfoot')).toHaveText('Total3');
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await open();
      await expect(namespaced.getByRole('cell').last()).toHaveText('2');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('formats a selection crossing ordinary text and nested inline content', async ({ localPage: page }) => {
      const xml = recipe('Before <strong>bold <emphasis>nested</emphasis> tail</strong> after');
      await mount(page, { xml });
      const paragraph = page.locator('.description p');
      await selectText(paragraph, 3, 16);
      expect(await page.evaluate(() => document.getSelection()?.toString())).toBe('ore bold nest');
      await page.getByRole('button', { name: 'Underline', exact: true }).click();
      const changed = await save(page);
      const content = await page.evaluate((xml) => {
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        return {
          text: doc.querySelector('paragraph')?.textContent,
          underlined: doc.querySelector('underline')?.textContent,
          nested: doc.querySelector('underline strong emphasis')?.textContent,
        };
      }, changed);
      expect(content).toEqual({ text: 'Before bold nested tail after', underlined: 'ore bold nest', nested: 'nest' });
      expect(await page.evaluate(() => document.getSelection()?.toString())).toBe('ore bold nest');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(xml);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toBe(changed);
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('replaces a browser selection across nested inline content without losing the suffix', async ({ localPage: page }) => {
      const xml = recipe('Before <strong>bold <emphasis>nested</emphasis> tail</strong> after');
      await mount(page, { xml });
      const paragraph = page.locator('.description p');
      await selectText(paragraph, 3, 16);
      await page.keyboard.insertText('REPLACED');
      await expect(paragraph).toHaveText('BefREPLACEDed tail after');
      const changed = await save(page);
      expect(changed).toContain('<strong><emphasis>ed</emphasis> tail</strong>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(xml);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toBe(changed);
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('unwraps the active formatting at a caret while preserving nested and adjacent markup', async ({ localPage: page }) => {
      const xml = recipe('Before <strong>ab<emphasis>cd</emphasis>ef</strong><strong>next</strong>');
      await mount(page, { xml });
      const paragraph = page.locator('.description p');
      await selectText(paragraph, 10, 10);
      const bold = page.getByRole('button', { name: 'Bold', exact: true });
      await expect(bold).toHaveAttribute('aria-pressed', 'true');
      await expect(bold).toBeEnabled();
      await bold.click();
      const changed = await save(page);
      expect(changed).toContain('<paragraph>Before ab<emphasis>cd</emphasis>ef<strong>next</strong></paragraph>');
      expect(await paragraph.evaluate(element => {
        const selection = document.getSelection();
        return selection?.anchorNode === element.querySelector('i')?.firstChild && selection?.anchorOffset === 1;
      })).toBe(true);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(xml);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toBe(changed);
    });

    test('omits toolbar formatting from breadcrumbs and preserves toolbar undo and redo', async ({ localPage: page }) => {
      const xml = recipe('Before <strong>ab<emphasis>cd</emphasis>ef</strong> after');
      await mount(page, { xml });
      const paragraph = page.locator('.description p');
      await paragraph.locator('b').click({ button: 'right' });
      const menu = page.getByRole('menu', { name: 'Document actions' });
      await expect(menu.getByRole('menuitem', { name: 'Delete Strong', exact: true })).toHaveCount(0);
      await expect(menu.getByRole('menuitem', { name: 'Remove Strong', exact: true })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await selectText(paragraph, 8, 8);
      await expect(page.locator('.jigsaw-breadcrumbs [data-context-action="unwrap"]')).toHaveCount(0);
      await expect(page.locator('.jigsaw-breadcrumbs [aria-current="location"]')).toHaveText('Strong');
      await page.getByRole('button', { name: 'Bold', exact: true }).click();
      const changed = await save(page);
      expect(changed).toContain('<paragraph>Before ab<emphasis>cd</emphasis>ef after</paragraph>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(xml);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toBe(changed);

      const protectedXml = recipe('<strong xml:lang="en">Keep</strong>');
      await mount(page, { xml: protectedXml });
      await selectText(page.locator('.description p'), 1, 1);
      await expect(page.locator('.jigsaw-breadcrumbs [data-context-action="unwrap"]')).toHaveCount(0);
      expect(await save(page)).toBe(protectedXml);
    });

    test('defers synthetic composition after unwrapping until commit and records one history action', async ({ localPage: page }) => {
      const xml = recipe('<strong>Hello</strong>');
      await mount(page, { xml });
      const paragraph = page.locator('.description p');
      await selectText(paragraph, 2, 2);
      await page.getByRole('button', { name: 'Bold', exact: true }).click();
      const boundary = await save(page);
      expect(boundary).toContain('<paragraph>Hello</paragraph>');
      const interim = await paragraph.evaluate((element) => {
        const selection = document.getSelection()!;
        const marker = selection.anchorNode!;
        if (!(marker instanceof Text) || marker.data !== 'Hello' || selection.anchorOffset !== 2 || marker.parentElement !== element) {
          throw new Error('Expected the editor to restore the caret in the unwrapped text');
        }
        element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        const snapshots: string[] = [];
        for (const data of ['z', '字']) {
          element.dispatchEvent(new InputEvent('beforeinput', {
            inputType: 'insertCompositionText', data, isComposing: true, bubbles: true, cancelable: true,
          }));
          marker.data = `He${data}llo`;
          selection.collapse(marker, 2 + data.length);
          element.dispatchEvent(new InputEvent('input', {
            inputType: 'insertCompositionText', data, isComposing: true, bubbles: true,
          }));
          (document.querySelector('jigsaw-xml') as JigsawXML).save();
          snapshots.push(window.harness.saves.at(-1)!.xml);
          if (!element.isConnected || marker.parentElement !== element) throw new Error('Composition DOM was replaced');
        }
        element.dispatchEvent(new CompositionEvent('compositionend', { data: '字', bubbles: true }));
        return snapshots;
      });
      expect(interim).toEqual([boundary, boundary]);
      const changed = await save(page);
      expect(changed).toContain('<paragraph>He字llo</paragraph>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(boundary);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(xml);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toBe(changed);
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('reports invalid recipe structure as an initialization error', async ({ localPage: page }) => {
      const xml = '<recipe id="1" slug="soup" servings="2" preparation_time="3" category_id="4"><description><paragraph>Missing required title.</paragraph></description></recipe>';
      expect(await page.evaluate((xml) => window.harness.mount({ xml }), xml)).toBe('error');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([
        expect.objectContaining({ phase: 'initialize', message: expect.stringMatching(/title|child|structure|schema/i) }),
      ]);
      expect(await page.evaluate(() => window.harness.readyCount)).toBe(0);
      await expect(page.locator('[contenteditable="true"]')).toHaveCount(0);
    });

    test('enforces simpleContent and attribute facets during edits without recording refused changes', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:simpleType name="Short"><xs:restriction base="xs:string">
          <xs:minLength value="2"/><xs:maxLength value="4"/>
        </xs:restriction></xs:simpleType>
        <xs:element name="value"><xs:complexType><xs:simpleContent><xs:extension base="Short">
          <xs:attribute name="code" use="required"><xs:simpleType><xs:restriction base="xs:string">
            <xs:maxLength value="2"/>
          </xs:restriction></xs:simpleType></xs:attribute>
        </xs:extension></xs:simpleContent></xs:complexType></xs:element>
      </xs:schema>`;
      const stylesheet = '<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">' +
        '<xsl:template match="value"><span><xsl:value-of select="."/></span></xsl:template></xsl:stylesheet>';
      const original = '<value code="ok">good</value>';
      await mount(page, { xml: original, schema, stylesheet, config: [] });
      const value = page.locator('.jigsaw-content span[contenteditable="true"]');
      await selectText(value, 0, 4);
      await page.keyboard.insertText('too long');
      expect(await save(page)).toBe(original);
      await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
      expect(await page.evaluate(() => window.harness.errors)).toEqual([
        expect.objectContaining({ phase: 'edit', message: expect.stringContaining('length at most 4') }),
      ]);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const code = panel.locator('input[type="text"]');
      await code.fill('invalid');
      await expect(panel.getByRole('alert')).toContainText('length at most 2');
      expect(await save(page)).toBe(original);
      await code.fill('B2');
      expect(await save(page)).toBe('<value code="B2">good</value>');
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      await selectText(value, 0, 4);
      await page.keyboard.insertText('best');
      expect(await save(page)).toBe('<value code="B2">best</value>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe('<value code="B2">good</value>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(original);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toBe('<value code="B2">best</value>');
    });

    test('edits using host-supplied XSD includes without fetching them', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:include schemaLocation="https://external.invalid/common.xsd"/>
        <xs:element name="value"><xs:complexType><xs:simpleContent><xs:extension base="xs:string">
          <xs:attributeGroup ref="common"/></xs:extension></xs:simpleContent></xs:complexType></xs:element>
      </xs:schema>`;
      const included = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:attributeGroup name="common"><xs:attribute name="code" type="xs:string" use="required"/></xs:attributeGroup>
      </xs:schema>`;
      const stylesheet = '<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">' +
        '<xsl:template match="value"><span><xsl:value-of select="."/></span></xsl:template></xsl:stylesheet>';
      await mount(page, { xml: '<value code="ok">text</value>', schema, stylesheet, config: [],
        schemaIncludes: { 'https://external.invalid/common.xsd': included } });
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      await page.getByRole('dialog', { name: 'Attributes', exact: true }).locator('input[type="text"]').fill('new');
      expect(await save(page)).toBe('<value code="new">text</value>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe('<value code="ok">text</value>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toBe('<value code="new">text</value>');
    });

    test('automatically loads nested includes and imports without leaking host headers', async ({ localPage: page }) => {
      const requests: Array<{ url: string; headers: Record<string, string> }> = [];
      await page.route('**/schema-graph/*.xsd', async route => {
        requests.push({ url: route.request().url(), headers: route.request().headers() });
        await route.fulfill({ contentType: 'application/xml', body: `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
          <xs:simpleType name="Text"><xs:restriction base="xs:string"><xs:maxLength value="4"/></xs:restriction></xs:simpleType>
        </xs:schema>` });
      });
      await page.route('https://unrelated.example/schema.xsd', async route => {
        requests.push({ url: route.request().url(), headers: route.request().headers() });
        await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/xml',
          body: `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:other">
            <xs:element name="item" type="xs:string"/>
          </xs:schema>` });
      });
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:o="urn:other">
        <xs:include schemaLocation="/schema-graph/common.xsd"/>
        <xs:import namespace="urn:other" schemaLocation="https://unrelated.example/schema.xsd"/>
        <xs:element name="doc"><xs:complexType><xs:sequence>
          <xs:element name="title" type="Text"/><xs:element ref="o:item"/>
        </xs:sequence></xs:complexType></xs:element>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
        xmlns:o="urn:other" version="1.0"><xsl:template match="doc"><div>
        <xsl:apply-templates/></div></xsl:template><xsl:template match="title|o:item">
        <span><xsl:value-of select="."/></span></xsl:template></xsl:stylesheet>`;
      await mount(page, { xml: '<doc xmlns:o="urn:other"><title>One</title><o:item>Two</o:item></doc>',
        schema, stylesheet, config: [], requestHeaders: { Authorization: 'secret', 'X-CMS-Key': 'private' } });
      expect(requests).toHaveLength(2);
      expect(requests[0].headers.authorization).toBe('secret');
      expect(requests[0].headers['x-cms-key']).toBe('private');
      expect(requests[1].headers.authorization).toBeUndefined();
      expect(requests[1].headers['x-cms-key']).toBeUndefined();
      expect(requests[1].headers.cookie).toBeUndefined();
      const title = page.locator('.jigsaw-content span[contenteditable="true"]').first();
      await selectText(title, 0, 3);
      await page.keyboard.insertText('New');
      expect(await save(page)).toContain('<title>New</title>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<title>One</title>');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<title>New</title>');
    });

    test('resolves nested locations relative to the loaded schema URL', async ({ localPage: page }) => {
      const requested: string[] = [];
      await page.route('**/schema-relative/**/*.xsd', async route => {
        const path = new URL(route.request().url()).pathname;
        requested.push(path);
        const bodies: Record<string, string> = {
          '/schema-relative/main.xsd': '<xs:include schemaLocation="sub/part.xsd"/><xs:element name="doc" type="Text"/>',
          '/schema-relative/sub/part.xsd': '<xs:include schemaLocation="../types.xsd"/>',
          '/schema-relative/types.xsd': '<xs:simpleType name="Text"><xs:restriction base="xs:string"/></xs:simpleType>',
        };
        await route.fulfill({ contentType: 'application/xml',
          body: `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">${bodies[path]}</xs:schema>` });
      });
      const stylesheet = '<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">' +
        '<xsl:template match="doc"><span><xsl:value-of select="."/></span></xsl:template></xsl:stylesheet>';
      expect(await page.evaluate(async stylesheet => window.harness.mountURLs({
        schemaUrl: '/schema-relative/main.xsd', xml: '<doc>ok</doc>', stylesheet, config: [],
      }), stylesheet)).toBe('ready');
      expect(requested).toEqual(['/schema-relative/main.xsd', '/schema-relative/sub/part.xsd', '/schema-relative/types.xsd']);
      expect(await save(page)).toBe('<doc>ok</doc>');
    });

    test('refuses redirects before forwarding authorization to another origin', async ({ localPage: page }) => {
      let followed = false;
      await page.route('http://localhost:4187/e2e/schema-redirect-target.xsd', route => {
        followed = true;
        return route.abort();
      });
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:include schemaLocation="/e2e/schema-redirect.xsd"/><xs:element name="doc" type="xs:string"/>
      </xs:schema>`;
      expect(await page.evaluate(schema => window.harness.mount({
        xml: '<doc/>', schema, config: [], requestHeaders: { Authorization: 'secret' },
      }), schema)).toBe('error');
      expect(followed).toBe(false);
      expect(await page.evaluate(() => window.harness.errors)).toEqual([
        expect.objectContaining({ phase: 'initialize', resource: 'schema' }),
      ]);
    });

    test('reports failed automatic includes without exposing their locations', async ({ localPage: page }) => {
      await page.route('**/missing-schema-include.xsd?*', route => route.fulfill({ status: 404, body: 'private' }));
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:include schemaLocation="/missing-schema-include.xsd?token=secret"/>
        <xs:element name="value" type="xs:string"/>
      </xs:schema>`;
      expect(await page.evaluate(schema => window.harness.mount({ xml: '<value/>', schema, config: [] }), schema)).toBe('error');
      const errors = await page.evaluate(() => window.harness.errors);
      expect(errors).toEqual([expect.objectContaining({ phase: 'initialize', resource: 'schema', status: 404 })]);
      expect(JSON.stringify(errors)).not.toContain('secret');
    });

    test('edits attributes declared by nested schema groups with undo and validation', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:attributeGroup name="common"><xs:attribute name="code" use="required">
          <xs:simpleType><xs:restriction base="xs:string"><xs:maxLength value="2"/></xs:restriction></xs:simpleType>
        </xs:attribute></xs:attributeGroup>
        <xs:attributeGroup name="nested"><xs:attributeGroup ref="common"/></xs:attributeGroup>
        <xs:element name="value"><xs:complexType><xs:simpleContent><xs:extension base="xs:string">
          <xs:attributeGroup ref="nested"/></xs:extension></xs:simpleContent></xs:complexType></xs:element>
      </xs:schema>`;
      const stylesheet = '<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">' +
        '<xsl:template match="value"><span><xsl:value-of select="."/></span></xsl:template></xsl:stylesheet>';
      const original = '<value code="ok">text</value>';
      await mount(page, { xml: original, schema, stylesheet, config: [] });
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const code = panel.locator('input[type="text"]');
      await code.fill('invalid');
      await expect(panel.getByRole('alert')).toContainText('length at most 2');
      expect(await save(page)).toBe(original);
      await code.fill('B2');
      expect(await save(page)).toBe('<value code="B2">text</value>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(original);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toBe('<value code="B2">text</value>');
    });

    test('toggles unconfigured attributes across ancestor sections without materializing defaults', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="root"><xs:complexType><xs:sequence><xs:element ref="section"/></xs:sequence>
          <xs:attribute name="empty" type="xs:string"/><xs:attribute name="hidden" type="xs:string"/>
          <xs:attribute name="rootOptional" type="xs:string"/></xs:complexType></xs:element>
        <xs:element name="section"><xs:complexType><xs:sequence><xs:element name="p" type="xs:string"/></xs:sequence>
          <xs:attribute name="defaulted" type="xs:string" default="original"/>
          <xs:attribute name="sectionOptional" type="xs:string"/></xs:complexType></xs:element>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
        <xsl:template match="root"><article><xsl:apply-templates/></article></xsl:template>
        <xsl:template match="section"><section><xsl:apply-templates/></section></xsl:template>
        <xsl:template match="p"><p><xsl:value-of select="."/></p></xsl:template>
      </xsl:stylesheet>`;
      const config = [
        { node: 'root', name: 'Root', attributes: [{ attribute: 'hidden', name: 'Hidden', hidden: true }] },
        { node: 'section', name: 'Section' }, { node: 'p', name: 'Paragraph' },
      ];
      const xml = '<root empty="" hidden="preserved"><section><p>Text</p></section></root>';
      await mount(page, { schema, stylesheet, config, xml });
      await selectText(page.locator('.jigsaw-content p[contenteditable="true"]'), 0, 0);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const section = panel.getByRole('group', { name: 'Section' });
      const root = panel.getByRole('group', { name: 'Root' });
      const toggle = panel.getByRole('button', { name: 'More attributes' });
      await expect(toggle.locator('svg[aria-hidden="true"]')).toBeVisible();
      await expect(root.getByLabel('empty', { exact: true })).toBeVisible();
      const rootCaption = root.locator(':scope > .jigsaw-vertical-label');
      await expect(rootCaption).toHaveText('Root');
      await expect(rootCaption).toHaveAttribute('aria-hidden', 'true');
      await expect(rootCaption).toBeHidden();
      await expect(root.locator(':scope > .jigsaw-vertical-content')).toHaveCSS('padding-inline-start', '0px');
      await expect(rootCaption.locator('span')).toHaveCSS('writing-mode', 'vertical-rl');
      const checkCaption = async (direction: 'ltr' | 'rtl') => {
        const bounds = await root.evaluate(element => {
          const label = element.querySelector<HTMLElement>(':scope > .jigsaw-vertical-label')!.getBoundingClientRect();
          const content = element.querySelector<HTMLElement>(':scope > .jigsaw-vertical-content')!.getBoundingClientRect();
          return { left: label.left, right: label.right, top: label.top, bottom: label.bottom, width: label.width,
            contentLeft: content.left, contentRight: content.right, contentTop: content.top, contentBottom: content.bottom };
        });
        expect(bounds.width).toBe(20);
        expect(Math.abs(bounds.top - bounds.contentTop)).toBeLessThan(1);
        expect(Math.abs(bounds.bottom - bounds.contentBottom)).toBeLessThan(1);
        if (direction === 'ltr') expect(bounds.right).toBeLessThanOrEqual(bounds.contentLeft + 1);
        else expect(bounds.left).toBeGreaterThanOrEqual(bounds.contentRight - 1);
      };
      await expect(section).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(await save(page)).toBe(xml);
      await toggle.focus();
      await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(section.getByLabel('defaulted', { exact: true })).toBeVisible();
      await expect(rootCaption).toBeVisible();
      await checkCaption('ltr');
      await panel.evaluate(element => element.setAttribute('dir', 'rtl'));
      await checkCaption('rtl');
      await panel.evaluate(element => element.removeAttribute('dir'));
      await expect(root.getByLabel('rootOptional', { exact: true })).toBeVisible();
      await expect(panel.getByLabel('Hidden', { exact: true })).toHaveCount(0);
      await page.locator('jigsaw-xml').evaluate(element => { (element as JigsawXML).locale = 'nl'; });
      await expect(page.getByRole('button', { name: 'Meer attributen' })).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByRole('button', { name: 'Meer attributen' }).locator('svg[aria-hidden="true"]')).toBeVisible();
      await page.locator('jigsaw-xml').evaluate(element => { (element as JigsawXML).locale = 'en'; });
      const presence = section.getByRole('checkbox', { name: 'Presence of defaulted' });
      await presence.check();
      await expect(presence).toBeFocused();
      expect(await save(page)).toContain('<section defaulted="">');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(xml);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<section defaulted="">');
      await toggle.click();
      await expect(section.getByLabel('defaulted', { exact: true })).toBeVisible();
      await expect(section.getByLabel('sectionOptional', { exact: true })).toBeHidden();
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('offers eligible ancestor attributes in document, breadcrumb, choice menus and toolbar', async ({ localPage: page }) => {
      await page.setViewportSize({ width: 320, height: 600 });
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="root"><xs:complexType><xs:sequence><xs:element ref="section"/></xs:sequence>
          <xs:attribute name="id" type="xs:string" use="required"/></xs:complexType></xs:element>
        <xs:element name="section"><xs:complexType><xs:sequence><xs:element ref="box"/></xs:sequence>
          <xs:attribute name="state" type="xs:string" use="required"/>
          <xs:attribute name="id" type="xs:string" use="required"/>
          <xs:attribute name="note" type="xs:string" use="required"/></xs:complexType></xs:element>
        <xs:element name="box"><xs:complexType><xs:sequence><xs:element ref="leaf"/></xs:sequence></xs:complexType></xs:element>
        <xs:element name="leaf" type="xs:string"/>
      </xs:schema>`;
      const stylesheet = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
        <xsl:template match="root"><article><xsl:apply-templates/></article></xsl:template>
        <xsl:template match="section"><section><span><xsl:value-of select="@state"/></span>
          <em><xsl:value-of select="@note"/></em><xsl:apply-templates/></section></xsl:template>
        <xsl:template match="box"><div><xsl:apply-templates/></div></xsl:template>
        <xsl:template match="leaf"><p><xsl:value-of select="."/></p></xsl:template>
      </xsl:stylesheet>`;
      const config = [
        { node: 'root', name: 'Document', attributes: [{ attribute: 'id', name: 'Root ID' }] },
        { node: 'section', name: 'Section', attributes: [{ attribute: 'state', name: 'State',
          values: [{ name: 'On', value: 'on' }, { name: 'Off', value: 'off' }] },
          { attribute: 'id', name: 'Root ID' }, { attribute: 'note', name: 'Note' }] },
        { node: 'box', name: 'Box' }, { node: 'leaf', name: 'Leaf' },
      ];
      await mount(page, { schema, stylesheet, config, xml: '<root id="r"><section state="on" id="s" note="note"><box><leaf>Text</leaf></box></section></root>' });
      const leaf = page.locator('.jigsaw-content p[contenteditable="true"]');
      await selectText(leaf, 0, 4);
      const toolbar = page.getByRole('button', { name: 'Attributes', exact: true });
      await expect(toolbar).toBeEnabled();
      await toolbar.click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      await expect(panel.getByRole('group', { name: 'Section' }).getByRole('combobox', { name: 'State' })).toBeVisible();
      await expect(panel.getByRole('group', { name: 'Document' }).getByLabel('Root ID')).toHaveValue('r');
      await panel.getByRole('group', { name: 'Section' }).getByRole('combobox', { name: 'State' }).selectOption('off');
      await panel.getByRole('group', { name: 'Section' }).getByLabel('Root ID').fill('s2');
      await panel.getByRole('group', { name: 'Document' }).getByLabel('Root ID').fill('changed');
      expect(await save(page)).toContain('<root id="changed"><section state="off" id="s2"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<root id="r"><section state="off" id="s2"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<root id="r"><section state="off" id="s"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<root id="r"><section state="on"');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<root id="changed"><section state="off" id="s2"');
      await toolbar.click();
      await selectText(leaf, 0, 4);
      await leaf.press('Shift+F10');
      const menu = page.getByRole('menu', { name: 'Document actions' });
      await expect(menu.getByRole('menuitem', { name: 'Attributes', exact: true })).toHaveCount(1);
      const menuBox = await menu.boundingBox();
      expect(menuBox!.x).toBeGreaterThanOrEqual(4);
      expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(316);
      await menu.getByRole('menuitem', { name: 'Attributes', exact: true }).click();
      await expect(panel.getByRole('group', { name: 'Document' }).getByLabel('Root ID')).toHaveValue('changed');
      await expect(panel.getByRole('group', { name: 'Section' }).getByRole('combobox', { name: 'State' })).toHaveValue('off');
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      await selectText(leaf, 0, 4);
      await page.locator('jigsaw-editor-breadcrumbs summary[aria-current="location"]').click();
      const breadcrumb = page.locator('jigsaw-editor-breadcrumbs details[open]');
      await expect(breadcrumb.getByRole('button', { name: 'Attributes', exact: true })).toHaveCount(1);
      await breadcrumb.getByRole('button', { name: 'Attributes', exact: true }).click();
      await expect(panel.getByRole('group', { name: 'Document' }).getByLabel('Root ID')).toHaveValue('changed');
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByRole('button', { name: 'Edit State' }).click();
      const choices = page.getByRole('menu', { name: 'Edit State' });
      await expect(choices.getByRole('menuitem', { name: 'Attributes', exact: true })).toHaveCount(1);
      await choices.getByRole('menuitem', { name: 'Attributes', exact: true }).click();
      await expect(panel.getByRole('group', { name: 'Document' }).getByLabel('Root ID')).toHaveValue('changed');
      await expect(panel.getByRole('group', { name: 'Section' })).toBeVisible();
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      const note = page.getByRole('textbox', { name: 'Edit Note' });
      await note.focus();
      await note.press('Shift+F10');
      const attributeMenu = page.getByRole('menu', { name: 'Edit Note' });
      await expect(attributeMenu.getByRole('menuitem', { name: 'Attributes', exact: true })).toHaveCount(1);
      await attributeMenu.getByRole('menuitem', { name: 'Attributes', exact: true }).click();
      await expect(panel.getByRole('group', { name: 'Document' }).getByLabel('Root ID')).toHaveValue('changed');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('edits demo step duration and recipe attributes in one panel', async ({ localPage: page }) => {
      await mount(page);
      const step = page.locator('.jigsaw-content li.step[contenteditable="true"]').first();
      await selectText(step, 0, 4);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const duration = panel.getByRole('group', { name: 'Step' }).getByLabel('Duration (minutes)', { exact: true });
      const recipeSection = panel.getByRole('group', { name: 'Recipe' });
      const servings = recipeSection.getByLabel('Servings', { exact: true });
      const configuredOrder = await page.evaluate(async () => {
        const config = await (await fetch('/recipe/config.json')).json();
        return config.nodes.find((entry: { node: string }) => entry.node === 'recipe').attributes
          .filter((entry: { hidden?: boolean }) => !entry.hidden).map((entry: { name: string }) => entry.name);
      });
      expect((await recipeSection.locator('.jigsaw-attribute-field-heading > label > span').allTextContents())
        .slice(0, configuredOrder.length)).toEqual(configuredOrder);
      await expect(panel.getByLabel('Recipe ID', { exact: true })).toHaveCount(0);
      await expect(panel.getByLabel('URL name', { exact: true })).toBeDisabled();
      await expect(duration).toHaveValue('5');
      await duration.fill('8');
      await servings.fill('6');
      expect(await save(page)).toContain('<step duration="8">Chop the onion');
      expect(await save(page)).toContain('servings="6"');
      expect(await save(page)).toContain('id="1" slug="tomato-soup"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('servings="4"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<step duration="5">Chop the onion');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<step duration="8">Chop the onion');
      expect(await save(page)).toContain('servings="6"');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('follows document focus while keeping ancestor fields and invalid drafts', async ({ localPage: page }) => {
      await mount(page);
      const step = page.locator('.jigsaw-content li.step[contenteditable="true"]').first();
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]').first();
      await selectText(step, 0, 4);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const duration = panel.getByRole('group', { name: 'Step' }).getByLabel('Duration (minutes)', { exact: true });
      await duration.fill('invalid');
      await expect(duration).toHaveAttribute('aria-invalid', 'true');
      await selectText(paragraph, 0, 4);
      await expect(paragraph).toBeFocused();
      await expect(panel.getByRole('group', { name: 'Step' })).toHaveCount(0);
      await expect(panel.getByRole('group', { name: 'Recipe' })).toBeVisible();
      await selectText(step, 0, 4);
      await expect(step).toBeFocused();
      await expect(duration).toHaveValue('invalid');
      await expect(duration).toHaveAttribute('aria-invalid', 'true');
      expect(await save(page)).toContain('<step duration="5">');
      await duration.fill('8');
      expect(await save(page)).toContain('<step duration="8">');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<step duration="5">');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<step duration="8">');
    });

    test('fills the space between toolbars with a short attributes panel at normal and fullscreen sizes', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="root"><xs:complexType><xs:sequence><xs:element name="p" type="xs:string"/></xs:sequence>
          <xs:attribute name="id" type="xs:string"/></xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
        <xsl:template match="root"><article><xsl:apply-templates/></article></xsl:template>
        <xsl:template match="p"><p><xsl:value-of select="."/></p></xsl:template></xsl:stylesheet>`;
      await page.setViewportSize({ width: 1100, height: 800 });
      await mount(page, { schema, stylesheet, xml: '<root id="kept"><p>Text</p></root>',
        config: [{ node: 'root', name: 'Root', attributes: [{ attribute: 'id', name: 'ID' }] }] });
      await selectText(page.locator('.jigsaw-content p[contenteditable="true"]'), 0, 0);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const host = page.locator('jigsaw-xml');
      const checkGeometry = async () => {
        const bounds = await host.evaluate(element => {
          const box = (selector: string) =>
            (element.shadowRoot!.querySelector<HTMLElement>(selector) ?? element.querySelector<HTMLElement>(selector))!.getBoundingClientRect();
          const panel = box('.jigsaw-attribute-panel');
          const content = box('.jigsaw-content');
          return { panelTop: panel.top, panelBottom: panel.bottom, contentTop: content.top,
            contentBottom: content.bottom, toolbarBottom: box('.jigsaw-controls').bottom,
            breadcrumbsTop: box('jigsaw-editor-breadcrumbs').top };
        });
        expect(Math.abs(bounds.panelTop - bounds.contentTop)).toBeLessThan(1);
        expect(Math.abs(bounds.panelBottom - bounds.contentBottom)).toBeLessThan(1);
        expect(bounds.panelTop).toBeGreaterThanOrEqual(bounds.toolbarBottom - 1);
        expect(bounds.panelBottom).toBeLessThanOrEqual(bounds.breadcrumbsTop + 1);
      };
      await checkGeometry();
      await page.setViewportSize({ width: 320, height: 480 });
      await checkGeometry();
      await page.getByRole('button', { name: 'Enter fullscreen' }).click();
      await expect(host).toHaveAttribute('data-jigsaw-viewport', '');
      await checkGeometry();
      expect(await save(page)).toBe('<root id="kept"><p>Text</p></root>');
    });

    test('limits editor height and independently scrolls the document and attributes panel', async ({ localPage: page }) => {
      await page.setViewportSize({ width: 320, height: 480 });
      await mount(page);
      const host = page.locator('jigsaw-xml');
      const content = host.locator('.jigsaw-content');
      const toolbar = host.locator('.jigsaw-toolbar');
      const breadcrumbs = host.locator('.jigsaw-breadcrumbs');
      const initial = await host.evaluate(element => ({
        height: element.getBoundingClientRect().height,
        content: element.querySelector<HTMLElement>('.jigsaw-content')!.clientHeight,
        scroll: element.querySelector<HTMLElement>('.jigsaw-content')!.scrollHeight,
      }));
      expect(initial.height).toBeLessThanOrEqual(480);
      expect(initial.scroll).toBeGreaterThan(initial.content);
      const toolbarBox = await toolbar.boundingBox();
      const breadcrumbBox = await breadcrumbs.boundingBox();
      await content.evaluate(element => { element.scrollTop = element.scrollHeight; });
      expect(await content.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      expect((await toolbar.boundingBox())!.y).toBeCloseTo(toolbarBox!.y, 1);
      expect((await breadcrumbs.boundingBox())!.y).toBeCloseTo(breadcrumbBox!.y, 1);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const panelGeometry = await panel.evaluate(element => ({
        height: element.getBoundingClientRect().height,
        scroll: element.scrollHeight,
        contentHeight: (element.getRootNode() as ShadowRoot).host.querySelector('.jigsaw-content')!.getBoundingClientRect().height,
      }));
      expect(panelGeometry.height).toBeLessThanOrEqual(panelGeometry.contentHeight);
      expect(panelGeometry.scroll).toBeGreaterThan(panelGeometry.height);
      await panel.evaluate(element => { element.scrollTop = element.scrollHeight; });
      expect(await panel.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      await expect(panel.getByLabel('Language', { exact: true })).toBeVisible();
      await panel.getByLabel('Language', { exact: true }).fill('nl');
      expect(await save(page)).toContain('xml:lang="nl"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('xml:lang="en"');
    });

    test('initializes an absent integer through its presence control', async ({ localPage: page }) => {
      await mount(page);
      const step = page.locator('.jigsaw-content li.step[contenteditable="true"]').nth(1);
      await selectText(step, 0, 1);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const section = page.getByRole('group', { name: 'Step' });
      const value = section.getByRole('textbox', { name: 'Duration (minutes)', exact: true });
      const presence = section.getByRole('checkbox', { name: 'Presence of Duration (minutes)' });
      await expect(value).toBeDisabled();
      await presence.check();
      await expect(value).toHaveValue('0');
      await expect(value).toBeEnabled();
      expect(await save(page)).toContain('duration="0"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).not.toContain('duration="0"');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('duration="0"');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('relocalizes live controls without losing drafts, focus, history, or instance isolation', async ({ localPage: page }) => {
      await mount(page);
      const step = page.locator('.jigsaw-content li.step[contenteditable="true"]').first();
      await selectText(step, 0, 4);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.locator('.jigsaw-attribute-panel');
      const duration = panel.getByRole('group', { name: 'Step' }).getByLabel('Duration (minutes)', { exact: true });
      await duration.fill('invalid');
      await duration.evaluate((element: HTMLInputElement) => element.setSelectionRange(2, 4));
      await page.locator('jigsaw-xml').evaluate(element => { (element as JigsawXML).locale = 'nl-BE'; });
      await expect(duration).toBeFocused();
      await expect(duration).toHaveValue('invalid');
      await expect(duration).toHaveAttribute('aria-invalid', 'true');
      expect(await duration.evaluate((element: HTMLInputElement) => [element.selectionStart, element.selectionEnd])).toEqual([2, 4]);
      await expect(page.getByRole('dialog', { name: 'Attributen', exact: true })).toBeVisible();
      await expect(page.getByRole('checkbox', { name: 'Aanwezigheid van Duration (minutes)' })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Bewerk Servings' }).first()).toBeVisible();
      await duration.fill('7');
      expect(await save(page)).toContain('<step duration="7">Chop the onion');
      await page.getByRole('button', { name: 'Ongedaan maken', exact: true }).click();
      expect(await save(page)).toContain('<step duration="5">Chop the onion');

      await page.locator('jigsaw-xml').evaluate(async element => {
        const editor = element as JigsawXML;
        const other = document.createElement('jigsaw-xml') as JigsawXML;
        const ready = new Promise<void>(resolve => other.addEventListener('ready', () => resolve(), { once: true }));
        Object.assign(other, { xml: editor.xml, schema: editor.schema, stylesheet: editor.stylesheet, config: editor.config });
        document.querySelector('main')!.append(other);
        await ready;
        editor.translations = { fr: { direction: 'rtl', messages: {
          attributes: 'Attributs', editName: 'Modifier {name}', presenceOfName: 'Présence de {name}',
        } } };
        editor.locale = 'fr-CA';
      });
      const editors = page.locator('jigsaw-xml');
      await expect(editors.nth(0).getByRole('dialog', { name: 'Attributs', exact: true })).toBeVisible();
      await expect(editors.nth(0).locator('.jigsaw-controls')).toHaveAttribute('dir', 'rtl');
      await expect(editors.nth(0).getByRole('textbox', { name: 'Modifier Servings' }).first()).toBeVisible();
      await expect(editors.nth(1).getByRole('button', { name: 'Attributes', exact: true })).toBeVisible();
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('fills the browser viewport and restores page layout, selection and history', async ({ localPage: page }) => {
      await mount(page);
      await page.evaluate(() => {
        const main = document.querySelector('main')!;
        main.style.transform = 'translateZ(0)';
        const before = document.createElement('div');
        before.style.height = '800px';
        const after = document.createElement('div');
        after.id = 'after-editor';
        after.style.height = '1300px';
        main.prepend(before);
        main.append(after);
        window.scrollTo(0, 600);
      });
      const paragraph = page.locator('.jigsaw-content p[contenteditable="true"]').first();
      await selectText(paragraph, 0, 0);
      await page.keyboard.type('New ');
      const layout = await page.evaluate(() => ({
        scroll: window.scrollY,
        after: document.querySelector('#after-editor')!.getBoundingClientRect().top + window.scrollY,
        height: document.documentElement.scrollHeight,
      }));
      const toggle = page.locator('.jigsaw-toolbar [data-action="viewport"]');
      await expect(toggle).toBeEnabled();
      await expect(toggle).toHaveAccessibleName('Enter fullscreen');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      const enterIcon = await toggle.locator('path').getAttribute('d');
      await toggle.focus();
      await page.keyboard.press('Enter');
      const editor = page.locator('jigsaw-xml');
      await expect(editor).toHaveAttribute('data-jigsaw-viewport', '');
      expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
      expect(await editor.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return [rect.left, rect.top, rect.width, rect.height, innerWidth, innerHeight];
      })).toEqual([0, 0, await page.evaluate(() => innerWidth), await page.evaluate(() => innerHeight),
        await page.evaluate(() => innerWidth), await page.evaluate(() => innerHeight)]);
      expect(await page.evaluate(() => ({
        after: document.querySelector('#after-editor')!.getBoundingClientRect().top + window.scrollY,
        height: document.documentElement.scrollHeight,
      }))).toEqual({ after: layout.after, height: layout.height });
      await page.evaluate(() => window.scrollTo(0, 1100));
      await expect(toggle).toHaveAccessibleName('Exit fullscreen');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      expect(await toggle.locator('path').getAttribute('d')).not.toBe(enterIcon);
      await toggle.click();
      await expect(editor).not.toHaveAttribute('data-jigsaw-viewport', '');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      expect(await toggle.locator('path').getAttribute('d')).toBe(enterIcon);
      expect(await page.evaluate(() => window.scrollY)).toBe(layout.scroll);
      await toggle.click();
      await expect(editor).toHaveAttribute('data-jigsaw-viewport', '');
      await page.keyboard.press('Escape');
      await expect(editor).not.toHaveAttribute('data-jigsaw-viewport', '');
      expect(await paragraph.evaluate(element => ({
        contains: element.contains(document.getSelection()?.anchorNode ?? null),
        offset: document.getSelection()?.anchorOffset,
      }))).toEqual({ contains: true, offset: 4 });
      expect(await save(page)).toContain('New ');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).not.toContain('New ');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('New ');
    });

    test('restores a scrolling container and reacts if viewport mode is hidden externally', async ({ localPage: page }) => {
      await mount(page);
      await page.evaluate(() => {
        const main = document.querySelector('main')!;
        main.style.cssText = 'height: 450px; overflow: auto';
        const before = document.createElement('div');
        before.style.height = '600px';
        const after = document.createElement('div');
        after.style.height = '800px';
        main.prepend(before);
        main.append(after);
        main.scrollTop = 500;
      });
      const scroll = await page.locator('main').evaluate(element => element.scrollTop);
      await page.getByRole('button', { name: 'Enter fullscreen' }).click();
      const editor = page.locator('jigsaw-xml');
      await expect(editor).toHaveAttribute('data-jigsaw-viewport', '');
      await page.locator('main').evaluate(element => { element.scrollTop = 0; });
      await editor.evaluate(element => (element as HTMLElement).hidePopover());
      await expect(editor).not.toHaveAttribute('data-jigsaw-viewport', '');
      expect(await page.locator('main').evaluate(element => element.scrollTop)).toBe(scroll);
      await expect(page.getByRole('button', { name: 'Enter fullscreen' })).toBeVisible();
    });

    test('keeps the fullscreen button at the toolbar end in narrow LTR and RTL layouts', async ({ localPage: page }) => {
      await page.setViewportSize({ width: 360, height: 640 });
      await mount(page);
      const editor = page.locator('jigsaw-xml');
      const toggle = editor.getByRole('button', { name: 'Enter fullscreen' });
      const checkLayout = async (direction: 'ltr' | 'rtl') => {
        const bounds = await toggle.evaluate(element => {
          const button = element.getBoundingClientRect();
          const group = element.parentElement!.getBoundingClientRect();
          const toolbar = element.closest('.jigsaw-toolbar')!.getBoundingClientRect();
          return { left: button.left, right: button.right, groupLeft: group.left, groupRight: group.right,
            toolbarLeft: toolbar.left, toolbarRight: toolbar.right };
        });
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(360);
        if (direction === 'ltr') {
          expect(bounds.right).toBeCloseTo(bounds.groupRight, 0);
          expect(bounds.toolbarRight - bounds.right).toBeLessThan(12);
        } else {
          expect(bounds.left).toBeCloseTo(bounds.groupLeft, 0);
          expect(bounds.left - bounds.toolbarLeft).toBeLessThan(12);
        }
      };
      await checkLayout('ltr');
      await editor.evaluate(element => {
        const instance = element as JigsawXML;
        instance.translations = { ar: { direction: 'rtl', messages: {} } };
        instance.locale = 'ar';
      });
      await checkLayout('rtl');
      await toggle.focus();
      await page.keyboard.press('Space');
      await expect(editor).toHaveAttribute('data-jigsaw-viewport', '');
      await page.keyboard.press('Escape');
      await expect(editor).not.toHaveAttribute('data-jigsaw-viewport', '');
    });

    test('does not restore another editor instance selection when toggling fullscreen', async ({ localPage: page }) => {
      await mount(page);
      await page.locator('jigsaw-xml').evaluate(async element => {
        const first = element as JigsawXML;
        const second = document.createElement('jigsaw-xml') as JigsawXML;
        const ready = new Promise<void>(resolve => second.addEventListener('ready', () => resolve(), { once: true }));
        Object.assign(second, { xml: first.xml, schema: first.schema, stylesheet: first.stylesheet, config: first.config });
        document.querySelector('main')!.append(second);
        await ready;
      });
      const editors = page.locator('jigsaw-xml');
      const paragraph = editors.first().locator('.jigsaw-content p[contenteditable="true"]').first();
      await selectText(paragraph, 0, 0);
      const toggle = editors.nth(1).getByRole('button', { name: 'Enter fullscreen' });
      await toggle.click();
      await expect(editors.nth(1)).toHaveAttribute('data-jigsaw-viewport', '');
      await expect(editors.nth(1).getByRole('button', { name: 'Exit fullscreen' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(editors.nth(1)).not.toHaveAttribute('data-jigsaw-viewport', '');
    });

    test('updates the open Settings dialog when switching language', async ({ localPage: page }) => {
      await mount(page);
      await page.locator('summary[aria-label="Editor menu"]').click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const settings = page.getByRole('dialog', { name: 'Settings' });
      await page.locator('jigsaw-xml').evaluate(element => {
        (element as JigsawXML).translations = { fr: { messages: { settings: 'Réglages' } } };
      });
      await expect(settings.getByRole('combobox', { name: 'Language' }).locator('option[value="fr"]')).toHaveCount(1);
      await page.locator('jigsaw-xml').evaluate(element => { (element as JigsawXML).translations = {}; });
      await expect(settings.getByRole('combobox', { name: 'Language' }).locator('option[value="fr"]')).toHaveCount(0);
      await settings.getByRole('combobox', { name: 'Language', exact: true }).selectOption('nl');
      const dutch = page.getByRole('dialog', { name: 'Instellingen' });
      await expect(dutch.getByRole('combobox', { name: 'Taal', exact: true })).toHaveValue('nl');
      await expect(dutch.getByText('Spellingcontrole inschakelen')).toBeVisible();
      await expect(dutch.getByRole('button', { name: 'Sluiten' })).toBeVisible();
      await dutch.getByRole('combobox', { name: 'Taal', exact: true }).selectOption('en');
      await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    });

    test('adjusts integer attributes with arrow keys and preserves undo and redo', async ({ localPage: page }) => {
      await mount(page);
      const step = page.locator('.jigsaw-content li.step[contenteditable="true"]').first();
      await selectText(step, 0, 4);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const duration = page.getByRole('group', { name: 'Step' }).getByLabel('Duration (minutes)', { exact: true });
      await duration.focus();
      await page.keyboard.press('ArrowUp');
      await expect(duration).toHaveValue('6');
      expect(await save(page)).toContain('<step duration="6">Chop the onion');
      await page.keyboard.press('ArrowDown');
      await expect(duration).toHaveValue('5');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('<step duration="6">Chop the onion');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('<step duration="5">Chop the onion');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('inherits global attribute access with local overrides without changing XML or history', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="root"><xs:complexType><xs:simpleContent><xs:extension base="xs:string">
          <xs:attribute name="secret" type="xs:string"/><xs:attribute name="locked" type="xs:string"/>
          <xs:attribute name="note" type="xs:string"/>
        </xs:extension></xs:simpleContent></xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
        <xsl:template match="root"><div><span class="secret"><xsl:value-of select="@secret"/></span>
          <span class="locked"><xsl:value-of select="@locked"/></span><p><xsl:value-of select="."/></p>
        </div></xsl:template></xsl:stylesheet>`;
      const config = {
        attributes: [
          { attribute: 'secret', name: 'Secret', hidden: true },
          { attribute: 'locked', name: 'Locked', readOnly: true },
          { attribute: 'note', name: 'Note', hidden: true, readOnly: true },
        ],
        nodes: [{ node: 'root', name: 'Root', attributes: [
          { attribute: 'note', hidden: false, readOnly: false },
        ] }],
      };
      await mount(page, { schema, stylesheet, config, xml: '<root secret="keep" locked="fixed" note="old">Text</root>' });
      await expect(page.locator('.secret')).toHaveText('keep');
      await expect(page.locator('.locked')).toHaveText('fixed');
      await expect(page.getByRole('textbox', { name: 'Edit Secret' })).toHaveCount(0);
      await expect(page.getByRole('textbox', { name: 'Edit Locked' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      await expect(panel.getByLabel('Secret', { exact: true })).toHaveCount(0);
      await expect(panel.getByRole('checkbox', { name: 'Presence of Secret' })).toHaveCount(0);
      await expect(panel.getByRole('checkbox', { name: 'Presence of Locked' })).toHaveCount(0);
      await expect(panel.getByRole('textbox', { name: 'Locked', exact: true })).toBeDisabled();
      const readOnly = panel.getByRole('img', { name: 'This attribute is read-only in the editor configuration.' });
      await expect(readOnly).toHaveAttribute('title', 'This attribute is read-only in the editor configuration.');
      await readOnly.focus();
      await expect(readOnly).toBeFocused();
      await panel.getByRole('textbox', { name: 'Note', exact: true }).fill('new');
      expect(await save(page)).toContain('secret="keep" locked="fixed" note="new"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('secret="keep" locked="fixed" note="old"');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('secret="keep" locked="fixed" note="new"');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('styles disabled text and choices clearly in light, dark and forced colors', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="root"><xs:complexType>
          <xs:attribute name="id" type="xs:string" use="required"/>
          <xs:attribute name="note" type="xs:string"/><xs:attribute name="mode" type="xs:string"/>
        </xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
        <xsl:template match="root"><div>Document</div></xsl:template></xsl:stylesheet>`;
      const config = [{ node: 'root', name: 'Root', attributes: [
        { attribute: 'id', name: 'ID' }, { attribute: 'note', name: 'Note' },
        { attribute: 'mode', name: 'Mode', values: [{ name: 'On', value: 'on' }] },
      ] }];
      await page.emulateMedia({ colorScheme: 'light' });
      await mount(page, { schema, stylesheet, config, xml: '<root id="one"/>' });
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const text = panel.getByRole('textbox', { name: 'Note', exact: true });
      const select = panel.getByRole('combobox', { name: 'Mode', exact: true });
      const enabled = panel.getByRole('textbox', { name: 'ID', exact: true });
      await expect(text).toBeDisabled();
      await expect(select).toBeDisabled();
      await expect(text).toHaveCSS('background-color', 'rgb(234, 238, 240)');
      await expect(select).toHaveCSS('background-color', 'rgb(234, 238, 240)');
      expect(await enabled.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgb(234, 238, 240)');
      await page.emulateMedia({ colorScheme: 'dark' });
      await expect(text).toHaveCSS('background-color', 'rgb(48, 54, 61)');
      await expect(select).toHaveCSS('background-color', 'rgb(48, 54, 61)');
      await page.emulateMedia({ forcedColors: 'active' });
      for (const control of [text, select]) {
        await expect(control).toHaveCSS('opacity', '1');
        const colors = await control.evaluate(el => ({ color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor }));
        expect(colors.color).not.toBe(colors.background);
      }
    });

    test('edits extended schema attribute types without losing precision or timezone', async ({ localPage: page }) => {
      const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
        <xs:element name="root"><xs:complexType><xs:simpleContent><xs:extension base="xs:string">
          <xs:attribute name="amount" type="xs:decimal"/><xs:attribute name="rate" type="xs:float"/>
          <xs:attribute name="duration" type="xs:duration"/><xs:attribute name="date" type="xs:date"/>
          <xs:attribute name="datetime" type="xs:dateTime"/><xs:attribute name="time" type="xs:time"/>
        </xs:extension></xs:simpleContent></xs:complexType></xs:element></xs:schema>`;
      const stylesheet = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
        <xsl:template match="root"><p><xsl:value-of select="."/></p></xsl:template></xsl:stylesheet>`;
      await mount(page, { schema, stylesheet, config: [], xml: '<root amount="+12345678901234567890.0001">Text</root>' });
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      await panel.getByRole('button', { name: 'More attributes' }).click();
      for (const [name, initial] of [['rate', '0'], ['duration', 'P0D'], ['time', '00:00:00'],
        ['date', ''], ['datetime', '']] as const) {
        await panel.getByRole('checkbox', { name: `Presence of ${name}`, exact: true }).check();
        const value = panel.getByRole('textbox', { name, exact: true });
        if (initial) await expect(value).toHaveValue(initial);
        else await expect(value).not.toHaveValue('');
      }
      const datetime = panel.getByRole('textbox', { name: 'datetime', exact: true });
      await datetime.fill('2000-02-29T23:59:59.123456789+05:30');
      expect(await save(page)).toContain('datetime="2000-02-29T23:59:59.123456789+05:30"');
      expect(await save(page)).toContain('amount="+12345678901234567890.0001"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).not.toContain('datetime="2000-02-29T23:59:59.123456789+05:30"');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('datetime="2000-02-29T23:59:59.123456789+05:30"');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('edits boolean attributes without conflating absence and false', async ({ localPage: page }) => {
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="4" published="1"') });
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const published = panel.getByRole('checkbox', { name: 'Published', exact: true });
      const presence = panel.getByRole('checkbox', { name: 'Presence of Published', exact: true });
      await expect(published).toBeChecked();
      await expect(presence).toBeChecked();
      await expect(presence).toHaveAttribute('title', 'Set in the document');
      const original = await save(page);
      expect(original).toContain('published="1"');
      await panel.getByRole('button', { name: 'Help for Published' }).click();
      await expect(panel.getByText('Mark the recipe as published when it is ready to share.')).toBeVisible();
      await published.focus();
      await page.keyboard.press('Space');
      expect(await save(page)).toContain('published="false"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('published="1"');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('published="false"');
      await presence.uncheck();
      expect(await save(page)).not.toContain('published=');
      await expect(presence).toHaveAttribute('title', 'Not set in the document');
      await expect(published).toBeDisabled();
      await presence.check();
      expect(await save(page)).toContain('published="false"');
      await expect(published).not.toBeChecked();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).not.toContain('published=');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('validates fixed boolean attributes while allowing optional presence changes', async ({ localPage: page }) => {
      const schema = await page.evaluate(async () => (await fetch('/recipe/recipe.xsd')).text());
      await mount(page, {
        schema: schema.replace('<xs:attribute name="published" type="xs:boolean"/>',
          '<xs:attribute name="published" type="xs:boolean" fixed="true"/>'),
        xml: recipe('Fresh.').replace('category_id="4"', 'category_id="4" published="1"'),
      });
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const value = panel.getByRole('checkbox', { name: 'Published', exact: true });
      const presence = panel.getByRole('checkbox', { name: 'Presence of Published', exact: true });
      await expect(value).toBeChecked();
      await value.focus();
      await page.keyboard.press('Space');
      expect(await save(page)).toContain('published="1"');
      await presence.uncheck();
      expect(await save(page)).not.toContain('published=');
      await presence.check();
      expect(await save(page)).toContain('published="true"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).not.toContain('published=');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save(page)).toContain('published="true"');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('shows accessible presence state in light, dark and forced colors at narrow widths', async ({ localPage: page }) => {
      await page.setViewportSize({ width: 320, height: 812 });
      await mount(page, { xml: recipe('Fresh.') });
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const presence = panel.getByRole('checkbox', { name: 'Presence of Published', exact: true });
      const value = panel.getByRole('checkbox', { name: 'Published', exact: true });
      await expect(presence).not.toBeChecked();
      await expect(presence).toHaveAttribute('aria-description', 'Not set in the document');
      await expect(presence).toHaveCSS('opacity', '0.55');
      await presence.focus();
      await page.keyboard.press('Space');
      await expect(presence).toBeChecked();
      await expect(presence).toHaveAttribute('aria-description', 'Set in the document');
      await expect(presence).toHaveCSS('opacity', '1');
      await expect(presence).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(presence).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
      await expect(value).not.toBeChecked();
      expect(await save(page)).toContain('published="false"');
      for (const [colorScheme, forcedColors] of [['light', 'none'], ['dark', 'none'], ['dark', 'active']] as const) {
        await page.emulateMedia({ colorScheme, forcedColors });
        const box = await presence.boundingBox();
        const panelBox = await panel.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(panelBox!.x);
        expect(box!.x + box!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width);
        await expect(presence).toBeVisible();
        if (forcedColors === 'active') expect(await presence.evaluate(el => getComputedStyle(el).appearance)).toBe('auto');
      }
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).not.toContain('published=');
      await expect(presence).not.toBeChecked();
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('honors restricted boolean choices and preserves an unlisted existing value', async ({ localPage: page }) => {
      const config = [{ node: 'recipe', name: 'Recipe', attributes: [
        { attribute: 'published', name: 'Published', values: [{ name: 'Published', value: 'true' }] },
      ] }];
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="4" published="0"'), config });
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const published = panel.getByRole('checkbox', { name: 'Published', exact: true });
      await expect(published).not.toBeChecked();
      await expect(panel.getByRole('status')).toContainText('preserved');
      expect(await save(page)).toContain('published="0"');
      await published.check();
      expect(await save(page)).toContain('published="true"');
      await expect(published).toBeDisabled();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('published="0"');
      await expect(published).toBeEnabled();
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('edits labeled category choices, preserves unlisted values, and restores them through history', async ({ localPage: page }) => {
      await mount(page);
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
      const category = panel.getByRole('combobox', { name: 'Category', exact: true });
      await expect(category).toHaveValue('1');
      await expect(category.locator('option:checked')).toHaveText('Soup');
      const original = await save(page);
      await category.selectOption({ label: 'Main course' });
      expect(await save(page)).toContain('category_id="2"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toBe(original);
      await expect(category).toHaveValue('1');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(category).toHaveValue('2');
      await mount(page, { xml: recipe('Fresh.').replace('category_id="4"', 'category_id="99"') });
      await page.getByRole('button', { name: 'Attributes', exact: true }).click();
      await expect(category).toHaveValue('99');
      await expect(panel.getByRole('status')).toContainText('preserved');
      await panel.getByLabel('Servings', { exact: true }).fill('3');
      expect(await save(page)).toContain('category_id="99"');
      await category.selectOption({ label: 'Dessert' });
      expect(await save(page)).toContain('category_id="3"');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save(page)).toContain('category_id="99"');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([]);
    });

    test('reports conflicting configured choices as initialization errors', async ({ localPage: page }) => {
      expect(await page.evaluate(() => window.harness.mount({ config: [{ node: 'recipe', name: 'Recipe', attributes: [
        { attribute: 'category_id', name: 'Category', values: [{ name: 'Bad', value: 'not-an-integer' }] },
      ] }] }))).toBe('error');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([
        expect.objectContaining({ phase: 'initialize', message: expect.stringContaining('integer') }),
      ]);
    });

    test('reports unsupported schema constructs instead of silently accepting them', async ({ localPage: page }) => {
      const schema = '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="recipe"><xs:simpleType>' +
        '<xs:restriction base="xs:string"><xs:pattern value="[a-z]+"/></xs:restriction></xs:simpleType></xs:element></xs:schema>';
      expect(await page.evaluate((schema) => window.harness.mount({ schema, xml: '<recipe>soup</recipe>' }), schema)).toBe('error');
      expect(await page.evaluate(() => window.harness.errors)).toEqual([
        expect.objectContaining({ phase: 'initialize', message: expect.stringMatching(/pattern|unsupported/i) }),
      ]);
      expect(await page.evaluate(() => window.harness.readyCount)).toBe(0);
    });
  });
}
