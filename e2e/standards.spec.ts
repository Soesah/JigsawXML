import { expect, test } from '@playwright/test';

for (const processor of ['fallback', 'native'] as const) {
  test(`edits the DocBook technical guide with save and history using ${processor} XSLT`, async ({ page, baseURL }) => {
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
    await page.goto('/docbook/docbook-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This engine has no native XSLTProcessor; forced fallback is tested separately.');
    const first = page.locator('.docbook-document section > p').first();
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
    expect(saved).toContain(`${original}!</para>`);
    expect(saved).toContain('xmlns="http://docbook.org/ns/docbook"');
    expect(saved).toContain('linkend="recovery"');
    expect(saved).toContain('<tgroup cols="3">');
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
  });
}
