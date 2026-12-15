import '../../src/jigsaw/index';

const editor = document.querySelector('jigsaw-xml');
const saved = document.querySelector<HTMLTextAreaElement>('#saved-xml');
const section = document.querySelector<HTMLElement>('#saved-section');
const error = document.querySelector<HTMLElement>('#demo-error');
if (!editor || !saved || !section || !error) throw new Error('Demo markup is incomplete.');

editor.addEventListener('save', event => {
  saved.value = event.detail.xml;
  section.hidden = false;
});
editor.addEventListener('error', event => {
  if (event.detail.phase !== 'edit') error.textContent = event.detail.message;
});
editor.addEventListener('ready', () => { error.textContent = ''; });
editor.configUrl = './config.json';
editor.xmlUrl = './topic.xml';
editor.schemaUrl = './oasis-dita-1.3/base/xsd/basetopic.xsd';
editor.stylesheetUrl = './topic.xsl';
