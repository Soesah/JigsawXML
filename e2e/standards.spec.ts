import { expect, test } from '@playwright/test';
import type { JigsawXML } from '../src/jigsaw/jigsaw-xml';

for (const demo of ['docbook', 'jats'] as const) {
 for (const processor of ['fallback', 'native'] as const) {
  test(`edits the ${demo} document with save and history using ${processor} XSLT`, async ({ page, baseURL }) => {
    const external: string[] = [];
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin !== baseURL) {
        external.push(route.request().url());
        return route.abort();
      }
      return route.continue();
    });
    await page.addInitScript(forceFallback => {
      window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
      if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
    }, processor === 'fallback');
    await page.goto(`/${demo}/${demo}-demo.html`);
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This engine has no native XSLTProcessor; forced fallback is tested separately.');
    const first = page.locator(`.${demo}-document section > p`).first();
    await expect(first).toHaveAttribute('contenteditable', 'true', { timeout: 20000 });
    const original = await first.textContent();
    await first.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
    });
    await page.keyboard.type('!');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const saved = await page.locator('#saved-xml').inputValue();
    expect(saved).toContain(`${original}!</${demo === 'docbook' ? 'para' : 'p'}>`);
    if (demo === 'docbook') {
      expect(saved).toContain('xmlns="http://docbook.org/ns/docbook"');
      expect(saved).toContain('linkend="recovery"');
      expect(saved).toContain('<tgroup cols="3">');
    } else {
      expect(saved).toContain('rid="ref1 ref2"');
      expect(saved).toContain('<table-wrap id="table1">');
      expect(saved).toContain('dtd-version="1.3"');
    }
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(first).toHaveText(original!);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(saved);
    await expect(page.locator('#demo-error')).toBeEmpty();
    expect(external).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    const bounds = await page.locator('jigsaw-xml').boundingBox();
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    if (demo === 'jats') {
      const item = page.locator('.jats-document ol > li').first();
      const paragraphs = item.locator(':scope > p');
      const count = await paragraphs.count();
      await paragraphs.first().evaluate(element => {
        element.focus();
        const range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(false);
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(range);
      });
      await page.keyboard.press('Enter');
      await expect(paragraphs).toHaveCount(count + 1);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      expect(await page.locator('#saved-xml').inputValue()).toContain('schema profile.</p><p/></list-item>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(paragraphs).toHaveCount(count);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(paragraphs).toHaveCount(count + 1);
      const rejected = await page.evaluate(xml => new Promise<{ phase: string; message: string }>(resolve => {
        const editor = document.querySelector<JigsawXML>('jigsaw-xml')!;
        editor.addEventListener('error', event => resolve({
          phase: event.detail.phase, message: event.detail.message,
        }), { once: true });
        editor.xml = xml;
      }), saved.replace('<title>Introduction</title>',
        '<title>Introduction</title><p><inline-formula><m:math xmlns:m="http://www.w3.org/1998/Math/MathML"/></inline-formula></p>'));
      expect(rejected).toMatchObject({ phase: 'initialize', message: expect.stringMatching(/math|child/i) });
      await expect(page.locator('#demo-error')).not.toBeEmpty();
    }
  });
 }
}
