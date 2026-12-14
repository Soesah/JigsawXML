export interface NodeConfig {
  node: string;
  name: string;
  help?: string;
  namespaceURI?: string | null;
  attributes?: AttributeConfig[];
}

export interface AttributeConfig {
  attribute: string;
  name: string;
  namespaceURI?: string | null;
}

export const inlineRoles = ['bold', 'italic', 'underline', 'strikethrough', 'code', 'superscript', 'subscript'] as const;
export const blockRoles = ['paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6',
  'blockquote', 'codeBlock'] as const;
export const listRoles = ['bulletList', 'orderedList', 'listItem'] as const;
export type InlineRole = typeof inlineRoles[number];
export type BlockRole = typeof blockRoles[number];
export type TextEditorRole = InlineRole | BlockRole | typeof listRoles[number];
export interface ElementMapping {
  name: string;
  namespaceURI: string | null;
}

export interface SplitItemMapping {
  container: ElementMapping;
  item: ElementMapping;
  content: ElementMapping;
}

export class NodeConfiguration {
  private config: NodeConfig[];
  private mappings: Partial<Record<TextEditorRole, ElementMapping>> = {};
  private splitItems: SplitItemMapping[] = [];

  constructor(config: unknown) {
    const object = !Array.isArray(config) && config !== null && typeof config === 'object'
      ? config as Record<string, unknown> : null;
    const nodes = object ? object.nodes : config;
    if (!Array.isArray(nodes) || nodes.some((entry) => !entry || typeof entry !== 'object' ||
      typeof entry.node !== 'string' || typeof entry.name !== 'string' ||
      (entry.help !== undefined && typeof entry.help !== 'string') ||
      (entry.namespaceURI !== undefined && entry.namespaceURI !== null && typeof entry.namespaceURI !== 'string') ||
      (entry.attributes !== undefined && (!Array.isArray(entry.attributes) || entry.attributes.some((attribute: unknown) => {
        if (!attribute || typeof attribute !== 'object' || Array.isArray(attribute)) return true;
        const value = attribute as Record<string, unknown>;
        return typeof value.attribute !== 'string' || !value.attribute || value.attribute.includes(':') ||
          typeof value.name !== 'string' ||
          (value.namespaceURI !== undefined && value.namespaceURI !== null && typeof value.namespaceURI !== 'string');
      }))))) {
      throw new Error('Editor configuration must contain valid node labels, optional help and attribute labels.');
    }
    this.config = nodes as NodeConfig[];
    if (object?.splitItems !== undefined) {
      if (!Array.isArray(object.splitItems)) throw new Error('Editor splitItems must be an array.');
      this.splitItems = object.splitItems.map((entry: unknown) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          throw new Error('Each editor splitItems entry must specify container, item and content mappings.');
        }
        const mapping = entry as Record<string, unknown>;
        const element = (value: unknown): ElementMapping => {
          if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new Error('Each editor splitItems mapping must specify a local element name.');
          }
          const { name, namespaceURI } = value as Record<string, unknown>;
          if (typeof name !== 'string' || !name || name.includes(':') ||
              (namespaceURI !== undefined && namespaceURI !== null && typeof namespaceURI !== 'string')) {
            throw new Error('Each editor splitItems mapping must specify a local element name and optional namespaceURI.');
          }
          return { name, namespaceURI: namespaceURI || null };
        };
        return { container: element(mapping.container), item: element(mapping.item), content: element(mapping.content) };
      });
    }
    if (!object || object.mappings === undefined) return;
    if (!object.mappings || typeof object.mappings !== 'object' || Array.isArray(object.mappings)) {
      throw new Error('Editor mappings must be an object.');
    }
    const roles: readonly string[] = [...inlineRoles, ...blockRoles, ...listRoles];
    for (const [role, value] of Object.entries(object.mappings)) {
      if (!roles.includes(role) || !value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`Invalid editor mapping '${role}'.`);
      }
      const { name, namespaceURI } = value as Record<string, unknown>;
      if (typeof name !== 'string' || !name || name.includes(':') ||
          (namespaceURI !== undefined && namespaceURI !== null && typeof namespaceURI !== 'string')) {
        throw new Error(`Editor mapping '${role}' must specify a local element name and optional namespaceURI.`);
      }
      this.mappings[role as TextEditorRole] = { name, namespaceURI: namespaceURI || null };
    }
  }

  public getMapping(role: TextEditorRole): ElementMapping | undefined { return this.mappings[role]; }

  public getMappedRoles(): TextEditorRole[] { return Object.keys(this.mappings) as TextEditorRole[]; }

  public canSplitItem(container: ElementMapping, item: ElementMapping, content: ElementMapping): boolean {
    const matches = (left: ElementMapping, right: ElementMapping) =>
      left.name === right.name && left.namespaceURI === right.namespaceURI;
    return this.splitItems.some((mapping) => matches(mapping.container, container) &&
      matches(mapping.item, item) && matches(mapping.content, content));
  }

  public getNodeHelp(): NodeConfig[] {
    return this.config.filter((entry) => !!entry.help?.trim());
  }

  public getAttributePrettyName(nodeName: string, nodeNamespace: string | null, attributeName: string,
    attributeNamespace: string | null, fallback: string): string {
    const localName = nodeName.split(':').pop();
    const candidates = this.config.filter((entry) =>
      (entry.node === nodeName || entry.node === localName) &&
      (entry.namespaceURI === undefined || (entry.namespaceURI || null) === nodeNamespace));
    const ordered = [...candidates.filter((entry) => entry.namespaceURI !== undefined),
      ...candidates.filter((entry) => entry.namespaceURI === undefined)];
    for (const candidate of ordered) {
      const attribute = candidate.attributes?.find((item) =>
        item.attribute === attributeName && (item.namespaceURI || null) === attributeNamespace);
      if (attribute) return attribute.name;
    }
    return fallback;
  }

  public getNodePrettyName(node: string): string {
    const c = this.config.find((con) => con.node === node);

    if (c) {
      return c.name;
    }

    return node;
  }

}
