import '../src/jigsaw/index';
import './demo.less';

const editor = document.querySelector('jigsaw-xml');
const saved = document.querySelector<HTMLTextAreaElement>('#saved-xml');
const section = document.querySelector<HTMLElement>('#saved-section');
const error = document.querySelector<HTMLElement>('#demo-error');
if (!editor || !saved || !section || !error) throw new Error('Demo markup is incomplete.');

editor.addEventListener('save', (event) => {
  saved.value = event.detail.xml;
  section.hidden = false;
});
editor.addEventListener('error', (event) => {
  if (event.detail.phase === 'edit') return;
  error.textContent = event.detail.message;
});

editor.addEventListener('ready', () => { error.textContent = ''; });
const slugify = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
editor.changeHooks = [{
  element: { name: 'recipe' },
  child: { name: 'title' },
  apply: ({ before, after }) => {
    const slug = before.element.attributes.find(attribute => attribute.name === 'slug' && attribute.namespaceURI === null);
    if (!slug || slug.value !== slugify(before.child.text)) return [];
    return [{ type: 'setAttribute', name: 'slug', value: slugify(after.child.text) }];
  },
}];
editor.xmlUrl = './jigsaw-demo-recipe.xml';
editor.schemaUrl = './recipe.xsd';
editor.stylesheetUrl = './recipe.xsl';
editor.configUrl = './config.json';
