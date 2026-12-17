import { expect, test } from '@playwright/test';
import type { JigsawXML } from '../src/jigsaw/jigsaw-xml';

for (const demo of ['dita', 'docbook', 'jats'] as const) {
 for (const processor of ['fallback', 'native'] as const) {
  test(`constructs editable pasted ${demo} content with save and exact history using ${processor} XSLT`, async ({ page, baseURL }) => {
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
    const paragraph = page.locator(`.jigsaw-content ${demo === 'dita' ? '.section' : 'section'} > p`).first();
    await expect(paragraph).toHaveAttribute('contenteditable', 'true', { timeout: 20000 });
    const currentXML = () => page.evaluate(() => document.querySelector<JigsawXML>('jigsaw-xml')!.getCurrentXML()!);
    const original = await currentXML();
    await page.locator('jigsaw-xml').evaluate(element => {
      element.addEventListener('error', event => {
        element.setAttribute('data-construction-error', (event as CustomEvent<{ message: string }>).detail.message);
      });
    });
    await paragraph.evaluate((element, demo) => {
      (element as HTMLElement).focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      const clipboard = new DataTransfer();
      clipboard.setData('text/plain', 'Construction one\nConstruction two');
      clipboard.setData('text/html', demo === 'jats'
        ? '<p>Construction one</p><p>Construction two</p>' : '<ul><li>Construction one</li><li></li></ul>');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: clipboard });
      element.dispatchEvent(event);
    }, demo);
    const pasted = await currentXML();
    const retained = await page.evaluate(({ pasted, demo }) => {
      const document = new DOMParser().parseFromString(pasted, 'application/xml');
      const namespace = demo === 'docbook' ? 'http://docbook.org/ns/docbook' : null;
      const tag = demo === 'docbook' ? 'itemizedlist' : demo === 'dita' ? 'ul' : 'p';
      const added = Array.from(document.getElementsByTagNameNS(namespace, tag)).filter(element =>
        element.textContent?.startsWith('Construction '));
      const shape = added.map(element => [element.localName, ...Array.from(element.children).map(child => child.localName)]);
      added.forEach(element => element.remove());
      return { shape, xml: new XMLSerializer().serializeToString(document) };
    }, { pasted, demo });
    expect(retained.shape).toEqual(demo === 'jats' ? [['p'], ['p']] :
      [[demo === 'docbook' ? 'itemizedlist' : 'ul', demo === 'docbook' ? 'listitem' : 'li', demo === 'docbook' ? 'listitem' : 'li']]);
    expect(retained.xml).toBe(original);
    const item = page.locator('.jigsaw-content ul').filter({ hasText: 'Construction one' }).locator(':scope > li').last();
    const target = demo === 'jats' ? page.locator('.jigsaw-content p').filter({ hasText: /^Construction two!?$/ })
      : demo === 'docbook' ? item.locator(':scope > p') : item;
    await expect(target).toHaveAttribute('contenteditable', 'true');
    expect(await target.evaluate(element => element.contains(document.getSelection()!.anchorNode))).toBe(true);
    await page.keyboard.type('!');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const typed = await currentXML();
    expect(typed).not.toBe(pasted);
    await expect(target).toHaveText(demo === 'jats' ? 'Construction two!' : '!');
    await expect(page.locator('#saved-xml')).toHaveValue(typed);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await currentXML()).toBe(pasted);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await currentXML()).toBe(original);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await currentXML()).toBe(pasted);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await currentXML()).toBe(typed);
    await expect(page.locator('jigsaw-xml')).not.toHaveAttribute('data-construction-error', /.+/);
    await expect(page.locator('#demo-error')).toBeEmpty();
    expect(external).toEqual([]);
  });
 }
}

for (const demo of ['docbook', 'jats'] as const) {
 for (const processor of ['fallback', 'native'] as const) {
  for (const position of ['middle', 'end'] as const) {
   test(`advances and exits a ${demo} list at its ${position} with three Enter presses using ${processor} XSLT`, async ({ page, baseURL }) => {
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
    const list = page.locator(`.${demo}-document ol`).first();
    const items = list.locator(':scope > li');
    await expect(items.first().locator(':scope > p').first()).toHaveAttribute('contenteditable', 'true', { timeout: 20000 });
    const count = await items.count();
    const index = position === 'middle' ? 0 : count - 1;
    const snapshots = await page.evaluate(({ demo, index }) => {
      const source = document.querySelector<JigsawXML>('jigsaw-xml')!.getCurrentXML()!;
      const xml = new DOMParser().parseFromString(source, 'application/xml');
      const namespace = demo === 'docbook' ? 'http://docbook.org/ns/docbook' : null;
      const list = xml.getElementsByTagNameNS(namespace, demo === 'docbook' ? 'orderedlist' : 'list')[0];
      const itemName = demo === 'docbook' ? 'listitem' : 'list-item';
      const paragraphName = demo === 'docbook' ? 'para' : 'p';
      const item = Array.from(list.children).filter(child => child.localName === itemName)[index];
      const paragraph = Array.from(item.children).filter(child => child.localName === paragraphName).at(-1)!;
      const save = () => new XMLSerializer().serializeToString(xml);
      const snapshots = [source];
      const empty = xml.createElementNS(namespace, paragraphName);
      item.insertBefore(empty, paragraph.nextSibling);
      snapshots.push(save());
      const next = xml.createElementNS(namespace, itemName);
      if (namespace) next.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns', namespace);
      next.appendChild(xml.createElementNS(namespace, paragraphName));
      item.removeChild(empty);
      list.insertBefore(next, item.nextSibling);
      snapshots.push(save());
      const after: Node[] = [];
      for (let child = next.nextSibling; child; child = child.nextSibling) after.push(child);
      list.removeChild(next);
      const outside = xml.createElementNS(namespace, paragraphName);
      list.parentNode!.insertBefore(outside, list.nextSibling);
      if (after.some(child => child.nodeType === Node.ELEMENT_NODE)) {
        const following = list.cloneNode(false);
        after.forEach(child => following.appendChild(child));
        list.parentNode!.insertBefore(following, outside.nextSibling);
      }
      snapshots.push(save());
      outside.textContent = '!';
      snapshots.push(save());
      return snapshots;
    }, { demo, index });
    const currentXML = () => page.evaluate(() => document.querySelector<JigsawXML>('jigsaw-xml')!.getCurrentXML());
    const paragraph = items.nth(index).locator(':scope > p').last();
    await paragraph.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
    });
    await page.keyboard.press('Enter');
    expect(await currentXML()).toBe(snapshots[1]);
    await expect(items.nth(index).locator(':scope > p').last()).toHaveAttribute('contenteditable', 'true');
    await page.keyboard.press('Enter');
    expect(await currentXML()).toBe(snapshots[2]);
    const next = items.nth(index + 1).locator(':scope > p');
    await expect(next).toBeEmpty();
    await expect(next).toHaveAttribute('contenteditable', 'true');
    expect(await next.evaluate(element => element.contains(document.getSelection()!.anchorNode))).toBe(true);
    await page.keyboard.press('Enter');
    expect(await currentXML()).toBe(snapshots[3]);
    const outside = list.locator('xpath=following-sibling::*[1]');
    await expect(outside).toHaveJSProperty('localName', 'p');
    await expect(outside).toHaveAttribute('contenteditable', 'true');
    expect(await outside.evaluate(element => element.contains(document.getSelection()!.anchorNode))).toBe(true);
    expect((await outside.boundingBox())!.height).toBeGreaterThan(0);
    await page.keyboard.type('!');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(snapshots[4]);
    for (let step = 3; step >= 0; step--) {
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(await currentXML()).toBe(snapshots[step]);
    }
    for (let step = 1; step <= 4; step++) {
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      expect(await currentXML()).toBe(snapshots[step]);
      if (step === 2) {
        await expect(items.nth(index + 1).locator(':scope > p')).toHaveAttribute('contenteditable', 'true');
        expect(await items.nth(index + 1).locator(':scope > p').evaluate(element =>
          element.contains(document.getSelection()!.anchorNode))).toBe(true);
      }
    }
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#saved-xml')).toHaveValue(snapshots[4]);
    await expect(page.locator('#demo-error')).toBeEmpty();
    expect(external).toEqual([]);
   });
  }
 }
}

for (const processor of ['fallback', 'native'] as const) {
 test(`keeps a DocBook list paragraph editable after Enter using ${processor} XSLT`, async ({ page }) => {
  await page.addInitScript(forceFallback => {
    window.hadNativeXslt = typeof window.XSLTProcessor === 'function';
    if (forceFallback) Object.defineProperty(window, 'XSLTProcessor', { value: undefined, configurable: true, writable: true });
  }, processor === 'fallback');
  await page.goto('/docbook/docbook-demo.html');
  test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
    'This engine has no native XSLTProcessor; forced fallback is tested separately.');
  const paragraphs = page.locator('.docbook-document ol > li').last().locator(':scope > p');
  await expect(paragraphs.last()).toHaveAttribute('contenteditable', 'true', { timeout: 20000 });
  const original = await page.evaluate(() => document.querySelector<JigsawXML>('jigsaw-xml')!.getCurrentXML());
  const count = await paragraphs.count();
  await paragraphs.last().evaluate(element => {
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
  });
  await page.keyboard.press('Enter');
  await expect(paragraphs).toHaveCount(count + 1);
  await expect(paragraphs.last()).toHaveAttribute('contenteditable', 'true');
  await expect(paragraphs.last()).toBeEmpty();
  expect((await paragraphs.last().boundingBox())!.height).toBeGreaterThan(0);
  expect(await paragraphs.last().evaluate(element => element.contains(document.getSelection()!.anchorNode))).toBe(true);
  const split = await page.evaluate(() => document.querySelector<JigsawXML>('jigsaw-xml')!.getCurrentXML());
  await page.keyboard.type('!');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const saved = await page.locator('#saved-xml').inputValue();
  expect(saved).toContain('<para>!</para>');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await page.evaluate(() => document.querySelector<JigsawXML>('jigsaw-xml')!.getCurrentXML())).toBe(split);
  await expect(paragraphs.last()).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await page.evaluate(() => document.querySelector<JigsawXML>('jigsaw-xml')!.getCurrentXML())).toBe(original);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#saved-xml')).toHaveValue(saved);
  await expect(page.locator('#demo-error')).toBeEmpty();
 });
}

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
      await expect(paragraphs.last()).toHaveAttribute('contenteditable', 'true');
      await page.keyboard.type('!');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      expect(await page.locator('#saved-xml').inputValue()).toContain('schema profile.</p><p>!</p></list-item>');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(paragraphs.last()).toBeEmpty();
      await expect(paragraphs.last()).toHaveAttribute('contenteditable', 'true');
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(paragraphs.last()).toHaveText('!');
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

for (const processor of ['fallback', 'native'] as const) {
 for (const listType of ['order', 'bullet'] as const) {
  for (const kind of ['list item', 'paragraph'] as const) {
   test(`edits a new JATS ${kind} in a ${listType} list using ${processor} XSLT`, async ({ page, baseURL }) => {
    test.setTimeout(60000);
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
    await page.goto('/jats/jats-demo.html');
    test.skip(processor === 'native' && !await page.evaluate(() => window.hadNativeXslt),
      'This engine has no native XSLTProcessor; forced fallback is tested separately.');
    await expect(page.locator('.jats-document ol > li > p').first())
      .toHaveAttribute('contenteditable', 'true', { timeout: 20000 });
    const errors = await page.evaluateHandle(() => {
      const errors: Array<{ phase: string; message: string }> = [];
      document.querySelector<JigsawXML>('jigsaw-xml')!.addEventListener('error', event => errors.push({
        phase: event.detail.phase, message: event.detail.message,
      }));
      return errors;
    });
    if (listType === 'bullet') await page.evaluate(async () => {
      const editor = document.querySelector<JigsawXML>('jigsaw-xml')!;
      const xml = new DOMParser().parseFromString(editor.getCurrentXML(), 'application/xml');
      xml.querySelector('list')!.setAttribute('list-type', 'bullet');
      const ready = new Promise<void>(resolve => editor.addEventListener('ready', () => resolve(), { once: true }));
      editor.xml = new XMLSerializer().serializeToString(xml);
      await ready;
    });
    const list = page.locator(`.jats-document ${listType === 'order' ? 'ol' : 'ul'}`).first();
    const first = list.locator(':scope > li > p').first();
    await expect(first).toHaveAttribute('contenteditable', 'true');
    const original = await page.evaluate(() => document.querySelector<JigsawXML>('jigsaw-xml')!.getCurrentXML());
    const expected = (text: string) => page.evaluate(({ original, kind, text }) => {
      const xml = new DOMParser().parseFromString(original, 'application/xml');
      const item = xml.querySelector('list > list-item')!;
      const paragraph = xml.createElement('p');
      if (text) paragraph.textContent = text;
      if (kind === 'list item') {
        const next = xml.createElement('list-item');
        next.append(paragraph);
        item.after(next);
      } else item.append(paragraph);
      return new XMLSerializer().serializeToString(xml);
    }, { original, kind, text });
    const save = async () => {
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      return page.locator('#saved-xml').inputValue();
    };
    await first.evaluate(element => {
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
    });
    const insert = page.locator('details[data-action="insert"]');
    await insert.locator('summary').click();
    await insert.getByRole('button', {
      name: kind === 'list item' ? 'List item (List)' : 'Paragraph (List item)', exact: true,
    }).click();
    const added = kind === 'list item' ? list.locator(':scope > li').nth(1).locator(':scope > p')
      : list.locator(':scope > li').first().locator(':scope > p').nth(1);
    const caret = () => added.evaluate(element => ({
      inside: element.contains(document.getSelection()!.anchorNode),
      collapsed: document.getSelection()!.isCollapsed, offset: document.getSelection()!.anchorOffset,
    }));
    await expect(added).toHaveCount(1);
    await expect(added).toHaveAttribute('contenteditable', 'true');
    await expect(added).toHaveAttribute('data-jigsaw-placeholder', 'Write a paragraph');
    expect(await caret()).toEqual({ inside: true, collapsed: true, offset: 0 });
    expect((await added.boundingBox())!.height).toBeGreaterThan(0);
    const empty = await page.evaluate(() => document.querySelector<JigsawXML>('jigsaw-xml')!.getCurrentXML());
    expect(empty).toBe(await expected(''));
    await page.keyboard.type('New');
    await expect(added).toHaveText('New');
    const typed = await save();
    expect(typed).toBe(await expected('New'));
    for (let index = 0; index < 3; index++) await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await save()).toBe(empty);
    await expect(added).toHaveAttribute('contenteditable', 'true');
    expect(await caret()).toEqual({ inside: true, collapsed: true, offset: 0 });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await save()).toBe(original);
    for (let index = 0; index < 4; index++) await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(await save()).toBe(typed);
    await expect(added).toHaveText('New');
    expect(await caret()).toEqual({ inside: true, collapsed: true, offset: 3 });
    expect(await errors.jsonValue()).toEqual([]);
    await errors.dispose();
    expect(external).toEqual([]);
    await expect(page.locator('#demo-error')).toBeEmpty();
   });
  }
 }
}
