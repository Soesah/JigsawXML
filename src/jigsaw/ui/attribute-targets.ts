import { attributeFields } from '../document/attribute-edit';
import { ComplexNode } from '../document/elements/complex-node';
import { JigsawEditor } from '../jigsaw-editor';

export function hasAttributePanel(editor: JigsawEditor, target: ComplexNode): boolean {
  return attributeFields(target, editor.nodeConfig).some(field => !field.hidden && (field.editable || field.present || field.readOnly)) ||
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
