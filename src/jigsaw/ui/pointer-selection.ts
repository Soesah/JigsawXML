import type { JigsawEditor } from '../jigsaw-editor';

type Point = { node: Node; offset: number };
const highlightName = 'jigsaw-cross-selection';
let highlightOwner: PointerSelection | null = null;

export class PointerSelection {
  private anchor: Point | null = null;
  private focus: Point | null = null;
  private crossing = false;
  private frame = 0;
  private releaseTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly content: HTMLElement, private readonly editor: JigsawEditor) {
    content.addEventListener('mousedown', this.down);
    document.addEventListener('mousemove', this.move, true);
    document.addEventListener('mouseup', this.up, true);
    document.addEventListener('dragstart', this.cancel, true);
    document.addEventListener('selectionchange', this.highlight);
  }

  dispose(): void {
    this.content.removeEventListener('mousedown', this.down);
    document.removeEventListener('mousemove', this.move, true);
    document.removeEventListener('mouseup', this.up, true);
    document.removeEventListener('dragstart', this.cancel, true);
    document.removeEventListener('selectionchange', this.highlight);
    this.cancel();
    if (highlightOwner === this) {
      CSS.highlights?.delete(highlightName);
      highlightOwner = null;
    }
  }

  private point(event: MouseEvent): Point | null {
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!target || !this.content.contains(target) ||
        target.closest('[data-jigsaw-attribute-owner], input, textarea, select, button')) return null;
    const position = document.caretPositionFromPoint?.(event.clientX, event.clientY);
    const fallback = position ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const node = position?.offsetNode ?? fallback?.startContainer;
    const offset = position?.offset ?? fallback?.startOffset;
    if (!node || offset === undefined || !this.content.contains(node)) return null;
    const element = node instanceof Element ? node : node.parentElement;
    return element?.closest('[data-editor-node-id][contenteditable="true"]') ? { node, offset } : null;
  }

  private range(): Range | null {
    if (!this.anchor?.node.isConnected || !this.focus?.node.isConnected) return null;
    const length = (node: Node) => node.nodeType === Node.TEXT_NODE
      ? node.textContent?.length ?? 0 : node.childNodes.length;
    if (this.anchor.offset > length(this.anchor.node) || this.focus.offset > length(this.focus.node)) return null;
    const range = document.createRange();
    range.setStart(this.anchor.node, this.anchor.offset);
    range.setEnd(this.focus.node, this.focus.offset);
    if (range.collapsed && (this.anchor.node !== this.focus.node || this.anchor.offset !== this.focus.offset)) {
      range.setStart(this.focus.node, this.focus.offset);
      range.setEnd(this.anchor.node, this.anchor.offset);
    }
    return range;
  }

  private apply = (): void => {
    this.frame = 0;
    const range = this.range();
    if (!range || !this.editor.canSelectAcrossBlocks(range)) return;
    this.crossing = true;
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    this.highlight();
  };

  private down = (event: MouseEvent): void => {
    this.cancel();
    if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.detail !== 1) return;
    this.anchor = this.point(event);
  };

  private move = (event: MouseEvent): void => {
    if (!this.anchor || !(event.buttons & 1)) return;
    this.focus = this.point(event);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.apply);
  };

  private up = (event: MouseEvent): void => {
    if (!this.anchor) return;
    this.focus = this.point(event);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.releaseTimer = setTimeout(() => {
      this.releaseTimer = null;
      this.apply();
      this.anchor = null;
      this.focus = null;
      this.crossing = false;
      this.highlight();
    });
  };

  private cancel = (): void => {
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.releaseTimer !== null) clearTimeout(this.releaseTimer);
    this.frame = 0;
    this.releaseTimer = null;
    this.anchor = null;
    this.focus = null;
    this.crossing = false;
  };

  private highlight = (): void => {
    if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight === 'undefined') return;
    const selection = document.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (range && this.content.contains(range.startContainer) && this.content.contains(range.endContainer) &&
        this.editor.canSelectAcrossBlocks(range)) {
      CSS.highlights.set(highlightName, new Highlight(range));
      highlightOwner = this;
    } else if (highlightOwner === this && !this.crossing) {
      CSS.highlights.delete(highlightName);
      highlightOwner = null;
    }
  };
}
