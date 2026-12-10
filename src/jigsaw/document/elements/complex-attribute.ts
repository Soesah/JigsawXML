import { SchemaAttribute } from '../../schema/definition/schema-attribute';
import {
  SchemaAttributeUse,
  SchemaType,
} from '../../schema/definition/schema-definition';

export class ComplexAttribute {
  public name: string;
  public value: string;
  public schema: SchemaAttribute;
  public namespaceURI: string | null;

  constructor(name: string, value: string, schema: SchemaAttribute, namespaceURI: string | null = null) {
    this.name = name;
    this.value = value;
    this.schema = schema;
    this.namespaceURI = namespaceURI;
  }

  get type(): SchemaType {
    return this.schema.type;
  }

  get required(): boolean {
    return this.schema.use === SchemaAttributeUse.Required;
  }
}
