import { expect, test } from '@playwright/test';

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
    await page.getByRole('link', { name: 'Article demo' }).click();
    const title = page.locator('.jigsaw-content h1');
    const header = page.locator('.jigsaw-content th').nth(1);
    await expect(title).toHaveAttribute('contenteditable', 'true');
    await expect(header).toHaveAttribute('contenteditable', 'true');
    await expect(header).toHaveAttribute('colspan', '2');
    await expect(page.locator('.jigsaw-content td').first()).toHaveAttribute('rowspan', '2');
    await expect(page.locator('.jigsaw-content pre')).toHaveAttribute('contenteditable', 'false');
    await expect(page.locator('#demo-error')).toBeEmpty();
    await expect(page.getByRole('link', { name: 'Recipe demo' })).toHaveAttribute('href', '../recipe/recipe-demo.html');
    await title.evaluate(element => {
      element.focus(); const range = document.createRange(); range.selectNodeContents(element);
      const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    });
    await page.keyboard.insertText('New article');
    await expect(title).toHaveText('New article');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(title).toHaveText('Welkom bij JigsawXML');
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
    const colspan = panel.getByLabel('colspan', { exact: true });
    await expect(colspan).toHaveValue('2');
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
    expect(unexpected).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('displays both ingredient placeholders with the production demo styles', async ({ page }) => {
  await page.goto('/recipe/recipe-demo.html');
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
  const item = items.last();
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
});

test('keeps legacy demo pages and asset URLs working', async ({ page, request }) => {
  await page.route('https://via.placeholder.com/600x200', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  await page.goto('/jigsaw-demo.html');
  await expect(page).toHaveURL(/\/recipe\/recipe-demo\.html$/);
  await expect(page.locator('.jigsaw-content li.ingredient').first()).toBeVisible();
  await page.goto('/article.html');
  await expect(page).toHaveURL(/\/article\/article-demo\.html$/);
  await expect(page.locator('.jigsaw-content h1')).toBeVisible();
  for (const [legacy, current] of [
    ['/jigsaw-demo-recipe.xml', '/recipe/recipe.xml'], ['/recipe.xsd', '/recipe/recipe.xsd'],
    ['/recipe.xsl', '/recipe/recipe.xsl'], ['/config.json', '/recipe/config.json'],
    ['/article.xml', '/article/article.xml'], ['/article.xsd', '/article/article.xsd'],
    ['/article.xsl', '/article/article.xsl'], ['/article.css', '/article/article.css'],
  ]) {
    const oldResponse = await request.get(legacy);
    const newResponse = await request.get(current);
    expect(oldResponse.ok()).toBeTruthy();
    expect(await oldResponse.body()).toEqual(await newResponse.body());
  }
});
