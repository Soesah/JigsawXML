import { expect, test } from '@playwright/test';

for (const demo of ['docbook', 'jats'] as const) {
  for (const processor of ['fallback', 'native'] as const) {
    test(`edits ${demo} table text and structure with save and history using ${processor} XSLT`, async ({ page }) => {
      test.setTimeout(60000);
      await page.addInitScript(forceFallback => {
        window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
        if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
      }, processor === 'fallback');
      await page.goto(`/${demo}/${demo}-demo.html`);
      test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
        'This engine has no native XSLTProcessor; forced fallback is tested separately.');
      const tables = page.locator(`.${demo}-document table`);
      const table = tables.first();
      const cell = table.locator('tbody td').first();
      await expect(cell).toHaveAttribute('contenteditable', 'true', { timeout: 20000 });
      const originalText = await cell.textContent();
      const rows = await table.locator('tbody tr').count();
      const save = async () => {
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        return page.locator('#saved-xml').inputValue();
      };
      await cell.evaluate(element => {
        element.focus();
        const range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(false);
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(range);
      });
      await page.keyboard.type('!');
      const typed = await save();
      expect(typed).toContain(`${originalText}!</${demo === 'docbook' ? 'entry' : 'td'}>`);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(cell).toHaveText(originalText!);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(cell).toHaveText(`${originalText}!`);
      const breadcrumb = (name: string) => page.locator('jigsaw-editor-breadcrumbs details').filter({
        has: page.locator('summary').filter({ hasText: new RegExp(`^${name}$`) }),
      });
      for (const [context, action] of [['Table row', 'Add row after'], ['Table cell', 'Add column after']]) {
        await cell.click();
        const menu = breadcrumb(context);
        await menu.locator('summary').click();
        await menu.getByRole('button', { name: action, exact: true }).click();
        const changed = await save();
        expect(changed).not.toBe(typed);
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        expect(await save()).toBe(typed);
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
        expect(await save()).toBe(changed);
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
      }
      const toolbarMenu = page.locator('details[data-action="table"]');
      for (const action of ['Add row after', 'Add column after']) {
        await cell.click();
        await toolbarMenu.locator('summary').click();
        await toolbarMenu.getByRole('button', { name: action, exact: true }).click();
      }
      await expect(table.locator('tbody tr')).toHaveCount(rows + 1);
      await expect(table.locator('thead th')).toHaveCount(4);
      await cell.click({ button: 'right' });
      const menu = page.getByRole('menu', { name: 'Document actions' });
      await menu.getByRole('menuitem', { name: 'Merge cells', exact: true }).click();
      await menu.getByRole('menuitem', { name: 'Merge with cell on the right', exact: true }).click();
      await expect(cell).toHaveAttribute('colspan', '2');
      await cell.click({ button: 'right' });
      await menu.getByRole('menuitem', { name: 'Split cell', exact: true }).click();
      await menu.getByRole('menuitem', { name: 'Split into columns', exact: true }).click();
      await expect(cell).toHaveAttribute('colspan', '1');
      const changed = await save();
      if (demo === 'docbook') {
        expect(changed).toContain('cols="4"');
        expect(changed).toContain('xml:id="operational-settings"');
        expect(changed).toContain('colname=');
      } else {
        expect(changed).toContain('<table-wrap id="table1">');
        expect(changed).toContain('Synthetic outcomes for sixty generated manuscript records');
        expect(changed).toContain('<table-wrap-foot>');
      }
      for (let index = 0; index < 4; index++) await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save()).toBe(typed);
      for (let index = 0; index < 4; index++) await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save()).toBe(changed);
      await page.locator(`.${demo}-document section > p`).first().click();
      await toolbarMenu.locator('summary').click();
      await toolbarMenu.getByRole('button', { name: 'Insert table', exact: true }).click();
      await toolbarMenu.getByRole('gridcell', { name: 'Table size: 2 rows by 2 columns', exact: true }).click();
      await expect(tables).toHaveCount(2);
      const inserted = await save();
      expect(inserted).toContain(demo === 'docbook'
        ? '<title>Table</title><tgroup cols="2">' : '<table-wrap><caption>');
      expect(inserted).not.toContain('editor:node-id');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await save()).toBe(changed);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await save()).toBe(inserted);
      await expect(page.locator('#demo-error')).toBeEmpty();
    });
  }
}
