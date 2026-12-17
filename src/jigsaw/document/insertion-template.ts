import { EDITOR_NAMESPACE } from '../core/info';
import { NodeConfiguration, validateConfiguredValue } from '../node-config/node-configuration';
import { SchemaContentTypes, SchemaComplexTypeStructure, isSchemaElementOccurance } from '../schema/definition/schema-complex-type';
import { SchemaType } from '../schema/definition/schema-definition';
import { SchemaElement } from '../schema/definition/schema-element';
import { validateElement } from '../schema/schema-validation';
import { parseXMLDocument } from '../util/dom.util';
import { attributeFields } from './attribute-edit';
import { ComplexDocument } from './complex-document';
import { ComplexNode } from './elements/complex-node';
import { isElement, isText } from './elements/complex-node-base';
import { createInsertableNode } from './insertable-nodes';

type Result = { element: Element } | { error: string };

/** Parse and validate a configured template before using it as a source of new model nodes. */
export function prepareInsertionTemplate(documentModel: ComplexDocument, config: NodeConfiguration,
  name: string, namespaceURI: string | null, input: unknown, definition?: SchemaElement): Result {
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

    const complete = (node: ComplexNode): void => {
      node.elementChildNodes.forEach(complete);
      if (node.acceptsChildren(node.childNodes)) return;
      const type = node.schema.complexType;
      if (!type || type.mixed) throw new Error(`Invalid contents for '${node.name}'.`);
      const candidates = new Map<string, { name: string; namespaceURI: string | null }>();
      const collect = (item: SchemaComplexTypeStructure, multiplier: number): number => {
        const minimum = multiplier * item.min;
        if (!minimum) return 0;
        if (!Number.isSafeInteger(minimum) || minimum > 100) throw new Error('The template requires too many default children.');
        if (isSchemaElementOccurance(item)) {
          const identity = { name: item.name, namespaceURI: item.namespaceURI ?? null };
          candidates.set(JSON.stringify(identity), identity);
          return minimum;
        }
        if (item.type === SchemaContentTypes.Empty) return 0;
        return item.structure.reduce((sum, child) => sum + collect(child, minimum), 0);
      };
      const limit = collect(type, 1);
      if (limit > 100) throw new Error('The template requires too many default children.');
      const original = node.childNodes.map((child, index) => ({ child, key: `o${index}` }));
      let states = [original];
      const signature = (parts: typeof original) => parts.filter(part => isElement(part.child)).map(part => part.key).join('|');
      const seen = new Set([signature(original)]);
      for (let count = 0; count <= limit && states.length; count++) {
        const matches = states.filter(state => node.acceptsChildren(state.map(part => part.child)));
        const preferred = config.getDefaultChild(
          { name: node.schema.name, namespaceURI: node.namespaceURI },
          documentModel.schema.childElements(node.schema).map(child => ({ name: child.name, namespaceURI: child.namespaceURI })));
        const containsPreferred = (child: ComplexNode): boolean => !!preferred &&
          ((child.schema.name === preferred.name && child.namespaceURI === preferred.namespaceURI) ||
            child.elementChildNodes.some(containsPreferred));
        const preferredMatches = matches.filter(state => state.some(part =>
          part.key.startsWith('g') && isElement(part.child) && containsPreferred(part.child)));
        const match = matches.length === 1 ? matches[0] : preferredMatches.length === 1 ? preferredMatches[0] : null;
        if (match) {
          node.setChildNodes(match.map(part => part.child));
          return;
        }
        if (matches.length > 1) throw new Error(`Required children of '${node.name}' are ambiguous.`);
        const next: typeof states = [];
        for (const state of states) for (const candidate of candidates.values()) {
          const child = createInsertableNode(documentModel.schema, candidate.name, node, [], candidate.namespaceURI,
            undefined, preferred);
          if (!child) continue;
          for (let index = 0; index <= state.length; index++) {
            const parts = [...state];
            parts.splice(index, 0, { child, key: `g${JSON.stringify(candidate)}` });
            const key = signature(parts);
            if (seen.has(key)) continue;
            seen.add(key);
            next.push(parts);
            if (seen.size > 10000) throw new Error('The template requires an unsupported amount of schema completion.');
          }
        }
        states = next;
      }
      throw new Error(`Required children of '${node.name}' cannot be completed.`);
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
