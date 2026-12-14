import '../index';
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

async function load(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load ${url}: ${response.status}`);
  return response.text();
}

void Promise.all([
  load('/jigsaw-demo-recipe.xml'), load('/recipe.xsd'), load('/recipe.xsl'), load('/config.json'),
]).then(([xml, schema, stylesheet, config]) => {
  editor.xml = xml;
  editor.schema = schema;
  editor.stylesheet = stylesheet;
  editor.config = JSON.parse(config);
}).catch((reason: unknown) => {
  error.textContent = reason instanceof Error ? reason.message : String(reason);
});
