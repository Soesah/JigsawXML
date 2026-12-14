<script lang="ts">
import { cloneVNode, defineComponent, h, nextTick } from 'vue';
import { JigsawState } from '../store';
import { mapState } from 'vuex';
import { JigsawEditor } from '../jigsaw';
import { EditorEvent } from '../core/event-emitter';

export default defineComponent({
  name: 'EditableContent',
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
      const renderer = this.editor.getRenderer();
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
      const { id, offset } = event.data;
      nextTick(() => {
        const element = Array.from(document.querySelectorAll('[data-editor-node-id]'))
          .find((el) => el.getAttribute('data-editor-node-id') === id);
        if (!(element instanceof HTMLElement)) return;
        element.focus();
        const range = document.createRange();
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let text = walker.nextNode();
        let remaining = offset;
        while (text && remaining > (text.textContent?.length ?? 0)) {
          remaining -= text.textContent?.length ?? 0;
          text = walker.nextNode();
        }
        if (text) range.setStart(text, remaining);
        else range.selectNodeContents(element);
        if (!text) range.collapse(false);
        range.collapse(true);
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
  outline: none;
  background-color: rgba(255, 250, 205, 0.5);
}
</style>
