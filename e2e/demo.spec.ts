import { expect, test } from '@playwright/test';

test('reports the original article schema limitation without external requests', async ({ page, baseURL }) => {
  const unexpected: string[] = [];
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin !== baseURL) {
      unexpected.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  await page.goto('/jigsaw-demo.html');
  await page.getByRole('link', { name: 'Article demo' }).click();
  await expect(page.locator('#demo-error')).toHaveText('Recursive complex types are not supported');
  await expect(page.getByRole('link', { name: 'Recipe demo' })).toHaveAttribute('href', './jigsaw-demo.html');
  await expect(page.locator('#saved-section')).toBeHidden();
  expect(unexpected).toEqual([]);
});

test('displays both ingredient placeholders with the production demo styles', async ({ page }) => {
  await page.goto('/jigsaw-demo.html');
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
