import { HTTPService } from './services/http.service';
import { VNodeRenderer } from './renderer/vnode-renderer';
import { EventEmitter } from './core/event-emitter';
import { ComplexDocument } from './document/complex-document';
import {
  NodeConfiguration,
  NodeConfig,
} from './node-config/node-configuration';
import { DOMSelection } from './selection/selection';
import { KeyUtil } from './util/key.util';
import { EditTextCommand } from './document/commands/edit-text.command';
import { ComplexNode, ComplexNodes } from './document/elements/complex-node';
import { ComplexText } from './document/elements/complex-text';
import { isElement, isText } from './document/elements/complex-node-base';
import { ComplexAttribute } from './document/elements/complex-attribute';

export class JigsawEditor extends EventEmitter {
  public document!: ComplexDocument;
  public nodeConfig!: NodeConfiguration;
  public enrichedXSL!: Document;
  public xhtml!: Document;
  public renderer!: VNodeRenderer;
  public readonly ready: Promise<void>;

  private http: HTTPService = new HTTPService();

  constructor(
    file: string,
    stylesheet: string,
    schema: string,
    config: string,
  ) {
    super();
    this.ready = this.load(file, stylesheet, schema, config);
  }

  public getPath() {
    return [this.document.root];
  }

  public getXHTML(): Document {
    if (this.enrichedXSL && this.document) {
      const processor = new XSLTProcessor();

      processor.importStylesheet(this.enrichedXSL);
      this.xhtml = processor.transformToDocument(this.document.getXML(true));

      return this.xhtml;
    } else {
      throw new Error('Error transforming XHTML');
    }
  }

  public getRenderer(): VNodeRenderer {
    if (this.document) {
      return new VNodeRenderer(this.document);
    } else {
      throw new Error('Jigsaw Renderer unable to initialize');
    }
  }

  public handleSelectionChange(evt: Event) {
    const selection = new DOMSelection(document.getSelection());

    this.emit('changedSelection', selection);

    const el = selection.getNode();
    if (el && el !== document) {
      const id = (el as Element).closest?.('[data-editor-node-id]')?.getAttribute('data-editor-node-id');
      if (id) {
        const node = this.document.getComplexNode(id);
        this.emit('changedFocus', node);

        return;
      }
    }

    this.emit('changedFocus', null);
  }

  public handleDomEvent(evt: KeyboardEvent) {
    const el = evt.currentTarget as HTMLElement;
    const key = evt.keyCode || ({ Enter: KeyUtil.EnterKey, Backspace: KeyUtil.BackspaceKey,
      Delete: KeyUtil.DeleteKey, Tab: KeyUtil.TabKey } as Record<string, number>)[evt.key];
    const id = el.getAttribute('data-editor-node-id');
    if (!id) return;
    evt.stopPropagation();
    const node = this.document.getComplexNode(id);
    this.emit('changedFocus', node);
    if (key === KeyUtil.TabKey) return;
    if (![KeyUtil.EnterKey, KeyUtil.BackspaceKey, KeyUtil.DeleteKey].includes(key)) return;
    const selection = document.getSelection();
    if (!selection || !selection.rangeCount) {
      if (key === KeyUtil.EnterKey) evt.preventDefault();
      return;
    }
    if (!selection.isCollapsed && key !== KeyUtil.EnterKey) return;
    const range = selection.getRangeAt(0);
    if (!el.contains(range.startContainer) && range.startContainer !== el) return;
    if (key === KeyUtil.EnterKey) {
      evt.preventDefault();
    }
    let target: Element | null = el;
    while (target) {
      const targetId = target.getAttribute('data-editor-node-id');
      if (!targetId) break;
      if (!target.contains(range.endContainer) && target !== range.endContainer) {
        target = target.parentElement?.closest('[data-editor-node-id]') ?? null;
        continue;
      }
      const candidate = this.document.getComplexNode(targetId);
      const prefix = range.cloneRange();
      prefix.selectNodeContents(target);
      prefix.setEnd(range.startContainer, range.startOffset);
      const offset = prefix.toString().length;
      if (target.textContent !== this.textValue(candidate)) break;
      if (key === KeyUtil.EnterKey) {
        prefix.setEnd(range.endContainer, range.endOffset);
        if (this.splitTextNode(candidate, offset, prefix.toString().length)) return;
      } else {
        const previous = key === KeyUtil.BackspaceKey;
        if (offset !== (previous ? 0 : this.textValue(candidate).length)) return;
        if (this.mergeTextNode(candidate, previous)) {
          evt.preventDefault();
          return;
        }
      }
      target = target.parentElement?.closest('[data-editor-node-id]') ?? null;
    }
    if (key !== KeyUtil.EnterKey) evt.preventDefault();
  }

  public handleInput(evt: Event) {
    evt.stopPropagation();
    const el = evt.currentTarget as HTMLElement;
    const id = el.getAttribute('data-editor-node-id');
    if (!id) return;
    const node = this.document.getComplexNode(id);
    const updates: Array<{ node: ComplexNode; children: Array<string | ComplexNode> }> = [];
    const collect = (model: ComplexNode, dom: Element): boolean => {
      const elements = model.childNodes.filter(isElement);
      const children: Array<string | ComplexNode> = [];
      let elementIndex = 0;
      let text = '';
      const flush = () => { if (text) children.push(text); text = ''; };
      for (const child of Array.from(dom.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          text += child.textContent ?? '';
        } else if (child instanceof Element && child.tagName === 'BR' && dom.childNodes.length === 1) {
          continue;
        } else if (child instanceof Element) {
          const index = elements.findIndex((element, i) =>
            i >= elementIndex && child.getAttribute('data-editor-node-id') === element.uuid,
          );
          if (index < 0) return false;
          flush();
          const element = elements[index];
          elementIndex = index + 1;
          if (!collect(element, child)) return false;
          children.push(element);
        } else return false;
      }
      flush();
      const remaining = children.filter((child): child is ComplexNode => child instanceof ComplexNode);
      if (remaining.length !== elements.length && !model.acceptsChildren(remaining)) return false;
      updates.push({ node: model, children });
      return true;
    };
    if (!collect(node, el)) {
      this.emit('changedDocument', { id, offset: 0 });
      throw new Error('Unsupported edit would change the document structure');
    }
    const command = new EditTextCommand();
    updates.forEach((update) => {
      const existing = update.node.childNodes.filter(isText);
      let index = 0;
      const children: ComplexNodes[] = update.children.map((child) => {
        if (typeof child !== 'string') return child;
        const text = existing[index++] ?? new ComplexText('', update.node, 0);
        command.execute(text, this.document, child);
        return text;
      });
      update.node.setChildNodes(children);
    });
  }

  private textValue(node: ComplexNode): string {
    return node.childNodes.map((child) =>
      isText(child) ? child.value : this.textValue(child),
    ).join('');
  }

  private cloneNode(node: ComplexNode, parent: ComplexNode): ComplexNode {
    const copy = new ComplexNode(node.name, parent, node.schema, node.index);
    copy.uuid = node.uuid;
    copy.setAttributes(node.attributes.map((attr) => new ComplexAttribute(attr.name, attr.value, attr.schema)));
    copy.setChildNodes(node.childNodes.map((child) => isText(child)
      ? new ComplexText(child.value, copy, child.index)
      : this.cloneNode(child, copy)));
    return copy;
  }

  private splitChildren(node: ComplexNode, offset: number): [ComplexNodes[], ComplexNodes[]] | null {
    const left: ComplexNodes[] = [];
    const right: ComplexNodes[] = [];
    let remaining = offset;
    for (const child of node.childNodes) {
      const length = isText(child) ? child.value.length : this.textValue(child).length;
      if (isText(child)) {
        const split = Math.max(0, Math.min(remaining, length));
        if (split) left.push(new ComplexText(child.value.slice(0, split), node, 0));
        if (split < length) right.push(new ComplexText(child.value.slice(split), node, 0));
      } else if (remaining <= 0) {
        right.push(this.cloneNode(child, node));
      } else if (remaining >= length) {
        left.push(this.cloneNode(child, node));
      } else {
        if (child.hasAttributes) return null;
        const halves = this.splitChildren(child, remaining);
        if (!halves || !child.acceptsChildren(halves[0]) || !child.acceptsChildren(halves[1])) return null;
        const first = new ComplexNode(child.name, node, child.schema, 0);
        first.uuid = child.uuid;
        first.setChildNodes(halves[0]);
        const second = new ComplexNode(child.name, node, child.schema, 0);
        second.setChildNodes(halves[1]);
        left.push(first);
        right.push(second);
      }
      remaining -= length;
    }
    return [left, right];
  }

  private splitTextNode(node: ComplexNode, start: number, end: number): boolean {
    const parent = node.parentNode;
    if (!parent || parent.mixed || !node.mixed || node.hasAttributes) return false;
    const tail = this.splitChildren(node, end);
    if (!tail) return false;
    const prefix = new ComplexNode(node.name, null, node.schema, 0);
    prefix.setChildNodes(tail[0]);
    const head = this.splitChildren(prefix, start);
    if (!head || !node.acceptsChildren(head[0]) || !node.acceptsChildren(tail[1])) return false;
    const next = new ComplexNode(node.name, parent, node.schema, node.index + 1);
    const children = [...parent.childNodes];
    children.splice(node.index + 1, 0, next);
    if (!parent.acceptsChildren(children)) return false;
    node.setChildNodes(head[0]);
    next.setChildNodes(tail[1]);
    parent.setChildNodes(children);
    this.emit('changedDocument', { id: next.uuid, offset: 0 });
    return true;
  }

  private mergeTextNode(node: ComplexNode, previous: boolean): boolean {
    const parent = node.parentNode;
    if (!parent || parent.mixed || !node.mixed) return false;
    const siblings = parent.elementChildNodes;
    const other = siblings[siblings.indexOf(node) + (previous ? -1 : 1)];
    if (!other || other.name !== node.name || !other.mixed) return false;
    const between = parent.childNodes.slice(Math.min(node.index, other.index) + 1, Math.max(node.index, other.index));
    if (between.some((child) => !isText(child) || child.value.trim() !== '')) return false;
    if (JSON.stringify(node.attributes.map((a) => [a.name, a.value])) !==
        JSON.stringify(other.attributes.map((a) => [a.name, a.value]))) return false;
    const first = previous ? other : node;
    const second = previous ? node : other;
    const offset = this.textValue(first);
    const children = [...first.childNodes, ...second.childNodes];
    const siblingsAfter = parent.childNodes.filter((child) => child !== second);
    if (!first.acceptsChildren(children) || !parent.acceptsChildren(siblingsAfter)) return false;
    first.setChildNodes(children);
    parent.setChildNodes(siblingsAfter);
    this.emit('changedDocument', { id: first.uuid, offset: offset.length });
    return true;
  }

  private async load(
    file: string,
    stylesheet: string,
    schema: string,
    configfile: string,
  ) {
    const xml = await this.http.getDocument(file);
    const xsl = await this.http.getDocument(stylesheet);
    const xsd = await this.http.getDocument(schema);
    const config = await this.http.getJSON(configfile);

    // create a complex document representation of the xml
    this.document = new ComplexDocument(xml, xsd);
    this.nodeConfig = new NodeConfiguration(config as NodeConfig[]);

    // enrich the xsl to output uuids
    this.enrichedXSL = await this.enrichStylesheet(xsl);
    if (!this.enrichedXSL) {
      throw new Error('Error enriching XSL');
    }

    this.emit('initialized');
  }

  private async enrichStylesheet(xsl: Document): Promise<Document> {
    const exsl = await this.http.getDocument('/editor-xsl-transform.xsl');
    const p = new XSLTProcessor();
    p.importStylesheet(exsl);
    return p.transformToDocument(xsl);
  }
}
