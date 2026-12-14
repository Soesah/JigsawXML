import { EDITOR_NAMESPACE } from '../core/info';

const XSL = 'http://www.w3.org/1999/XSL/Transform';
const name = '[A-Za-z_][\\w.-]*(?::[A-Za-z_][\\w.-]*)?';
const attributePattern = new RegExp(`^@(${name})$`);
const elementPattern = new RegExp(`^(?:${name}|\\*)(?:/(?:${name}|\\*))*$`);

interface ExpandedName { local: string; namespace: string | null }

function attributeName(pattern: string, context: Element): ExpandedName | null {
  const match = attributePattern.exec(pattern);
  if (!match) return null;
  const parts = match[1].split(':');
  if (parts.length === 1) return { local: parts[0], namespace: null };
  const namespace = context.lookupNamespaceURI(parts[0]);
  return namespace ? { local: parts[1], namespace } : null;
}

function xpathLiteral(value: string): string {
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"')) return `"${value}"`;
  return `concat(${value.split("'").map(part => `'${part}'`).join(`, "'", `)})`;
}

/**
 * Mark only default-mode self-dispatches for which no explicit rule can match
 * the statically identified attribute. Unknown patterns disable the inference.
 */
export function markBuiltinAttributeDispatch(stylesheet: Document): void {
  const root = stylesheet.documentElement;
  const children = Array.from(root.children).filter(element => element.namespaceURI === XSL);
  if (children.some(element => element.localName === 'include' || element.localName === 'import')) return;
  const templates = children.filter(element => element.localName === 'template');
  const attributes: ExpandedName[] = [];
  for (const template of templates) {
    if (template.hasAttribute('mode') || !template.hasAttribute('match')) continue;
    for (const part of template.getAttribute('match')!.split('|').map(value => value.trim())) {
      if (part.startsWith('@')) {
        const attribute = attributeName(part, template);
        if (!attribute) return;
        attributes.push(attribute);
      } else if (part !== '/' && !elementPattern.test(part)) return;
    }
  }
  for (const instruction of Array.from(stylesheet.getElementsByTagNameNS(XSL, 'apply-templates'))) {
    if (instruction.hasAttributeNS(EDITOR_NAMESPACE, 'dispatch-test')) {
      throw new Error('The stylesheet uses reserved Jigsaw enrichment metadata.');
    }
    if (instruction.getAttribute('select')?.trim() !== '.' || instruction.hasAttribute('mode') ||
        instruction.children.length) continue;
    let template = instruction.parentElement;
    while (template && (template.namespaceURI !== XSL || template.localName !== 'template')) template = template.parentElement;
    const target = template && attributeName(template.getAttribute('match')?.trim() ?? '', template);
    // Some processors match unprefixed rules by local name even against a
    // qualified attribute, so namespace differences alone are not proof.
    if (!target || target.namespace === EDITOR_NAMESPACE ||
        attributes.some(attribute => attribute.local === target.local)) continue;
    const test = `count(. | ../@*) = count(../@*) and local-name() = ${xpathLiteral(target.local)} and ` +
      `namespace-uri() = ${xpathLiteral(target.namespace ?? '')}`;
    instruction.setAttributeNS(EDITOR_NAMESPACE, 'editor:dispatch-test', test);
  }
}
