import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JigsawXML } from '../src/jigsaw/jigsaw-xml';

const clipboardFixtures = ['google-docs', 'microsoft-word', 'pages'].map((name, index) => ({
  name, offset: [0, 6, 11][index],
  html: readFileSync(join(process.cwd(), 'src/jigsaw/document/fixtures/clipboard', `${name}.html`), 'utf8'),
}));
const nestedArticleSchema = readFileSync(join(process.cwd(), 'demo/article/article.xsd'), 'utf8')
  .replace('<xs:element name="li" type="inlineContentType" maxOccurs="unbounded"/>',
    '<xs:element name="li" type="nestedItemType" maxOccurs="unbounded"/>')
  .replace('</xs:schema>', `<xs:complexType name="nestedItemType" mixed="true"><xs:choice minOccurs="0" maxOccurs="unbounded">
    <xs:element name="bold" type="inlineContentType"/><xs:element ref="ul"/><xs:element ref="ol"/>
  </xs:choice></xs:complexType></xs:schema>`);

test.beforeEach(async ({ page }) => {
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
});

test('describes each demo and navigates back to the full listing', async ({ page }) => {
  const demos = [
    { name: 'Recipe demo', description: /ingredients, steps and attributes/ },
    { name: 'Article demo', description: /nested sections, formatted text and tables/ },
    { name: 'DITA topic demo', description: /OASIS DITA 1\.3 Base schema/ },
    { name: 'DocBook demo', description: /OASIS DocBook 5\.0 XSD/ },
    { name: 'JATS demo', description: /MathML-disabled profile.*JATS Publishing 1\.3/ },
  ];
  await page.goto('/');
  for (const demo of demos) {
    const link = page.getByRole('link', { name: demo.name, exact: true });
    await expect(link.locator('..')).toHaveJSProperty('tagName', 'H2');
    await expect(link.locator('..').locator('..')).toContainText(demo.description);
    await link.click();
    await expect(page).toHaveTitle(demo.name);
    const navigation = page.locator('main > p').first();
    await expect(navigation.getByRole('link')).toHaveCount(1);
    await navigation.getByRole('link', { name: 'All demos', exact: true }).click();
    await expect(page).toHaveTitle('JigsawXML demos');
  }
});

test('keeps demo chrome responsive without changing rendered document styling', async ({ page }) => {
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/', '/recipe/recipe-demo.html', '/article/article-demo.html', '/dita/dita-demo.html']) {
      await page.goto(path);
      const chrome = page.locator('main.demo-page');
      const bounds = await chrome.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      const title = chrome.locator('> .demo-title');
      await expect(title).toBeVisible();
      const titleStyle = await title.evaluate(element => {
        const style = getComputedStyle(element);
        return { fontSize: parseFloat(style.fontSize), fontWeight: Number(style.fontWeight),
          border: style.borderBottomStyle };
      });
      expect(titleStyle.fontSize).toBeGreaterThan(20);
      expect(titleStyle.fontWeight).toBeGreaterThanOrEqual(600);
      expect(titleStyle.border).toBe('none');
      if (path === '/') continue;
      await expect(chrome.getByRole('heading', { name: 'Editor', exact: true })).toHaveCount(0);
      const documentContent = page.locator('jigsaw-xml .jigsaw-content [data-editor-node-id]').first();
      await expect(documentContent).toBeVisible();
      const styles = await documentContent.evaluate(element => {
        const values = () => {
          const style = getComputedStyle(element);
          return [style.color, style.backgroundColor, style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight];
        };
        const styled = values();
        document.body.classList.remove('demo-shell');
        document.querySelector('main')!.classList.remove('demo-page');
        return { styled, original: values() };
      });
      expect(styles.styled).toEqual(styles.original);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'Saved XML' })).toBeVisible();
    }
  }
});

for (const processor of ['fallback', 'native'] as const) {
  for (const fixture of clipboardFixtures) {
    for (const nested of [false, true]) {
      test(`pastes ${fixture.name} into the article with ${nested ? 'nested' : 'flat'} lists using ${processor} XSLT`, async ({ page }) => {
        await page.addInitScript(forceFallback => {
          window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
          if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
        }, processor === 'fallback');
        await page.goto('/article/article-demo.html');
        test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
          'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
        await page.locator('jigsaw-xml').evaluate(async (element, schema) => {
          const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
          const editor = element as HTMLElement & { xml: string; schema: string };
          if (schema) editor.schema = schema;
          editor.xml = '<article><title>A</title><section><heading>Old</heading><paragraph>BeforeAfter</paragraph></section></article>';
          await ready;
        }, nested ? nestedArticleSchema : '');
        const paragraph = page.locator('.jigsaw-content .section > p').first();
        await paragraph.evaluate((element, input) => {
          const range = document.createRange();
          range.setStart(element.firstChild!, input.offset);
          range.collapse(true);
          const selection = document.getSelection()!;
          selection.removeAllRanges();
          selection.addRange(range);
          const data = new DataTransfer();
          data.setData('text/plain', 'Bold Heading\nParent item\nNested item\nHeader 1\tHeader 2\nCell A1\tCell B1');
          data.setData('text/html', input.html);
          const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
          Object.defineProperty(event, 'clipboardData', { value: data });
          element.dispatchEvent(event);
        }, fixture);
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        const saved = await page.locator('#saved-xml').inputValue();
        expect(saved).toContain('<paragraph><bold>Bold Heading</bold></paragraph>');
        expect(saved).toContain(nested ? '<ul><li>Parent item<ul><li>Nested item</li></ul></li></ul>'
          : '<ul><li>Parent item</li><li>Nested item</li></ul>');
        expect(saved).toContain('<cell><bold>Header 1</bold></cell><cell><bold>Header 2</bold></cell>');
        expect(saved).toContain('<cell>Cell A1</cell><cell>Cell B1</cell>');
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect(page.locator('.jigsaw-content .section > p')).toHaveText(['BeforeAfter']);
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(page.locator('#saved-xml')).toHaveValue(saved);
        await expect(page.locator('#demo-error')).toBeEmpty();
      });
    }
  }
}

for (const processor of ['fallback', 'native'] as const) {
  test(`edits a large table with merged cells and history using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const header = `<row>${'<thcell>Header</thcell>'.repeat(12)}</row>`;
    const rows = Array.from({ length: 20 }, (_, row) => '<row>' +
      Array.from({ length: 12 }, (_, column) => {
        if (row === 0 && column === 1 || row === 1 && column < 2) return '';
        const spans = row === 0 && column === 0 ? ' colspan="2" rowspan="2"' : '';
        return `<cell${spans}>${row}-${column}<bold>text</bold></cell>`;
      }).join('') + '</row>').join('');
    await page.locator('jigsaw-xml').evaluate(async (element, xml) => {
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      (element as HTMLElement & { xml: string }).xml = xml;
      await ready;
    }, `<article><title>A</title><section><heading>H</heading><table><thead>${header}</thead><tbody>${rows}</tbody></table></section></article>`);
    const table = page.locator('.jigsaw-content table');
    const cell = table.locator('tbody td').first();
    await cell.click();
    await page.locator('[data-action="table"] summary').click();
    await page.getByRole('button', { name: 'Add row after', exact: true }).click();
    await expect(table.locator('tbody tr')).toHaveCount(21);
    await expect(table.locator('tbody td').first()).toHaveAttribute('rowspan', '3');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const saved = await page.locator('#saved-xml').inputValue();
    expect(await page.evaluate(xml => {
      const cell = new DOMParser().parseFromString(xml, 'application/xml').querySelector('tbody row cell');
      return [cell?.getAttribute('colspan'), cell?.getAttribute('rowspan'),
        cell?.textContent, cell?.querySelector('bold')?.textContent];
    }, saved)).toEqual(['2', '3', '0-0text', 'text']);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(table.locator('tbody tr')).toHaveCount(20);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(saved);
  });

  test(`DITA topic demo edits, saves and reloads with ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/dita/dita-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await expect(page.locator('#demo-error')).toBeEmpty();
    await expect(page.locator('.jigsaw-content h1')).toHaveText('Caring for houseplants');
    const emptyParagraph = page.locator('.jigsaw-content .section').first().locator('p').last();
    await expect(emptyParagraph).toHaveAttribute('contenteditable', 'true');
    await expect(emptyParagraph).toBeEmpty();
    await emptyParagraph.click();
    await page.keyboard.type('A');
    await expect(emptyParagraph).toHaveText('A');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(emptyParagraph).toBeEmpty();
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(emptyParagraph).toHaveText('A');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const saved = await page.locator('#saved-xml').inputValue();
    expect(saved).toContain('<topic id="caring-for-houseplants">');
    expect(saved).toContain('<p>A</p>');
    expect(saved).toContain('<b>dry</b>');
    expect(saved).toContain('<shortdesc>');

    const editor = page.locator('jigsaw-xml');
    await editor.evaluate(async (element, xml) => {
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      (element as HTMLElement & { xml: string }).xml = xml;
      await ready;
    }, saved);
    await expect(emptyParagraph).toHaveText('A');
    await editor.evaluate(async element => {
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      (element as HTMLElement & { xml: string }).xml = '<topic id="minimal"><title>Minimal topic</title></topic>';
      await ready;
    });
    await expect(page.locator('.jigsaw-content h1')).toHaveText('Minimal topic');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue('<topic id="minimal"><title>Minimal topic</title></topic>');
  });

  test(`DITA block containers split paragraphs and keep placeholders and history with ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/dita/dita-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await expect(page.locator('.jigsaw-content h1')).toHaveText('Caring for houseplants');
    const section = page.locator('.jigsaw-content .section').first();
    const paragraphs = section.locator(':scope > p');
    await expect(section).toHaveAttribute('contenteditable', 'false');
    const before = await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).getCurrentXML());
    await page.locator('jigsaw-xml').evaluate(element => {
      element.addEventListener('error', event => {
        element.dataset.editError = JSON.stringify((event as CustomEvent).detail);
      });
    });
    await paragraphs.last().click();
    const snapshots = [before];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Enter');
      await expect(page.locator('.jigsaw-content .section')).toHaveCount(3 + i);
      const paragraph = page.locator('.jigsaw-content .section').nth(1 + i).locator(':scope > p');
      await expect(paragraph).toBeFocused();
      await expect(paragraph).toHaveAttribute('data-jigsaw-placeholder-active', '');
      snapshots.push(await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).getCurrentXML()));
    }
    const sections = await page.locator('jigsaw-xml').evaluate(element => {
      const xml = new DOMParser().parseFromString((element as JigsawXML).getCurrentXML(), 'application/xml');
      return Array.from(xml.querySelectorAll('body > section')).map(section =>
        Array.from(section.children).map(child => child.localName));
    });
    expect(sections).toEqual([
      ['title', 'p', 'ul', 'p'], ['p'], ['p'], ['p'], ['title', 'p'],
    ]);
    await expect(page.locator('jigsaw-xml')).not.toHaveAttribute('data-edit-error');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Saved XML' })).toHaveValue(snapshots[3]);
    for (let i = 2; i >= 0; i--) {
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(snapshots[i]);
    }
    for (let i = 1; i <= 3; i++) {
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(snapshots[i]);
    }
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
    await paragraphs.first().evaluate(element => {
      (element as HTMLElement).focus();
      const range = document.createRange();
      range.selectNodeContents(element); range.collapse(false);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    });

    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
    await expect(paragraphs).toHaveCount(5);
    for (const index of [1, 2, 3]) {
      await expect(paragraphs.nth(index)).toHaveAttribute('data-jigsaw-placeholder-active', '');
    }
    await page.keyboard.type('Test');
    await expect(paragraphs.nth(3)).toHaveText('Test');
    await expect(paragraphs.nth(3)).not.toHaveAttribute('data-jigsaw-placeholder-active', '');
    const after = await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).getCurrentXML());
    expect(after).toContain('<p/><p/><p>Test</p>');
    expect(after).toContain('<b>dry</b>');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Saved XML' })).toHaveValue(after);
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(paragraphs.nth(3)).toHaveAttribute('data-jigsaw-placeholder-active', '');
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(paragraphs.nth(3)).toHaveText('Test');
    for (let i = 0; i < 7; i++) await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
    await paragraphs.first().click();
    const insert = page.locator('details[data-action="insert"]');
    await insert.locator('summary').click();
    await insert.getByRole('button', { name: 'Paragraph (Section)', exact: true }).click();
    await expect(paragraphs).toHaveCount(3);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await page.locator('jigsaw-xml').evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
  });

  test(`DITA inserts a missing section title first with ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/dita/dita-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await expect(page.locator('.jigsaw-content h1')).toHaveText('Caring for houseplants');
    const editor = page.locator('jigsaw-xml');
    await editor.evaluate(async element => {
      const component = element as JigsawXML;
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      component.xml = component.getCurrentXML().replace('<title>Water thoughtfully</title>', '');
      await ready;
    });
    const before = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
    await page.locator('.jigsaw-content .section').first().locator(':scope > p').last().click();
    const insert = page.locator('details[data-action="insert"]');
    await insert.locator('summary').click();
    await insert.getByRole('button', { name: 'Title (Section)', exact: true }).click();
    const after = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
    const children = await editor.evaluate(element => {
      const xml = new DOMParser().parseFromString((element as JigsawXML).getCurrentXML(), 'application/xml');
      return Array.from(xml.querySelector('section')!.children).map(child => child.localName);
    });
    expect(children).toEqual(['title', 'p', 'ul', 'p']);
    await expect(page.locator('.jigsaw-content .section').first().locator('h2')).toBeFocused();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(after);
  });

  test(`DITA Insert and breadcrumb menus keep unconfigured choices in More with ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/dita/dita-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await expect(page.locator('.jigsaw-content h1')).toHaveText('Caring for houseplants');
    const editor = page.locator('jigsaw-xml');
    const before = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
    const paragraph = page.locator('.jigsaw-content .section').first().locator(':scope > p').first();
    await paragraph.click();
    const insert = page.locator('details[data-action="insert"]');
    await insert.locator('summary').click();
    await expect(insert.getByRole('button', { name: 'Paragraph (Section)', exact: true })).toBeVisible();
    const insertGroups = insert.locator(':scope > .jigsaw-menu-actions > .jigsaw-context-group');
    expect(await insertGroups.count()).toBeGreaterThan(1);
    await expect(insertGroups.first()).toHaveCSS('border-top-width', '0px');
    await expect(insertGroups.nth(1)).toHaveCSS('border-top-width', '1px');
    const firstGroup = insertGroups.first();
    const caption = firstGroup.locator('.jigsaw-vertical-label');
    const options = firstGroup.locator('.jigsaw-insert-options');
    await expect(caption).toHaveText('Section');
    await expect(caption).toHaveCSS('border-inline-end-width', '0px');
    await expect(caption.locator('span')).toHaveCSS('writing-mode', 'vertical-rl');
    expect(await firstGroup.getByRole('button', { name: 'Paragraph (Section)', exact: true }).textContent()).toBe('Paragraph');
    const checkCaption = async (direction: 'ltr' | 'rtl') => {
      const bounds = await firstGroup.evaluate(element => {
        const caption = element.querySelector<HTMLElement>('.jigsaw-vertical-label')!.getBoundingClientRect();
        const options = element.querySelector<HTMLElement>('.jigsaw-insert-options')!.getBoundingClientRect();
        return { captionLeft: caption.left, captionRight: caption.right, width: caption.width,
          captionTop: caption.top, captionBottom: caption.bottom, optionsLeft: options.left,
          optionsRight: options.right, optionsTop: options.top, optionsBottom: options.bottom };
      });
      expect(bounds.width).toBeLessThanOrEqual(20);
      expect(Math.abs(bounds.captionTop - bounds.optionsTop)).toBeLessThan(1);
      expect(Math.abs(bounds.captionBottom - bounds.optionsBottom)).toBeLessThan(1);
      if (direction === 'ltr') expect(bounds.captionRight).toBeLessThanOrEqual(bounds.optionsLeft + 1);
      else expect(bounds.captionLeft).toBeGreaterThanOrEqual(bounds.optionsRight - 1);
    };
    await expect(options).toBeVisible();
    await checkCaption('ltr');
    const more = insert.getByRole('button', { name: 'More', exact: true });
    await expect(more.locator('svg[aria-hidden="true"]')).toBeVisible();
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const group = insert.getByRole('group', { name: 'More' });
    const bounds = await group.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(360);
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await insert.evaluate(element => element.setAttribute('dir', 'rtl'));
    await checkCaption('rtl');
    await page.keyboard.press('ArrowLeft');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const rtlBounds = await group.boundingBox();
    expect(rtlBounds).not.toBeNull();
    expect(rtlBounds!.x).toBeGreaterThanOrEqual(0);
    expect(rtlBounds!.x + rtlBounds!.width).toBeLessThanOrEqual(360);
    await insert.evaluate(element => { (element as HTMLDetailsElement).open = false; });
    await expect(insert.locator('.jigsaw-submenu-trigger')).toHaveAttribute('aria-expanded', 'false');
    await insert.locator('summary').click();
    await expect(group).toBeHidden();
    await more.click();
    await group.getByRole('button', { name: 'note (Section)', exact: true }).click();
    const after = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
    expect(after).toContain('<note');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(after);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(after);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await paragraph.click();
    const breadcrumb = page.locator('.jigsaw-breadcrumbs details').filter({ has: page.locator('summary', { hasText: 'Section' }) });
    await breadcrumb.locator('summary').click();
    const breadcrumbMore = breadcrumb.getByRole('button', { name: 'More', exact: true });
    await expect(breadcrumbMore.locator('svg[aria-hidden="true"]')).toBeVisible();
    const breadcrumbGroups = breadcrumb.locator(':scope > .jigsaw-menu-actions > .jigsaw-context-group');
    expect(await breadcrumbGroups.count()).toBeGreaterThan(1);
    await expect(breadcrumb.locator('.jigsaw-vertical-label')).toHaveCount(0);
    await expect(breadcrumbGroups.first()).toHaveCSS('border-top-width', '0px');
    await expect(breadcrumbGroups.nth(1)).toHaveCSS('border-top-width', '1px');
    await breadcrumbMore.click();
    await expect(breadcrumbMore).toHaveAttribute('aria-expanded', 'true');
    await expect(breadcrumb.getByRole('group', { name: 'More' }).getByRole('button', { name: 'note', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await paragraph.click({ button: 'right' });
    const context = page.getByRole('menu', { name: 'Document actions' });
    const contextGroup = context.locator(':scope > .jigsaw-context-group').first();
    const contextCaption = contextGroup.locator(':scope > .jigsaw-vertical-label');
    await expect(contextCaption).toHaveAttribute('aria-hidden', 'true');
    await expect(contextCaption.locator('span')).toHaveCSS('writing-mode', 'vertical-rl');
    const checkContextCaption = async (direction: 'ltr' | 'rtl') => {
      const bounds = await contextGroup.evaluate(element => {
        const label = element.querySelector<HTMLElement>(':scope > .jigsaw-vertical-label')!.getBoundingClientRect();
        const content = element.querySelector<HTMLElement>(':scope > .jigsaw-vertical-content')!.getBoundingClientRect();
        return { labelLeft: label.left, labelRight: label.right, labelTop: label.top, labelBottom: label.bottom,
          width: label.width, contentLeft: content.left, contentRight: content.right,
          contentTop: content.top, contentBottom: content.bottom };
      });
      expect(bounds.width).toBe(20);
      expect(Math.abs(bounds.labelTop - bounds.contentTop)).toBeLessThan(1);
      expect(Math.abs(bounds.labelBottom - bounds.contentBottom)).toBeLessThan(1);
      if (direction === 'ltr') expect(bounds.labelRight).toBeLessThanOrEqual(bounds.contentLeft + 1);
      else expect(bounds.labelLeft).toBeGreaterThanOrEqual(bounds.contentRight - 1);
    };
    await checkContextCaption('ltr');
    await context.evaluate(element => element.setAttribute('dir', 'rtl'));
    await checkContextCaption('rtl');
    await expect(context.getByRole('button', { name: 'More', exact: true })).toHaveCount(0);
    await expect(context.getByRole('menuitem', { name: 'note', exact: true })).toHaveCount(0);
    await expect(context.getByRole('menuitem', { name: 'Paragraph', exact: true })).toHaveCount(1);
    await page.keyboard.press('Escape');
    const bold = page.locator('.jigsaw-content .section strong').first();
    await bold.click({ button: 'right' });
    await expect(context.getByRole('menuitem', { name: 'Bold', exact: true })).toHaveCount(0);
    await expect(context.getByRole('menuitem', { name: 'Remove: Bold', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await bold.evaluate(element => {
      (element.closest('[contenteditable="true"]') as HTMLElement).focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    });
    await expect(page.locator('.jigsaw-breadcrumbs [data-context-action="unwrap"]')).toHaveCount(0);
    await page.keyboard.press('Control+b');
    const unwrapped = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
    expect(unwrapped).not.toContain('<b>dry</b>');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toContain('<b>dry</b>');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(unwrapped);
    await expect(page.locator('#demo-error')).toBeEmpty();
  });

  test(`DITA moves a block using context menu and toolbar with ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/dita/dita-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await expect(page.locator('.jigsaw-content h1')).toHaveText('Caring for houseplants');
    const editor = page.locator('jigsaw-xml');
    const before = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
    const section = page.locator('.jigsaw-content .section').first();
    const paragraph = section.locator(':scope > p').first();
    await paragraph.click();
    await paragraph.click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Document actions' });
    const items = menu.getByRole('menuitem');
    const labels = await items.allTextContents();
    expect(labels[0]).toBe('Attributes');
    expect(labels.indexOf('Move block up')).toBeGreaterThan(labels.indexOf('Attributes'));
    await menu.getByRole('menuitem', { name: 'Move block down', exact: true }).click();
    const after = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
    const order = await editor.evaluate(element => {
      const xml = new DOMParser().parseFromString((element as JigsawXML).getCurrentXML(), 'application/xml');
      return Array.from(xml.querySelector('section')!.children).map(child => child.localName);
    });
    expect(order).toEqual(['title', 'ul', 'p', 'p']);
    await expect(section.locator(':scope > p').first()).toBeFocused();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(after);
    await paragraph.evaluate(element => {
      (element as HTMLElement).focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, 2);
      range.collapse(true);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    });
    await page.keyboard.press('Alt+F10');
    const toolbar = page.getByRole('navigation', { name: 'Editor tools' });
    const up = toolbar.getByRole('button', { name: 'Move block up', exact: true });
    const down = toolbar.getByRole('button', { name: 'Move block down', exact: true });
    await expect(up).toBeEnabled();
    await expect(down).toBeEnabled();
    expect(await up.evaluate(element => Array.from(element.parentElement!.children).map(child =>
      (child as HTMLElement).dataset.sectionAction ?? (child as HTMLElement).dataset.moveBlock)))
      .toEqual(['indentSection', 'outdentSection', 'up', 'down']);
    await up.focus();
    await page.keyboard.press('Enter');
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
    await expect(paragraph).toBeFocused();
    expect(await page.evaluate(() => document.getSelection()?.anchorOffset)).toBe(2);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(after);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(before);
  });

  test(`DITA mixed text fallback updates nested placeholders with ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/dita/dita-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await expect(page.locator('.jigsaw-content h1')).toHaveText('Caring for houseplants');
    const editor = page.locator('jigsaw-xml');
    await editor.evaluate(async element => {
      const component = element as JigsawXML;
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      component.xml = component.getCurrentXML().replace('<section>', '<section>Direct <b>inline</b> ');
      await ready;
    });
    const before = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
    const section = page.locator('.jigsaw-content .section').first();
    const paragraph = section.locator(':scope > p').last();
    await expect(section).toHaveAttribute('contenteditable', 'true');
    await expect(paragraph).toHaveAttribute('data-jigsaw-placeholder-active', '');
    await paragraph.dispatchEvent('compositionstart');
    await expect(paragraph).not.toHaveAttribute('data-jigsaw-placeholder-active', '');
    await section.locator(':scope > p').first().evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element); range.collapse(false);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    });
    await section.dispatchEvent('compositionend', { data: '' });
    await expect(paragraph).toHaveAttribute('data-jigsaw-placeholder-active', '');
    await paragraph.click();
    await page.keyboard.type('Text');
    await expect(paragraph).toHaveText('Text');
    await expect(paragraph).not.toHaveAttribute('data-jigsaw-placeholder-active', '');
    const after = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
    expect(after).toContain('<section>Direct <b>inline</b> ');
    expect(after).toContain('<p>Text</p>');
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(after);
    const error = await editor.evaluate(element => new Promise(resolve => {
      element.addEventListener('error', event => resolve((event as CustomEvent).detail), { once: true });
      (element as JigsawXML).config = { nodes: [{ node: 'missing', name: 'Missing', roles: ['blockContainer'] }] };
    }));
    expect(error).toMatchObject({ phase: 'initialize', message: expect.stringContaining("mapping 'blockContainer'") });
  });
}

test('replaces and formats a selection across paragraphs with undo and redo', async ({ page }) => {
  await page.goto('/article/article-demo.html');
  await expect(page.locator('.jigsaw-content .section > p').first()).toHaveAttribute('contenteditable', 'true');
  await page.locator('jigsaw-xml').evaluate(async element => {
    const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
    (element as HTMLElement & { xml: string }).xml =
      '<article><title>A</title><section><heading>Title</heading><paragraph>First</paragraph><paragraph>Middle</paragraph><paragraph>Last</paragraph></section></article>';
    await ready;
  });
  const paragraphs = page.locator('.jigsaw-content .section > p');
  const select = async () => {
    await paragraphs.first().evaluate(element => {
      const last = element.parentElement!.querySelectorAll('p')[2];
      (element as HTMLElement).focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, 2); range.setEnd(last.firstChild!, 2);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    });
  };
  await select();
  await page.keyboard.type('X');
  await expect(paragraphs).toHaveText(['FiXst']);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs).toHaveText(['First', 'Middle', 'Last']);
  await expect.poll(() => page.evaluate(() => document.getSelection()?.getRangeAt(0).toString().replace(/\s/g, ''))).toBe('rstMiddleLa');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(paragraphs).toHaveText(['FiXst']);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await select();
  await page.keyboard.press('Control+b');
  await expect(paragraphs.nth(0).locator('strong')).toHaveText('rst');
  await expect(paragraphs.nth(1).locator('strong')).toHaveText('Middle');
  await expect(paragraphs.nth(2).locator('strong')).toHaveText('La');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraphs.locator('strong')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(paragraphs.locator('strong')).toHaveCount(3);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<paragraph>Fi<bold>rst<\/bold><\/paragraph><paragraph><bold>Middle<\/bold><\/paragraph><paragraph><bold>La<\/bold>st<\/paragraph>/);
});

for (const kind of ['paragraphs', 'list items'] as const) {
  test(`drags across adjacent ${kind} and edits the selection`, async ({ page }) => {
    await page.goto('/article/article-demo.html');
    await expect(page.locator('.jigsaw-content .section > p').first()).toHaveAttribute('contenteditable', 'true');
    await page.locator('jigsaw-xml').evaluate(async element => {
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      (element as HTMLElement & { xml: string }).xml =
        '<article><title>A</title><section><heading>Title</heading><paragraph>First paragraph</paragraph>' +
        '<paragraph>Last paragraph</paragraph><ul><li>First item</li><li>Last item</li></ul></section></article>';
      await ready;
    });
    const blocks = page.locator(kind === 'paragraphs' ? '.jigsaw-content .section > p' : '.jigsaw-content .section > ul > li');
    const suffix = kind === 'paragraphs' ? ' paragraph' : ' item';
    const expected = `rst${suffix}Last`;
    const drag = async (reverse: boolean) => {
      // Undo can restore a selection; a click starts a fresh drag instead of dragging selected text.
      await blocks.nth(1).click();
      await blocks.first().scrollIntoViewIfNeeded();
      await expect.poll(() => page.evaluate(() => document.getSelection()?.isCollapsed)).toBe(true);
      const points = await blocks.evaluateAll(elements => elements.map((element, index) => {
        const range = document.createRange();
        range.setStart(element.firstChild!, index ? 4 : 2);
        range.setEnd(element.firstChild!, index ? 5 : 3);
        const rect = range.getBoundingClientRect();
        return { x: rect.x + 1, y: rect.y + rect.height / 2 };
      }));
      const [start, end] = reverse ? [points[1], points[0]] : points;
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 10 });
      await expect.poll(() => page.evaluate(() => document.getSelection()?.getRangeAt(0).toString())).toBe(expected);
      await page.mouse.up();
      await expect.poll(() => page.evaluate(() => document.getSelection()?.getRangeAt(0).toString())).toBe(expected);
      await expect.poll(() => page.evaluate(() => CSS.highlights?.has('jigsaw-cross-selection'))).toBe(true);
    };
    await drag(false);
    await page.keyboard.press('Control+b');
    await expect(blocks.nth(0).locator('strong')).toHaveText(`rst${suffix}`);
    await expect(blocks.nth(1).locator('strong')).toHaveText('Last');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(blocks).toHaveText([`First${suffix}`, `Last${suffix}`]);
    await expect.poll(() => page.evaluate(() => document.getSelection()?.getRangeAt(0).toString())).toBe(expected);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(blocks.locator('strong')).toHaveCount(2);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await drag(true);
    await page.keyboard.type('X');
    await expect(blocks).toHaveText([`FiX${suffix}`]);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(new RegExp(
      kind === 'paragraphs' ? `<paragraph>FiX${suffix}</paragraph>` : `<ul><li>FiX${suffix}</li></ul>`));
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(blocks).toHaveText([`First${suffix}`, `Last${suffix}`]);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(blocks).toHaveText([`FiX${suffix}`]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await drag(false);
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', 'Paste');
      data.setData('text/html', '<b>Paste</b>');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      document.activeElement!.dispatchEvent(event);
    });
    await expect(blocks.locator('strong')).toHaveText('Paste');
    await expect(blocks).toHaveText([`FiPaste${suffix}`]);
    await expect.poll(() => page.evaluate(() => CSS.highlights?.has('jigsaw-cross-selection'))).toBe(false);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(blocks).toHaveText([`First${suffix}`, `Last${suffix}`]);
  });
}

test('drags across recipe steps while preserving attributes and XML whitespace', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.goto('/recipe/recipe-demo.html');
  const editor = page.locator('jigsaw-xml');
  const steps = page.locator('.jigsaw-content li.step');
  await expect(steps).toHaveCount(3);
  const getXML = () => editor.evaluate(element => (element as HTMLElement & { getCurrentXML(): string }).getCurrentXML());
  const original = await getXML();
  const whitespace = (source: string) => {
    const xml = new DOMParser().parseFromString(source, 'application/xml');
    return Array.from(xml.querySelector('preparation')!.childNodes)
      .filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('');
  };
  const originalWhitespace = await page.evaluate(whitespace, original);
  const drag = async () => {
    // Scroll both endpoints into view and clear any selection restored by Undo.
    await steps.nth(1).click();
    await steps.first().scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => document.getSelection()?.isCollapsed)).toBe(true);
    const points = await steps.evaluateAll(elements => elements.slice(0, 2).map((element, index) => {
      const range = document.createRange();
      range.setStart(element.firstChild!, index ? 6 : 5);
      range.setEnd(element.firstChild!, index ? 7 : 6);
      const rect = range.getBoundingClientRect();
      return { x: rect.x + 1, y: rect.y + rect.height / 2 };
    }));
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    await page.mouse.move(points[1].x, points[1].y, { steps: 10 });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => document.getSelection()?.getRangeAt(0).toString().replace(/\s/g, '')))
      .toBe('theonionandtomatoes.Simmer');
  };
  await drag();
  await page.keyboard.press('Control+b');
  await expect(steps.nth(0).locator('b')).toHaveText('the onion and tomatoes.');
  await expect(steps.nth(1).locator('b')).toHaveText('Simmer');
  await expect.poll(getXML).toContain('<step duration="5">Chop <strong>the onion and tomatoes.</strong></step>');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(getXML).toBe(original);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(steps.nth(0).locator('b')).toHaveText('the onion and tomatoes.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await drag();
  await page.keyboard.type('X');
  await expect(steps).toHaveCount(2);
  await expect(steps.first()).toHaveText('Chop X with the stock for 20 minutes.');
  expect(await page.evaluate(whitespace, await getXML())).toEqual(originalWhitespace);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<step duration="5">Chop X with the stock for 20 minutes\.<\/step>/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(getXML).toBe(original);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(steps).toHaveCount(2);

  await editor.evaluate(async (element, source) => {
    const xml = new DOMParser().parseFromString(source, 'application/xml');
    xml.querySelectorAll('step')[1].setAttribute('duration', '9');
    const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
    (element as HTMLElement & { xml: string }).xml = new XMLSerializer().serializeToString(xml);
    await ready;
  }, original);
  const protectedXML = await getXML();
  await drag();
  await page.keyboard.type('X');
  await expect(page.locator('.jigsaw-edit-notification')).toContainText('cannot be edited together');
  expect(await getXML()).toBe(protectedXML);
  await expect(steps).toHaveCount(3);
});

test('keeps warning and error notifications readable in each theme', async ({ page, browserName }) => {
  await page.goto('/article/article-demo.html');
  await expect(page.locator('.jigsaw-content .section > p').first()).toHaveAttribute('contenteditable', 'true');
  await page.locator('jigsaw-xml').evaluate(async element => {
    const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
    (element as HTMLElement & { xml: string }).xml =
      '<article><title>Test</title><section><heading>Title</heading><paragraph>Hello</paragraph></section></article>';
    await ready;
  });
  const paragraph = page.locator('.jigsaw-content .section > p');
  const toast = page.locator('.jigsaw-edit-notification');
  for (const theme of ['light', 'dark', ...(browserName === 'chromium' ? ['forced'] : [])]) {
    await page.emulateMedia({ colorScheme: theme === 'dark' ? 'dark' : 'light',
      forcedColors: theme === 'forced' ? 'active' : 'none' });
    await expect(page.locator('jigsaw-xml')).toHaveAttribute('data-color-scheme', theme === 'dark' ? 'dark' : 'light');
    await paragraph.focus();
    await expect(paragraph).toHaveCSS('outline-style', 'dashed');
    await expect(paragraph).toHaveCSS('outline-width', theme === 'forced' ? '2px' : '1px');
    for (const severity of ['warning', 'error'] as const) {
      await paragraph.evaluate((element, currentSeverity) => {
        const range = document.createRange();
        if (currentSeverity === 'warning') {
          range.setStart(element.parentElement!.querySelector('h2')!.firstChild!, 0);
          range.setEnd(element.firstChild!, element.firstChild!.textContent!.length);
        } else {
          range.selectNodeContents(element);
          range.collapse(false);
        }
        const selection = document.getSelection()!;
        selection.removeAllRanges(); selection.addRange(range);
        const data = new DataTransfer();
        data.setData('text/plain', 'Example');
        if (currentSeverity === 'error') data.setData('text/html', '<img src="https://invalid.example/example.png">');
        const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: data });
        element.dispatchEvent(event);
      }, severity);
      await expect(toast).toHaveAttribute('data-severity', severity);
      await expect(toast).toHaveAttribute('role', severity === 'error' ? 'alert' : 'status');
      const appearance = await toast.evaluate(element => {
        const style = getComputedStyle(element);
        const luminance = (color: string) => color.match(/[\d.]+/g)!.slice(0, 3).map(Number)
          .map(channel => channel / 255)
          .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
          .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
        const foreground = luminance(style.color);
        const background = luminance(style.backgroundColor);
        return { color: style.color, border: style.borderTopWidth,
          contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05) };
      });
      expect(appearance.contrast).toBeGreaterThanOrEqual(4.5);
      if (theme !== 'forced') {
        expect(appearance.color).toBe('rgb(255, 255, 255)');
        expect(appearance.border).toBe('0px');
      }
    }
  }
});

test('replaces a fully selected block through the insertion menu', async ({ page }) => {
  await page.goto('/article/article-demo.html');
  const editor = page.locator('jigsaw-xml');
  await expect(page.locator('.jigsaw-content .section > p').first()).toHaveAttribute('contenteditable', 'true');
  await editor.evaluate(async element => {
    const component = element as HTMLElement & { xml: string };
    const ready = new Promise<void>(resolve => component.addEventListener('ready', () => resolve(), { once: true }));
    component.xml = '<article><title>Test</title><section><heading>Title</heading><paragraph>Hello <bold>world</bold></paragraph></section></article>';
    await ready;
  });
  const paragraph = page.locator('.jigsaw-content .section > p');
  await expect(paragraph).toHaveText('Hello world');
  await expect(page.locator('[data-action="block-style"]')).toHaveCount(0);
  const selectParagraph = async (all: boolean) => {
    await paragraph.evaluate((element, full) => {
      (element as HTMLElement).focus();
      const range = document.createRange();
      if (full) range.selectNodeContents(element);
      else { range.setStart(element.firstChild!, 0); range.setEnd(element.firstChild!, 2); }
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    }, all);
  };
  const insert = page.locator('details[data-action="insert"]');
  await selectParagraph(true);
  await insert.locator('summary').click();
  await insert.getByRole('button', { name: 'Bulleted list (Section)', exact: true }).click();
  const item = page.locator('.jigsaw-content .section > ul > li');
  await expect(item).toHaveText('Hello world');
  await expect(item.locator('strong')).toHaveText('world');
  await expect(item).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toBe('Hello world');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<ul><li>Hello <bold>world<\/bold><\/li><\/ul>/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraph).toHaveText('Hello world');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(item).toHaveText('Hello world');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await selectParagraph(true);
  await insert.locator('summary').click();
  await insert.getByRole('button', { name: 'Code block (Section)', exact: true }).click();
  await expect(page.locator('.jigsaw-edit-notification')).toContainText('cannot be replaced');
  await expect(paragraph.locator('strong')).toHaveText('world');
  await selectParagraph(false);
  await insert.locator('summary').click();
  await insert.getByRole('button', { name: 'Code block (Section)', exact: true }).click();
  await expect(paragraph).toHaveText('Hello world');
  await expect(page.locator('.jigsaw-content .section > pre')).toHaveCount(1);
});

test('inserts a paragraph near the caret without splitting existing content', async ({ page }) => {
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.goto('/article/article-demo.html');
  const paragraph = page.locator('.jigsaw-content .section > p').first();
  await expect(paragraph).toHaveAttribute('contenteditable', 'true');
  const names = () => page.locator('jigsaw-xml').evaluate(element => {
    const component = element as HTMLElement & { getCurrentXML(): string };
    const xml = new DOMParser().parseFromString(component.getCurrentXML(), 'application/xml');
    return Array.from(xml.querySelector('section')!.children).map(child => child.localName);
  });
  const insert = page.locator('details[data-action="insert"]');
  const setCaret = async (atEnd: boolean) => {
    await paragraph.evaluate((element, end) => {
      (element as HTMLElement).focus();
      const range = document.createRange();
      range.selectNodeContents(element); range.collapse(!end);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    }, atEnd);
  };
  await setCaret(false);
  await insert.locator('summary').click();
  await insert.getByRole('button', { name: 'Paragraph (Section)', exact: true }).click();
  expect((await names()).slice(0, 4)).toEqual(['heading', 'paragraph', 'paragraph', 'codeblock']);
  await expect(page.locator('.jigsaw-content .section > p').first()).toBeFocused();
  await page.keyboard.insertText('Before');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await names()).slice(0, 3)).toEqual(['heading', 'paragraph', 'codeblock']);
  await setCaret(true);
  await insert.locator('summary').click();
  await insert.getByRole('button', { name: 'Paragraph (Section)', exact: true }).click();
  expect((await names()).slice(0, 4)).toEqual(['heading', 'paragraph', 'paragraph', 'codeblock']);
  await expect(page.locator('.jigsaw-content .section > p').nth(1)).toBeFocused();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/inline link<\/link>\.<\/paragraph><paragraph\/>/);
});

for (const processor of ['fallback', 'native'] as const) {
  test(`pastes rich content across paragraphs using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await page.locator('jigsaw-xml').evaluate(async element => {
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      (element as HTMLElement & { xml: string }).xml =
        '<article><title>A</title><section><heading>Title</heading><paragraph>First</paragraph><paragraph>Middle</paragraph><paragraph>Last</paragraph></section></article>';
      await ready;
    });
    const paragraphs = page.locator('.jigsaw-content .section > p');
    await paragraphs.first().evaluate(element => {
      (element as HTMLElement).focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, 2);
      range.setEnd(element.parentElement!.querySelectorAll('p')[2].firstChild!, 2);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      const data = new DataTransfer();
      data.setData('text/plain', 'One bold\nTwo');
      data.setData('text/html', '<p>One <b>bold</b></p><ul><li>Two</li></ul>');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      element.dispatchEvent(event);
    });
    await expect(paragraphs).toHaveText(['Fi', 'One bold', 'st']);
    await expect(page.locator('.jigsaw-content .section > ul > li')).toHaveText('Two');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(paragraphs).toHaveText(['First', 'Middle', 'Last']);
    await expect.poll(() => page.evaluate(() => document.getSelection()?.getRangeAt(0).toString().replace(/\s/g, ''))).toBe('rstMiddleLa');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<paragraph>Fi<\/paragraph><paragraph>One <bold>bold<\/bold><\/paragraph><ul><li>Two<\/li><\/ul><paragraph>st<\/paragraph>/);
    await expect(page.locator('#demo-error')).toBeEmpty();
  });

  test(`simplifies unsupported nested lists in the article using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await page.locator('jigsaw-xml').evaluate(async element => {
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      (element as HTMLElement & { xml: string }).xml =
        '<article><title>A</title><section><heading>Old</heading><paragraph>BeforeAfter</paragraph></section></article>';
      await ready;
    });
    const paragraph = page.locator('.jigsaw-content .section > p').first();
    await paragraph.evaluate(element => {
      const range = document.createRange();
      range.setStart(element.firstChild!, 6); range.collapse(true);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
      const data = new DataTransfer();
      data.setData('text/plain', 'Parent\nChild\nLast');
      data.setData('text/html', '<ul><li><p>Parent</p><ol><li><b>Child</b></li></ol></li><li>Last</li></ul>');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      element.dispatchEvent(event);
    });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<ul><li>Parent<\/li><li><bold>Child<\/bold><\/li><li>Last<\/li><\/ul>/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(paragraph).toHaveText('BeforeAfter');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<li>Parent<\/li><li><bold>Child<\/bold><\/li>/);
    await expect(page.locator('#demo-error')).toBeEmpty();
  });

  test(`pastes merged tables into the article using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await page.locator('jigsaw-xml').evaluate(async element => {
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      (element as HTMLElement & { xml: string }).xml =
        '<article><title>A</title><section><heading>Old</heading><paragraph>BeforeAfter</paragraph></section></article>';
      await ready;
    });
    const paragraph = page.locator('.jigsaw-content .section > p').first();
    await paragraph.evaluate(element => {
      const range = document.createRange();
      range.setStart(element.firstChild!, 6); range.collapse(true);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
      const data = new DataTransfer();
      data.setData('text/plain', 'Group\tQty\nA\tOne\t1\nTwo\t2');
      data.setData('text/html', '<table class="MsoTable"><thead><tr><th colspan="2">Group</th><th>Qty</th></tr></thead>' +
        '<tbody><tr><td rowspan="2">A</td><td><p>One <b>bold</b></p></td><td>1</td></tr>' +
        '<tr><td>Two</td><td>2</td></tr></tbody></table>');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      element.dispatchEvent(event);
    });
    const table = page.locator('.jigsaw-content table');
    await expect(table.locator('th[colspan="2"]')).toHaveText('Group');
    await expect(table.locator('td[rowspan="2"]')).toHaveText('A');
    await expect(table.locator('td strong')).toHaveText('bold');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(table).toHaveCount(0);
    await expect(paragraph).toHaveText('BeforeAfter');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(table).toHaveCount(1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<thcell colspan="2">Group<\/thcell>.*<cell rowspan="2">A<\/cell>/);
    await expect(page.locator('#demo-error')).toBeEmpty();
  });

  test(`pastes rich text into schema-required article sections using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await page.locator('jigsaw-xml').evaluate(async element => {
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      (element as HTMLElement & { xml: string }).xml =
        '<article><title>A</title><section><heading>Old</heading><paragraph>Before</paragraph></section></article>';
      await ready;
    });
    const paragraph = page.locator('.jigsaw-content .section > p').first();
    await paragraph.click();
    await paragraph.evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element); range.collapse(false);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
      const data = new DataTransfer();
      data.setData('text/plain', 'New heading\nBody bold\nFirst\nSecond');
      data.setData('text/html', '<div class="WordSection1"><h2 class="MsoHeading">New heading</h2>' +
        '<p class="MsoNormal" style="margin:0">Body <strong style="color:red" onclick="throw 1">bold</strong></p>' +
        '<ul class="MsoList"><li><p style="margin:0">First</p></li><li>Second</li></ul></div>');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      element.dispatchEvent(event);
    });
    const nested = page.locator('.jigsaw-content .section > .section, .jigsaw-content .section > .container > .section');
    await expect(nested.locator(':scope > :is(h2, h3), :scope > .heading > :is(h2, h3)')).toHaveText('New heading');
    await expect(nested.locator(':scope > p strong')).toHaveText('bold');
    await expect(nested.locator('li')).toHaveCount(2);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(nested).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(nested.locator('li')).toHaveCount(2);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<section><heading>New heading<\/heading><paragraph>Body <bold>bold<\/bold><\/paragraph><ul><li>First<\/li><li>Second<\/li><\/ul><\/section>/);
    await expect(page.locator('#demo-error')).toBeEmpty();
  });

  test(`simplifies a heading when a section cannot fit using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await page.locator('jigsaw-xml').evaluate(async element => {
      const ready = new Promise<void>(resolve => element.addEventListener('ready', () => resolve(), { once: true }));
      (element as HTMLElement & { xml: string }).xml =
        '<article><title>A</title><section><heading>Old</heading><paragraph>BeforeAfter</paragraph><codeblock>Later</codeblock></section></article>';
      await ready;
    });
    const paragraph = page.locator('.jigsaw-content .section > p').first();
    await paragraph.click();
    await paragraph.evaluate(element => {
      const range = document.createRange();
      range.setStart(element.firstChild!, 6); range.collapse(true);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
      const data = new DataTransfer();
      data.setData('text/plain', 'First\nHeading\nBody\nLast');
      data.setData('text/html', '<p>First</p><div><h2>Heading</h2><p>Body</p><p>Last</p></div>');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      element.dispatchEvent(event);
    });
    const paragraphs = page.locator('.jigsaw-content .section > p');
    await expect(paragraphs).toHaveText(['Before', 'First', 'Heading', 'Body', 'Last', 'After']);
    await expect(page.locator('.jigsaw-content .section > pre')).toHaveText('Later');
    await expect(page.locator('.jigsaw-content .section > .section')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(paragraphs).toHaveText(['BeforeAfter']);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(paragraphs).toHaveText(['Before', 'First', 'Heading', 'Body', 'Last', 'After']);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<paragraph>Before<\/paragraph><paragraph>First<\/paragraph><paragraph>Heading<\/paragraph><paragraph>Body<\/paragraph><paragraph>Last<\/paragraph><paragraph>After<\/paragraph><codeblock>Later<\/codeblock>/);
    await expect(page.locator('#demo-error')).toBeEmpty();
  });
}

test('refuses unsupported rich content without fetching resources or changing XML', async ({ page }) => {
  let requests = 0;
  await page.route('https://invalid.example/**', route => { requests++; return route.abort(); });
  await page.goto('/recipe/recipe-demo.html');
  const paragraph = page.locator('.jigsaw-content .description > p').first();
  await paragraph.click();
  const result = await paragraph.evaluate(element => {
    const editor = element.closest('jigsaw-xml') as HTMLElement & { getCurrentXML(): string };
    const before = editor.getCurrentXML();
    let detail: { phase?: string; message?: string } | undefined;
    editor.addEventListener('error', event => { if (event instanceof CustomEvent) detail = event.detail; }, { once: true });
    const range = document.createRange();
    range.selectNodeContents(element); range.collapse(false);
    const selection = document.getSelection()!;
    selection.removeAllRanges(); selection.addRange(range);
    const data = new DataTransfer();
    data.setData('text/plain', 'replacement');
    data.setData('text/html', '<p>replacement<img src="https://invalid.example/clipboard.png"></p>');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
    return { before, after: editor.getCurrentXML(), detail };
  });
  expect(result.after).toBe(result.before);
  expect(result.detail?.phase).toBe('edit');
  expect(result.detail?.message).toContain('unsupported element <img>');
  expect(requests).toBe(0);
});

test('ignores clipboard metadata without loading resources or executing attributes', async ({ page }) => {
  let requests = 0;
  await page.route('https://invalid.example/**', route => { requests++; return route.abort(); });
  await page.goto('/article/article-demo.html');
  const paragraph = page.locator('.jigsaw-content .section > p').first();
  await paragraph.click();
  const result = await paragraph.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element); range.collapse(false);
    const selection = document.getSelection()!;
    selection.removeAllRanges(); selection.addRange(range);
    const data = new DataTransfer();
    data.setData('text/plain', 'New bold');
    data.setData('text/html', '<link rel="stylesheet" href="https://invalid.example/clipboard.css">' +
      '<style>p { background-image: url(https://invalid.example/clipboard.png) }</style>' +
      '<span onclick="window.clipboardExecuted=true" style="font-weight:bold;background:url(https://invalid.example/x)">New bold</span>');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
    return (window as Window & { clipboardExecuted?: boolean }).clipboardExecuted;
  });
  await expect(paragraph.locator('strong').last()).toHaveText('New bold');
  expect(result).toBeUndefined();
  expect(requests).toBe(0);
});

test('shows revision-scoped host publication errors and navigates to mapped elements', async ({ page }) => {
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.goto('/article/article-demo.html');
  const editor = page.locator('jigsaw-xml');
  const paragraph = page.locator('.jigsaw-content .section > p').first();
  await paragraph.waitFor();
  const result = await editor.evaluate(element => {
    const api = element as HTMLElement & {
      save(): void;
      setValidationErrors(revision: number, errors: Array<{ message: string; path?: number[] }>): boolean;
    };
    let revision = 0;
    element.addEventListener('save', event => { revision = (event as CustomEvent<{ revision: number }>).detail.revision; }, { once: true });
    api.save();
    const accepted = api.setValidationErrors(revision, [
      { message: 'Paragraph needs review', path: [2, 1] }, { message: '<unsafe> general error' },
    ]);
    element.dataset.validationRevision = String(revision);
    return accepted;
  });
  expect(result).toBe(true);
  const feedback = page.getByRole('region', { name: 'Publication errors' });
  await expect(feedback.getByText('<unsafe> general error')).toBeVisible();
  await feedback.getByRole('button', { name: 'Paragraph needs review' }).click();
  await expect(paragraph).toBeFocused();
  await paragraph.press('End');
  await paragraph.press('X');
  await expect(feedback).toBeHidden();
  expect(await editor.evaluate(element => (element as HTMLElement & {
    setValidationErrors(revision: number, errors: Array<{ message: string }>): boolean;
  }).setValidationErrors(Number(element.dataset.validationRevision), [{ message: 'Late error' }]))).toBe(false);
  await expect(page.getByText('Late error')).toHaveCount(0);
});

test.describe('context menu help on touch screens', () => {
  test.use({ hasTouch: true });

  test('toggles a disabled action explanation without closing the menu', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    await page.locator('.jigsaw-content thead th').first().click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Document actions' });
    const help = menu.getByRole('menuitem', { name: 'Help for Delete row' });
    const explanation = help.locator('..').getByText('This operation is not allowed by the schema or table configuration.', { exact: true });
    await expect(explanation).toBeHidden();
    await help.tap();
    await expect(explanation).toBeVisible();
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    const bounds = await menu.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(360);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(640);
    await help.tap();
    await expect(explanation).toBeHidden();
    await expect(menu).toBeVisible();
  });
});

for (const processor of ['fallback', 'native'] as const) {
test(`uses host image and link pickers with schema-checked undoable dialogs using ${processor} XSLT`, async ({ page }) => {
  await page.addInitScript(forceFallback => {
    window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
    if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
  }, processor === 'fallback');
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.goto('/article/article-demo.html');
  test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
    'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
  const editor = page.locator('jigsaw-xml');
  const heading = page.locator('.jigsaw-content .section :is(h2, h3, h4)').first();
  await expect(heading).toHaveAttribute('contenteditable', 'true');
  await editor.evaluate(element => {
    (element as HTMLElement & { pickerCapabilities: { link: boolean; image: boolean } })
      .pickerCapabilities = { link: true, image: true };
    element.addEventListener('jigsaw-picker-search', event => {
      const detail = (event as CustomEvent).detail;
      detail.respondWith(Promise.resolve([{ label: `Result ${detail.query}`,
        url: detail.kind === 'image' ? '/search-result.png' : '/page' }]));
    });
  });
  await heading.click();
  const insert = page.locator('details[data-action="insert"]');
  await insert.locator('summary').click();
  await insert.getByRole('button', { name: 'Image (Section)', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Insert image' });
  await expect(dialog.getByLabel('Search CMS')).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Choose from CMS' })).toHaveCount(0);
  expect(await dialog.getByLabel('Search CMS').evaluate((input) =>
    !!(input.compareDocumentPosition(input.closest('form')!.querySelector('input[type="text"]')!) &
      Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  for (const control of [dialog.getByRole('button', { name: 'Search', exact: true }),
    dialog.getByRole('button', { name: 'Insert image', exact: true }),
    dialog.locator('.jigsaw-dialog-buttons').getByRole('button', { name: 'Close', exact: true })]) {
    await expect(control).toHaveCSS('border-top-style', 'solid');
    expect(await control.evaluate(element => getComputedStyle(element).borderTopColor)).not.toBe('rgba(0, 0, 0, 0)');
  }
  await dialog.getByLabel('Search CMS').fill('kitten');
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await dialog.getByRole('button', { name: 'Result kitten' }).click();
  await expect(dialog.getByLabel('Image URL')).toHaveValue('/search-result.png');
  await dialog.getByRole('button', { name: 'Insert image', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<image src="\/search-result.png"\s*\/>/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).not.toHaveValue(/search-result.png/);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.locator('.jigsaw-content .image-wrapper').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit image', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Edit image' });
  await expect(dialog.getByLabel('Image URL')).toHaveValue('/search-result.png');
  await dialog.getByLabel('Image URL').fill('/edited.png');
  await dialog.getByRole('button', { name: 'Edit image', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<image src="\/edited.png"\s*\/>/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const link = page.locator('.jigsaw-content .section a').first();
  await link.evaluate(element => {
    element.focus();
    const range = document.createRange();
    range.setStart(element.firstChild!, 2); range.collapse(true);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.getByRole('button', { name: 'Edit link', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Edit link' });
  expect(await dialog.getByRole('button', { name: 'Remove link' }).evaluate(element =>
    getComputedStyle(element).borderTopColor)).not.toBe('rgba(0, 0, 0, 0)');
  await dialog.getByLabel('Search CMS').fill('page');
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await dialog.getByRole('button', { name: 'Result page' }).click();
  await expect(dialog.getByLabel('URL')).toHaveValue('/page');
  await dialog.getByRole('button', { name: 'Edit link', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<link href="\/page">inline link<\/link>/);
});
}

test('shows search errors and results, including keyboard search and Dutch labels', async ({ page }) => {
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.goto('/article/article-demo.html');
  const editor = page.locator('jigsaw-xml');
  await editor.evaluate(element => {
    const host = element as HTMLElement & { pickerCapabilities: { link: boolean }; locale: string };
    host.pickerCapabilities = { link: true };
    host.locale = 'nl';
    host.addEventListener('jigsaw-picker-search', event => {
      const { query, respondWith } = (event as CustomEvent).detail;
      respondWith(query === 'empty' ? [] : query === 'bad' ? [{ label: 'Bad' }]
        : query === 'fail' ? Promise.reject(new Error('provider failed'))
          : [{ label: 'First', url: '/first' }, { label: 'Second', url: '/second' }]);
    });
  });
  const link = page.locator('.jigsaw-content .section a').first();
  await link.click();
  await page.getByRole('button', { name: 'Link bewerken', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Link bewerken' });
  const search = dialog.getByLabel('CMS doorzoeken');
  await search.fill('empty');
  await search.press('Enter');
  await expect(dialog.getByText('Geen resultaten gevonden.')).toBeVisible();
  await search.fill('bad');
  await search.press('Enter');
  await expect(dialog.getByText('De CMS-kiezer gaf een ongeldig resultaat.')).toBeVisible();
  await search.fill('fail');
  await search.press('Enter');
  await expect(dialog.getByText('De CMS-kiezer is mislukt.')).toBeVisible();
  await search.fill('ok');
  await search.press('Enter');
  await expect(dialog.getByRole('button', { name: 'First' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Second' }).click();
  await expect(dialog.getByLabel('URL')).toHaveValue('/second');
  await expect(dialog.getByRole('button', { name: 'First' })).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('collects additional schema-required image attributes before insertion', async ({ page }) => {
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.goto('/article/article-demo.html');
  const editor = page.locator('jigsaw-xml');
  await expect(page.locator('.jigsaw-content pre')).toHaveAttribute('contenteditable', 'true');
  await editor.evaluate(async element => {
    const component = element as HTMLElement & { xml: string; schema: string };
    const ready = new Promise<void>(resolve => component.addEventListener('ready', () => resolve(), { once: true }));
    component.xml = component.xml.replace('<image src=', '<image alt="Existing" src=');
    component.schema = component.schema.replace(
      '<xs:attribute name="src" type="xs:anyURI" use="required"/>',
      '<xs:attribute name="src" type="xs:anyURI" use="required"/><xs:attribute name="alt" type="xs:string" use="required"/>',
    );
    await ready;
  });
  await page.locator('.jigsaw-content .section :is(h2, h3, h4)').first().click();
  const menu = page.locator('details[data-action="insert"]');
  await menu.locator('summary').click();
  await menu.getByRole('button', { name: 'Image (Section)', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Insert image' });
  await dialog.getByLabel('Image URL').fill('/cat.png');
  await dialog.getByLabel('alt', { exact: true }).fill('A cat');
  await dialog.getByRole('button', { name: 'Insert image', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<image src="\/cat.png" alt="A cat"\s*\/>/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).not.toHaveValue(/\/cat.png/);
});

test('gates CMS search and ignores stale or unavailable providers', async ({ page }) => {
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.goto('/article/article-demo.html');
  const link = page.locator('.jigsaw-content .section a').first();
  await expect(link).toHaveAttribute('contenteditable', 'true');
  await link.evaluate(element => {
    element.focus();
    const range = document.createRange();
    range.setStart(element.firstChild!, 2); range.collapse(true);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.getByRole('button', { name: 'Edit link', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Edit link' });
  await expect(dialog.getByLabel('Search CMS')).toHaveCount(0);
  await expect(dialog.getByLabel('URL')).toBeFocused();
  await page.keyboard.press('Escape');
  const editor = page.locator('jigsaw-xml');
  await editor.evaluate(element => {
    (element as HTMLElement & { pickerCapabilities: { link: boolean } }).pickerCapabilities = { link: true };
  });
  await page.getByRole('button', { name: 'Edit link', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Edit link' });
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(dialog.getByText('No CMS picker responded.')).toBeVisible();
  await editor.evaluate(element => {
    const host = element as HTMLElement & { resolvePicker?: (value: { label: string; url: string }[]) => void };
    host.addEventListener('jigsaw-picker-search', event => {
      (event as CustomEvent).detail.respondWith(new Promise(resolve => { host.resolvePicker = resolve; }));
    });
  });
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await dialog.getByLabel('URL').fill('/manual');
  await editor.evaluate(element => {
    (element as HTMLElement & { resolvePicker(value: { label: string; url: string }[]): void })
      .resolvePicker([{ label: 'Stale', url: '/stale' }]);
  });
  await expect(dialog.getByLabel('URL')).toHaveValue('/manual');
  await expect(dialog.getByRole('button', { name: 'Stale' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await editor.evaluate(element => {
    (element as HTMLElement & { resolvePicker(value: { label: string; url: string }[]): void })
      .resolvePicker([{ label: 'Closed', url: '/closed' }]);
  });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).not.toHaveValue(/\/manual|\/stale|\/closed/);
});

test('reports live XML and dirty state without letting stale saves clear later edits', async ({ page }) => {
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.goto('/article/article-demo.html');
  const code = page.locator('.jigsaw-content pre');
  await expect(code).toHaveAttribute('contenteditable', 'true');
  const editor = page.locator('jigsaw-xml');
  await editor.evaluate(element => {
    element.dataset.changes = '[]';
    element.dataset.dirtyChanges = '[]';
    element.dataset.saves = '[]';
    for (const [name, key] of [['documentchange', 'changes'], ['dirtychange', 'dirtyChanges'], ['save', 'saves']] as const) {
      element.addEventListener(name, event => {
        const values = JSON.parse(element.dataset[key]!);
        values.push((event as CustomEvent).detail);
        element.dataset[key] = JSON.stringify(values);
      });
    }
  });
  const current = () => editor.evaluate(element => {
    const component = element as HTMLElement & { getCurrentXML(): string; dirty: boolean };
    return { xml: component.getCurrentXML(), dirty: component.dirty };
  });
  const original = await current();
  await code.click();
  await page.keyboard.type('X');
  const edited = await current();
  expect(edited.dirty).toBe(true);
  expect(edited.xml).not.toBe(original.xml);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await current()).toEqual(original);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(await current()).toEqual(edited);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const first = await editor.evaluate(element => JSON.parse(element.dataset.saves!)[0].revision as number);
  await code.click();
  await page.keyboard.type('Y');
  expect(await editor.evaluate((element, revision) =>
    (element as HTMLElement & { markSaved(revision: number): boolean }).markSaved(revision), first)).toBe(true);
  expect((await current()).dirty).toBe(true);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const saved = await editor.evaluate(element => JSON.parse(element.dataset.saves!) as Array<{ xml: string; revision: number }>);
  expect(saved).toHaveLength(2);
  expect(saved[1].xml).toBe((await current()).xml);
  expect(await editor.evaluate((element, revision) =>
    (element as HTMLElement & { markSaved(revision: number): boolean }).markSaved(revision), saved[1].revision)).toBe(true);
  expect((await current()).dirty).toBe(false);
  expect(await editor.evaluate((element, revision) =>
    (element as HTMLElement & { markSaved(revision: number): boolean }).markSaved(revision), first)).toBe(false);
  const events = await editor.evaluate(element => ({
    changes: JSON.parse(element.dataset.changes!), dirty: JSON.parse(element.dataset.dirtyChanges!),
    saves: JSON.parse(element.dataset.saves!),
  }));
  expect(events.changes).toHaveLength(4);
  expect(events.dirty.map((event: { dirty: boolean }) => event.dirty)).toEqual([true, false, true, false]);
  expect(events.saves).toHaveLength(2);
});

test('closes toolbar menus when clicking the editing view without stealing focus', async ({ page }) => {
  await page.route('https://via.placeholder.com/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.goto('/article/article-demo.html');
  const code = page.locator('.jigsaw-content pre');
  await expect(code).toHaveAttribute('contenteditable', 'true');
  await code.click();
  const tableMenu = page.locator('details[data-action="table"]');
  await tableMenu.locator('summary').click();
  const groups = tableMenu.locator(':scope > .jigsaw-menu-actions > .jigsaw-context-group');
  await expect(groups).toHaveCount(3);
  await expect(groups.first()).toHaveCSS('border-top-width', '0px');
  await expect(groups.nth(1)).toHaveCSS('border-top-width', '1px');
  await expect(groups.nth(2)).toHaveCSS('border-top-width', '1px');
  await expect(tableMenu.locator('[data-table-action] svg[aria-hidden="true"]')).toHaveCount(7);
  await expect(page.locator('[data-group="history"] [aria-label="Find and replace"]')).toHaveCount(0);
  await expect(page.locator('[data-group="search"] [aria-label="Find and replace"]')).toBeVisible();
  const insertTable = tableMenu.getByRole('button', { name: 'Insert table', exact: true });
  await insertTable.focus();
  await page.keyboard.press('ArrowRight');
  await expect(tableMenu.getByRole('gridcell', { name: 'Table size: 3 rows by 3 columns' })).toBeVisible();
  await code.click();
  await expect(tableMenu).not.toHaveAttribute('open');
  await expect(code).toBeFocused();
  const brand = page.locator('.jigsaw-brand-menu');
  await brand.locator('summary').click();
  await expect(brand).toHaveAttribute('open');
  await code.click();
  await expect(brand).not.toHaveAttribute('open');
  await expect(code).toBeFocused();
  const before = await code.textContent();
  await page.keyboard.type('X');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const saved = await page.locator('#saved-xml').evaluate(element =>
    new DOMParser().parseFromString((element as HTMLTextAreaElement).value, 'application/xml')
      .querySelector('codeblock')?.textContent);
  expect(saved).toHaveLength(before!.length + 1);
  expect(saved).toContain('X');
});

for (const processor of ['fallback', 'native'] as const) {
  test(`edits article code blocks using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const code = page.locator('.jigsaw-content pre');
    await expect(code).toHaveAttribute('contenteditable', 'true');
    await expect(code).toHaveCSS('white-space', 'pre');
    const original = 'function greet(name) {\n  return "Hello, " + name;\n}';
    await expect(code).toHaveText(original);
    const position = 'function greet(name) {'.length;
    await code.evaluate((element, offset) => {
      element.focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, offset); range.collapse(true);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    }, position);
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('  const ready = true;');
    const edited = `${original.slice(0, position)}\n  const ready = true;${original.slice(position)}`;
    await expect(code).toHaveText(edited);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const savedText = async () => page.locator('#saved-xml').evaluate(element => {
      const xml = new DOMParser().parseFromString((element as HTMLTextAreaElement).value, 'application/xml');
      return xml.querySelector('codeblock')?.textContent;
    });
    expect(await savedText()).toBe(edited);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(code).toHaveText(original);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(code).toHaveText(edited);
    await code.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element); range.collapse(false);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      const data = new DataTransfer();
      data.setData('text/plain', '\n\tpasted');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      element.dispatchEvent(event);
    });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect(await savedText()).toBe(`${edited}\n\tpasted`);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(code).toHaveText(edited);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect(await savedText()).toBe(`${edited}\n\tpasted`);
    await code.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element); range.collapse(false);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    });
    await page.keyboard.press('Enter');
    await page.keyboard.type('X');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect(await savedText()).toBe(`${edited}\n\tpasted\nX`);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect(await savedText()).toBe(`${edited}\n\tpasted`);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect(await savedText()).toBe(`${edited}\n\tpasted\nX`);
    await code.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element); range.collapse(false);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    });
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('IME');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect(await savedText()).toBe(`${edited}\n\tpasted\nX\nIME`);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect(await savedText()).toBe(`${edited}\n\tpasted\nX`);
    await expect(page.locator('#demo-error')).toBeEmpty();
  });
}

for (const processor of ['fallback', 'native'] as const) {
  test(`inserts and edits article links using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const paragraph = page.locator('.jigsaw-content .section > p').first();
    await paragraph.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, 0); range.setEnd(element.firstChild!, 7);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    });
    await page.getByRole('button', { name: 'Insert link', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: 'Insert link' });
    await expect(dialog.getByLabel('URL')).toBeFocused();
    await expect(dialog.getByLabel('Link text')).toHaveValue('Gebruik');
    await dialog.getByLabel('URL').fill('https://example.org');
    await dialog.getByLabel('Link text').fill('Read');
    await dialog.getByRole('button', { name: 'Insert link', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<link href="https:\/\/example.org">Read<\/link>/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).not.toHaveValue(/https:\/\/example.org/);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    const link = page.locator('.jigsaw-content .section > p a').first();
    await link.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, 2); range.collapse(true);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    });
    await page.getByRole('button', { name: 'Edit link', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Edit link' });
    await dialog.getByLabel('URL').fill('relative/path');
    await dialog.getByLabel('Link text').fill('Changed');
    await dialog.getByRole('button', { name: 'Edit link', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<link href="relative\/path">Changed<\/link>/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<link href="https:\/\/example.org">Read<\/link>/);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Edit link', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Edit link' });
    await dialog.getByRole('button', { name: 'Remove link', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<paragraph>Changed <code>/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<link href="relative\/path">Changed<\/link>/);
    await expect(page.locator('#demo-error')).toBeEmpty();
  });
}

for (const processor of ['fallback', 'native'] as const) {
  test(`converts typed article list markers using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const section = page.locator('.jigsaw-content .section').first();
    for (const [marker, tag] of [['- ', 'ul'], ['1. ', 'ol']] as const) {
      const paragraph = section.locator(':scope > p').first();
      const original = await paragraph.textContent();
      await paragraph.evaluate(element => {
        element.focus();
        const range = document.createRange();
        range.setStart(element.firstChild!, 0); range.collapse(true);
        document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
      });
      await page.keyboard.type(marker);
      const item = section.locator(`:scope > ${tag}`).first().locator(':scope > li').first();
      await expect(item).toHaveText(original!);
      await expect(item).toBeFocused();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.locator('#saved-xml')).toHaveValue(new RegExp(`<${tag}><li>Gebruik`));
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(section.locator(':scope > p').first()).toHaveText(marker.trimEnd() + original);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(item).toHaveText(original!);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      for (let i = 0; i < marker.trimEnd().length; i++) await page.getByRole('button', { name: 'Undo', exact: true }).click();
    }
    await expect(page.locator('#demo-error')).toBeEmpty();
  });
}

for (const processor of ['fallback', 'native'] as const) {
  test(`splits an ordinary article paragraph using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const section = page.locator('.jigsaw-content .section').first();
    const paragraphs = section.locator(':scope > p');
    const first = paragraphs.first();
    await first.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, 4);
      range.collapse(true);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
    });
    await page.keyboard.press('Enter');
    await expect(paragraphs).toHaveCount(2);
    await expect(first).toHaveText('Gebr');
    await expect(paragraphs.nth(1)).toBeFocused();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<paragraph>Gebr<\/paragraph><paragraph>uik <code>Ctrl\+B<\/code>/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(paragraphs).toHaveCount(1);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(paragraphs).toHaveCount(2);
    await expect(page.locator('#demo-error')).toBeEmpty();

    const cell = section.locator('td').last();
    await cell.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, 3);
      range.collapse(true);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
    });
    await page.keyboard.press('Enter');
    await expect(page.locator('.jigsaw-edit-notification')).toContainText('A new item is not allowed at this position.');
    await expect(section.locator('td')).toHaveCount(5);
    await expect(cell).toHaveText('Waarde B2');
  });
}

for (const processor of ['fallback', 'native'] as const) {
  test(`exits empty article list items using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const section = page.locator('.jigsaw-content .section').first();
    for (const kind of ['ul', 'ol']) {
      const list = section.locator(`:scope > ${kind}`);
      const items = list.locator(':scope > li');
      await items.last().evaluate(element => {
        element.focus();
        const range = document.createRange();
        range.selectNodeContents(element); range.collapse(false);
        const selection = document.getSelection()!;
        selection.removeAllRanges(); selection.addRange(range);
      });
      await page.keyboard.press('Enter');
      await expect(items).toHaveCount(3);
      await expect(items.last()).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(items).toHaveCount(2);
      const paragraph = section.locator(`:scope > ${kind} + p`);
      await expect(paragraph).toBeFocused();
      await page.keyboard.insertText(`${kind} exit`);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.locator('#saved-xml')).toHaveValue(new RegExp(`</${kind}><paragraph>${kind} exit</paragraph>`));
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(items).toHaveCount(3);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(items).toHaveCount(2);
      await expect(paragraph).toHaveText('');
    }
    await expect(page.locator('#demo-error')).toBeEmpty();
  });
}

for (const processor of ['fallback', 'native'] as const) {
  test(`edits the article section hierarchy using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const heading = page.locator('.jigsaw-content .section :is(h2, h3, h4)').first();
    await heading.click();
    await expect(page.getByRole('button', { name: 'Indent section', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Outdent section', exact: true })).toBeDisabled();
    await heading.click({ button: 'right' });
    const sectionMenu = page.getByRole('menu', { name: 'Document actions' });
    await expect(sectionMenu.getByRole('menuitem', { name: 'Indent section', exact: true })).toHaveCount(0);
    await expect(sectionMenu.getByRole('menuitem', { name: 'Outdent section', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.locator('jigsaw-xml').evaluate(element => element.setAttribute('locale', 'nl'));
    await expect(page.getByRole('button', { name: 'Sectie inspringen', exact: true })).toBeDisabled();
    await page.locator('jigsaw-xml').evaluate(element => element.setAttribute('locale', 'en'));
    await heading.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, 6);
      range.collapse(true);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    });
    await page.keyboard.press('Enter');
    await expect(heading).toHaveText('Eerste');
    const split = page.locator('.jigsaw-content .section > p').first();
    await expect(split).toHaveText(' hoofdstuk');
    await expect(split).toBeFocused();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(heading).toHaveText('Eerste hoofdstuk');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(heading).toHaveText('Eerste');

    await page.locator('.jigsaw-content h1').click();
    const insert = page.locator('details[data-action="insert"]');
    await insert.locator('summary').click();
    await insert.getByRole('button', { name: 'Section (Article)', exact: true }).click();
    const topSections = page.locator('.jigsaw-content .article-container > .section, .jigsaw-content .article-container > .container > .section');
    const top = topSections.first();
    const sectionHeading = ':scope > :is(h2, h3, h4), :scope > .heading > :is(h2, h3, h4)';
    const nestedSection = ':scope > .section, :scope > .container > .section';
    await expect(top.locator(sectionHeading)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(top.locator(':scope > p')).toHaveCount(2);
    await expect(top.locator(':scope > p').first()).toBeFocused();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await top.locator(sectionHeading).click();
    await page.keyboard.insertText('Parent');
    await top.locator(':scope > p').click();
    await page.keyboard.press('Enter');
    const sibling = topSections.nth(1);
    await expect(sibling.locator(sectionHeading)).toBeFocused();
    await page.keyboard.insertText('Child');
    const indent = page.getByRole('button', { name: 'Indent section', exact: true });
    await expect(indent).toBeEnabled();
    await indent.click();
    const child = top.locator(nestedSection);
    await expect(child.locator(sectionHeading)).toHaveText('Child');
    await expect(child.locator(sectionHeading)).toBeFocused();
    await expect(child).toHaveCSS('border-inline-start-width', '2px');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(top.locator(nestedSection)).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(child.locator(sectionHeading)).toHaveText('Child');
    await child.locator(sectionHeading).click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Document actions' });
    await menu.getByRole('menuitem', { name: 'Outdent section', exact: true }).click();
    await expect(top.locator(nestedSection)).toHaveCount(0);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<section><heading>Parent<\/heading><paragraph\/><\/section><section><heading>Child<\/heading><paragraph\/><\/section>/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(child.locator(sectionHeading)).toHaveText('Child');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(top.locator(nestedSection)).toHaveCount(0);
    await expect(page.locator('#demo-error')).toBeEmpty();
  });
}

test('toggles a recipe list back to a paragraph with undo and redo', async ({ page }) => {
  await page.goto('/recipe/recipe-demo.html');
  const paragraph = page.locator('.jigsaw-content .description > p').first();
  await paragraph.click();
  const toggle = page.getByRole('button', { name: 'Bulleted list', exact: true });
  await expect(toggle).toBeEnabled();
  await toggle.click();
  const list = page.locator('.jigsaw-content .description > ul');
  await expect(list).toHaveCount(1);
  await list.locator('li').click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(list).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<paragraph>A simple soup with <strong>fresh tomatoes<\/strong> and herbs\.<\/paragraph>/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(list).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(list).toHaveCount(0);
});

for (const processor of ['fallback', 'native'] as const) {
  test(`inserts sections and toggles article lists using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await expect(page.locator('[data-action="block-style"]')).toHaveCount(0);
    await page.locator('.jigsaw-content h1').click();
    const insert = page.locator('details[data-action="insert"]');
    await insert.locator('summary').click();
    await insert.getByRole('button', { name: 'Section (Article)', exact: true }).click();
    const section = page.locator('.jigsaw-content .section').first();
    const heading = section.locator('h2');
    await expect(heading).toBeFocused();
    await page.keyboard.insertText('New section');
    await section.locator('p').click();
    await page.keyboard.insertText('New paragraph');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<section><heading>New section<\/heading><paragraph>New paragraph<\/paragraph><\/section>/);
    for (const [selector, label, expected] of [
      ['ul', 'Bulleted list', '<paragraph>Ongeordend item 2 met <code>inline code</code></paragraph>'],
      ['ol', 'Numbered list', '<paragraph>Tweede stap met een <link href="https://example.com">link</link></paragraph>'],
    ] as const) {
      const list = page.locator(`.jigsaw-content .section ${selector}`).first();
      await list.locator('li').first().click();
      const toggle = page.getByRole('button', { name: label, exact: true });
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(toggle).toBeEnabled();
      await toggle.click();
      await expect(list).toHaveCount(0);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      expect(await page.locator('#saved-xml').inputValue()).toContain(expected);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(list).toHaveCount(1);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(list).toHaveCount(0);
    }
    await expect(page.locator('#demo-error')).toBeEmpty();
  });
}

for (const processor of ['fallback', 'native'] as const) {
  test(`deletes rows and columns through spans using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const table = page.locator('.jigsaw-content table').first();
    const breadcrumbs = page.getByRole('navigation', { name: 'Document context' });
    await table.locator('tbody td').first().click();
    const rowMenu = breadcrumbs.locator('details').filter({ has: page.locator('summary', { hasText: /^Table Row$/ }) });
    await rowMenu.locator('summary').click();
    await rowMenu.getByRole('button', { name: 'Delete row' }).click();
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await expect(table.locator('tbody td').first()).toHaveText('Hoge cel');
    await expect(table.locator('tbody td').first()).not.toHaveAttribute('rowspan');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(table.locator('tbody td').first()).toHaveAttribute('rowspan', '2');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(table.locator('tbody td').first()).toHaveText('Hoge cel');
    await table.locator('thead th').nth(1).click();
    const cellMenu = breadcrumbs.locator('details').filter({ has: page.locator('summary', { hasText: /^Header Cell$/ }) });
    await cellMenu.locator('summary').click();
    await cellMenu.getByRole('button', { name: 'Delete column' }).click();
    await expect(table.locator('thead th').nth(1)).toHaveText('Samengevoegde Header');
    await expect(table.locator('thead th').nth(1)).not.toHaveAttribute('colspan');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<cell>Hoge cel<\/cell>/);
    await expect(page.locator('#saved-xml')).toHaveValue(/<thcell>Samengevoegde Header<\/thcell>/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(table.locator('thead th').nth(1)).toHaveAttribute('colspan', '2');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(table.locator('thead th').nth(1)).not.toHaveAttribute('colspan');
  });

  test(`inserts across spans from table breadcrumbs using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const table = page.locator('.jigsaw-content table').first();
    const body = table.locator('tbody');
    await body.locator('tr').first().locator('td').last().click();
    const breadcrumbs = page.getByRole('navigation', { name: 'Document context' });
    const rowMenu = breadcrumbs.locator('details').filter({ has: page.locator('summary', { hasText: /^Table Row$/ }) });
    await rowMenu.locator('summary').click();
    await expect(rowMenu.getByRole('button', { name: 'Delete row' })).toBeEnabled();
    await expect(rowMenu.getByRole('button', { name: 'Add column after' })).toHaveCount(0);
    await rowMenu.getByRole('button', { name: 'Add row after' }).click();
    await expect(body.locator('tr')).toHaveCount(3);
    await expect(body.locator('tr').first().locator('td').first()).toHaveAttribute('rowspan', '3');
    await expect(body.locator('tr').nth(1).locator('td')).toHaveCount(2);
    await expect(body.locator('tr').nth(1).locator('td').first()).not.toHaveAttribute('rowspan');
    await expect(body.locator('tr').nth(1).locator('td').first()).not.toHaveAttribute('colspan');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(body.locator('tr')).toHaveCount(2);
    await body.locator('tr').first().locator('td').last().click();
    const cellMenu = breadcrumbs.locator('details').filter({ has: page.locator('summary', { hasText: /^Table Cell$/ }) });
    await cellMenu.locator('summary').click();
    await expect(cellMenu.getByRole('button', { name: 'Add row after' })).toHaveCount(0);
    await cellMenu.getByRole('button', { name: 'Add column before' }).click();
    await expect(table.locator('thead th').nth(1)).toHaveAttribute('colspan', '3');
    await expect(body.locator('tr').first().locator('td')).toHaveCount(4);
    await expect(body.locator('tr').first().locator('td').nth(2)).not.toHaveAttribute('colspan');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(/<thcell colspan="3">Samengevoegde Header<\/thcell>/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(table.locator('thead th').nth(1)).toHaveAttribute('colspan', '2');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(table.locator('thead th').nth(1)).toHaveAttribute('colspan', '3');
  });
}

for (const processor of ['fallback', 'native'] as const) {
  test(`merges, splits and aligns article cells using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const table = page.locator('.jigsaw-content table').first();
    const header = table.locator('thead th').nth(1);
    await table.locator('thead th').first().click({ button: 'right' });
    let menu = page.getByRole('menu', { name: 'Document actions' });
    const merge = () => menu.getByRole('menuitem', { name: 'Merge cells', exact: true });
    const split = () => menu.getByRole('menuitem', { name: 'Split cell', exact: true });
    await merge().focus();
    await page.keyboard.press('ArrowRight');
    await expect(menu.getByRole('menuitem', { name: 'Merge with cell on the left', exact: true })).toBeDisabled();
    await expect(menu.getByRole('menuitem', { name: 'Merge with cell above', exact: true })).toBeDisabled();
    const mergeHelp = menu.getByRole('menuitem', { name: 'Help for Merge with cell on the left' });
    await mergeHelp.focus();
    await page.keyboard.press('Space');
    await expect(mergeHelp).toHaveAttribute('aria-expanded', 'true');
    await expect(mergeHelp.locator('..').getByText('No adjacent cell is available, or the cell has no span to split.', { exact: false })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(merge()).toBeFocused();
    const splitHelp = menu.getByRole('menuitem', { name: 'Help for Split cell', exact: true });
    await expect(split()).toBeDisabled();
    await splitHelp.click();
    await expect(splitHelp.locator('..').getByText('No adjacent cell is available', { exact: false })).toBeVisible();
    await page.locator('jigsaw-xml').evaluate(element => element.setAttribute('locale', 'nl'));
    await expect(page.locator('.jigsaw-context-menu').getByRole('menuitem', { name: 'Cel splitsen', exact: true })).toBeVisible();
    await expect(page.locator('.jigsaw-context-menu').getByRole('menuitem', { name: 'Hulp voor Cel splitsen' }).locator('..')
      .getByText('Er is geen aangrenzende cel', { exact: false })).toBeVisible();
    await page.locator('jigsaw-xml').evaluate(element => element.setAttribute('locale', 'en'));
    await page.keyboard.press('Escape');
    await header.click({ button: 'right' });
    menu = page.getByRole('menu', { name: 'Document actions' });
    await split().click();
    await expect(menu.getByRole('menuitem', { name: 'Split into columns', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Help for Split into rows' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Split into columns', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(table.locator('thead th')).toHaveCount(3);
    await expect(header).toHaveText('Samengevoegde Header');
    await expect(header).not.toHaveAttribute('colspan');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(header).toHaveAttribute('colspan', '2');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(table.locator('thead th')).toHaveCount(3);
    await header.click({ button: 'right' });
    menu = page.getByRole('menu', { name: 'Document actions' });
    await merge().click();
    await menu.getByRole('menuitem', { name: 'Merge with cell on the right' }).click();
    await expect(header).toHaveAttribute('colspan', '2');
    await expect(header).toHaveText('Samengevoegde Header');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(table.locator('thead th')).toHaveCount(3);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(header).toHaveAttribute('colspan', '2');
    const bodyCell = table.locator('tbody td').first();
    await bodyCell.click({ button: 'right' });
    menu = page.getByRole('menu', { name: 'Document actions' });
    await split().click();
    await menu.getByRole('menuitem', { name: 'Split into rows' }).click();
    await expect(bodyCell).not.toHaveAttribute('rowspan');
    await expect(table.locator('tbody tr').nth(1).locator('td')).toHaveCount(3);
    await bodyCell.click({ button: 'right' });
    menu = page.getByRole('menu', { name: 'Document actions' });
    await merge().click();
    await menu.getByRole('menuitem', { name: 'Merge with cell below' }).click();
    await expect(bodyCell).toHaveAttribute('rowspan', '2');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(bodyCell).not.toHaveAttribute('rowspan');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(bodyCell).toHaveAttribute('rowspan', '2');
    await header.click();
    await page.getByRole('button', { name: 'Attributes', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
    await panel.getByRole('checkbox', { name: 'Presence of Alignment' }).check();
    await panel.getByRole('combobox', { name: 'Alignment', exact: true }).selectOption('center');
    await expect(header).toHaveAttribute('align', 'center');
    await expect(header).toHaveCSS('text-align', 'center');
    await page.getByRole('button', { name: 'Attributes', exact: true }).click();
    await bodyCell.click();
    await page.getByRole('button', { name: 'Attributes', exact: true }).click();
    await panel.getByRole('checkbox', { name: 'Presence of Alignment' }).check();
    await panel.getByRole('combobox', { name: 'Alignment', exact: true }).selectOption('right');
    await expect(bodyCell).toHaveAttribute('align', 'right');
    await expect(bodyCell).toHaveCSS('text-align', 'right');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(bodyCell).toHaveAttribute('align', 'left');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(bodyCell).toHaveAttribute('align', 'right');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const xml = await page.locator('#saved-xml').inputValue();
    expect(xml).toContain('align="center"');
    expect(xml).toContain('align="right"');
    expect(xml).toContain('Samengevoegde Header');
    expect(xml).toContain('Hoge cel');
    expect(xml).not.toContain('editor:node-id');
  });
}

for (const processor of ['fallback', 'native'] as const) {
  test(`inserts and edits tables using ${processor} XSLT`, async ({ page }) => {
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('https://via.placeholder.com/**', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
    await page.goto('/article/article-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    const tableMenu = page.locator('details[data-action="table"]');
    const summary = tableMenu.locator('summary');
    const oldCell = page.locator('.jigsaw-content thead th').first();
    await oldCell.click();
    await summary.click();
    const rowHelp = tableMenu.getByRole('button', { name: 'Help for Delete row' });
    const rowReason = rowHelp.locator('..').getByText('This operation is not allowed by the schema or table configuration.');
    await expect(rowReason).toBeHidden();
    await expect(tableMenu.getByRole('button', { name: 'Delete row', exact: true })).toBeDisabled();
    await rowHelp.click();
    await expect(rowReason).toBeVisible();
    await expect(rowHelp).toHaveAttribute('aria-expanded', 'true');
    await expect(tableMenu.getByRole('button', { name: 'Add row after' })).toBeEnabled();
    await summary.click();
    await page.locator('.jigsaw-content h2').first().click();
    await summary.click();
    const selected = tableMenu.getByRole('gridcell', { name: 'Table size: 3 rows by 3 columns' });
    await expect(selected).toBeHidden();
    const insertTable = tableMenu.getByRole('button', { name: 'Insert table', exact: true });
    await insertTable.focus();
    await page.keyboard.press('ArrowRight');
    await expect(selected).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    const table = page.locator('.jigsaw-content table').first();
    await expect(page.locator('.jigsaw-content table')).toHaveCount(2);
    await expect(table.locator('thead th')).toHaveCount(2);
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await expect(table.locator('tbody td')).toHaveCount(2);
    await table.locator('tbody td').first().click();
    await page.keyboard.insertText('Value');
    await expect(table.locator('tbody td').first()).toHaveText('Value');
    const firstCell = table.locator('tbody td').first();
    await firstCell.evaluate(element => {
      const range = document.createRange();
      range.setStart(element.firstChild!, 0);
      range.collapse(true);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
    });
    await page.keyboard.press('Backspace');
    await firstCell.evaluate(element => {
      const range = document.createRange();
      range.setStart(element.firstChild!, 2);
      range.collapse(true);
      const selection = document.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
    });
    await page.keyboard.press('Enter');
    await expect(firstCell).toHaveText('Value');
    await expect(table.locator('tbody td')).toHaveCount(2);
    const insertMenu = page.locator('details[data-action="insert"]');
    await insertMenu.locator('summary').click();
    await expect(insertMenu.getByRole('button', { name: /Table Cell/ })).toHaveCount(0);
    await insertMenu.locator('summary').click();
    const deleteMenu = page.locator('details[data-action="delete"]');
    await deleteMenu.locator('summary').click();
    await expect(deleteMenu.getByRole('button', { name: /Table Cell/ })).toHaveCount(0);
    await deleteMenu.locator('summary').click();
    await firstCell.click({ button: 'right' });
    let context = page.getByRole('menu', { name: 'Document actions' });
    await expect(context.getByRole('menuitem', { name: /^(Table Cell|Delete Table Cell)$/ })).toHaveCount(0);
    await context.getByRole('menuitem', { name: 'Add row after' }).click();
    await expect(table.locator('tbody tr')).toHaveCount(2);
    await table.locator('tbody tr').nth(1).locator('td').first().click({ button: 'right' });
    context = page.getByRole('menu', { name: 'Document actions' });
    await context.getByRole('menuitem', { name: 'Add column after' }).click();
    await expect(table.locator('tbody td')).toHaveCount(6);
    await table.locator('tbody tr').nth(1).locator('td').nth(1).click({ button: 'right' });
    context = page.getByRole('menu', { name: 'Document actions' });
    await context.getByRole('menuitem', { name: 'Delete column' }).click();
    await expect(table.locator('tbody td')).toHaveCount(4);
    await table.locator('tbody tr').nth(1).locator('td').first().click({ button: 'right' });
    context = page.getByRole('menu', { name: 'Document actions' });
    await context.getByRole('menuitem', { name: 'Delete row' }).click();
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await summary.click();
    await tableMenu.getByRole('button', { name: 'Add row after' }).click();
    await expect(table.locator('tbody tr')).toHaveCount(2);
    await summary.click();
    await tableMenu.getByRole('button', { name: 'Add column after' }).click();
    await expect(table.locator('thead th')).toHaveCount(3);
    await expect(table.locator('tbody td')).toHaveCount(6);
    await summary.click();
    await tableMenu.getByRole('button', { name: 'Delete column' }).click();
    await expect(table.locator('thead th')).toHaveCount(2);
    await summary.click();
    await tableMenu.getByRole('button', { name: 'Delete row' }).click();
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(table.locator('tbody tr')).toHaveCount(2);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const xml = await page.locator('#saved-xml').inputValue();
    const counts = await page.evaluate(source => {
      const doc = new DOMParser().parseFromString(source, 'application/xml');
      const tables = doc.querySelectorAll('table');
      const inserted = tables[0];
      return [tables.length, inserted.querySelectorAll('thead thcell').length,
        inserted.querySelectorAll('tbody row').length, inserted.querySelectorAll('tbody cell').length];
    }, xml);
    expect(counts).toEqual([2, 2, 1, 2]);
    expect(xml).toContain('<cell>Value</cell>');
    expect(xml).not.toContain('editor:node-id');
    const heading = page.locator('.jigsaw-content h2').first();
    await heading.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.setStart(element.firstChild!, 4);
      range.collapse(true);
      const selection = document.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await summary.click();
    await tableMenu.getByRole('button', { name: 'Insert table', exact: true }).click();
    const pointerChoice = tableMenu.getByRole('gridcell', { name: 'Table size: 4 rows by 1 columns' });
    await pointerChoice.hover();
    await expect(tableMenu.locator('.jigsaw-table-size')).toHaveText('Table size: 4 rows by 1 columns');
    await pointerChoice.click();
    const pointerTable = page.locator('.jigsaw-content table').first();
    await expect(page.locator('.jigsaw-content table')).toHaveCount(3);
    await expect(pointerTable.locator('tbody tr')).toHaveCount(3);
    await expect(pointerTable.locator('thead th')).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.locator('.jigsaw-content table')).toHaveCount(2);
    expect(await heading.evaluate(element => {
      const selection = document.getSelection();
      return selection?.anchorNode === element.firstChild && selection.anchorOffset === 4;
    })).toBe(true);
  });
}

for (const processor of ['fallback', 'native'] as const) {
  test(`edits the article demo using ${processor} XSLT`, async ({ page, baseURL }) => {
    const unexpected: string[] = [];
    const errors: string[] = [];
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.href === 'https://via.placeholder.com/600x200') {
        return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
      }
      if (url.origin !== baseURL) { unexpected.push(url.href); return route.abort(); }
      return route.continue();
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This browser does not provide native XSLTProcessor; forced fallback is tested separately.');
    await page.getByRole('link', { name: 'Recipe demo' }).click();
    await expect(page.locator('.jigsaw-content li.ingredient').first()).toBeVisible();
    await page.getByRole('link', { name: 'All demos' }).click();
    await page.getByRole('link', { name: 'Article demo' }).click();
    await expect(page).toHaveTitle('Article demo');
    const title = page.locator('.jigsaw-content h1');
    const header = page.locator('.jigsaw-content th').nth(1);
    await expect(title).toHaveAttribute('contenteditable', 'true');
    await expect(header).toHaveAttribute('contenteditable', 'true');
    await expect(header).toHaveAttribute('colspan', '2');
    await expect(page.locator('.jigsaw-content td').first()).toHaveAttribute('rowspan', '2');
    await expect(page.locator('.jigsaw-content pre')).toHaveAttribute('contenteditable', 'true');
    await expect(page.locator('#demo-error')).toBeEmpty();
    await expect(page.getByRole('link', { name: 'All demos' })).toHaveAttribute('href', '../');
    await title.evaluate(element => {
      element.focus(); const range = document.createRange(); range.selectNodeContents(element);
      const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    });
    await page.keyboard.insertText('New article');
    await expect(title).toHaveText('New article');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(title).toHaveText('Article demo');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(title).toHaveText('New article');
    const cell = page.locator('.jigsaw-content tbody td').last();
    await expect(cell).toHaveAttribute('contenteditable', 'true');
    await cell.evaluate(element => {
      element.focus(); const range = document.createRange(); range.selectNodeContents(element); range.collapse(false);
      const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    });
    await page.keyboard.insertText('!');
    await expect(cell).toHaveText('Waarde B2!');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(cell).toHaveText('Waarde B2');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(cell).toHaveText('Waarde B2!');
    await header.click();
    await page.getByRole('button', { name: 'Attributes', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Attributes', exact: true });
    const colspan = panel.getByLabel('Column span', { exact: true });
    await expect(colspan).toHaveValue('2');
    await panel.getByRole('button', { name: 'Help for Column span' }).click();
    await expect(panel.getByText('Enter the number of columns spanned, at least 1.')).toBeVisible();
    await colspan.press('ArrowUp');
    await expect(colspan).toHaveValue('3');
    await colspan.press('ArrowDown');
    await colspan.press('ArrowDown');
    await colspan.press('ArrowDown');
    await expect(colspan).toHaveValue('1');
    await colspan.fill('0');
    await expect(colspan).toHaveAttribute('aria-invalid', 'true');
    await colspan.fill('1');
    await expect(colspan).not.toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const saved = page.locator('#saved-xml');
    await expect(saved).toHaveValue(/<title>New article<\/title>/);
    await expect(saved).toHaveValue(/<thcell colspan="1">Samengevoegde Header<\/thcell>/);
    await expect(saved).toHaveValue(/<cell rowspan="2">Hoge cel<\/cell>/);
    await expect(saved).toHaveValue(/<cell>Waarde B2!<\/cell>/);
    expect(await saved.inputValue()).not.toContain('editor:node-id');
    await page.locator('.jigsaw-content td').first().click();
    const rowspan = panel.getByLabel('Row span', { exact: true });
    await expect(rowspan).toHaveValue('2');
    await panel.getByRole('button', { name: 'Help for Row span' }).click();
    await expect(panel.getByText('Enter the number of rows spanned, at least 1.')).toBeVisible();
    expect(unexpected).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('keeps a single typed space in an ingredient name in the recipe demo', async ({ page }) => {
  await page.goto('/recipe/recipe-demo.html');
  const name = page.locator('.jigsaw-content li.ingredient .name').first();
  await name.waitFor();
  await name.evaluate(element => {
    (element as HTMLElement).focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.press('Space');
  expect(await name.textContent()).toBe('Tomatoes ');
  await page.keyboard.type('fresh');
  expect(await name.textContent()).toBe('Tomatoes fresh');
  expect(await name.evaluate(element => {
    const selection = document.getSelection()!;
    return selection.anchorNode === element.firstChild && selection.anchorOffset === 'Tomatoes fresh'.length;
  })).toBe(true);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<name>Tomatoes fresh<\/name>/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await name.textContent()).toBe('Tomatoes fres');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(await name.textContent()).toBe('Tomatoes fresh');
});

test('moves the containing ingredient from its name in the recipe demo', async ({ page }) => {
  await page.goto('/recipe/recipe-demo.html');
  const editor = page.locator('jigsaw-xml');
  const items = page.locator('.jigsaw-content li.ingredient');
  const onion = items.nth(1).locator('.name[contenteditable="true"]');
  await onion.waitFor();
  const before = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
  await onion.evaluate(element => {
    (element as HTMLElement).focus();
    const range = document.createRange();
    range.setStart(element.firstChild!, 2);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  const up = page.getByRole('button', { name: 'Move block up', exact: true });
  const down = page.getByRole('button', { name: 'Move block down', exact: true });
  await expect(up).toBeEnabled();
  await expect(down).toBeEnabled();
  await onion.click({ button: 'right' });
  const movement = page.getByRole('menu', { name: 'Document actions' })
    .getByRole('group', { name: 'Ingredient', exact: true });
  await expect(movement.getByRole('menuitem', { name: 'Move block up', exact: true })).toBeVisible();
  await expect(movement.getByRole('menuitem', { name: 'Move block down', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await up.click();
  await expect(items.first().locator('.name')).toHaveText('Onion');
  await expect(items.first().locator('.name')).toBeFocused();
  const after = await editor.evaluate(element => (element as JigsawXML).getCurrentXML());
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(after);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(after);
  const movedName = items.first().locator('.name[contenteditable="true"]');
  await movedName.click({ button: 'right' });
  await page.getByRole('menu', { name: 'Document actions' })
    .getByRole('group', { name: 'Ingredient', exact: true })
    .getByRole('menuitem', { name: 'Move block down', exact: true }).click();
  expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(before);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await editor.evaluate(element => (element as JigsawXML).getCurrentXML())).toBe(after);
});

test('displays both ingredient placeholders with the production demo styles', async ({ page }) => {
  await page.goto('/recipe/recipe-demo.html');
  await expect(page.locator('.jigsaw-content .box').first()).toHaveCSS('background-color', 'rgb(124, 133, 76)');
  await expect(page.locator('.jigsaw-content .recipe .summary').first()).toHaveCSS('float', 'right');
  const items = page.locator('.jigsaw-content li.ingredient');
  const firstName = items.first().locator('.name[contenteditable="true"]');
  await firstName.waitFor();
  await firstName.evaluate(element => {
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });

  await page.locator('[data-action="insert"] summary').click();
  await page.getByRole('button', { name: 'Ingredient (Ingredients)', exact: true }).click();
  const item = items.first();
  const amount = item.locator('.amount[contenteditable="true"]');
  const name = item.locator('.name[contenteditable="true"]');
  for (const [field, text] of [[amount, 'e.g. 200 g'], [name, 'e.g. Flour']] as const) {
    await expect(field).toHaveAttribute('data-jigsaw-placeholder-active', '');
    expect(await field.evaluate(element => getComputedStyle(element, '::before').content)).toContain(text);
  }
  const spacing = await name.evaluate(element => parseFloat(getComputedStyle(element).marginInlineStart));
  expect(spacing).toBeGreaterThan(0);
  await expect(name).toBeFocused();
  await page.keyboard.insertText('Salt');
  await expect(name).toHaveText('Salt');
  await expect(name).not.toHaveAttribute('data-jigsaw-placeholder-active', '');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<ingredient><name>Salt<\/name><amount\/><\/ingredient>/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(name).toHaveAttribute('data-jigsaw-placeholder-active', '');
  expect(await name.evaluate(element => getComputedStyle(element, '::before').content)).toContain('e.g. Flour');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(name).toHaveText('Salt');
  await page.setViewportSize({ width: 600, height: 900 });
  await expect(page.locator('.jigsaw-content .recipe .summary').first()).toHaveCSS('float', 'none');
});

test('loads article configuration and applies its labels, placeholders and formatting', async ({ page }) => {
  await page.route('https://via.placeholder.com/600x200', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  const configResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/article/config.json');
  await page.goto('/article/article-demo.html');
  expect((await configResponse).status()).toBe(200);
  const title = page.locator('.jigsaw-content h1');
  await expect(title).toHaveAttribute('contenteditable', 'true');
  await expect(page.locator('#demo-error')).toBeEmpty();
  await title.evaluate(element => {
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.keyboard.press('Backspace');
  await expect(title).toHaveAttribute('data-jigsaw-placeholder-active', '');
  await expect(title).toHaveAttribute('data-jigsaw-placeholder', 'Article title');
  await page.locator('jigsaw-xml').evaluate(element => element.setAttribute('locale', 'nl'));
  await expect(title).toHaveAttribute('data-jigsaw-placeholder', 'Titel van het artikel');
  await page.locator('jigsaw-xml').evaluate(element => element.setAttribute('locale', 'en'));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(title).toHaveText('Article demo');

  const paragraph = page.locator('.jigsaw-content .section > p').first();
  const selectWord = () => paragraph.evaluate(element => {
    const text = element.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 7);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  for (const [label, tag] of [['Italic', 'em'], ['Underline', 'u']] as const) {
    await selectWord();
    const button = page.getByRole('button', { name: label, exact: true });
    await expect(button).toBeEnabled();
    await button.click();
    await expect(paragraph.locator(tag).first()).toHaveText('Gebruik');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
  }
  await selectWord();
  const bold = page.getByRole('button', { name: 'Bold', exact: true });
  await expect(bold).toBeEnabled();
  await bold.click();
  await expect(paragraph.locator('strong').first()).toHaveText('Gebruik');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraph.locator('strong').first()).toHaveText('vetgedrukte');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(paragraph.locator('strong').first()).toHaveText('Gebruik');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<bold>Gebruik<\/bold>/);

  await paragraph.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  const bulletedList = page.getByRole('button', { name: 'Bulleted list', exact: true });
  await expect(bulletedList).toBeEnabled();
  await bulletedList.click();
  await expect(page.locator('.jigsaw-content .section > ul').first().locator('li').first()).toContainText('Gebruik');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraph).toContainText('Gebruik');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<ul><li><bold>Gebruik<\/bold>/);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await paragraph.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  const numberedList = page.getByRole('button', { name: 'Numbered list', exact: true });
  await expect(numberedList).toBeEnabled();
  await numberedList.click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(/<ol><li><bold>Gebruik<\/bold>/);

  const link = page.locator('.jigsaw-content a').first();
  await link.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(true);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.getByRole('button', { name: 'Attributes', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit link' }).getByLabel('URL', { exact: true }))
    .toHaveValue('https://example.com');
  await page.keyboard.press('Escape');
  await page.locator('.jigsaw-content .image-wrapper').click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Edit image', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit image' }).getByLabel('Image URL', { exact: true }))
    .toHaveValue('https://via.placeholder.com/600x200');
  await page.keyboard.press('Escape');
  await link.evaluate(element => {
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element); range.collapse(true);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect(page.getByRole('dialog', { name: 'Attributes' }).getByLabel('Destination URL')).toHaveCount(0);
  await page.getByRole('button', { name: 'Attributes', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit link' }).getByLabel('URL')).toHaveValue('https://example.com');
});

test('does not serve removed root-level demo URLs', async ({ request }) => {
  for (const path of [
    '/jigsaw-demo.html', '/article.html', '/jigsaw-demo-recipe.xml',
    '/recipe.xsd', '/recipe.xsl', '/config.json',
    '/article.xml', '/article.xsd', '/article.xsl', '/article.css',
  ]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});
