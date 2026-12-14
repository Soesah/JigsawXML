import { SchemaType } from './schema-definition';

export interface SchemaSimpleType {
  type: SchemaType.String | SchemaType.Number | SchemaType.Boolean;
  restrictions: SchemaValueFacets[];
}

export interface SchemaValueFacets {
  enumeration?: string[];
  length?: number;
  minLength?: number;
  maxLength?: number;
  minInclusive?: string;
  maxInclusive?: string;
  minExclusive?: string;
  maxExclusive?: string;
}

export function parseBooleanValue(value: string): boolean | undefined {
  const normalized = value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return undefined;
}

/** Returns a diagnostic, or null when the value satisfies the supported type. */
export function validateSimpleValue(value: string, simpleType: SchemaSimpleType): string | null {
  const number = simpleType.type === SchemaType.Number;
  if (simpleType.type === SchemaType.Boolean && parseBooleanValue(value) === undefined) return 'must be a boolean';
  const normalized = number ? value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '') : value;
  if (number && !/^[+-]?[0-9]+$/.test(normalized)) return 'must be an integer';
  const numeric = number ? BigInt(normalized) : null;
  const length = Array.from(value).length;
  for (const facets of simpleType.restrictions) {
    if (facets.enumeration && !facets.enumeration.some((candidate) =>
      number ? BigInt(candidate.trim()) === numeric : candidate === value)) return 'does not match an enumeration value';
    if (facets.length !== undefined && length !== facets.length) return `must have length ${facets.length}`;
    if (facets.minLength !== undefined && length < facets.minLength) return `must have length at least ${facets.minLength}`;
    if (facets.maxLength !== undefined && length > facets.maxLength) return `must have length at most ${facets.maxLength}`;
    if (numeric !== null) {
      if (facets.minInclusive !== undefined && numeric < BigInt(facets.minInclusive.trim())) return `must be at least ${facets.minInclusive}`;
      if (facets.maxInclusive !== undefined && numeric > BigInt(facets.maxInclusive.trim())) return `must be at most ${facets.maxInclusive}`;
      if (facets.minExclusive !== undefined && numeric <= BigInt(facets.minExclusive.trim())) return `must be greater than ${facets.minExclusive}`;
      if (facets.maxExclusive !== undefined && numeric >= BigInt(facets.maxExclusive.trim())) return `must be less than ${facets.maxExclusive}`;
    }
  }
  return null;
}
