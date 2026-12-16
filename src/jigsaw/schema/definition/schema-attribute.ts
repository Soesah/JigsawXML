import { SchemaType, SchemaAttributeUse } from './schema-definition';
import { SchemaSimpleType } from './schema-simple-type';

export class SchemaAttribute {
  public name: string;
  public type: SchemaType;
  public use: SchemaAttributeUse;
  public namespaceURI: string | null;
  public unsupportedReason: string | null;
  public simpleType?: SchemaSimpleType;
  public fixedValue?: string;

  constructor(name: string, type: SchemaType, use: SchemaAttributeUse, namespaceURI: string | null = null,
    unsupportedReason: string | null = null) {
    this.name = name;
    this.type = type;
    this.use = use;
    this.namespaceURI = namespaceURI;
    this.unsupportedReason = unsupportedReason;
  }
}
