import { SchemaType, SchemaAttributeUse } from './schema-definition';

export class SchemaAttribute {
  public name: string;
  public type: SchemaType;
  public use: SchemaAttributeUse;
  public namespaceURI: string | null;

  constructor(name: string, type: SchemaType, use: SchemaAttributeUse, namespaceURI: string | null = null) {
    this.name = name;
    this.type = type;
    this.use = use;
    this.namespaceURI = namespaceURI;
  }
}
