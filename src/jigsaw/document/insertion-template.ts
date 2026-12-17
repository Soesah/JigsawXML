import { EDITOR_NAMESPACE } from '../core/info';
import { NodeConfiguration, validateConfiguredValue } from '../node-config/node-configuration';
import { SchemaType } from '../schema/definition/schema-definition';
import { SchemaElement } from '../schema/definition/schema-element';
import { validateElement } from '../schema/schema-validation';
import { parseXMLDocument } from '../util/dom.util';
import { attributeFields } from './attribute-edit';
import { ComplexDocument } from './complex-document';
import { ComplexNode } from './elements/complex-node';
import { isElement, isText } from './elements/complex-node-base';
import { createInsertableNode } from './insertable-nodes';
import { completeChildren } from './child-construction';

type Result = { element: Element } | { error: string };

/** Parse and validate a configured template before using it as a source of new model nodes. */
export function prepareInsertionTemplate(documentModel: ComplexDocument, config: NodeConfiguration,
  name: string, namespaceURI: string | null, input: unknown, definition?: SchemaElement,
  ancestors: SchemaElement[] = []): Result {
  try {
    if (typeof input !== 'string' && !(Array.isArray(input) && input.every(part => typeof part === 'string'))) {
      throw new Error('The template must be an XML string or an array of strings.');
    }
    const xml = parseXMLDocument(typeof input === 'string' ? input : input.join(''));
    const root = xml.documentElement;
    if (root.localName !== name || root.namespaceURI !== namespaceURI) {
      throw new Error('The template root does not match the inserted element.');
    }
    if ([...xml.childNodes].some(child => child !== root)) {
      throw new Error('The template must contain only its root element.');
    }
    const inspect = (element: Element) => {
      if (element.hasAttributeNS(EDITOR_NAMESPACE, 'node-id')) throw new Error('The editor node-id attribute is reserved.');
      Array.from(element.children).forEach(inspect);
    };
    inspect(root);
    const model = documentModel.parseComplexNode(root, null, 0, definition);
    if (ancestors.includes(model.schema) || ancestors.length >= 32) {
      throw new Error('Insertion templates require recursive construction.');
    }
    const preference = (parent: ComplexNode) => config.getDefaultChild(
      { name: parent.schema.name, namespaceURI: parent.namespaceURI },
      documentModel.schema.childElements(parent.schema).map(child => ({ name: child.name, namespaceURI: child.namespaceURI })));
    const create = (name: string, parent: ComplexNode, trail: string[], namespaceURI: string | null): ComplexNode | null => {
      const definitions = documentModel.schema.childElements(parent.schema).filter(child =>
        child.name === name && child.namespaceURI === namespaceURI);
      if (definitions.length !== 1) return null;
      const input = config.getInsertTemplate(name, namespaceURI);
      if (input !== undefined) {
        const result = prepareInsertionTemplate(documentModel, config, name, namespaceURI, input, definitions[0],
          [...ancestors, model.schema]);
        if ('error' in result) throw new Error(result.error);
        return documentModel.parseComplexNode(result.element, parent, 0, definitions[0]);
      }
      return createInsertableNode(documentModel.schema, name, parent, trail, namespaceURI, create, preference);
    };
    const complete = (node: ComplexNode): void => {
      node.elementChildNodes.forEach(complete);
      const result = completeChildren(node, node.childNodes, (name, namespaceURI) =>
        create(name, node, [], namespaceURI), preference(node));
      if ('error' in result) throw new Error(result.error);
      node.setChildNodes(result.children);
    };
    complete(model);
    const resultDocument = new Document();
    const result = model.buildXML(resultDocument, false);
    resultDocument.appendChild(result);
    validateElement(result, documentModel.schema, model.schema);
    const validateConfiguration = (node: ComplexNode): void => {
      const text = (value: ComplexNode): string => value.childNodes.map(child =>
        isText(child) ? child.value : isElement(child) ? text(child) : '').join('');
      const nodeError = validateConfiguredValue(config.getNodeValues(node.schema.name, node.namespaceURI),
        text(node), node.schema.valueType);
      if (nodeError) throw new Error(`Element '${node.name}' ${nodeError}.`);
      for (const field of attributeFields(node, config, true)) {
        const error = field.present && validateConfiguredValue(field.valueOptions, field.value, field.type);
        if (error) throw new Error(`Attribute '${field.qualifiedName}' ${error}.`);
      }
      node.elementChildNodes.forEach(validateConfiguration);
    };
    validateConfiguration(model);
    return { element: result };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export function firstEditableTemplateNode(node: ComplexNode): ComplexNode | undefined {
  return node.mixed || node.schema.valueType === SchemaType.String
    ? node : node.elementChildNodes.map(firstEditableTemplateNode).find(child => child !== undefined);
}
