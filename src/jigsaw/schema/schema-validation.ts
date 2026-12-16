import { ComplexNode } from '../document/elements/complex-node';
import { SchemaAttributeUse, SchemaType } from './definition/schema-definition';
import { SchemaElement } from './definition/schema-element';
import { validateElementValue, validateFixedValue, validateSimpleValue } from './definition/schema-simple-type';
import { SchemaDocument } from './schema-document';
import { hasUnsupportedContent } from './definition/schema-complex-type';

const XMLNS = 'http://www.w3.org/2000/xmlns/';
const XML = 'http://www.w3.org/XML/1998/namespace';
const XSI = 'http://www.w3.org/2001/XMLSchema-instance';

/** Validates the editor's supported XSD subset, throwing on invalid or unsupported input. */
export function validateDocument(document: Document, schema: SchemaDocument): void {
  if (schema.validationIssues.length) throw new Error(schema.validationIssues[0]);
  const root = document.documentElement;
  if (!root || !schema.rootElements.some((element) =>
    element.name === root.localName && element.namespaceURI === root.namespaceURI)) {
    throw new Error(`Invalid document root '${root?.nodeName ?? ''}'`);
  }

  validateElement(root, schema);
}

/** Validates an element subtree against its declaration in the supported XSD subset. */
export function validateElement(root: Element, schema: SchemaDocument, definition?: SchemaElement): void {
  if (schema.validationIssues.length) throw new Error(schema.validationIssues[0]);
  const ids = new Set<string>();
  const validate = (node: Element, definition: SchemaElement): void => {
    for (const attribute of definition.attributes) {
      if (attribute.unsupportedReason && !attribute.simpleType) {
        throw new Error(`Unsupported attribute '${attribute.name}': ${attribute.unsupportedReason}`);
      }
      if (attribute.use === SchemaAttributeUse.Required && !node.hasAttributeNS(attribute.namespaceURI, attribute.name)) {
        throw new Error(`Attribute '${attribute.name}' is required on '${node.nodeName}'`);
      }
    }
    for (const attribute of Array.from(node.attributes)) {
      if (attribute.namespaceURI === XMLNS ||
        (attribute.namespaceURI === XSI && ['schemaLocation', 'noNamespaceSchemaLocation'].includes(attribute.localName))) continue;
      const def = definition.attributes.find((candidate) =>
        candidate.name === attribute.localName && candidate.namespaceURI === attribute.namespaceURI);
      if (!def && attribute.namespaceURI === XML && attribute.localName === 'lang') continue;
      if (!def) throw new Error(`Unknown attribute '${attribute.name}' on '${node.nodeName}'`);
      const type = def.simpleType ?? (def.type === SchemaType.String || def.type === SchemaType.Number
        ? { type: def.type, restrictions: [] } : undefined);
      if (!type) throw new Error(`Unsupported type for attribute '${attribute.name}'`);
      const error = def.fixedValue === undefined ? validateSimpleValue(attribute.value, type)
        : validateFixedValue(attribute.value, def.fixedValue, type);
      if (error) throw new Error(`Attribute '${attribute.name}' ${error}`);
      if (type.lexical === 'ID') {
        const id = attribute.value.replace(/[ \t\r\n]+/g, ' ').trim();
        if (ids.has(id)) throw new Error(`Duplicate XML ID '${id}'`);
        ids.add(id);
      }
    }

    const children = Array.from(node.children);
    if (definition.simpleType || definition.type !== SchemaType.Complex) {
      if (children.length) throw new Error(`Element '${node.nodeName}' cannot contain child elements`);
      const type = definition.simpleType ?? (definition.type === SchemaType.String || definition.type === SchemaType.Number
        ? { type: definition.type, restrictions: [] } : undefined);
      if (!type) throw new Error(`Unsupported type for element '${node.nodeName}'`);
      const error = validateElementValue(node.textContent ?? '', type, definition.fixedValue);
      if (error) throw new Error(`Element '${node.nodeName}' ${error}`);
      return;
    }

    const text = Array.from(node.childNodes).filter((child) =>
      child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE)
      .map((child) => child.nodeValue ?? '').join('');
    if (!definition.complexType?.mixed && /[^ \t\r\n]/.test(text)) {
      throw new Error(`Element '${node.nodeName}' does not allow text`);
    }
    const parent = new ComplexNode(node.nodeName, null, definition, 0, node.namespaceURI);
    const childNodes = children.map((child, index) => {
      const childDefinition = schema.getChildElement(definition, child.localName, child.namespaceURI);
      return new ComplexNode(child.nodeName, parent, childDefinition, index, child.namespaceURI);
    });
    if (!parent.acceptsChildren(childNodes)) {
      if (hasUnsupportedContent(definition.complexType)) {
        throw new Error(`Unsupported schema wildcard or invalid child order on '${node.nodeName}'`);
      }
      throw new Error(`Invalid child order or occurrences in '${node.nodeName}'`);
    }
    children.forEach((child, index) => validate(child, childNodes[index].schema));
  };
  validate(root, definition ?? schema.getElement(root.localName, root.namespaceURI));
}
