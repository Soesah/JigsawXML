import { SchemaElement } from '../definition/schema-element';
import { SchemaAttribute } from '../definition/schema-attribute';
import { NodeType } from '../../core/info';
import {
  SchemaType,
  SchemaElementDefinition,
  parseType,
  SchemaAttributeDefinition,
  SchemaAttributeUse,
  AbstractElement,
} from '../definition/schema-definition';
import {
  SchemaComplexType,
  SchemaContentTypes,
  SchemaComplexTypeStructure,
} from '../definition/schema-complex-type';
import { SchemaDocument } from '../schema-document';
import { fixedValueEquals, SchemaSimpleType, SchemaValueFacets, supportsFixedValue, validateSimpleValue } from '../definition/schema-simple-type';

const SCHEMA_NAMESPACE_URI = 'http://www.w3.org/2001/XMLSchema';

export enum SchemaElements {
  Element = 'xs:element',
  Attribute = 'xs:attribute',
  Choice = 'xs:choice',
  Sequence = 'xs:sequence',
  ComplexType = 'xs:complexType',
}

export enum SchemaAttributes {
  Name = 'name',
  Reference = 'ref',
  Type = 'type',
  Min = 'minOccurs',
  Max = 'maxOccurs',
  Use = 'use',
  Abstract = 'abstract',
  Mixed = 'mixed',
  SubstitutionGroup = 'substitutionGroup',
}

export enum SchemaConstants {
  Unbounded = 'unbounded',
  Required = 'required',
  Optional = 'optional',
  One = '1',
  True = 'true',
}

export class SchemaParser {
  private document: SchemaDocument;
  private abstractElements: Array<AbstractElement & { namespaceURI: string | null }> = [];
  private schema!: Document;
  private schemas = new Map<string | null, Document>();
  private globalDeclarations = new Map<Document, Map<string, Element>>();
  private imports = new Map<string | null, Set<string | null>>();
  private parsedElements = new Map<Element, SchemaElement>();
  private parsedGroups = new Map<Element, SchemaComplexType>();
  private parsedTypes = new Map<Element, {
    content: SchemaComplexType; attributes: SchemaAttribute[]; consumers: SchemaElement[];
    simpleType?: SchemaSimpleType;
  }>();

  private qname(el: Element, value: string): { name: string; namespaceURI: string | null } {
    const parts = value.split(':');
    if (parts.length > 2 || parts.some((part) => !part)) throw new Error(`Invalid schema QName '${value}'`);
    const namespaceURI = parts.length === 2 && parts[0] === 'xml'
      ? 'http://www.w3.org/XML/1998/namespace'
      : el.lookupNamespaceURI(parts.length === 2 ? parts[0] : null) || null;
    if (parts.length === 2 && !namespaceURI) throw new Error(`Unbound schema prefix in '${value}'`);
    return { name: parts[parts.length - 1], namespaceURI };
  }

  private declarationNamespace(el: Element, kind: 'element' | 'attribute'): string | null {
    const root = el.ownerDocument.documentElement;
    const namespace = root.getAttribute('targetNamespace') || null;
    if (el.parentElement === root) return namespace;
    const form = el.getAttribute('form') || root.getAttribute(`${kind}FormDefault`);
    return form === 'qualified' ? namespace : null;
  }

  private global(context: Element, namespace: string | null, kind: string, name: string): Element | undefined {
    const own = context.ownerDocument.documentElement.getAttribute('targetNamespace') || null;
    if (namespace !== own && !this.imports.get(own)?.has(namespace)) {
      throw new Error('Schema reference uses a namespace that was not imported.');
    }
    const document = this.schemas.get(namespace);
    if (!document) throw new Error('Imported schema namespace is unavailable.');
    return this.globalDeclarations.get(document)?.get(`${kind}|${name}`);
  }

  private schemaTag(el: Element): string {
    return el.namespaceURI === SCHEMA_NAMESPACE_URI ? `xs:${el.localName}` : '';
  }

  private occurrence(el: Element): { min: number; max: number } {
    const minValue = el.getAttribute('minOccurs') ?? '1';
    const maxValue = el.getAttribute('maxOccurs') ?? '1';
    if (!/^[0-9]+$/.test(minValue) || (maxValue !== 'unbounded' && !/^[0-9]+$/.test(maxValue))) {
      throw new Error('Invalid schema occurrence');
    }
    const min = Number(minValue);
    const max = maxValue === 'unbounded' ? Infinity : Number(maxValue);
    if (!Number.isSafeInteger(min) || (max !== Infinity && !Number.isSafeInteger(max)) || min > max || min > 10000) {
      throw new Error('Invalid or unsupported schema occurrence');
    }
    return { min, max };
  }

  constructor() {
    this.document = new SchemaDocument();
  }

  public parse(schema: Document, external: Document[] = [], imports = new Map<string | null, Set<string | null>>()): SchemaDocument {
    this.document = new SchemaDocument();
    this.abstractElements = [];
    this.parsedElements.clear();
    this.parsedGroups.clear();
    this.parsedTypes.clear();
    this.globalDeclarations.clear();
    this.schema = schema;
    this.schemas = new Map();
    this.imports = imports;
    for (const document of [schema, ...external]) {
      if (this.schemaTag(document.documentElement) !== 'xs:schema') throw new Error('Expected an XML Schema document');
      const namespace = document.documentElement.getAttribute('targetNamespace') || null;
      if (this.schemas.has(namespace)) throw new Error('Duplicate schema namespace.');
      this.schemas.set(namespace, document);
      const declarations = new Map<string, Element>();
      this.globalDeclarations.set(document, declarations);
      const notations = new Set<string>();
      this.getChildElements(document.documentElement).forEach((child) => {
        const name = child.getAttribute('name');
        const key = `${this.schemaTag(child)}|${name}`;
        if (name && !declarations.has(key)) declarations.set(key, child);
        if (this.schemaTag(child) === 'xs:notation') {
          const name = child.getAttribute('name');
          if (!name || validateSimpleValue(name, { type: SchemaType.String, lexical: 'NCName', restrictions: [] }) ||
              notations.has(name) || !child.hasAttribute('public') ||
              [...child.attributes].some(attribute => attribute.namespaceURI === null &&
                !['name', 'public', 'system', 'id'].includes(attribute.name)) ||
              this.getChildElements(child).some(node => this.schemaTag(node) !== 'xs:annotation')) {
            throw new Error('Invalid or duplicate notation declaration');
          }
          notations.add(name);
        } else if (!['xs:annotation', 'xs:element', 'xs:attribute', 'xs:attributeGroup', 'xs:group', 'xs:complexType', 'xs:simpleType'].includes(this.schemaTag(child))) {
          this.document.validationIssues.push(`Unsupported schema declaration '${child.nodeName}'`);
        }
      });
    }
    const unsupported = new Set(['include', 'import', 'redefine', 'override', 'key', 'keyref', 'unique',
      'any', 'anyAttribute', 'all', 'list', 'pattern',
      'whiteSpace', 'totalDigits', 'fractionDigits', 'assert', 'assertion', 'alternative', 'openContent']);
    const unsupportedAttributes = ['block', 'blockDefault', 'final', 'finalDefault', 'defaultAttributes',
      'defaultAttributesApply', 'xpathDefaultNamespace', 'inheritable'];
    const inspect = (node: Element): void => {
      if (this.schemaTag(node) === 'xs:annotation') return;
      const deferredWildcard = this.schemaTag(node) === 'xs:any' &&
        node.getAttribute('processContents') === 'skip' &&
        [...node.attributes].every(attribute => attribute.namespaceURI !== null ||
          ['processContents', 'minOccurs', 'maxOccurs', 'id'].includes(attribute.name)) &&
        this.getChildElements(node).every(child => this.schemaTag(child) === 'xs:annotation');
      if (node.namespaceURI === SCHEMA_NAMESPACE_URI && unsupported.has(node.localName) && !deferredWildcard) {
        this.document.validationIssues.push(`Unsupported schema constraint '${node.nodeName}'`);
      }
      if (node.namespaceURI === SCHEMA_NAMESPACE_URI && unsupportedAttributes.some((name) => node.hasAttribute(name))) {
        this.document.validationIssues.push(`Unsupported schema constraint on '${node.nodeName}'`);
      }
      if (this.schemaTag(node) === 'xs:complexType' && ['true', '1'].includes(node.getAttribute('abstract') ?? '')) {
        this.document.validationIssues.push('Abstract complex types are not supported');
      }
      if (this.schemaTag(node) === 'xs:union') {
        if (!node.parentElement || this.schemaTag(node.parentElement) !== 'xs:simpleType') {
          throw new Error('Unsupported union declaration');
        }
        this.parseSimpleType(node.parentElement, [], true);
      }
      this.getChildElements(node).forEach(inspect);
    };
    for (const document of this.schemas.values()) inspect(document.documentElement);
    this.validateModelGroups();
    const groups = [...this.schemas.values()].flatMap(document =>
      this.getChildElements(document.documentElement).filter(child => this.schemaTag(child) === 'xs:attributeGroup'));
    const names = new Set<string>();
    for (const group of groups) {
      const name = group.getAttribute('name');
      const key = `${group.ownerDocument.documentElement.getAttribute('targetNamespace') ?? ''}|${name ?? ''}`;
      if (!name || group.hasAttribute('ref') || names.has(key) ||
          [...group.attributes].some(attribute => attribute.namespaceURI === null && !['name', 'id'].includes(attribute.name))) {
        throw new Error('Invalid or duplicate attributeGroup declaration');
      }
      names.add(key);
      this.parseAttributes(group, [group]);
    }
    // collect abstract elements from substitution grouped elements
    this.abstractElements = this.parseAbstractElements();
    for (const document of this.schemas.values()) this.parseElements(document, document === schema);
    this.abstractElements.forEach((group) =>
      group.elements.forEach((element) => this.document.addElement(element)),
    );

    return this.document;
  }

  private validateModelGroups(): void {
    const groups = [...this.schemas.values()].flatMap(document =>
      this.getChildElements(document.documentElement, 'xs:group'));
    const names = new Set<string>();
    for (const group of groups) {
      const name = group.getAttribute('name');
      const key = `${group.ownerDocument.documentElement.getAttribute('targetNamespace') ?? ''}|${name ?? ''}`;
      const particles = this.getChildElements(group).filter(child => this.schemaTag(child) !== 'xs:annotation');
      if (!name || group.hasAttribute('ref') || names.has(key) ||
          [...group.attributes].some(attribute => attribute.namespaceURI === null && !['name', 'id'].includes(attribute.name)) ||
          particles.length !== 1 || !['xs:sequence', 'xs:choice'].includes(this.schemaTag(particles[0]))) {
        throw new Error('Invalid or duplicate model group declaration');
      }
      const occurrence = this.occurrence(particles[0]);
      if (occurrence.min !== 1 || occurrence.max !== 1) throw new Error('Invalid model group declaration occurrence');
      names.add(key);
    }
    const complete = new Set<Element>();
    const inspect = (node: Element, ancestors: Element[]): void => {
      for (const child of this.getChildElements(node)) {
        const tag = this.schemaTag(child);
        if (tag === 'xs:group') {
          const target = this.resolveModelGroup(child);
          if (ancestors.includes(target)) throw new Error('Circular model group reference is not supported');
          if (!complete.has(target)) {
            inspect(target, [...ancestors, target]);
            complete.add(target);
          }
        } else if (tag === 'xs:sequence' || tag === 'xs:choice') {
          inspect(child, ancestors);
        }
      }
    };
    for (const group of groups) {
      if (!complete.has(group)) {
        inspect(group, [group]);
        complete.add(group);
      }
    }
  }

  private resolveModelGroup(reference: Element): Element {
    const ref = reference.getAttribute('ref');
    if (!ref || [...reference.attributes].some(attribute => attribute.namespaceURI === null &&
        !['ref', 'minOccurs', 'maxOccurs', 'id'].includes(attribute.name)) ||
        this.getChildElements(reference).some(child => this.schemaTag(child) !== 'xs:annotation')) {
      throw new Error('Invalid model group reference');
    }
    this.occurrence(reference);
    const resolved = this.qname(reference, ref);
    const group = this.global(reference, resolved.namespaceURI, 'xs:group', resolved.name);
    if (!group) throw new Error(`Model group '${ref}' not found`);
    return group;
  }

  private parseElements(document: Document, root: boolean = false) {
    // get the possible root elements
    const elements = this.getChildElements(
      document.documentElement,
      SchemaElements.Element,
    ).filter(
      (el) =>
        !['true', '1'].includes(el.getAttribute(SchemaAttributes.Abstract) ?? '') &&
        !el.getAttribute(SchemaAttributes.SubstitutionGroup),
    );

    elements.forEach((el) => {
      const element = this.parseElement(el, root);
      this.document.addElement(element);
    });
  }

  private parseElement(el: Element, root: boolean = false): SchemaElement {
    const existing = this.parsedElements.get(el);
    if (existing) {
      if (root) existing.setRoot(true);
      return existing;
    }
    const def = this.parseElementDefinition(el);
    const element = new SchemaElement(def.name, def.type, def.namespaceURI);
    element.setRoot(root);
    this.parsedElements.set(el, element);
    element.simpleType = def.simpleType;
    element.fixedValue = def.fixedValue;
    if (element.type === SchemaType.Complex && def.complexNode) {
      let parsed = this.parsedTypes.get(def.complexNode);
      if (parsed) {
        parsed.consumers.push(element);
        element.setComplexType(parsed.content);
        element.setAttributes(parsed.attributes);
        element.simpleType = parsed.simpleType;
      } else {
        parsed = { content: { type: SchemaContentTypes.Empty, mixed: false } as SchemaComplexType,
          attributes: [], consumers: [element] };
        this.parsedTypes.set(def.complexNode, parsed);
        element.setComplexType(parsed.content);
        element.setAttributes(parsed.attributes);
        const result = this.parseTypeDefinition(def.complexNode, []);
        Object.assign(parsed.content, result.content);
        parsed.attributes.push(...result.attributes);
        parsed.simpleType = result.simpleType;
        parsed.consumers.forEach(consumer => { consumer.simpleType = result.simpleType; });
      }
    }
    if (element.fixedValue !== undefined) {
      if (!element.simpleType || !supportsFixedValue(element.simpleType)) {
        throw new Error(`Unsupported fixed value type on element '${element.name}'`);
      }
      if (validateSimpleValue(element.fixedValue, element.simpleType)) {
        throw new Error(`Invalid fixed value on element '${element.name}'`);
      }
    }
    this.document.addElement(element);
    return element;
  }

  private parseTypeDefinition(type: Element, ancestors: Element[]): {
    content: SchemaComplexType;
    attributes: SchemaAttribute[];
    simpleType?: SchemaSimpleType;
  } {
    if (ancestors.includes(type)) throw new Error('Circular complex type extension is not supported');
    const children = this.getChildElements(type).filter((child) => this.schemaTag(child) !== 'xs:annotation');
    const simpleContent = children.find((child) => this.schemaTag(child) === 'xs:simpleContent');
    if (simpleContent) {
      if (children.length !== 1) throw new Error('Unsupported content alongside simpleContent');
      const actions = this.getChildElements(simpleContent).filter((child) => this.schemaTag(child) !== 'xs:annotation');
      if (actions.length !== 1 || !['xs:extension', 'xs:restriction'].includes(this.schemaTag(actions[0]))) {
        throw new Error('Unsupported simpleContent derivation');
      }
      const action = actions[0];
      const base = action.getAttribute('base');
      if (!base) throw new Error('simpleContent requires a base type');
      const resolved = this.qname(action, base);
      const namedComplex = resolved.namespaceURI === SCHEMA_NAMESPACE_URI
        ? undefined : this.findNamedType(action, 'xs:complexType', resolved.name, resolved.namespaceURI);
      const inherited = namedComplex ? this.parseTypeDefinition(namedComplex, [...ancestors, type]) : undefined;
      if (inherited && !inherited.simpleType) throw new Error('simpleContent base must have simple content');
      const baseSimple = inherited?.simpleType ?? this.resolveSimpleType(action, base, [...ancestors, type]);
      const restriction = this.schemaTag(action) === 'xs:restriction';
      if (restriction && !inherited) throw new Error('simpleContent restriction requires a complex base type');
      if (restriction && inherited?.attributes.length) {
        throw new Error('simpleContent restriction of inherited attributes is not supported');
      }
      const parts = this.getChildElements(action).filter((child) => this.schemaTag(child) !== 'xs:annotation');
      const facetNames = ['xs:enumeration', 'xs:length', 'xs:minLength', 'xs:maxLength',
        'xs:minInclusive', 'xs:maxInclusive', 'xs:minExclusive', 'xs:maxExclusive'];
      const unsupported = parts.find((child) => !['xs:attribute', 'xs:attributeGroup'].includes(this.schemaTag(child)) &&
        !(restriction && facetNames.includes(this.schemaTag(child))));
      if (unsupported) throw new Error(`Unsupported simpleContent content '${unsupported.nodeName}'`);
      const simpleType = restriction ? this.restrictSimpleType(baseSimple, parts.filter((p) =>
        !['xs:attribute', 'xs:attributeGroup'].includes(this.schemaTag(p)))) : baseSimple;
      if (simpleType.lexical === 'ID') throw new Error('ID-typed element content is not supported');
      const attributes = [...(inherited?.attributes ?? []), ...this.parseAttributes(action)];
      const keys = new Set<string>();
      attributes.forEach((attribute) => {
        const key = `${attribute.namespaceURI ?? ''}|${attribute.name}`;
        if (keys.has(key)) throw new Error(`Duplicate inherited attribute '${attribute.name}'`);
        keys.add(key);
      });
      return { content: this.parseComplexType(null), attributes, simpleType };
    }
    const complexContent = children.find((child) => this.schemaTag(child) === 'xs:complexContent');
    if (complexContent) {
      if (children.length !== 1) throw new Error('Unsupported content alongside complexContent');
      const actions = this.getChildElements(complexContent).filter((child) => this.schemaTag(child) !== 'xs:annotation');
      if (actions.length !== 1 || this.schemaTag(actions[0]) !== 'xs:extension') {
        throw new Error('Only complexContent extension is supported; restriction is not supported');
      }
      const extension = actions[0];
      const base = extension.getAttribute('base');
      if (!base) throw new Error('Complex content extension requires a base type');
      const baseName = this.qname(extension, base);
      if (baseName.namespaceURI === SCHEMA_NAMESPACE_URI) {
        throw new Error(`External or built-in complex content base '${base}' is not supported`);
      }
      const baseType = this.getNamedComplexType(extension, 'extension', baseName.name, baseName.namespaceURI);
      const inherited = this.parseTypeDefinition(baseType, [...ancestors, type]);
      if (inherited.simpleType) throw new Error('complexContent extension of simple content is not supported');
      const parts = this.getChildElements(extension).filter((child) => this.schemaTag(child) !== 'xs:annotation');
      const unsupported = parts.find((child) =>
        !['xs:sequence', 'xs:choice', 'xs:group', 'xs:attribute', 'xs:attributeGroup'].includes(this.schemaTag(child)));
      if (unsupported) throw new Error(`Unsupported extension content '${unsupported.nodeName}'`);
      const particles = parts.filter((child) => ['xs:sequence', 'xs:choice', 'xs:group'].includes(this.schemaTag(child)));
      if (particles.length > 1) throw new Error('Multiple extension content particles are not supported');
      const attributes = [...inherited.attributes, ...this.parseAttributes(extension)];
      const seen = new Set<string>();
      attributes.forEach((attribute) => {
        const key = `${attribute.namespaceURI ?? ''}|${attribute.name}`;
        if (seen.has(key)) throw new Error(`Duplicate inherited attribute '${attribute.name}'`);
        seen.add(key);
      });
      const explicitMixed = complexContent.getAttribute('mixed') ?? type.getAttribute('mixed');
      const mixed = explicitMixed === null ? inherited.content.mixed : ['true', '1'].includes(explicitMixed);
      if (mixed !== inherited.content.mixed) {
        throw new Error('Changing mixed content in a complex extension is not supported');
      }
      if (!particles.length) return { content: inherited.content, attributes };
      const additional = this.parseComplexType(particles[0], mixed);
      const structure = inherited.content.type === SchemaContentTypes.Empty
        ? [additional] : [inherited.content, additional];
      return {
        content: { type: SchemaContentTypes.Sequence, mixed, min: 1, max: 1, structure },
        attributes,
      };
    }

    const unsupported = children.find((child) => !['xs:sequence', 'xs:choice', 'xs:group', 'xs:attribute', 'xs:attributeGroup'].includes(this.schemaTag(child)));
    if (unsupported) throw new Error(`Unsupported complex type content '${unsupported.nodeName}'`);
    const particles = children.filter((child) => ['xs:sequence', 'xs:choice', 'xs:group'].includes(this.schemaTag(child)));
    if (particles.length > 1) throw new Error('Multiple complex type content particles are not supported');
    const mixed = ['true', '1'].includes(type.getAttribute(SchemaAttributes.Mixed) || '');
    return { content: this.parseComplexType(particles[0] ?? null, mixed), attributes: this.parseAttributes(type) };
  }

  private parseComplexType(
    structureEl: Element | null,
    mixed: boolean = false,
  ): SchemaComplexType {
    const content: Partial<SchemaComplexType> = {
      type: SchemaContentTypes.Empty,
      mixed,
    };

    if (structureEl) {
      const { min, max } = this.occurrence(structureEl);
      content.min = min;
      content.max = max;

      switch (this.schemaTag(structureEl)) {
        case 'xs:group': {
          const group = this.resolveModelGroup(structureEl);
          let particle = this.parsedGroups.get(group);
          if (!particle) {
            particle = { type: SchemaContentTypes.Empty, mixed: false, min: 1, max: 1, structure: [] };
            this.parsedGroups.set(group, particle);
            const declaration = this.getChildElements(group).find(child => this.schemaTag(child) !== 'xs:annotation')!;
            Object.assign(particle, this.parseComplexType(declaration));
          }
          content.type = SchemaContentTypes.Sequence;
          content.structure = [particle];
          return content as SchemaComplexType;
        }
        case SchemaElements.Sequence:
          content.type = SchemaContentTypes.Sequence;
          break;
        case SchemaElements.Choice:
          content.type = SchemaContentTypes.Choice;
          break;
      }
      content.structure = this.parseComplexTypeContent(structureEl);
    }

    return content as SchemaComplexType;
  }

  private parseComplexTypeContent(el: Element): SchemaComplexTypeStructure[] {
    const children = this.getChildElements(el);

    return children.reduce(
      (
        structure: SchemaComplexTypeStructure[],
        child: Element,
      ): SchemaComplexTypeStructure[] => {
        switch (this.schemaTag(child)) {
          case SchemaElements.Element:
            const def = this.parseElementDefinition(child);
            const abstractContent = this.abstractElements.find(
              (abs) => abs.name === def.name && def.namespaceURI === abs.namespaceURI,
            );
            if (abstractContent) {
              const alternatives = abstractContent.elements.map((abs) => {
                const particle = { name: abs.name, min: 1, max: 1,
                  ...(abs.namespaceURI ? { namespaceURI: abs.namespaceURI } : {}) };
                const declaration = this.global(child, abs.namespaceURI, SchemaElements.Element, abs.name);
                if (!declaration) throw new Error(`Schema element reference '${abs.name}' not found`);
                Object.defineProperty(particle, 'definition', { value: this.parseElement(declaration) });
                return particle;
              });
              if (this.schemaTag(el) === SchemaElements.Choice && def.minOccurs === 1 && def.maxOccurs === 1) {
                structure = [...structure, ...alternatives];
              } else {
                structure = [...structure, {
                  type: SchemaContentTypes.Choice,
                  mixed: false,
                  min: def.minOccurs,
                  max: def.maxOccurs,
                  structure: alternatives,
                }];
              }
            } else {
              const declaration = def.isRef
                ? this.global(child, def.namespaceURI, SchemaElements.Element, def.name)
                : child;
              if (!declaration) throw new Error(`Schema element reference '${def.name}' not found`);
              const definition = this.parseElement(declaration);
              const particle = {
                name: def.name, min: def.minOccurs, max: def.maxOccurs,
                ...(def.namespaceURI ? { namespaceURI: def.namespaceURI } : {}),
              };
              Object.defineProperty(particle, 'definition', { value: definition });
              structure = [...structure, particle];
            }
            break;
          case SchemaElements.Choice:
          case SchemaElements.Sequence:
          case 'xs:group':
            const content = this.parseComplexType(child);
            structure = [...structure, content];
            break;
          case 'xs:any': {
            if (child.getAttribute('processContents') !== 'skip' ||
                [...child.attributes].some(attribute => attribute.namespaceURI === null &&
                  !['processContents', 'minOccurs', 'maxOccurs', 'id'].includes(attribute.name)) ||
                this.getChildElements(child).some(item => this.schemaTag(item) !== 'xs:annotation')) {
              throw new Error('Unsupported schema wildcard');
            }
            const { min, max } = this.occurrence(child);
            structure = [...structure, { type: SchemaContentTypes.Unsupported, mixed: false, min, max, structure: [] }];
            break;
          }
          default:
            if (this.schemaTag(child) !== 'xs:annotation') {
              throw new Error(`Unsupported schema particle '${child.nodeName}'`);
            }
        }
        return structure;
      },
      [],
    );
  }

  private parseAttributes(parent: Element, ancestors: Element[] = []): SchemaAttribute[] {
    const attributes: SchemaAttribute[] = [];
    for (const el of this.getChildElements(parent)) {
      const tag = this.schemaTag(el);
      if (tag === SchemaElements.Attribute) {
        const def = this.parseAttributeDefinition(el);
        const attribute = new SchemaAttribute(def.name, def.type, def.use, def.namespaceURI, def.unsupportedReason);
        attribute.simpleType = def.simpleType;
        attribute.fixedValue = def.fixedValue;
        attributes.push(attribute);
      } else if (tag === 'xs:attributeGroup') {
        const ref = el.getAttribute('ref');
        if (!ref || [...el.attributes].some(attribute => attribute.namespaceURI === null && !['ref', 'id'].includes(attribute.name)) ||
            this.getChildElements(el).some(child => this.schemaTag(child) !== 'xs:annotation')) {
          throw new Error('Attribute group references require only a ref');
        }
        const resolved = this.qname(el, ref);
        const group = this.global(el, resolved.namespaceURI, 'xs:attributeGroup', resolved.name);
        if (!group) throw new Error(`Attribute group '${ref}' not found`);
        if (ancestors.includes(group)) throw new Error('Circular attribute group reference is not supported');
        attributes.push(...this.parseAttributes(group, [...ancestors, group]));
      } else if (this.schemaTag(parent) === 'xs:attributeGroup' && tag !== 'xs:annotation') {
        throw new Error(`Unsupported attribute group content '${el.nodeName}'`);
      }
    }
    const seen = new Set<string>();
    for (const attribute of attributes) {
      const key = `${attribute.namespaceURI ?? ''}|${attribute.name}`;
      if (seen.has(key)) throw new Error(`Duplicate attribute '${attribute.name}'`);
      seen.add(key);
    }
    return attributes;
  }

  // parse definitions
  private parseElementDefinition(el: Element): SchemaElementDefinition {
    const name = el.getAttribute(SchemaAttributes.Name);
    const ref = el.getAttribute(SchemaAttributes.Reference);
    const type = el.getAttribute(SchemaAttributes.Type) || '';
    const resolvedType = type ? this.qname(el, type) : null;
    const { min: minOccurs, max: maxOccurs } = this.occurrence(el);
    const abstract = ['true', '1'].includes(el.getAttribute(SchemaAttributes.Abstract) ?? '');
    const definitions = this.getChildElements(el).filter((child) => this.schemaTag(child) !== 'xs:annotation');
    const inline = definitions.find((child) => ['xs:complexType', 'xs:simpleType'].includes(this.schemaTag(child)));
    if (definitions.some((child) => child !== inline)) this.document.validationIssues.push(`Unsupported declaration on element '${name}'`);
    if (['default', 'nillable'].some((attr) => el.hasAttribute(attr))) {
      this.document.validationIssues.push(`Default or nillable element '${name}' is not supported`);
    }
    if (ref && el.hasAttribute('fixed')) throw new Error(`Fixed value on element reference '${ref}' is not supported`);
    const complexType = !!inline && this.schemaTag(inline) === 'xs:complexType';

    const resolvedName = ref ? this.qname(el, ref) :
      { name: name || '', namespaceURI: this.declarationNamespace(el, 'element') };
    if (ref) this.global(el, resolvedName.namespaceURI, SchemaElements.Element, resolvedName.name);

    const def: SchemaElementDefinition = {
      name: resolvedName.name,
      namespaceURI: resolvedName.namespaceURI,
      type: parseType(resolvedType?.namespaceURI === SCHEMA_NAMESPACE_URI ? `xs:${resolvedType.name}` : type, complexType, abstract),
      typeName: resolvedType?.name || '',
      isRef: !!ref,
      minOccurs,
      maxOccurs,
      fixedValue: el.getAttribute('fixed') ?? undefined,
    };

    const namedSimple = resolvedType && resolvedType.namespaceURI !== SCHEMA_NAMESPACE_URI
      ? this.findNamedType(el, 'xs:simpleType', resolvedType.name, resolvedType.namespaceURI) : undefined;
    if (inline && this.schemaTag(inline) === 'xs:simpleType') {
      def.simpleType = this.parseSimpleType(inline, []);
      def.type = def.simpleType.type;
    } else if (namedSimple || resolvedType?.namespaceURI === SCHEMA_NAMESPACE_URI) {
      def.simpleType = this.resolveSimpleType(el, type, []);
      def.type = def.simpleType.type;
    }
    if (def.simpleType?.lexical === 'ID') throw new Error('ID-typed element content is not supported');
    if (complexType && inline) {
      def.complexNode = inline;
    } else if (
      def.type === SchemaType.Complex &&
      !complexType &&
      !def.isRef &&
      !abstract
    ) {
      // find the complex type in the document as long this is not a reference element
      def.complexNode = this.getNamedComplexType(el, def.name, def.typeName, resolvedType?.namespaceURI ?? null);
    }

    return def;
  }

  private getNamedComplexType(context: Element, name: string, type: string, namespace: string | null): Element {
    const el = this.findNamedType(context, SchemaElements.ComplexType, type, namespace);

    if (!el) {
      throw new Error(
        `Unable to find complexType '${type}' for '${name}' as root child`,
      );
    }

    return el;
  }

  private findNamedType(context: Element, kind: string, name: string, namespace: string | null): Element | undefined {
    return this.global(context, namespace, kind, name);
  }

  private resolveSimpleType(context: Element, value: string, ancestors: Element[], allowBoolean = false): SchemaSimpleType {
    const name = this.qname(context, value);
    if (name.namespaceURI === SCHEMA_NAMESPACE_URI) {
      if (name.name === 'string') return { type: SchemaType.String, restrictions: [] };
      if (name.name === 'integer') return { type: SchemaType.Number, restrictions: [] };
      if (name.name === 'positiveInteger') return { type: SchemaType.Number, restrictions: [{ minInclusive: '1' }] };
      if (name.name === 'anyURI') return { type: SchemaType.String, restrictions: [], whitespace: 'collapse' };
      if (name.name === 'token') return { type: SchemaType.String, restrictions: [], whitespace: 'collapse' };
      if (name.name === 'IDREFS' || name.name === 'NMTOKENS') {
        return { type: SchemaType.String, restrictions: [], whitespace: 'collapse',
          list: name.name === 'IDREFS' ? 'IDREF' : 'NMTOKEN' };
      }
      if (['language', 'NCName', 'NMTOKEN', 'ID', 'IDREF'].includes(name.name)) {
        return { type: SchemaType.String, restrictions: [], whitespace: 'collapse',
          lexical: name.name as 'language' | 'NCName' | 'NMTOKEN' | 'ID' | 'IDREF' };
      }
      if (allowBoolean && name.name === 'boolean') return { type: SchemaType.Boolean, restrictions: [] };
      const attributeTypes: Record<string, SchemaType.Decimal | SchemaType.Float | SchemaType.Duration |
        SchemaType.DateTime | SchemaType.Time | SchemaType.Date> = {
        decimal: SchemaType.Decimal, float: SchemaType.Float, duration: SchemaType.Duration,
        dateTime: SchemaType.DateTime, time: SchemaType.Time, date: SchemaType.Date,
      };
      if (allowBoolean && Object.prototype.hasOwnProperty.call(attributeTypes, name.name)) {
        return { type: attributeTypes[name.name], restrictions: [] };
      }
      throw new Error(`Unsupported simple type '${value}'`);
    }
    const type = this.findNamedType(context, 'xs:simpleType', name.name, name.namespaceURI);
    if (!type) throw new Error(`Simple type '${value}' not found`);
    return this.parseSimpleType(type, ancestors, allowBoolean);
  }

  private parseSimpleType(node: Element, ancestors: Element[], allowBoolean = false): SchemaSimpleType {
    if (ancestors.includes(node)) throw new Error('Circular simple type restriction is not supported');
    const children = this.getChildElements(node).filter((child) => this.schemaTag(child) !== 'xs:annotation');
    if (children.length === 1 && this.schemaTag(children[0]) === 'xs:union') {
      const union = children[0];
      if ([...union.attributes].some(attribute => attribute.namespaceURI === null &&
          !['memberTypes', 'id'].includes(attribute.name))) throw new Error('Unsupported union declaration');
      const parts = this.getChildElements(union).filter(child => this.schemaTag(child) !== 'xs:annotation');
      if (parts.some(child => this.schemaTag(child) !== 'xs:simpleType')) throw new Error('Unsupported union member');
      const types = (union.getAttribute('memberTypes') ?? '').trim().split(/\s+/).filter(Boolean)
        .map(member => this.resolveSimpleType(union, member, [...ancestors, node], allowBoolean));
      types.push(...parts.map(part => this.parseSimpleType(part, [...ancestors, node], allowBoolean)));
      if (!types.length || types.some(type => type.type !== SchemaType.String ||
          type.lexical === 'ID' || type.lexical === 'IDREF' || type.list === 'IDREF')) {
        throw new Error('Only unions of non-reference string types are supported');
      }
      return { type: SchemaType.String, restrictions: [], union: types };
    }
    if (children.length !== 1 || this.schemaTag(children[0]) !== 'xs:restriction') {
      throw new Error('Only simpleType restriction is supported');
    }
    const restriction = children[0];
    const base = restriction.getAttribute('base');
    if (!base) throw new Error('Simple type restriction requires a base type');
    return this.restrictSimpleType(this.resolveSimpleType(restriction, base, [...ancestors, node], allowBoolean),
      this.getChildElements(restriction).filter((child) => this.schemaTag(child) !== 'xs:annotation'));
  }

  private restrictSimpleType(base: SchemaSimpleType, parts: Element[]): SchemaSimpleType {
    if (base.union) throw new Error('Restricting union types is not supported');
    const facets: SchemaValueFacets = {};
    for (const part of parts) {
      const tag = this.schemaTag(part);
      const name = tag.slice(3) as keyof SchemaValueFacets;
      const value = part.getAttribute('value');
      if (base.type === SchemaType.Boolean) {
        throw new Error(`Unsupported boolean facet '${part.nodeName}'`);
      }
      if (base.type !== SchemaType.String && base.type !== SchemaType.Number) {
        throw new Error(`Unsupported facet '${part.nodeName}' for this attribute type`);
      }
      if (!['enumeration', 'length', 'minLength', 'maxLength', 'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive'].includes(name)) {
        throw new Error(`Unsupported simple type facet '${part.nodeName}'`);
      }
      if (value === null || (part.hasAttribute('fixed') && !['false', '0'].includes(part.getAttribute('fixed')!))) {
        throw new Error(`Unsupported or missing value for facet '${part.nodeName}'`);
      }
      if (name === 'enumeration') {
        if (validateSimpleValue(value, base)) throw new Error(`Invalid enumeration facet '${value}'`);
        (facets.enumeration ??= []).push(value);
      } else if (name === 'length' || name === 'minLength' || name === 'maxLength') {
        if (base.type !== SchemaType.String || !/^[0-9]+$/.test(value) || !Number.isSafeInteger(Number(value))) {
          throw new Error(`Unsupported or invalid ${name} facet '${value}'`);
        }
        if (facets[name] !== undefined) throw new Error(`Duplicate ${name} facet`);
        facets[name] = Number(value);
      } else {
        if (base.type !== SchemaType.Number || !/^[ \t\r\n]*[+-]?[0-9]+[ \t\r\n]*$/.test(value)) {
          throw new Error(`Unsupported or invalid ${name} facet '${value}'`);
        }
        if (facets[name] !== undefined) throw new Error(`Duplicate ${name} facet`);
        facets[name] = value;
      }
    }
    return { ...base, restrictions: [...base.restrictions, facets] };
  }

  private parseAttributeDefinition(el: Element): SchemaAttributeDefinition {
    const name = el.getAttribute(SchemaAttributes.Name);
    const ref = el.getAttribute(SchemaAttributes.Reference);
    let type = el.getAttribute(SchemaAttributes.Type);
    const use = el.getAttribute(SchemaAttributes.Use);
    if (use && use !== 'optional' && use !== 'required') {
      throw new Error(`Unsupported attribute use '${use}'`);
    }

    const resolvedName = ref ? this.qname(el, ref) :
      { name: name || '', namespaceURI: this.declarationNamespace(el, 'attribute') };
    let typeContext = el;
    const ownNamespace = el.ownerDocument.documentElement.getAttribute('targetNamespace') || null;
    if (ref && (resolvedName.namespaceURI !== 'http://www.w3.org/XML/1998/namespace' ||
        this.imports.get(ownNamespace)?.has(resolvedName.namespaceURI))) {
      const declaration = this.global(el, resolvedName.namespaceURI, SchemaElements.Attribute, resolvedName.name);
      if (!declaration) throw new Error(`Schema attribute reference '${ref}' not found`);
      type = declaration.getAttribute(SchemaAttributes.Type);
      typeContext = declaration;
    }
    const resolvedType = type ? this.qname(typeContext, type) : null;
    const xmlLang = resolvedName.namespaceURI === 'http://www.w3.org/XML/1998/namespace' && resolvedName.name === 'lang';
    let parsedType = (xmlLang || !type) && !type ? SchemaType.String :
      parseType(resolvedType?.namespaceURI === SCHEMA_NAMESPACE_URI ? `xs:${resolvedType.name}` : type, false, false);
    const inline = this.getChildElements(typeContext).find((child) => this.schemaTag(child) === 'xs:simpleType');
    if (this.getChildElements(typeContext).some((child) =>
      child !== inline && this.schemaTag(child) !== 'xs:annotation')) {
      this.document.validationIssues.push(`Unsupported declaration on attribute '${resolvedName.name}'`);
    }
    let simpleType: SchemaSimpleType | undefined;
    if (inline) simpleType = this.parseSimpleType(inline, [], true);
    else if (type && (resolvedType?.namespaceURI === SCHEMA_NAMESPACE_URI &&
      ['string', 'integer', 'positiveInteger', 'anyURI', 'boolean', 'decimal', 'float', 'duration', 'dateTime', 'time', 'date',
        'language', 'NCName', 'NMTOKEN', 'ID', 'IDREF', 'IDREFS', 'NMTOKENS', 'token'].includes(resolvedType.name) ||
      resolvedType?.namespaceURI !== SCHEMA_NAMESPACE_URI && resolvedType &&
        this.findNamedType(typeContext, 'xs:simpleType', resolvedType.name, resolvedType.namespaceURI))) {
      simpleType = this.resolveSimpleType(typeContext, type, [], true);
    } else if (!type) simpleType = { type: SchemaType.String, restrictions: [] };
    if (simpleType) parsedType = simpleType.type;
    const ownFixed = el.getAttribute('fixed');
    const globalFixed = typeContext.getAttribute('fixed');
    const fixed = ownFixed ?? globalFixed;
    const defaultValue = el.getAttribute('default') ?? typeContext.getAttribute('default');
    if ((defaultValue !== null || fixed !== null) &&
        (simpleType?.lexical === 'IDREF' || simpleType?.list === 'IDREF')) {
      throw new Error('Default or fixed ID reference values are not supported');
    }
    if (fixed !== null && defaultValue !== null) throw new Error(`Conflicting value constraints on attribute '${resolvedName.name}'`);
    if (defaultValue !== null && (use === 'required' || !simpleType || simpleType.lexical === 'ID' ||
        validateSimpleValue(defaultValue, simpleType))) {
      throw new Error(`Invalid default for attribute '${resolvedName.name}'`);
    }
    if (fixed !== null) {
      if (!simpleType || !supportsFixedValue(simpleType) || simpleType.lexical === 'ID') {
        throw new Error(`Unsupported fixed value type on attribute '${resolvedName.name}'`);
      }
      if (validateSimpleValue(fixed, simpleType)) throw new Error(`Invalid fixed value on attribute '${resolvedName.name}'`);
      if (ownFixed !== null && globalFixed !== null && typeContext !== el &&
          (validateSimpleValue(globalFixed, simpleType) || !fixedValueEquals(ownFixed, globalFixed, simpleType))) {
        throw new Error(`Conflicting fixed values on attribute '${resolvedName.name}'`);
      }
    }

    return {
      name: resolvedName.name,
      namespaceURI: resolvedName.namespaceURI,
      type: parsedType,
      simpleType,
      fixedValue: fixed ?? undefined,
      unsupportedReason: parsedType === SchemaType.Complex
        ? 'This attribute type is not supported for editing.' : null,
      isRef: !!ref,
      use:
        use === SchemaConstants.Required
          ? SchemaAttributeUse.Required
          : SchemaAttributeUse.Optional,
    };
  }

  private parseAbstractElements(): Array<AbstractElement & { namespaceURI: string | null }> {
    const rootElements = [...this.schemas.values()].flatMap(document =>
      this.getChildElements(document.documentElement, SchemaElements.Element));
    const groups = rootElements
      .filter(
        (el) =>
          ['true', '1'].includes(el.getAttribute(SchemaAttributes.Abstract) ?? ''),
      )
      .map((el) => ({ name: el.getAttribute('name') || '',
        namespaceURI: el.ownerDocument.documentElement.getAttribute('targetNamespace') || null, elements: [] as SchemaElement[] }));
    this.abstractElements = groups;
    // Populate names before resolving the content models of substitution members.
    groups.forEach((group) => {
      group.elements = rootElements
        .filter((child) => {
          const value = child.getAttribute(SchemaAttributes.SubstitutionGroup);
          const ref = value && this.qname(child, value);
          return ref && ref.name === group.name && ref.namespaceURI === group.namespaceURI;
        })
        .map((child) => new SchemaElement(child.getAttribute('name') || '', SchemaType.Complex,
          child.ownerDocument.documentElement.getAttribute('targetNamespace') || null));
    });
    groups.forEach((group) => {
      group.elements = rootElements
        .filter((child) => {
          const value = child.getAttribute(SchemaAttributes.SubstitutionGroup);
          const ref = value && this.qname(child, value);
          return ref && ref.name === group.name && ref.namespaceURI === group.namespaceURI;
        })
        .map((child) => this.parseElement(child));
    });
    return groups;
  }

  // gets child elements by type, or all if no type is provided
  private getChildElements(parent: Element, type?: string): Element[] {
    let children: Element[] = [];

    for (const child of parent.childNodes) {
      if (child.nodeType === NodeType.ELEMENT) {
        if (!type || this.schemaTag(child as Element) === type) {
          children = [...children, child as Element];
        }
      }
    }

    return children;
  }
}
