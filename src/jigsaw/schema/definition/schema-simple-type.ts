import { SchemaType } from './schema-definition';

export interface SchemaSimpleType {
  type: SchemaType.String | SchemaType.Number | SchemaType.Boolean | SchemaType.Decimal | SchemaType.Float |
    SchemaType.Duration | SchemaType.DateTime | SchemaType.Time | SchemaType.Date;
  restrictions: SchemaValueFacets[];
  whitespace?: 'collapse';
  lexical?: 'language' | 'NCName' | 'NMTOKEN' | 'ID' | 'IDREF';
  list?: 'IDREF' | 'NMTOKEN';
  union?: SchemaSimpleType[];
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

/** Compares supported fixed values in their XSD value space, not their lexical spelling. */
export function fixedValueEquals(value: string, fixed: string, type: SchemaSimpleType): boolean {
  if (type.union) {
    const member = (text: string) => type.union!.find(candidate => !validateSimpleValue(text, candidate));
    const left = member(value);
    const right = member(fixed);
    if (!left || !right) return false;
    const normalize = (text: string, selected: SchemaSimpleType) => selected.whitespace === 'collapse'
      ? text.replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '') : text;
    return normalize(value, left) === normalize(fixed, right);
  }
  if (type.type === SchemaType.Number) return BigInt(value.trim()) === BigInt(fixed.trim());
  if (type.type === SchemaType.Boolean) return parseBooleanValue(value) === parseBooleanValue(fixed);
  if (type.type === SchemaType.Decimal) {
    const canonical = (text: string) => {
      const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text.trim())!;
      const integer = (match[2] || '0').replace(/^0+/, '') || '0';
      const fraction = (match[3] || '').replace(/0+$/, '');
      return `${match[1] === '-' && (integer !== '0' || fraction) ? '-' : ''}${integer}.${fraction}`;
    };
    return canonical(value) === canonical(fixed);
  }
  const normalize = (text: string) => type.whitespace === 'collapse'
    ? text.replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '') : text;
  return normalize(value) === normalize(fixed);
}

export function supportsFixedValue(type: SchemaSimpleType): boolean {
  return [SchemaType.String, SchemaType.Number, SchemaType.Boolean, SchemaType.Decimal].includes(type.type) &&
    (!type.union || type.union.every(supportsFixedValue));
}

export function validateFixedValue(value: string, fixed: string, type: SchemaSimpleType): string | null {
  const error = validateSimpleValue(value, type);
  if (error) return error;
  return fixedValueEquals(value, fixed, type) ? null : 'must match its fixed value';
}

export function validateElementValue(value: string, type: SchemaSimpleType, fixed?: string): string | null {
  if (fixed !== undefined && value === '') return null;
  return fixed === undefined ? validateSimpleValue(value, type) : validateFixedValue(value, fixed, type);
}

function validTimezone(value: string | undefined): boolean {
  if (!value || value === 'Z') return true;
  const hour = Number(value.slice(1, 3));
  const minute = Number(value.slice(4, 6));
  return hour <= 14 && minute <= 59 && (hour !== 14 || minute === 0);
}

function validDate(yearText: string, monthText: string, dayText: string): boolean {
  const digits = yearText.startsWith('-') ? yearText.slice(1) : yearText;
  if ((digits.length > 4 && digits.startsWith('0')) || /^0+$/.test(digits)) return false;
  const remainder = Number(digits.slice(-4));
  const astronomicalYear = yearText.startsWith('-') ? 1 - remainder : remainder;
  const leap = astronomicalYear % 4 === 0 &&
    (astronomicalYear % 100 !== 0 || astronomicalYear % 400 === 0);
  const month = Number(monthText);
  const day = Number(dayText);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}

function validTime(hourText: string, minuteText: string, secondText: string, fraction: string | undefined): boolean {
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  return hour <= 24 && minute <= 59 && second <= 59 &&
    (hour !== 24 || (minute === 0 && second === 0 && (!fraction || /^0+$/.test(fraction))));
}

function validateExtendedValue(value: string, type: SchemaSimpleType['type']): string | null {
  const text = value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  const decimal = '[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)';
  if (type === SchemaType.Decimal) return new RegExp(`^${decimal}$`).test(text) ? null : 'must be a decimal';
  if (type === SchemaType.Float) {
    return new RegExp(`^(?:${decimal}(?:[eE][+-]?[0-9]+)?|INF|-INF|NaN)$`).test(text) ? null : 'must be a float';
  }
  if (type === SchemaType.Duration) {
    const match = /^-?P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(text);
    return match && match.slice(1).some(part => part !== undefined) &&
      (!text.includes('T') || match.slice(4).some(part => part !== undefined)) ? null : 'must be a duration';
  }
  if (type === SchemaType.Date || type === SchemaType.DateTime) {
    const match = /^(-?\d{4,})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})?$/.exec(text);
    const hasTime = match?.[4] !== undefined;
    return match && hasTime === (type === SchemaType.DateTime) && validDate(match[1], match[2], match[3]) &&
      (!hasTime || validTime(match[4], match[5], match[6], match[7])) && validTimezone(match[8])
      ? null : type === SchemaType.Date ? 'must be a date' : 'must be a dateTime';
  }
  if (type === SchemaType.Time) {
    const match = /^(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/.exec(text);
    return match && validTime(match[1], match[2], match[3], match[4]) && validTimezone(match[5])
      ? null : 'must be a time';
  }
  return null;
}

/** Returns a diagnostic, or null when the value satisfies the supported type. */
export function validateSimpleValue(value: string, simpleType: SchemaSimpleType): string | null {
  if (simpleType.union && simpleType.union.every(member => validateSimpleValue(value, member) !== null)) {
    return 'does not match any union member';
  }
  const extendedError = validateExtendedValue(value, simpleType.type);
  if (extendedError) return extendedError;
  const number = simpleType.type === SchemaType.Number;
  if (simpleType.type === SchemaType.Boolean && parseBooleanValue(value) === undefined) return 'must be a boolean';
  const normalize = (text: string) => simpleType.whitespace === 'collapse'
    ? text.replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '') : text;
  const normalized = number ? value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '') : normalize(value);
  const nameStart = 'A-Z_a-z\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u02ff\\u0370-\\u037d\\u037f-\\u1fff\\u200c-\\u200d\\u2070-\\u218f\\u2c00-\\u2fef\\u3001-\\ud7ff\\uf900-\\ufdcf\\ufdf0-\\ufffd\\u{10000}-\\u{effff}';
  const nameChar = `${nameStart}\\-.0-9\\u00b7\\u0300-\\u036f\\u203f-\\u2040`;
  if ((simpleType.lexical === 'NCName' || simpleType.lexical === 'ID' || simpleType.lexical === 'IDREF') &&
      !new RegExp(`^[${nameStart}][${nameChar}]*$`, 'u').test(normalized)) return 'must be an XML NCName';
  if (simpleType.lexical === 'NMTOKEN' &&
      !new RegExp(`^[:${nameChar}]+$`, 'u').test(normalized)) return 'must be an XML NMTOKEN';
  if (simpleType.lexical === 'language' &&
      !/^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/.test(normalized)) return 'must be an XML language tag';
  if (simpleType.list && (!normalized || normalized.split(' ').some(item =>
    validateSimpleValue(item, { type: SchemaType.String, restrictions: [], lexical: simpleType.list })))) {
    return 'must be a nonempty list of XML names';
  }
  if (number && !/^[+-]?[0-9]+$/.test(normalized)) return 'must be an integer';
  const numeric = number ? BigInt(normalized) : null;
  const length = simpleType.list ? normalized.split(' ').length : Array.from(normalized).length;
  for (const facets of simpleType.restrictions) {
    if (facets.enumeration && !facets.enumeration.some((candidate) =>
      number ? BigInt(candidate.trim()) === numeric : normalize(candidate) === normalized)) return 'does not match an enumeration value';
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
