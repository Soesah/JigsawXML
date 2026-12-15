export interface ExpandedName {
  readonly name: string;
  readonly namespaceURI?: string | null;
}

export interface ChangeAttribute {
  readonly name: string;
  readonly namespaceURI: string | null;
  readonly value: string;
}

export interface ChangeSnapshot {
  readonly element: Readonly<{ name: string; namespaceURI: string | null; attributes: readonly ChangeAttribute[] }>;
  readonly child: Readonly<{ name: string; namespaceURI: string | null; text: string }>;
}

export type ChangeOperation =
  | Readonly<{ type: 'setAttribute'; name: string; namespaceURI?: string | null; value: string }>
  | Readonly<{ type: 'removeAttribute'; name: string; namespaceURI?: string | null }>;

export interface ChangeHook {
  readonly element: ExpandedName;
  readonly child: ExpandedName;
  readonly apply: (change: Readonly<{ before: ChangeSnapshot; after: ChangeSnapshot }>) => readonly ChangeOperation[];
}

export function normalizeChangeHooks(value: readonly ChangeHook[]): readonly ChangeHook[] {
  if (!Array.isArray(value)) throw new TypeError('Change hooks must be an array.');
  const name = (value: ExpandedName): ExpandedName => {
    if (!value || typeof value !== 'object' || typeof value.name !== 'string' || !value.name ||
        value.name.includes(':') || (value.namespaceURI !== undefined && value.namespaceURI !== null &&
        (typeof value.namespaceURI !== 'string' || !value.namespaceURI))) {
      throw new TypeError('Change hook names must be local names with an optional namespace URI.');
    }
    return Object.freeze({ name: value.name, namespaceURI: value.namespaceURI ?? null });
  };
  return Object.freeze(value.map(hook => {
    if (!hook || typeof hook !== 'object' || typeof hook.apply !== 'function') {
      throw new TypeError('Each change hook requires element and child names and an apply function.');
    }
    return Object.freeze({ element: name(hook.element), child: name(hook.child), apply: hook.apply });
  }));
}
