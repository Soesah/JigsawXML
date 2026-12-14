<script lang="ts" setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useStore } from 'vuex';
import { JigsawState } from '../../store';
import { countDocumentWords } from '../../util/word-count';
import { isText } from '../../document/elements/complex-node-base';
import { blockRoles, inlineRoles, BlockRole, InlineRole } from '../../node-config/node-configuration';
import JigsawIcon from './JigsawIcon.vue';
import JigsawContextActions from './JigsawContextActions.vue';
import logo from '../../assets/front-crafter.svg';
import { version } from '../../../../package.json';
import { ComplexNode } from '../../document/elements/complex-node';

const props = withDefaults(defineProps<{
  theme?: 'system' | 'light' | 'dark';
  spellcheck?: boolean;
  showWordCount?: boolean;
  locale?: 'en' | 'nl';
  contentRevision?: number;
  saveStatus?: 'saving' | 'saved' | 'error' | null;
  projectUrl?: string;
}>(), { theme: 'system', spellcheck: true, showWordCount: false, locale: 'en', contentRevision: 0, saveStatus: null });
const emit = defineEmits<{
  'update:theme': [value: 'system' | 'light' | 'dark'];
  'update:spellcheck': [value: boolean];
  'update:showWordCount': [value: boolean];
  'update:locale': [value: 'en' | 'nl'];
  attributes: [node: ComplexNode];
}>();
const messages = {
  en: { tools: 'Editor tools', menu: 'Editor menu', help: 'Editor help', noHelp: 'No node instructions configured.', insert: 'Insert or delete', about: 'About', aboutTitle: 'About Jigsaw', appVersion: 'Application version', createdBy: 'Created by Front Crafter · Carl Giesberts', github: 'Project on GitHub', save: 'Save', undo: 'Undo', redo: 'Redo', addTo: 'Add to',
    attributes: 'Attributes',
    selectElement: 'Select an element', add: 'Add', remove: 'Remove selected', settings: 'Settings',
    info: 'Document information', appearance: 'Appearance', system: 'System', light: 'Light', dark: 'Dark',
    language: 'Language', spellcheck: 'Spellcheck', liveCount: 'Show word count', close: 'Close',
    words: 'Words', approximate: 'Approximate count', saving: 'Saving', saved: 'Saved', error: 'Save failed',
    find: 'Find and replace', findText: 'Find text', replaceWith: 'Replace with', next: 'Find next',
    replace: 'Replace', replaceAll: 'Replace all', matches: 'matches', replaced: 'replaced',
    matchCase: 'Match case', cannotReplace: 'Replacement was not applied.', searchLimit: 'Search is limited to individual XML text nodes.',
    outline: 'Heading outline', noHeadings: 'No headings', untitled: 'Untitled heading',
    bold: 'Bold', italic: 'Italic', underline: 'Underline', strikethrough: 'Strikethrough', code: 'Inline code',
    superscript: 'Superscript', subscript: 'Subscript', block: 'Block style', paragraph: 'Paragraph',
    heading1: 'Heading 1', heading2: 'Heading 2', heading3: 'Heading 3', heading4: 'Heading 4',
    heading5: 'Heading 5', heading6: 'Heading 6', blockquote: 'Block quote', codeBlock: 'Code block',
    bulletList: 'Bulleted list', orderedList: 'Numbered list' },
  nl: { tools: 'Bewerkingshulpmiddelen', menu: 'Bewerkingsmenu', help: 'Bewerkingshulp', noHelp: 'Geen instructies voor elementen ingesteld.', insert: 'Toevoegen of verwijderen', about: 'Over', aboutTitle: 'Over Jigsaw', appVersion: 'Applicatieversie', createdBy: 'Gemaakt door Front Crafter · Carl Giesberts', github: 'Project op GitHub', save: 'Opslaan', undo: 'Ongedaan maken', redo: 'Opnieuw',
    attributes: 'Attributen',
    addTo: 'Toevoegen aan', selectElement: 'Selecteer een element', add: 'Toevoegen',
    remove: 'Verwijder selectie', settings: 'Instellingen', info: 'Documentinformatie',
    appearance: 'Weergave', system: 'Systeem', light: 'Licht', dark: 'Donker', language: 'Taal',
    spellcheck: 'Spellingcontrole', liveCount: 'Aantal woorden tonen', close: 'Sluiten',
    words: 'Woorden', approximate: 'Geschat aantal', saving: 'Bezig met opslaan', saved: 'Opgeslagen',
    error: 'Opslaan mislukt', find: 'Zoeken en vervangen', findText: 'Zoek tekst', replaceWith: 'Vervang door',
    next: 'Volgende zoeken', replace: 'Vervangen', replaceAll: 'Alles vervangen', matches: 'resultaten',
    replaced: 'vervangen', matchCase: 'Hoofdlettergevoelig', cannotReplace: 'Vervanging is niet toegepast.',
    searchLimit: 'Zoeken is beperkt tot afzonderlijke XML-tekstknopen.', outline: 'Koppenoverzicht',
    noHeadings: 'Geen koppen', untitled: 'Naamloze kop',
    bold: 'Vet', italic: 'Cursief', underline: 'Onderstrepen', strikethrough: 'Doorhalen', code: 'Inline code',
    superscript: 'Superscript', subscript: 'Subscript', block: 'Blokstijl', paragraph: 'Alinea',
    heading1: 'Kop 1', heading2: 'Kop 2', heading3: 'Kop 3', heading4: 'Kop 4',
    heading5: 'Kop 5', heading6: 'Kop 6', blockquote: 'Citaat', codeBlock: 'Codeblok',
    bulletList: 'Opsomming', orderedList: 'Genummerde lijst' },
};
const t = computed(() => messages[props.locale]);
const safeProjectUrl = computed(() => /^https?:\/\//i.test(props.projectUrl ?? '') ? props.projectUrl : null);
const store = useStore();
const state = computed<JigsawState>(() => store.state.jigsaw);
const editor = computed(() => state.value.editor);
const context = computed(() => state.value.context ?? editor.value?.document.root ?? null);
const revision = ref(0);
const selectionRevision = ref(0);
const mappedInline = computed(() => inlineRoles.filter((role) => editor.value?.nodeConfig.getMapping(role)));
const mappedBlocks = computed(() => blockRoles.filter((role) => editor.value?.nodeConfig.getMapping(role)));
const mappedLists = computed(() => (['bulletList', 'orderedList'] as const)
  .filter((role) => editor.value?.nodeConfig.getMapping(role) && editor.value?.nodeConfig.getMapping('listItem')));
const canInline = (role: InlineRole) => {
  void selectionRevision.value;
  void revision.value;
  return editor.value?.canApplyInline(role) ?? false;
};
const inlineActive = (role: InlineRole) => {
  void selectionRevision.value;
  void revision.value;
  return editor.value?.isInlineActive(role) ?? false;
};
const canBlock = (role: BlockRole | 'bulletList' | 'orderedList') => {
  void revision.value;
  return !!editor.value && !!context.value && editor.value.canConvertBlock(role, context.value);
};
const brandMenu = ref<HTMLDetailsElement | null>(null);
const insertMenu = ref<HTMLDetailsElement | null>(null);
const settingsDialog = ref<HTMLDialogElement | null>(null);
const infoDialog = ref<HTMLDialogElement | null>(null);
const helpDialog = ref<HTMLDialogElement | null>(null);
const aboutDialog = ref<HTMLDialogElement | null>(null);
const findDialog = ref<HTMLDialogElement | null>(null);
const openBrandDialog = (dialog: HTMLDialogElement | null) => {
  if (brandMenu.value) brandMenu.value.open = false;
  dialog?.showModal();
};
const closeBrandOnBlur = (event: FocusEvent) => {
  if (!brandMenu.value?.contains(event.relatedTarget as Node | null)) {
    if (brandMenu.value) brandMenu.value.open = false;
  }
};
const closeBrandMenu = () => {
  if (!brandMenu.value?.open) return;
  brandMenu.value.open = false;
  brandMenu.value.querySelector('summary')?.focus();
};
const closeInsertOutside = (event: PointerEvent) => {
  if (!insertMenu.value?.contains(event.target as Node | null) && insertMenu.value) insertMenu.value.open = false;
};
const closeInsertMenu = () => {
  if (!insertMenu.value?.open) return;
  insertMenu.value.open = false;
  insertMenu.value.querySelector('summary')?.focus();
};
const query = ref('');
const replacement = ref('');
const caseSensitive = ref(false);
const currentMatch = ref(0);
const findStatus = ref('');
const update = () => { void nextTick(() => { revision.value++; }); };
const updateSelection = () => { selectionRevision.value++; };
const path = computed(() => context.value?.getPath() ?? []);
const canUndo = computed(() => { void revision.value; return editor.value?.canUndo ?? false; });
const canRedo = computed(() => { void revision.value; return editor.value?.canRedo ?? false; });
const count = computed(() => {
  void revision.value;
  void props.contentRevision;
  return editor.value ? countDocumentWords(editor.value.document.root, props.locale) : { words: 0, approximate: false };
});
const headings = computed(() => {
  void revision.value;
  void props.contentRevision;
  const document = editor.value?.xhtml;
  return document ? Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).map((heading) => ({
    level: heading.localName.toUpperCase(),
    text: heading.textContent?.trim().replace(/\s+/g, ' ') ?? '',
  })) : [];
});
const matches = computed(() => {
  void revision.value;
  void props.contentRevision;
  return editor.value?.findText(query.value, { caseSensitive: caseSensitive.value }) ?? [];
});
const matchContext = computed(() => {
  const match = matches.value[currentMatch.value];
  if (!match || !editor.value) return null;
  const node = editor.value.document.getComplexNode(match.nodeId);
  const text = node?.childNodes[match.textIndex];
  if (!node || !text || !isText(text)) return null;
  return {
    path: node.getPath().map((part) => editor.value?.nodeConfig.getNodePrettyName(part.name) ?? part.name).join(' / '),
    before: text.value.slice(Math.max(0, match.start - 40), match.start),
    match: text.value.slice(match.start, match.end),
    after: text.value.slice(match.end, match.end + 40),
  };
});
watch([query, caseSensitive], () => { currentMatch.value = 0; findStatus.value = ''; });
watch(matches, (found) => {
  if (currentMatch.value >= found.length) currentMatch.value = 0;
});
onMounted(() => {
  document.addEventListener('pointerdown', closeInsertOutside);
  editor.value?.on('changedHistory', update);
  editor.value?.on('changedDocument', update);
  editor.value?.on('changedSelection', updateSelection);
});
onUnmounted(() => {
  document.removeEventListener('pointerdown', closeInsertOutside);
  editor.value?.off('changedHistory', update);
  editor.value?.off('changedDocument', update);
  editor.value?.off('changedSelection', updateSelection);
});
const changeBlock = (event: Event) => {
  const select = event.target as HTMLSelectElement;
  if (select.value && context.value) editor.value?.convertBlock(select.value as BlockRole, context.value);
  select.value = '';
};
const findNext = () => {
  if (!matches.value.length) return;
  currentMatch.value = (currentMatch.value + 1) % matches.value.length;
  findStatus.value = '';
};
const replaceCurrent = () => {
  const match = matches.value[currentMatch.value];
  if (!match || !editor.value?.replaceText(match, replacement.value)) {
    findStatus.value = t.value.cannotReplace;
    return;
  }
  currentMatch.value = 0;
  revision.value++;
  findStatus.value = `1 ${t.value.replaced}`;
};
const replaceAll = () => {
  const total = editor.value?.replaceAllText(query.value, replacement.value, { caseSensitive: caseSensitive.value }) ?? 0;
  currentMatch.value = 0;
  revision.value++;
  findStatus.value = total ? `${total} ${t.value.replaced}` : t.value.cannotReplace;
};
</script>
<template>
  <nav class="toolbar" :aria-label="t.tools">
    <details ref="brandMenu" class="brand-wrap" @focusout="closeBrandOnBlur"
      @keydown.esc.stop.prevent="closeBrandMenu">
      <summary :aria-label="t.menu" :title="t.menu"><img :src="logo" alt="" width="28" height="28"></summary>
      <div class="brand-menu">
        <button type="button" @click="openBrandDialog(settingsDialog)"><JigsawIcon name="settings" />{{ t.settings }}</button>
        <button type="button" @click="openBrandDialog(helpDialog)"><JigsawIcon name="help" />{{ t.help }}</button>
        <button type="button" @click="openBrandDialog(infoDialog)"><JigsawIcon name="info" />{{ t.info }}</button>
        <button type="button" @click="openBrandDialog(aboutDialog)"><JigsawIcon name="about" />{{ t.about }}</button>
      </div>
    </details>
    <div v-if="mappedInline.length" class="toolbar-group">
      <button v-for="role in mappedInline" :key="role" type="button" :aria-label="t[role]" :title="t[role]"
        :aria-pressed="inlineActive(role)" :disabled="!canInline(role)" @mousedown.prevent
        @click="editor?.applyInline(role)"><JigsawIcon :name="role" /></button>
    </div>
    <div v-if="mappedBlocks.length || mappedLists.length" class="toolbar-group">
      <select v-if="mappedBlocks.length" :aria-label="t.block" :title="t.block" @change="changeBlock">
        <option value="">{{ t.block }}</option>
        <option v-for="role in mappedBlocks" :key="role" :value="role" :disabled="!canBlock(role)">{{ t[role] }}</option>
      </select>
      <button v-for="role in mappedLists" :key="role" type="button" :aria-label="t[role]" :title="t[role]"
        :disabled="!canBlock(role)" @mousedown.prevent @click="context && editor?.convertBlock(role, context)">
        <JigsawIcon :name="role" />
      </button>
    </div>
    <div class="toolbar-group">
      <button type="button" :aria-label="t.undo" :title="t.undo" :disabled="!canUndo" @click="editor?.undo()"><JigsawIcon name="undo" /></button>
      <button type="button" :aria-label="t.redo" :title="t.redo" :disabled="!canRedo" @click="editor?.redo()"><JigsawIcon name="redo" /></button>
    </div>
    <div class="toolbar-group">
      <button type="button" :aria-label="t.attributes" :title="t.attributes" :disabled="!context"
        @mousedown.prevent @click="context && emit('attributes', context)"><JigsawIcon name="attributes" /></button>
      <details ref="insertMenu" class="insert-menu" @mousedown.prevent
        @focusout="!insertMenu?.contains(($event as FocusEvent).relatedTarget as Node | null) && (insertMenu!.open = false)"
        @keydown.esc.stop.prevent="closeInsertMenu">
        <summary :title="t.insert"><JigsawIcon name="insert" /> {{ t.insert }}</summary>
        <div class="insert-popup">
          <section v-for="item in path" :key="item.uuid">
            <strong>{{ editor?.nodeConfig.getNodePrettyName(item.name) }}</strong>
            <JigsawContextActions v-if="editor" :editor="editor" :node="item" :revision="revision" :locale="locale"
              @attributes="emit('attributes', $event)" @done="insertMenu!.open = false" />
          </section>
        </div>
      </details>
    </div>
    <div class="toolbar-group">
      <button type="button" :aria-label="t.find" :title="t.find" @click="findDialog?.showModal()"><JigsawIcon name="search" /></button>
    </div>
    <button class="save" type="button" :title="t.save" @click="editor?.save()"><JigsawIcon name="save" /> {{ t.save }}</button>
  </nav>
  <p v-if="showWordCount" class="live-count">{{ t.words }}: {{ count.words.toLocaleString(locale) }}<span v-if="count.approximate"> ({{ t.approximate }})</span></p>
  <p v-if="saveStatus" class="save-status" role="status">{{ t[saveStatus] }}</p>
  <dialog ref="settingsDialog" :aria-label="t.settings">
    <div class="dialog-header"><h3>{{ t.settings }}</h3><button type="button" :aria-label="t.close" @click="settingsDialog?.close()">×</button></div>
    <form @submit.prevent>
      <label>{{ t.appearance }}
        <select :value="theme" @change="emit('update:theme', ($event.target as HTMLSelectElement).value as 'system' | 'light' | 'dark')">
          <option value="system">{{ t.system }}</option><option value="light">{{ t.light }}</option><option value="dark">{{ t.dark }}</option>
        </select>
      </label>
      <label>{{ t.language }}
        <select :value="locale" @change="emit('update:locale', ($event.target as HTMLSelectElement).value as 'en' | 'nl')">
          <option value="en" lang="en">English</option><option value="nl" lang="nl">Nederlands</option>
        </select>
      </label>
      <label class="checkbox"><input type="checkbox" :checked="spellcheck" @change="emit('update:spellcheck', ($event.target as HTMLInputElement).checked)"> {{ t.spellcheck }}</label>
      <label class="checkbox"><input type="checkbox" :checked="showWordCount" @change="emit('update:showWordCount', ($event.target as HTMLInputElement).checked)"> {{ t.liveCount }}</label>
    </form>
  </dialog>
  <dialog ref="infoDialog" :aria-label="t.info">
    <div class="dialog-header"><h3>{{ t.info }}</h3><button type="button" :aria-label="t.close" @click="infoDialog?.close()">×</button></div>
    <p>{{ t.words }}: {{ count.words.toLocaleString(locale) }}</p>
    <p v-if="count.approximate">{{ t.approximate }}</p>
    <h4>{{ t.outline }}</h4>
    <p v-if="!headings.length">{{ t.noHeadings }}</p>
    <ol v-else><li v-for="(heading, index) in headings" :key="index"><b>{{ heading.level }}</b> {{ heading.text || t.untitled }}</li></ol>
  </dialog>
  <dialog ref="helpDialog" :aria-label="t.help">
    <div class="dialog-header"><h3>{{ t.help }}</h3><button type="button" :aria-label="t.close" @click="helpDialog?.close()">×</button></div>
    <p v-if="!editor?.nodeConfig.getNodeHelp().length">{{ t.noHelp }}</p>
    <dl v-else><template v-for="node in editor?.nodeConfig.getNodeHelp()" :key="node.node">
      <dt>{{ node.name }}</dt><dd>{{ node.help }}</dd>
    </template></dl>
  </dialog>
  <dialog ref="aboutDialog" :aria-label="t.aboutTitle">
    <div class="about-content">
      <button type="button" class="about-close" :aria-label="t.close" @click="aboutDialog?.close()">×</button>
      <div class="about-brand">
        <img :src="logo" alt="Front Crafter" width="56" height="56">
        <div><h3>{{ t.aboutTitle }}</h3><span class="about-version">{{ t.appVersion }} {{ version }}</span></div>
      </div>
      <p>{{ t.createdBy }}</p>
      <a v-if="safeProjectUrl" :href="safeProjectUrl" target="_blank" rel="noopener noreferrer">{{ t.github }}</a>
    </div>
  </dialog>
  <dialog ref="findDialog" :aria-label="t.find">
    <div class="dialog-header"><h3>{{ t.find }}</h3><button type="button" :aria-label="t.close" @click="findDialog?.close()">×</button></div>
    <form @submit.prevent="findNext">
      <label>{{ t.findText }}<input v-model="query" type="text" autofocus></label>
      <label>{{ t.replaceWith }}<input v-model="replacement" type="text"></label>
      <label class="checkbox"><input v-model="caseSensitive" type="checkbox"> {{ t.matchCase }}</label>
      <p class="search-hint">{{ t.searchLimit }}</p>
      <p role="status" aria-live="polite">{{ matches.length }} {{ t.matches }}<template v-if="matches.length"> ({{ currentMatch + 1 }} / {{ matches.length }})</template><template v-if="findStatus"> — {{ findStatus }}</template></p>
      <div v-if="matchContext" class="match-preview"><small>{{ matchContext.path }}</small><br>{{ matchContext.before }}<mark>{{ matchContext.match }}</mark>{{ matchContext.after }}</div>
      <div class="dialog-buttons">
        <button type="submit" class="primary" :disabled="matches.length < 2">{{ t.next }}</button>
        <button type="button" :disabled="!matches.length" @click="replaceCurrent">{{ t.replace }}</button>
        <button type="button" :disabled="!matches.length" @click="replaceAll">{{ t.replaceAll }}</button>
      </div>
    </form>
  </dialog>
</template>
<style scoped>
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 6px;
  border-bottom: 1px solid var(--border-subtle); background: var(--surface); }
.toolbar-group { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; max-width: 100%; }
.toolbar-group + .toolbar-group { border-inline-start: 1px solid var(--border-subtle); margin-inline-start: 4px; padding-inline-start: 6px; }
.brand-wrap { position: relative; margin-inline-end: 6px; }
.brand-wrap summary { display: flex; padding: 2px; border-radius: 5px; cursor: pointer; list-style: none; }
.brand-wrap summary::-webkit-details-marker { display: none; }
.brand-wrap summary:hover { background: var(--hover); }
.brand-wrap summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.brand-menu { position: absolute; z-index: 10; top: 100%; inset-inline-start: 0;
  min-width: min(190px, calc(100vw - 1rem)); padding: 4px; border: 1px solid var(--border-subtle);
  border-radius: 6px; background: var(--background); box-shadow: 0 4px 12px rgb(0 0 0 / 30%); }
.toolbar .brand-menu button { display: flex; justify-content: flex-start; gap: 8px; width: 100%; text-align: start; }
.insert-menu { position: relative; }
.insert-menu summary { display: flex; align-items: center; gap: 4px; padding: 4px 6px; border-radius: 5px; cursor: pointer; list-style: none; }
.insert-menu summary::-webkit-details-marker { display: none; }
.insert-menu summary:hover { background: var(--hover); }
.insert-menu summary:focus-visible { outline: 2px solid var(--accent); }
.insert-popup { position: absolute; z-index: 10; top: 100%; inset-inline-start: 0; min-width: 190px;
  max-height: min(60vh, 32rem); overflow: auto; padding: 4px; border: 1px solid var(--border-subtle);
  border-radius: 6px; background: var(--background); box-shadow: 0 4px 12px rgb(0 0 0 / 30%); }
.insert-popup strong { display: block; padding: 6px 8px 2px; color: var(--muted-text); }
dt { font-weight: 600; } dd { margin: 0 0 1em; white-space: pre-wrap; }
.about-content { position: relative; display: grid; gap: 10px; }
.about-content p { margin: 0; }
.about-close { position: absolute; inset-block-start: 0; inset-inline-end: 0; font-size: 22px; line-height: 1; }
.about-brand { display: flex; align-items: center; gap: 14px; padding-inline-end: 40px; }
.about-brand h3 { margin: 0 0 4px; }
.about-version { padding: 1px 10px; border: 1px solid var(--border-subtle); border-radius: 999px;
  font-size: .85em; color: var(--muted-text); }
.about-content a { color: var(--accent); }
button, select, input { font: inherit; }
button { min-height: 32px; border: 1px solid transparent; border-radius: 5px; padding: 4px 8px; color: inherit; background: transparent; cursor: pointer; }
.toolbar button { display: inline-flex; align-items: center; justify-content: center; min-width: 32px; padding: 4px 6px; }
button:hover:not(:disabled) { background: var(--hover); }
button[aria-pressed="true"] { background: var(--selected); border-color: var(--selected-border); }
button:disabled { opacity: .42; cursor: not-allowed; }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
svg { width: 18px; height: 18px; display: block; flex: none; }
.insert-label { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
select { max-width: 100%; padding: 4px 8px; border: 1px solid var(--input-border); border-radius: 5px; color: var(--input-foreground); background: var(--input-background); color-scheme: light; }
.toolbar .save { margin-inline-start: auto; gap: 4px; color: white; background: var(--confirm); border-color: var(--confirm); }
.toolbar .save:hover { background: var(--confirm-hover); }
.live-count, .save-status { margin: 0; padding: 4px 10px; color: var(--muted-text); }
dialog { min-width: min(420px, calc(100vw - 2rem)); max-width: min(28rem, calc(100vw - 2rem));
  border: 1px solid var(--border); border-radius: 8px; padding: 20px; color: var(--foreground); background: var(--background); }
dialog::backdrop { background: #0007; }
.dialog-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--border-subtle); }
.dialog-header h3 { margin: 0; }
.dialog-header button { font-size: 22px; width: 32px; line-height: 1; }
form { display: grid; gap: 10px; margin-top: 10px; }
form label:not(.checkbox) { display: grid; gap: 4px; }
form select, form input[type="text"] { width: 100%; box-sizing: border-box; padding: 8px; border: 1px solid var(--input-border); border-radius: 5px; color: var(--input-foreground); background: var(--input-background); color-scheme: light; }
.checkbox { display: flex; align-items: center; gap: 8px; }
.search-hint { margin: 0; color: var(--muted-text); }
.match-preview { padding: 8px; border: 1px solid var(--border-subtle); border-radius: 5px; overflow-wrap: anywhere; }
.match-preview small { color: var(--muted-text); }
.dialog-buttons { display: flex; flex-wrap: wrap; gap: 8px; }
.dialog-buttons button { flex: 1 1 7rem; border-color: var(--border); }
.dialog-buttons .primary { color: white; background: var(--confirm); border-color: var(--confirm); }
</style>
