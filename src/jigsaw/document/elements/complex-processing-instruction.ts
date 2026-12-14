import { NodeType } from '../../core/info';
import { ComplexNode } from './complex-node';
import { ComplexNodeBase } from './complex-node-base';

export class ComplexProcessingInstruction extends ComplexNodeBase {
  constructor(public readonly target: string, public readonly value: string, parent: ComplexNode | null, index: number) {
    super();
    this.type = NodeType.PROCESSING_INSTRUCTION;
    this.parentNode = parent;
    this.index = index;
  }

  public buildXML(document: Document): ProcessingInstruction {
    return document.createProcessingInstruction(this.target, this.value);
  }

  public canBeRemoved(): boolean {
    return false;
  }
}
