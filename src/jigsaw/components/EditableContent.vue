<script lang="ts">
import { cloneVNode, defineComponent, h, nextTick } from 'vue';
import { JigsawState } from '../store';
import { mapState } from 'vuex';
import { JigsawEditor } from '../jigsaw';
import { EditorEvent } from '../core/event-emitter';
import { VNodeRenderer } from '../renderer/vnode-renderer';

export default defineComponent({
  name: 'EditableContent',
  emits: ['edit-attribute'],
  props: { locale: { type: String, default: 'en' } },
  data: () => ({ revision: 0 }),
  computed: {
    ...mapState('jigsaw', {
      editor: (state: any) => (state as JigsawState).editor as JigsawEditor,
    }),
  },
  mounted() {
    document.addEventListener('selectionchange', this.onSelectionChange);
    this.editor.on('changedDocument', this.onDocumentChange);
  },
  beforeUnmount() {
    document.removeEventListener('selectionchange', this.onSelectionChange);
    this.editor.off('changedDocument', this.onDocumentChange);
  },
  render() {
    void this.revision;
    try {
      const renderer = new VNodeRenderer(this.editor.document);
      const xhtml = this.editor.getXHTML();
      return cloneVNode(
        renderer.nodeToVNode(xhtml.documentElement,
          this.editor.handleDomEvent.bind(this.editor),
          this.editor.handleInput.bind(this.editor),
          this.editor.handlePaste.bind(this.editor),
          {
            beforeInput: this.editor.handleBeforeInput.bind(this.editor),
            compositionStart: this.editor.handleCompositionStart.bind(this.editor),
            compositionEnd: this.editor.handleCompositionEnd.bind(this.editor),
            editAttribute: (node, field) => this.$emit('edit-attribute', node, field),
            attributeLabel: (node, field) => `${this.locale === 'nl' ? 'Bewerk' : 'Edit'} ${
              this.editor.nodeConfig.getAttributePrettyName(node.name, node.namespaceURI,
                field.name, field.namespaceURI, field.qualifiedName)}`,
          }),
        { key: this.revision },
      );
    } catch (reason) {
      console.error('Jigsaw rendering failed', reason);
      return h('div', { role: 'alert' }, `Editor rendering failed: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  },
  methods: {
    onSelectionChange(event: Event) {
      this.editor.handleSelectionChange(event);
    },
    onDocumentChange(event: EditorEvent) {
      this.revision++;
      const { id, offset, selectionEnd, caretBoundary } = event.data;
      nextTick(() => {
        const element = Array.from(document.querySelectorAll('[data-editor-node-id]'))
          .find((el) => el.getAttribute('data-editor-node-id') === id);
        if (!(element instanceof HTMLElement)) return;
        element.focus();
        const range = document.createRange();
        if (caretBoundary) {
          const anchor = Array.from(element.children)
            .find((child) => child.getAttribute('data-editor-node-id') === caretBoundary.id);
          if (anchor) {
            const text = document.createTextNode('');
            element.insertBefore(text, caretBoundary.side === 'before' ? anchor : anchor.nextSibling);
            range.setStart(text, 0);
            range.collapse(true);
            const selection = document.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
            return;
          }
        }
        const pointAt = (position: number, preferNext = false): [Node, number] => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          let text = walker.nextNode();
          let last: Node | null = null;
          let remaining = Math.max(0, position);
          while (text) {
            const length = text.textContent?.length ?? 0;
            if (remaining < length || (remaining === length && !preferNext)) return [text, remaining];
            if (remaining === length) {
              const next = walker.nextNode();
              return next ? [next, 0] : [text, length];
            }
            remaining -= length;
            last = text;
            text = walker.nextNode();
          }
          return last ? [last, last.textContent?.length ?? 0] : [element, 0];
        };
        const [startNode, startOffset] = pointAt(offset, selectionEnd !== undefined && selectionEnd > offset);
        const [endNode, endOffset] = pointAt(selectionEnd ?? offset);
        range.setStart(startNode, startOffset);
        range.setEnd(endNode, endOffset);
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      });
    },
  },
});
</script>

<style scoped>
*[contentEditable='true']:focus {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
*[data-jigsaw-edit-attribute][role='button'] { cursor: pointer; border-radius: 2px; }
*[data-jigsaw-edit-attribute][role='button']:hover,
*[data-jigsaw-edit-attribute][role='button']:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
