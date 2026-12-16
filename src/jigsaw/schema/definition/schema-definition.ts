import { SchemaElement } from './schema-element';
import { SchemaSimpleType } from './schema-simple-type';

export enum SchemaType {
  String,
  Number,
  Complex,
  Abstract,
  Boolean,
  Decimal,
  Float,
  Duration,
  DateTime,
  Time,
  Date,
}

export enum ElementType {
  Element = 'element',
  Choice = 'choice',
  Sequence = 'sequence',
  ComplexType = 'complexType',
  Attribute = 'attribute',
}

export enum SchemaAttributeUse {
  Required,
  Optional,
}

export interface SchemaElementDefinition {
  name: string;
  namespaceURI: string | null;
  type: SchemaType;
  typeName: string;
  isRef: boolean;
  minOccurs: number;
  maxOccurs: number;
  complexNode?: Element;
  simpleType?: SchemaSimpleType;
  fixedValue?: string;
}

export interface SchemaAttributeDefinition {
  name: string;
  namespaceURI: string | null;
  type: SchemaType;
  isRef: boolean;
  use: SchemaAttributeUse;
  unsupportedReason: string | null;
  simpleType?: SchemaSimpleType;
  fixedValue?: string;
}

export interface AbstractElement {
  name: string;
  elements: SchemaElement[];
}

export const parseType = (
  type: string | null,
  isComplexType: boolean,
  isAbstract: boolean,
): SchemaType => {
  if (isComplexType) {
    return SchemaType.Complex;
  } else if (isAbstract) {
    return SchemaType.Complex;
  } else {
    switch (type) {
      case 'xs:string':
        return SchemaType.String;
      case 'xs:integer':
        return SchemaType.Number;
    }
  }
  return SchemaType.Complex;
};
