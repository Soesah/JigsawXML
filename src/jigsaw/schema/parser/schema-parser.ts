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
  private abstractElements: AbstractElement[] = [];
  private schema!: Document;
  private targetNamespace: string | null = null;

  private qname(el: Element, value: string): { name: string; namespaceURI: string | null } {
    const parts = value.split(':');
    if (parts.length > 2 || parts.some((part) => !part)) throw new Error(`Invalid schema QName '${value}'`);
    const namespaceURI = el.lookupNamespaceURI(parts.length === 2 ? parts[0] : null);
    if (parts.length === 2 && !namespaceURI) throw new Error(`Unbound schema prefix in '${value}'`);
    return { name: parts[parts.length - 1], namespaceURI };
  }

  private declarationNamespace(el: Element, kind: 'element' | 'attribute'): string | null {
    if (el.parentElement === this.schema.documentElement) return this.targetNamespace;
    const form = el.getAttribute('form') || this.schema.documentElement.getAttribute(`${kind}FormDefault`);
    return form === 'qualified' ? this.targetNamespace : null;
  }

  private schemaTag(el: Element): string {
    return el.namespaceURI === SCHEMA_NAMESPACE_URI ? `xs:${el.localName}` : '';
  }

  constructor() {
    this.document = new SchemaDocument();
  }

  public parse(schema: Document): SchemaDocument {
    this.document = new SchemaDocument();
    this.abstractElements = [];
    this.schema = schema;
    this.targetNamespace = schema.documentElement.getAttribute('targetNamespace') || null;
    // collect abstract elements from substitution grouped elements
    this.abstractElements = this.parseAbstractElements();
    this.parseElements(true);
    this.abstractElements.forEach((group) =>
      group.elements.forEach((element) => this.document.addElement(element)),
    );

    return this.document;
  }

  private parseElements(root: boolean = false) {
    // get the possible root elements
    const elements = this.getChildElements(
      this.schema.documentElement,
      SchemaElements.Element,
    ).filter(
      (el) =>
        !el.getAttribute(SchemaAttributes.Abstract) &&
        !el.getAttribute(SchemaAttributes.SubstitutionGroup),
    );

    elements.forEach((el) => {
      const element = this.parseElement(el, root);
      this.document.addElement(element);
    });
  }

  private parseElement(el: Element, root: boolean = false): SchemaElement {
    const def = this.parseElementDefinition(el);
    const element = new SchemaElement(def.name, def.type, def.namespaceURI);
    if (element.type === SchemaType.Complex && def.complexNode) {
      const { content, attributes } = this.parseTypeDefinition(def.complexNode, []);
      element.setAttributes(attributes);
      element.setComplexType(content);
    }

    element.setRoot(root);
    return element;
  }

  private parseTypeDefinition(type: Element, ancestors: Element[]): {
    content: SchemaComplexType;
    attributes: SchemaAttribute[];
  } {
    if (ancestors.includes(type)) throw new Error('Circular complex type extension is not supported');
    const children = this.getChildElements(type).filter((child) => this.schemaTag(child) !== 'xs:annotation');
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
      if (baseName.namespaceURI !== this.targetNamespace) {
        throw new Error(`External or built-in complex content base '${base}' is not supported`);
      }
      const baseType = this.getNamedComplexType('extension', baseName.name);
      const inherited = this.parseTypeDefinition(baseType, [...ancestors, type]);
      const parts = this.getChildElements(extension).filter((child) => this.schemaTag(child) !== 'xs:annotation');
      const unsupported = parts.find((child) =>
        !['xs:sequence', 'xs:choice', 'xs:attribute'].includes(this.schemaTag(child)));
      if (unsupported) throw new Error(`Unsupported extension content '${unsupported.nodeName}'`);
      const particles = parts.filter((child) => ['xs:sequence', 'xs:choice'].includes(this.schemaTag(child)));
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

    const unsupported = children.find((child) => !['xs:sequence', 'xs:choice', 'xs:attribute'].includes(this.schemaTag(child)));
    if (unsupported) throw new Error(`Unsupported complex type content '${unsupported.nodeName}'`);
    const particles = children.filter((child) => ['xs:sequence', 'xs:choice'].includes(this.schemaTag(child)));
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
      const min = parseInt(
        structureEl.getAttribute(SchemaAttributes.Min) || SchemaConstants.One,
        10,
      );
      const max =
        structureEl.getAttribute(SchemaAttributes.Max) ===
        SchemaConstants.Unbounded
          ? Infinity
          : parseInt(
              structureEl.getAttribute(SchemaAttributes.Max) ||
                SchemaConstants.One,
              10,
            );
      content.min = min;
      content.max = max;

      switch (this.schemaTag(structureEl)) {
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
              (abs) => abs.name === def.name && def.namespaceURI === this.targetNamespace,
            );
            if (abstractContent && abstractContent.elements.length) {
              const alternatives = abstractContent.elements.map((abs) => ({
                name: abs.name,
                min: 1,
                max: 1,
                ...(abs.namespaceURI ? { namespaceURI: abs.namespaceURI } : {}),
              }));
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
              structure = [
                ...structure,
                {
                  name: def.name,
                  min: def.minOccurs,
                  max: def.maxOccurs,
                  ...(def.namespaceURI ? { namespaceURI: def.namespaceURI } : {}),
                },
              ];
            }
            // add the element to the parser's known elements if they are not references
            if (!def.isRef) {
              const element = this.parseElement(child);
              this.document.addElement(element);
            }
            break;
          case SchemaElements.Choice:
          case SchemaElements.Sequence:
            const content = this.parseComplexType(child);
            structure = [...structure, content];
            break;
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

  private parseAttributes(parent: Element): SchemaAttribute[] {
    const attributeEls = this.getChildElements(
      parent,
      SchemaElements.Attribute,
    );

    return attributeEls.map((el) => {
      const def = this.parseAttributeDefinition(el);
      return new SchemaAttribute(def.name, def.type, def.use, def.namespaceURI, def.unsupportedReason);
    });
  }

  // parse definitions
  private parseElementDefinition(el: Element): SchemaElementDefinition {
    const name = el.getAttribute(SchemaAttributes.Name);
    const ref = el.getAttribute(SchemaAttributes.Reference);
    const type = el.getAttribute(SchemaAttributes.Type) || '';
    const resolvedType = type ? this.qname(el, type) : null;
    const minOccurs = el.getAttribute(SchemaAttributes.Min)
      ? parseInt(`${el.getAttribute(SchemaAttributes.Min)}`, 10)
      : 1;
    const maxOccurs =
      el.getAttribute(SchemaAttributes.Max) === SchemaConstants.Unbounded
        ? Infinity
        : parseInt(
            el.getAttribute(SchemaAttributes.Max) || SchemaConstants.One,
            10,
          );
    const abstract = el.getAttribute(SchemaAttributes.Abstract) ? true : false;
    const complexType =
      (el.firstElementChild &&
        this.schemaTag(el.firstElementChild) === SchemaElements.ComplexType) ||
      false;

    const resolvedName = ref ? this.qname(el, ref) :
      { name: name || '', namespaceURI: this.declarationNamespace(el, 'element') };
    if (ref && resolvedName.namespaceURI !== this.targetNamespace) {
      throw new Error(`External schema element reference '${ref}' is not supported`);
    }
    if (resolvedType && resolvedType.namespaceURI !== SCHEMA_NAMESPACE_URI &&
        resolvedType.namespaceURI !== this.targetNamespace) {
      throw new Error(`External schema type '${type}' is not supported`);
    }

    const def: SchemaElementDefinition = {
      name: resolvedName.name,
      namespaceURI: resolvedName.namespaceURI,
      type: parseType(resolvedType?.namespaceURI === SCHEMA_NAMESPACE_URI ? `xs:${resolvedType.name}` : type, complexType, abstract),
      typeName: resolvedType?.name || '',
      isRef: !!ref,
      minOccurs,
      maxOccurs,
    };

    if (complexType && el.firstElementChild) {
      def.complexNode = el.firstElementChild;
    } else if (
      def.type === SchemaType.Complex &&
      !complexType &&
      !def.isRef &&
      !abstract
    ) {
      // find the complex type in the document as long this is not a reference element
      def.complexNode = this.getNamedComplexType(def.name, def.typeName);
    }

    return def;
  }

  private getNamedComplexType(name: string, type: string): Element {
    let el;
    // assuming named complex types are root children
    this.getChildElements(this.schema.documentElement).forEach(
      (child: Element) => {
        if (this.schemaTag(child) === SchemaElements.ComplexType &&
            child.getAttribute(SchemaAttributes.Name) === type) {
          el = child;
        }
      },
    );

    if (!el) {
      throw new Error(
        `Unable to find complexType '${type}' for '${name}' as root child`,
      );
    }

    return el;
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
    if (ref && resolvedName.namespaceURI !== this.targetNamespace &&
        resolvedName.namespaceURI !== 'http://www.w3.org/XML/1998/namespace') {
      throw new Error(`External schema attribute reference '${ref}' is not supported`);
    }
    let typeContext = el;
    if (ref && resolvedName.namespaceURI === this.targetNamespace) {
      const declaration = this.getChildElements(this.schema.documentElement, SchemaElements.Attribute)
        .find((child) => child.getAttribute('name') === resolvedName.name);
      if (!declaration) throw new Error(`Schema attribute reference '${ref}' not found`);
      type = declaration.getAttribute(SchemaAttributes.Type);
      typeContext = declaration;
    }
    const resolvedType = type ? this.qname(typeContext, type) : null;
    const xmlLang = resolvedName.namespaceURI === 'http://www.w3.org/XML/1998/namespace' && resolvedName.name === 'lang';
    const parsedType = xmlLang && !type ? SchemaType.String :
      parseType(resolvedType?.namespaceURI === SCHEMA_NAMESPACE_URI ? `xs:${resolvedType.name}` : type, false, false);
    const restricted = [el, typeContext].some((declaration) =>
      declaration.hasAttribute('fixed') || declaration.hasAttribute('default') ||
      this.getChildElements(declaration).some((child) => this.schemaTag(child) === 'xs:simpleType'));

    return {
      name: resolvedName.name,
      namespaceURI: resolvedName.namespaceURI,
      type: parsedType,
      unsupportedReason: restricted || parsedType === SchemaType.Complex
        ? 'Fixed/default values or this attribute type are not supported for editing.' : null,
      isRef: !!ref,
      use:
        use === SchemaConstants.Required
          ? SchemaAttributeUse.Required
          : SchemaAttributeUse.Optional,
    };
  }

  private parseAbstractElements(): AbstractElement[] {
    const rootElements = this.getChildElements(this.schema.documentElement, SchemaElements.Element);
    const groups = rootElements
      .filter(
        (el) =>
          el.getAttribute(SchemaAttributes.Abstract) === SchemaConstants.True,
      )
      .map((el) => ({ name: el.getAttribute('name') || '', elements: [] as SchemaElement[] }));
    this.abstractElements = groups;
    // Populate names before resolving the content models of substitution members.
    groups.forEach((group) => {
      group.elements = rootElements
        .filter((child) => {
          const value = child.getAttribute(SchemaAttributes.SubstitutionGroup);
          const ref = value && this.qname(child, value);
          return ref && ref.name === group.name && ref.namespaceURI === this.targetNamespace;
        })
        .map((child) => new SchemaElement(child.getAttribute('name') || '', SchemaType.Complex, this.targetNamespace));
    });
    groups.forEach((group) => {
      group.elements = rootElements
        .filter((child) => {
          const value = child.getAttribute(SchemaAttributes.SubstitutionGroup);
          const ref = value && this.qname(child, value);
          return ref && ref.name === group.name && ref.namespaceURI === this.targetNamespace;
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
