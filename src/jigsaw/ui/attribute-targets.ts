import { attributeFields } from '../document/attribute-edit';
import { ComplexNode } from '../document/elements/complex-node';
import { JigsawEditor } from '../jigsaw-editor';

export function visibleAttributeFields(editor: JigsawEditor, target: ComplexNode) {
  return attributeFields(target, editor.nodeConfig).filter(field => !field.hidden &&
    (field.editable || field.present || field.readOnly));
}

export function hasAttributePanel(editor: JigsawEditor, target: ComplexNode): boolean {
  return visibleAttributeFields(editor, target).length > 0 ||
    !!editor.nodeConfig.getNodeValues(target.name, target.namespaceURI);
}

export function attributePanelTargets(editor: JigsawEditor, target: ComplexNode): ComplexNode[] {
  return target.getPath().reverse().filter(item => hasAttributePanel(editor, item));
}

export function attributeSectionLabel(editor: JigsawEditor, target: ComplexNode): string {
  const name = (item: ComplexNode) => editor.nodeConfig.getNodePrettyName(item.name, item.namespaceURI);
  const path = target.getPath();
  const display = path.filter(item => hasAttributePanel(editor, item) && name(item) === name(target)).length > 1
    ? path.map(name).join(' / ') : name(target);
  return display;
}
