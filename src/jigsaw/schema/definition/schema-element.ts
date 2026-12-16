import { SchemaAttribute } from './schema-attribute';
import { SchemaType } from './schema-definition';
import { SchemaSimpleType } from './schema-simple-type';
import {
  SchemaComplexType,
  isSchemaElementOccurance,
  isSchemaChoice,
} from './schema-complex-type';

export class SchemaElement {
  public name: string;
  public type: SchemaType;
  public complexType?: SchemaComplexType;
  public attributes: SchemaAttribute[] = [];
  public root: boolean = false;
  public namespaceURI: string | null;
  public simpleType?: SchemaSimpleType;
  public fixedValue?: string;

  constructor(name: string, type: SchemaType, namespaceURI: string | null = null) {
    this.name = name;
    this.type = type;
    this.namespaceURI = namespaceURI;
  }

  get isComplexType(): boolean {
    return this.type === SchemaType.Complex;
  }

  get valueType(): SchemaType {
    return this.simpleType?.type ?? this.type;
  }

  public setAttributes(attributes: SchemaAttribute[]) {
    this.attributes = attributes;
  }

  public getAttribute(name: string, namespaceURI: string | null = null): SchemaAttribute {
    const attribute = this.attributes.find((attr) => attr.name === name && attr.namespaceURI === namespaceURI);

    if (!attribute) {
      throw new Error(
        `Attribute '${name}' not declared on element '${this.name}'`,
      );
    }

    return attribute;
  }

  public setComplexType(complexType: SchemaComplexType) {
    this.complexType = complexType;
  }

  public getMinOccurs(name: string): number {
    if (this.complexType) {
      const occ = this.complexType.structure.find((def) => {
        if (isSchemaElementOccurance(def)) {
          return def.name === name;
        } else if (isSchemaChoice(def)) {
          // console.log(def);
          return 1;
        }
      });
      if (occ) {
        return occ.min;
      }
    }
    throw new Error(`${name} is not a child of ${this.name}`);
  }

  public setRoot(root: boolean) {
    this.root = root;
  }
}
