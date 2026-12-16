import { ComplexAttribute } from './elements/complex-attribute';
import { ComplexNode } from './elements/complex-node';
import { SchemaAttribute } from '../schema/definition/schema-attribute';
import { SchemaAttributeUse, SchemaType } from '../schema/definition/schema-definition';
import { validateFixedValue, validateSimpleValue } from '../schema/definition/schema-simple-type';
import { NodeConfiguration, ResolvedValues, validateConfiguredValue } from '../node-config/node-configuration';
import { hasDuplicateIds } from './id-validation';

const XML = 'http://www.w3.org/XML/1998/namespace';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const key = (namespaceURI: string | null, name: string) => `${namespaceURI ?? ''}\0${name}`;
const localName = (name: string) => name.split(':').pop()!;

export interface AttributeField {
  name: string;
  namespaceURI: string | null;
  qualifiedName: string;
  required: boolean;
  editable: boolean;
  hidden: boolean;
  readOnly: boolean;
  reason: string | null;
  type: SchemaType;
  present: boolean;
  value: string;
  valueOptions?: ResolvedValues;
}

export interface AttributeValue {
  name: string;
  namespaceURI: string | null;
  present: boolean;
  value: string;
}

export function attributeFields(node: ComplexNode, config?: NodeConfiguration, hostEdit = false): AttributeField[] {
  const fields: AttributeField[] = [];
  const seen = new Set<string>();
  const add = (schema: SchemaAttribute, existing?: ComplexAttribute, extraReason: string | null = null) => {
    const id = key(schema.namespaceURI, schema.name);
    if (seen.has(id)) return;
    seen.add(id);
    const access = config?.getAttributeAccess(node.name, node.namespaceURI, schema.name, schema.namespaceURI);
    const reason = extraReason ?? schema.unsupportedReason ??
      (schema.type === SchemaType.Complex ? 'This attribute type is not supported for editing.' : null) ??
      (!hostEdit && (access?.hidden || access?.readOnly) ? 'This attribute is read-only in the editor configuration.' : null);
    fields.push({
      name: schema.name, namespaceURI: schema.namespaceURI,
      qualifiedName: existing?.name ?? (schema.namespaceURI === XML ? `xml:${schema.name}` : schema.name),
      required: schema.use === SchemaAttributeUse.Required, editable: !reason, hidden: !!access?.hidden,
      readOnly: !!access?.readOnly, reason,
      type: schema.type, present: !!existing, value: existing?.value ?? '',
      valueOptions: config?.getAttributeValues(node.name, node.namespaceURI, schema.name, schema.namespaceURI),
    });
  };
  node.schema.attributes.forEach((schema) => add(schema, node.attributes.find((attribute) =>
    attribute.namespaceURI === schema.namespaceURI && localName(attribute.name) === schema.name)));
  node.attributes.forEach((attribute) => {
    const schema = attribute.schema;
    const xmlLang = attribute.namespaceURI === XML && localName(attribute.name) === 'lang';
    add(schema, attribute, xmlLang ? null : 'Namespace declarations and undeclared XML metadata are read-only.');
  });
  return fields;
}

export function attributeSignature(node: ComplexNode): string {
  return JSON.stringify(node.attributes.map((attribute) => [attribute.namespaceURI, attribute.name, attribute.value]));
}

export function initialAttributeValue(node: ComplexNode, field: AttributeField): string | undefined {
  const schema = node.schema.attributes.find((attribute) =>
    attribute.name === field.name && attribute.namespaceURI === field.namespaceURI);
  const simpleType = schema?.simpleType ?? (field.type === SchemaType.String || field.type === SchemaType.Number ||
    field.type === SchemaType.Boolean ? { type: field.type, restrictions: [] } : undefined);
  if (!simpleType) return undefined;
  const candidates = [...(schema?.fixedValue !== undefined ? [schema.fixedValue] : []),
    field.value, ...(field.valueOptions?.values.map((choice) => choice.value) ?? [])];
  if (field.type === SchemaType.Boolean) candidates.push('false', 'true');
  if (field.type === SchemaType.Decimal || field.type === SchemaType.Float) candidates.push('0');
  if (field.type === SchemaType.Duration) candidates.push('P0D');
  if (field.type === SchemaType.Time) candidates.push('00:00:00');
  if (field.type === SchemaType.Date || field.type === SchemaType.DateTime) {
    const now = new Date();
    const today = `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    candidates.push(field.type === SchemaType.Date ? today : `${today}T00:00:00`);
  }
  for (const facets of simpleType.restrictions) candidates.push(...(facets.enumeration ?? []));
  if (field.type === SchemaType.Number) {
    candidates.push('0');
    for (const facets of simpleType.restrictions) {
      if (facets.minInclusive !== undefined) candidates.push(facets.minInclusive);
      if (facets.minExclusive !== undefined) candidates.push((BigInt(facets.minExclusive.trim()) + 1n).toString());
      if (facets.maxInclusive !== undefined) candidates.push(facets.maxInclusive);
      if (facets.maxExclusive !== undefined) candidates.push((BigInt(facets.maxExclusive.trim()) - 1n).toString());
    }
  }
  return candidates.find((candidate) =>
    !/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(candidate) &&
    !(schema?.fixedValue === undefined ? validateSimpleValue(candidate, simpleType)
      : validateFixedValue(candidate, schema.fixedValue, simpleType)) &&
    !validateConfiguredValue(field.valueOptions, candidate, field.type));
}

export function buildAttributes(node: ComplexNode, values: AttributeValue[], config?: NodeConfiguration, hostEdit = false):
  { attributes: ComplexAttribute[]; changed: boolean } | { error: string } {
  const fields = attributeFields(node, config, hostEdit);
  if (!fields.some((field) => field.namespaceURI === XML && field.name === 'lang') &&
      values.some((value) => value.namespaceURI === XML && value.name === 'lang')) {
    const access = config?.getAttributeAccess(node.name, node.namespaceURI, 'lang', XML);
    fields.push({
      name: 'lang', namespaceURI: XML, qualifiedName: 'xml:lang', required: false,
      editable: hostEdit || (!access?.hidden && !access?.readOnly), hidden: !!access?.hidden, readOnly: !!access?.readOnly,
      reason: access?.hidden || access?.readOnly ? 'This attribute is read-only in the editor configuration.' : null,
      type: SchemaType.String, present: false, value: '',
    });
  }
  const updates = new Map<string, AttributeValue>();
  for (const value of values) {
    if (typeof value.name !== 'string' || (value.namespaceURI !== null && typeof value.namespaceURI !== 'string') ||
        typeof value.present !== 'boolean' || typeof value.value !== 'string') {
      return { error: 'Invalid attribute edit.' };
    }
    const id = key(value.namespaceURI, value.name);
    if (updates.has(id)) return { error: 'Duplicate attribute edit.' };
    updates.set(id, value);
  }
  const editable = fields.filter((field) => field.editable);
  if (updates.size !== editable.length || editable.some((field) => !updates.has(key(field.namespaceURI, field.name)))) {
    return { error: 'The available attributes have changed. Reopen the panel.' };
  }
  for (const field of fields) {
    const value = updates.get(key(field.namespaceURI, field.name));
    const present = value?.present ?? field.present;
    if (field.required && !present) return { error: `Attribute '${field.qualifiedName}' is required.` };
    if (!value || !present) continue;
    if (/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(value.value)) {
      return { error: `Attribute '${field.qualifiedName}' contains invalid XML characters.` };
    }
    if (field.type === SchemaType.Number && !/^[ \t\r\n]*[+-]?[0-9]+[ \t\r\n]*$/.test(value.value)) {
      return { error: `Attribute '${field.qualifiedName}' must be an integer.` };
    }
    const schema = node.schema.attributes.find((schema) =>
      schema.name === field.name && schema.namespaceURI === field.namespaceURI);
    const simpleType = schema?.simpleType;
    const error = simpleType && (schema?.fixedValue === undefined ? validateSimpleValue(value.value, simpleType)
      : validateFixedValue(value.value, schema.fixedValue, simpleType));
    if (error) return { error: `Attribute '${field.qualifiedName}' ${error}.` };
    const configuredError = validateConfiguredValue(field.valueOptions, value.value, field.type,
      field.present ? field.value : undefined);
    if (configuredError) return { error: `Attribute '${field.qualifiedName}' ${configuredError}.` };
  }

  const bindings = new Map<string, string>([['xml', XML]]);
  for (let current: ComplexNode | null = node; current; current = current.parentNode) {
    current.attributes.filter((attribute) => attribute.namespaceURI === XMLNS).forEach((attribute) => {
      const prefix = attribute.name === 'xmlns' ? '' : localName(attribute.name);
      if (!bindings.has(prefix)) bindings.set(prefix, attribute.value);
    });
  }
  const attributes = [...node.attributes];
  let changed = false;
  for (const field of editable) {
    const update = updates.get(key(field.namespaceURI, field.name))!;
    const index = attributes.findIndex((attribute) =>
      attribute.namespaceURI === field.namespaceURI && localName(attribute.name) === field.name);
    if (!update.present) {
      if (index >= 0) {
        attributes.splice(index, 1);
        changed = true;
      }
      continue;
    }
    if (index >= 0 && attributes[index].value === update.value) continue;
    const schema = node.schema.attributes.find((attribute) =>
      attribute.name === field.name && attribute.namespaceURI === field.namespaceURI) ?? attributes[index]?.schema ??
      (field.namespaceURI === XML && field.name === 'lang'
        ? new SchemaAttribute('lang', SchemaType.String, SchemaAttributeUse.Optional, XML) : undefined);
    if (!schema) return { error: `Attribute '${field.qualifiedName}' is not declared.` };
    let qualifiedName = index >= 0 ? attributes[index].name : field.name;
    if (index < 0 && field.namespaceURI) {
      let prefix = [...bindings].find(([name, uri]) => !!name && uri === field.namespaceURI)?.[0];
      if (!prefix) {
        let n = 1;
        while (bindings.has(`ns${n}`)) n++;
        prefix = `ns${n}`;
        bindings.set(prefix, field.namespaceURI);
        attributes.push(new ComplexAttribute(`xmlns:${prefix}`, field.namespaceURI,
          new SchemaAttribute(prefix, SchemaType.String, SchemaAttributeUse.Optional, XMLNS), XMLNS));
      }
      qualifiedName = `${prefix}:${field.name}`;
    }
    const replacement = new ComplexAttribute(qualifiedName, update.value, schema, field.namespaceURI);
    if (index >= 0) attributes[index] = replacement;
    else attributes.push(replacement);
    changed = true;
  }
  if (changed && hasDuplicateIds(node, attributes)) return { error: 'XML ID values must be unique.' };
  return { attributes, changed };
}
