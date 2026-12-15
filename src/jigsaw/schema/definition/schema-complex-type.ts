import type { SchemaElement } from './schema-element';

export enum SchemaContentTypes {
  Sequence = 'sequence',
  Choice = 'choice',
  Empty = 'empty',
  Unsupported = 'unsupported',
}

export interface SchemaElementOccurance {
  name: string;
  namespaceURI?: string | null;
  min: number;
  max: number;
  definition?: SchemaElement;
}

export const isSchemaElementOccurance = (
  occurance: any,
): occurance is SchemaElementOccurance =>
  (occurance as SchemaElementOccurance).name !== undefined;

export type SchemaComplexTypeStructure =
  | SchemaElementOccurance
  | SchemaComplexType;

export interface SchemaComplexType {
  type: SchemaContentTypes;
  mixed: boolean;
  min: number;
  max: number;
  structure: SchemaComplexTypeStructure[];
}

export const hasUnsupportedContent = (content?: SchemaComplexType): boolean => {
  const seen = new Set<SchemaComplexType>();
  const inspect = (item: SchemaComplexType): boolean => {
    if (seen.has(item)) return false;
    seen.add(item);
    return item.type === SchemaContentTypes.Unsupported ||
      !!item.structure?.some(child => !isSchemaElementOccurance(child) && inspect(child));
  };
  return !!content && inspect(content);
};

export const isSchemaChoice = (def: SchemaComplexTypeStructure): boolean =>
  !isSchemaElementOccurance(def) && def.type === SchemaContentTypes.Choice;

export const isSchemaSequence = (def: SchemaComplexTypeStructure): boolean =>
  !isSchemaElementOccurance(def) && def.type === SchemaContentTypes.Sequence;

/*


INGREDIENTs

{
  type: 'sequence',
  mixed: false,
  structure:[
    {
      name: 'ingredient',
      min: 1,
      max; Infinity
    },
  ]
}

SECTION

{
  type: 'sequence',
  mixed: false,
  structure:[
    {
      name: 'title',
    },
    {
      type: 'choice'
      mixed: false,
      min: 1,
      max: inifity,
      structure: [
        {
          name: 'p',
        },
        {
          name: 'list',
        }
      ]
    }
  ]
}

PARAGRAPH

{
  type: 'choice',
  mixed: true,
  min: 1,
  max: inifity,
  structure: [
    {
      name: 'b',
    },
    {
      name: 'i',
    },
    {
      name: 'u',
    }
  ]
}

*/
