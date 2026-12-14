import { ComplexNode } from './complex-node';
import { ComplexNodeBase } from './complex-node-base';
import { NodeType } from '../../core/info';

export class ComplexText extends ComplexNodeBase {
  public value: string = '';

  constructor(value: string, parent: ComplexNode, index: number, public readonly cdata = false) {
    super();
    this.type = NodeType.TEXT;
    this.index = index;
    this.parentNode = parent;
    this.value = value;
  }

  public buildXML(document: Document): Text | DocumentFragment {
    if (!this.cdata) return document.createTextNode(this.value);
    const fragment = document.createDocumentFragment();
    const parts = this.value.split(']]>');
    parts.forEach((part, index) => {
      fragment.appendChild(document.createCDATASection(
        (index ? '>' : '') + part + (index < parts.length - 1 ? ']]' : ''),
      ));
    });
    return fragment;
  }

  public canBeRemoved(): boolean {
    return true;
  }
}
