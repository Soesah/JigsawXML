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

export function acceptsSchemaChildren(type: SchemaComplexType | undefined, names: SchemaElement[]): boolean {
  if (!type || type.type === SchemaContentTypes.Empty) return names.length === 0;
  const cache = new Map<SchemaComplexTypeStructure, Map<number, Set<number>>>();
  const match = (item: SchemaComplexTypeStructure, start: number): Set<number> => {
    const cached = cache.get(item)?.get(start);
    if (cached) return cached;
    const min = item.min;
    const max = Math.min(item.max, names.length + min + 1);
    let positions = new Set([start]);
    const accepted = new Set<number>();
    for (let count = 0; count <= max && positions.size; count++) {
      if (count >= min) positions.forEach((position) => accepted.add(position));
      if (count === max) break;
      const next = new Set<number>();
      positions.forEach((position) => {
        if (isSchemaElementOccurance(item)) {
          if (names[position]?.name === item.name &&
              names[position]?.namespaceURI === (item.namespaceURI ?? null) &&
              (!item.definition || names[position] === item.definition)) next.add(position + 1);
        } else {
          matchOnce(item, position).forEach((end) => next.add(end));
        }
      });
      if (count >= min && [...next].every((position) => positions.has(position))) break;
      positions = next;
    }
    if (!cache.has(item)) cache.set(item, new Map());
    cache.get(item)!.set(start, accepted);
    return accepted;
  };
  const matchOnce = (group: SchemaComplexType, start: number): Set<number> => {
    if (group.type === SchemaContentTypes.Unsupported) return new Set();
    if (group.type === SchemaContentTypes.Choice) {
      const ends = new Set<number>();
      group.structure.forEach((item) => match(item, start).forEach((end) => ends.add(end)));
      return ends;
    }
    let positions = new Set([start]);
    group.structure.forEach((item) => {
      const next = new Set<number>();
      positions.forEach((position) => match(item, position).forEach((end) => next.add(end)));
      positions = next;
    });
    return positions;
  };
  return match(type, 0).has(names.length);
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
