import { SchemaDocument } from '../schema/schema-document';
import { SchemaType } from '../schema/definition/schema-definition';
import { parseBooleanValue, validateSimpleValue } from '../schema/definition/schema-simple-type';

export interface ValueChoice { name: string; value: string | number }
export interface ValueConfiguration {
  values?: ValueChoice[];
  /** Defaults to true when values are supplied; false offers suggestions only. */
  restrictValues?: boolean;
}
export interface ResolvedValues {
  values: Array<{ name: string; value: string }>;
  restrictValues: boolean;
}
export interface NodeConfig extends ValueConfiguration {
  node: string;
  name: string;
  roles?: EditorRole[];
  /** URL attribute for the link role; defaults to the unqualified href attribute. */
  linkAttribute?: { name: string; namespaceURI?: string | null };
  /** Source attribute for the image role; defaults to the unqualified src attribute. */
  imageAttribute?: { name: string; namespaceURI?: string | null };
  tableModel?: 'cals';
  help?: string;
  namespaceURI?: string | null;
  insertTemplate?: string | string[];
  placeholder?: string | Record<string, string>;
  attributes?: AttributeConfig[];
}

export interface AttributeConfig extends ValueConfiguration {
  attribute: string;
  name?: string;
  help?: string;
  namespaceURI?: string | null;
  hidden?: boolean;
  readOnly?: boolean;
}

export const inlineRoles = ['bold', 'italic', 'underline', 'strikethrough', 'code', 'superscript', 'subscript'] as const;
export const blockRoles = ['paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6',
  'blockquote', 'codeBlock'] as const;
export const listRoles = ['bulletList', 'orderedList', 'listItem'] as const;
export const tableRoles = ['table', 'tableHeader', 'tableBody', 'tableRow', 'tableHeaderCell', 'tableCell'] as const;
const optionalTableRoles = ['tableGrid'] as const;
export const sectionRoles = ['section', 'sectionHeading'] as const;
export type InlineRole = typeof inlineRoles[number];
export type BlockRole = typeof blockRoles[number];
export type TextEditorRole = InlineRole | BlockRole | typeof listRoles[number];
export type TableRole = typeof tableRoles[number] | typeof optionalTableRoles[number];
export type SectionRole = typeof sectionRoles[number];
export type EditorRole = TextEditorRole | TableRole | SectionRole | 'link' | 'image' | 'blockContainer';
export interface ElementMapping {
  name: string;
  namespaceURI: string | null;
}

export interface SplitItemMapping {
  container: ElementMapping;
  item: ElementMapping;
  content: ElementMapping;
  cleanupEmpty?: { children: ElementMapping[]; sides: SplitCleanupConfiguration['sides'] };
}

export interface ElementReference { name: string; namespaceURI?: string | null }
export interface SplitCleanupConfiguration {
  children: ElementReference[];
  sides: 'original' | 'new' | 'both';
}
type InputMapping = ElementReference;
export interface RoleTargetConfiguration {
  role: Exclude<EditorRole, 'blockContainer'>;
  target: InputMapping;
  parent?: InputMapping;
}
export interface DefaultChildConfiguration {
  parent: InputMapping;
  child: InputMapping;
}
export interface InsertPositionConfiguration {
  parent: InputMapping;
  child: InputMapping;
  position: 'first' | 'last';
}
export interface TableMapping {
  table: ElementMapping;
  grid?: ElementMapping;
  model?: 'cals';
  header: ElementMapping;
  body: ElementMapping;
  row: ElementMapping;
  headerCell: ElementMapping;
  cell: ElementMapping;
}
export interface EditorConfiguration {
  nodes: NodeConfig[];
  attributes?: AttributeConfig[];
  splitItems?: Array<{ container: InputMapping; item: InputMapping; content: InputMapping;
    cleanupEmpty?: SplitCleanupConfiguration }>;
  insertPositions?: InsertPositionConfiguration[];
  roleTargets?: RoleTargetConfiguration[];
  defaultChildren?: DefaultChildConfiguration[];
}

export function matchingChoice(options: ResolvedValues, value: string, type: SchemaType): number {
  return options.values.findIndex(choice => {
    if (type === SchemaType.Boolean) {
      const current = parseBooleanValue(value);
      return current !== undefined && current === parseBooleanValue(choice.value);
    }
    return type === SchemaType.Number &&
      /^[ \t\r\n]*[+-]?\d+[ \t\r\n]*$/.test(value) && /^[ \t\r\n]*[+-]?\d+[ \t\r\n]*$/.test(choice.value)
      ? BigInt(choice.value) === BigInt(value.trim()) : choice.value === value;
  });
}

export function validateConfiguredValue(options: ResolvedValues | undefined, value: string,
  type: SchemaType, original?: string): string | null {
  return !options?.restrictValues || value === original || matchingChoice(options, value, type) >= 0
    ? null : 'must be one of the configured values';
}

export class NodeConfiguration {
  private config: NodeConfig[];
  private attributes: AttributeConfig[] = [];
  private roles: Partial<Record<EditorRole, ElementMapping[]>> = {};
  private roleTargets: Array<{ role: EditorRole; target: ElementMapping; parent?: ElementMapping }> = [];
  private defaultChildren: Array<{ parent: ElementMapping; child: ElementMapping }> = [];
  private splitItems: SplitItemMapping[] = [];
  private insertPositions: Array<{ parent: ElementMapping; child: ElementMapping; position: 'first' | 'last' }> = [];

  constructor(config: unknown) {
    const object = !Array.isArray(config) && config !== null && typeof config === 'object'
      ? config as Record<string, unknown> : null;
    if (object && Object.hasOwn(object, 'mappings')) {
      throw new Error('Editor mappings have been removed; assign roles on node entries instead.');
    }
    if (object && Object.hasOwn(object, 'table')) {
      throw new Error('Editor table mappings have been removed; assign table roles on node entries instead.');
    }
    const nodes = object ? object.nodes : config;
    const invalidAttributes = (attributes: unknown): boolean => !Array.isArray(attributes) ||
      attributes.some((attribute: unknown) => {
        if (!attribute || typeof attribute !== 'object' || Array.isArray(attribute)) return true;
        const value = attribute as Record<string, unknown>;
        return typeof value.attribute !== 'string' || !value.attribute || value.attribute.includes(':') ||
          (value.name !== undefined && typeof value.name !== 'string') ||
          (value.help !== undefined && typeof value.help !== 'string') ||
          (value.hidden !== undefined && typeof value.hidden !== 'boolean') ||
          (value.readOnly !== undefined && typeof value.readOnly !== 'boolean') ||
          (value.namespaceURI !== undefined && value.namespaceURI !== null && typeof value.namespaceURI !== 'string');
      });
    if (!Array.isArray(nodes) || nodes.some((entry) => !entry || typeof entry !== 'object' ||
      typeof entry.node !== 'string' || typeof entry.name !== 'string' ||
      (entry.help !== undefined && typeof entry.help !== 'string') ||
      (entry.namespaceURI !== undefined && entry.namespaceURI !== null && typeof entry.namespaceURI !== 'string') ||
      (entry.attributes !== undefined && invalidAttributes(entry.attributes))) ||
      (object?.attributes !== undefined && invalidAttributes(object.attributes))) {
      throw new Error('Editor configuration must contain valid node labels, optional help and attribute labels.');
    }
    const policyKeys = new Set<string>();
    const options = (entry: ValueConfiguration, key: string, partial = false): ValueConfiguration => {
      if (entry.restrictValues !== undefined && typeof entry.restrictValues !== 'boolean') {
        throw new Error('Editor restrictValues must be a boolean.');
      }
      if (entry.values === undefined) {
        if (entry.restrictValues !== undefined && !partial) throw new Error('Editor restrictValues requires values.');
        return entry.restrictValues === undefined ? {} : { restrictValues: entry.restrictValues };
      }
      if (!Array.isArray(entry.values) || !entry.values.length || entry.values.some(choice =>
        !choice || typeof choice !== 'object' || typeof choice.name !== 'string' || !choice.name.trim() ||
        (typeof choice.value !== 'string' && !(typeof choice.value === 'number' && Number.isSafeInteger(choice.value))) ||
        /[\r\n]|[^\u0009\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(String(choice.value)))) {
        throw new Error('Editor values must be nonempty name/value pairs with single-line XML strings or safe integers.');
      }
      if (policyKeys.has(key)) throw new Error('Conflicting editor value configurations for the same expanded name.');
      policyKeys.add(key);
      return { values: entry.values.map(choice => ({ name: choice.name, value: choice.value })),
        ...(partial && entry.restrictValues === undefined ? {} : { restrictValues: entry.restrictValues ?? true }) };
    };
    const attributeKeys = new Set<string>();
    this.attributes = ((object?.attributes ?? []) as AttributeConfig[]).map(attribute => {
      const key = JSON.stringify([attribute.namespaceURI || null, attribute.attribute]);
      if (attributeKeys.has(key)) throw new Error('Duplicate editor global attribute configuration.');
      attributeKeys.add(key);
      return { ...attribute, ...options(attribute, `global\0${key}`) };
    });
    const supportedRoles: readonly string[] = [...inlineRoles, ...blockRoles, ...listRoles, ...tableRoles, ...optionalTableRoles, ...sectionRoles, 'link', 'image', 'blockContainer'];
    this.config = (nodes as NodeConfig[]).map(entry => {
      if (entry.tableModel !== undefined &&
          (entry.tableModel !== 'cals' || !Array.isArray(entry.roles) || !entry.roles.includes('table'))) {
        throw new Error('Editor tableModel must be cals on the table role.');
      }
      if (entry.linkAttribute !== undefined && (!Array.isArray(entry.roles) || !entry.roles.includes('link') ||
          !entry.linkAttribute || typeof entry.linkAttribute !== 'object' || Array.isArray(entry.linkAttribute) ||
          typeof entry.linkAttribute.name !== 'string' || !entry.linkAttribute.name || entry.linkAttribute.name.includes(':') ||
          (entry.linkAttribute.namespaceURI !== undefined && entry.linkAttribute.namespaceURI !== null &&
            typeof entry.linkAttribute.namespaceURI !== 'string'))) {
        throw new Error('Editor linkAttribute requires a link role and a local attribute name with optional namespaceURI.');
      }
      if (entry.imageAttribute !== undefined && (!Array.isArray(entry.roles) || !entry.roles.includes('image') ||
          !entry.imageAttribute || typeof entry.imageAttribute !== 'object' || Array.isArray(entry.imageAttribute) ||
          typeof entry.imageAttribute.name !== 'string' || !entry.imageAttribute.name || entry.imageAttribute.name.includes(':') ||
          (entry.imageAttribute.namespaceURI !== undefined && entry.imageAttribute.namespaceURI !== null &&
            typeof entry.imageAttribute.namespaceURI !== 'string'))) {
        throw new Error('Editor imageAttribute requires an image role and a local attribute name with optional namespaceURI.');
      }
      if (entry.roles !== undefined) {
        if (!Array.isArray(entry.roles) || !entry.roles.length || !entry.node || entry.node.includes(':') ||
            entry.roles.some(role => typeof role !== 'string' || !supportedRoles.includes(role))) {
          throw new Error('Editor node roles must be supported roles on a local element name.');
        }
        for (const role of entry.roles) {
          const mappings = this.roles[role] ??= [];
          const mapping = { name: entry.node, namespaceURI: entry.namespaceURI || null };
          if (mappings.some(item => this.same(item, mapping))) {
            throw new Error(`Editor role '${role}' is assigned more than once to the same element.`);
          }
          mappings.push(mapping);
        }
      }
      const key = JSON.stringify([entry.node.split(':').pop(), entry.namespaceURI !== undefined, entry.namespaceURI || null]);
      let placeholder: NodeConfig['placeholder'];
      if (typeof entry.placeholder === 'string') {
        if (!entry.placeholder.trim()) throw new Error('Editor placeholders must be nonempty strings.');
        placeholder = entry.placeholder;
      } else if (entry.placeholder !== undefined) {
        if (!entry.placeholder || typeof entry.placeholder !== 'object' || Array.isArray(entry.placeholder) ||
            !Object.keys(entry.placeholder).length) throw new Error('Editor placeholders must be strings or locale dictionaries.');
        placeholder = {};
        for (const [tag, value] of Object.entries(entry.placeholder)) {
          let locale: string;
          try { locale = Intl.getCanonicalLocales(tag)[0]; }
          catch { throw new Error('Editor placeholder locale must be a valid language tag.'); }
          if (!locale || Object.hasOwn(placeholder, locale) || typeof value !== 'string' || !value.trim()) {
            throw new Error('Editor placeholder locales must have unique nonempty strings.');
          }
          placeholder[locale] = value;
        }
      }
      return { ...entry, roles: entry.roles && [...entry.roles], linkAttribute: entry.linkAttribute && { ...entry.linkAttribute },
        imageAttribute: entry.imageAttribute && { ...entry.imageAttribute },
        placeholder, ...options(entry, key), attributes: entry.attributes?.map(attribute => ({
        ...attribute, ...options(attribute, `${key}\0${attribute.namespaceURI || ''}\0${attribute.attribute}`, true),
      })) };
    });
    for (const entry of this.config) {
      for (const attribute of entry.attributes ?? []) {
        if (attribute.restrictValues === undefined) continue;
        const namespaces = entry.namespaceURI === undefined
          ? [null, ...this.config.filter(candidate => candidate.node.split(':').pop() === entry.node.split(':').pop())
            .map(candidate => candidate.namespaceURI || null)]
          : [entry.namespaceURI || null];
        if (namespaces.every(namespace => !this.getAttributeValues(entry.node, namespace,
          attribute.attribute, attribute.namespaceURI || null))) {
          throw new Error('Editor restrictValues requires values, either locally or inherited.');
        }
      }
    }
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
        let cleanupEmpty: SplitItemMapping['cleanupEmpty'];
        if (mapping.cleanupEmpty !== undefined) {
          if (!mapping.cleanupEmpty || typeof mapping.cleanupEmpty !== 'object' || Array.isArray(mapping.cleanupEmpty)) {
            throw new Error('Editor splitItems cleanupEmpty must specify children and sides.');
          }
          const cleanup = mapping.cleanupEmpty as Record<string, unknown>;
          if (!Array.isArray(cleanup.children) || !cleanup.children.length ||
              (cleanup.sides !== 'original' && cleanup.sides !== 'new' && cleanup.sides !== 'both')) {
            throw new Error('Editor splitItems cleanupEmpty requires nonempty children and original, new or both sides.');
          }
          cleanupEmpty = { children: cleanup.children.map(element), sides: cleanup.sides };
        }
        return { container: element(mapping.container), item: element(mapping.item),
          content: element(mapping.content), cleanupEmpty };
      });
      const policies = new Map<string, string>();
      for (const { container, item, cleanupEmpty } of this.splitItems) {
        if (!cleanupEmpty) continue;
        const key = JSON.stringify([container, item]);
        const signature = JSON.stringify([cleanupEmpty.sides,
          [...new Set(cleanupEmpty.children.map(child => JSON.stringify(child)))].sort()]);
        if (policies.has(key) && policies.get(key) !== signature) {
          throw new Error('Editor splitItems cleanupEmpty policies for the same container and item must agree.');
        }
        policies.set(key, signature);
      }
    }
    if (object?.insertPositions !== undefined) {
      if (!Array.isArray(object.insertPositions)) throw new Error('Editor insertPositions must be an array.');
      const keys = new Set<string>();
      this.insertPositions = object.insertPositions.map((entry: unknown) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          throw new Error('Each editor insertPositions entry requires parent, child and position.');
        }
        const value = entry as Record<string, unknown>;
        const mapping = (input: unknown): ElementMapping => {
          if (!input || typeof input !== 'object' || Array.isArray(input)) {
            throw new Error('Editor insertPositions requires local element names and optional namespaceURI.');
          }
          const { name, namespaceURI } = input as Record<string, unknown>;
          if (typeof name !== 'string' || !name || name.includes(':') ||
              (namespaceURI !== undefined && namespaceURI !== null && typeof namespaceURI !== 'string')) {
            throw new Error('Editor insertPositions requires local element names and optional namespaceURI.');
          }
          return { name, namespaceURI: namespaceURI || null };
        };
        const parent = mapping(value.parent), child = mapping(value.child);
        if (value.position !== 'first' && value.position !== 'last') {
          throw new Error("Editor insertPositions position must be 'first' or 'last'.");
        }
        const key = JSON.stringify([parent.name, parent.namespaceURI, child.name, child.namespaceURI]);
        if (keys.has(key)) throw new Error('Duplicate editor insertPositions for the same parent and child.');
        keys.add(key);
        return { parent, child, position: value.position };
      });
    }
    const element = (input: unknown): ElementMapping => {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new Error('Editor construction policies require local element names and optional namespaceURI.');
      }
      const { name, namespaceURI } = input as Record<string, unknown>;
      if (typeof name !== 'string' || !name || name.includes(':') ||
          (namespaceURI !== undefined && namespaceURI !== null && typeof namespaceURI !== 'string')) {
        throw new Error('Editor construction policies require local element names and optional namespaceURI.');
      }
      return { name, namespaceURI: namespaceURI || null };
    };
    if (object?.roleTargets !== undefined) {
      if (!Array.isArray(object.roleTargets)) throw new Error('Editor roleTargets must be an array.');
      const keys = new Set<string>();
      this.roleTargets = object.roleTargets.map((input: unknown) => {
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid editor role target.');
        const value = input as Record<string, unknown>;
        if (typeof value.role !== 'string' || !supportedRoles.includes(value.role) || value.role === 'blockContainer') {
          throw new Error('Editor roleTargets requires a supported command role.');
        }
        const role = value.role as EditorRole;
        const target = element(value.target);
        const parent = value.parent === undefined ? undefined : element(value.parent);
        const key = JSON.stringify([role, parent]);
        if (keys.has(key)) throw new Error('Duplicate editor role target for the same context.');
        keys.add(key);
        if (!this.hasRole(target.name, target.namespaceURI, role)) throw new Error('Editor role target must have its semantic role.');
        return { role, target, ...(parent ? { parent } : {}) };
      });
    }
    if (object?.defaultChildren !== undefined) {
      if (!Array.isArray(object.defaultChildren)) throw new Error('Editor defaultChildren must be an array.');
      const keys = new Set<string>();
      this.defaultChildren = object.defaultChildren.map((input: unknown) => {
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid editor default child.');
        const value = input as Record<string, unknown>;
        const parent = element(value.parent), child = element(value.child);
        const key = JSON.stringify(parent);
        if (keys.has(key)) throw new Error('Duplicate editor default child for the same parent.');
        keys.add(key);
        return { parent, child };
      });
    }
    if ([...tableRoles, ...optionalTableRoles].some(role => this.roles[role]?.length) && !tableRoles.every(role => this.roles[role]?.length)) {
      throw new Error('Editor table roles must include table, tableHeader, tableBody, tableRow, tableHeaderCell and tableCell.');
    }
    if (this.config.some(entry => entry.tableModel === 'cals') && !this.roles.tableGrid?.length) {
      throw new Error('Editor CALS tables require a tableGrid role.');
    }
    if (sectionRoles.some(role => this.roles[role]?.length) && !sectionRoles.every(role => this.roles[role]?.length)) {
      throw new Error('Editor section roles must include section and sectionHeading.');
    }
    if (this.roles.section?.length && this.roles.sectionHeading?.length) {
      const groups = ['section', 'sectionHeading', 'paragraph'] as const;
      if (groups.some((role, index) => groups.slice(index + 1).some(other =>
        this.getMappings(role).some(left => this.getMappings(other).some(right => this.same(left, right)))))) {
        throw new Error('Editor section, sectionHeading and paragraph roles must name different elements.');
      }
    }
  }

  private same(left: ElementMapping, right: ElementMapping): boolean {
    return left.name === right.name && left.namespaceURI === right.namespaceURI;
  }

  public getMappings(role: EditorRole): ElementMapping[] {
    return (this.roles[role] ?? []).map(mapping => ({ ...mapping }));
  }

  public hasRole(name: string, namespaceURI: string | null, role: EditorRole): boolean {
    return !!this.roles[role]?.some(mapping => mapping.name === name && mapping.namespaceURI === namespaceURI);
  }

  public getMapping(role: EditorRole, parent?: ElementMapping, allowed?: ElementMapping[]): ElementMapping | undefined {
    const policy = this.roleTargets.find(entry => entry.role === role && entry.parent && parent && this.same(entry.parent, parent)) ??
      this.roleTargets.find(entry => entry.role === role && !entry.parent);
    const candidates = policy ? [policy.target] : this.getMappings(role);
    const matches = allowed ? candidates.filter(candidate => allowed.some(item => this.same(candidate, item))) : candidates;
    return matches.length === 1 ? { ...matches[0] } : undefined;
  }

  public getDefaultChild(parent: ElementMapping, allowed?: ElementMapping[]): ElementMapping | undefined {
    const configured = this.defaultChildren.find(entry => this.same(entry.parent, parent));
    if (configured) return { ...configured.child };
    const roles: EditorRole[] = this.hasRole(parent.name, parent.namespaceURI, 'bulletList') ||
      this.hasRole(parent.name, parent.namespaceURI, 'orderedList') ? ['listItem'] :
      this.hasRole(parent.name, parent.namespaceURI, 'tableBody') || this.hasRole(parent.name, parent.namespaceURI, 'tableHeader')
        ? ['tableRow'] : ['paragraph'];
    const candidates = roles.flatMap(role => this.getMappings(role));
    if (candidates.length === 1) return candidates[0];
    const matches = candidates.filter(candidate => allowed?.some(item => this.same(candidate, item)));
    return matches.length === 1 ? matches[0] : undefined;
  }

  public getLinkAttribute(mapping = this.getMapping('link')): ElementMapping | undefined {
    const entry = mapping && this.config.find(node => node.roles?.includes('link') &&
      node.node === mapping.name && (node.namespaceURI || null) === mapping.namespaceURI);
    return entry ? { name: entry.linkAttribute?.name ?? 'href', namespaceURI: entry.linkAttribute?.namespaceURI || null } : undefined;
  }

  public getImageAttribute(mapping = this.getMapping('image')): ElementMapping | undefined {
    const entry = mapping && this.config.find(node => node.roles?.includes('image') &&
      node.node === mapping.name && (node.namespaceURI || null) === mapping.namespaceURI);
    return entry ? { name: entry.imageAttribute?.name ?? 'src', namespaceURI: entry.imageAttribute?.namespaceURI || null } : undefined;
  }

  public getTableMapping(context?: ElementMapping): TableMapping | undefined {
    const table = context && this.hasRole(context.name, context.namespaceURI, 'table') ? context : this.getMapping('table', context);
    if (!table) return undefined;
    const tableGrid = this.getMapping('tableGrid', table);
    const owner = tableGrid ?? table;
    const tableHeader = this.getMapping('tableHeader', owner), tableBody = this.getMapping('tableBody', owner);
    const tableRow = this.getMapping('tableRow', tableBody);
    const tableHeaderCell = this.getMapping('tableHeaderCell', tableRow), tableCell = this.getMapping('tableCell', tableRow);
    return table && tableHeader && tableBody && tableRow && tableHeaderCell && tableCell
      ? { table, header: tableHeader, body: tableBody, row: tableRow, headerCell: tableHeaderCell, cell: tableCell,
        ...(tableGrid ? { grid: tableGrid } : {}),
        ...(this.config.some(entry => entry.tableModel === 'cals' && entry.node === table.name &&
          (entry.namespaceURI || null) === table.namespaceURI) ? { model: 'cals' as const } : {}) }
      : undefined;
  }

  public getMappedRoles(): EditorRole[] { return Object.keys(this.roles) as EditorRole[]; }

  public getInsertPosition(parent: ElementMapping, child: ElementMapping): 'first' | 'last' | undefined {
    return this.insertPositions.find(entry => entry.parent.name === parent.name &&
      entry.parent.namespaceURI === parent.namespaceURI && entry.child.name === child.name &&
      entry.child.namespaceURI === child.namespaceURI)?.position;
  }

  public getBlockContainers(): readonly ElementMapping[] { return this.getMappings('blockContainer'); }

  public isBlockContainer(name: string, namespaceURI: string | null): boolean {
    return this.hasRole(name, namespaceURI, 'blockContainer');
  }

  public isBlockElement(name: string, namespaceURI: string | null): boolean {
    return this.isBlockContainer(name, namespaceURI) ||
      [...blockRoles, ...listRoles, ...tableRoles, ...optionalTableRoles, ...sectionRoles]
        .some(role => this.hasRole(name, namespaceURI, role));
  }

  public getInsertTemplate(name: string, namespaceURI: string | null): unknown {
    return this.matchingNodes(name, namespaceURI).find(entry => entry.insertTemplate !== undefined)?.insertTemplate;
  }

  public getInsertTemplateEntries(): NodeConfig[] {
    return this.config.filter(entry => entry.insertTemplate !== undefined);
  }

  public hasNodeConfiguration(name: string, namespaceURI: string | null): boolean {
    return this.matchingNodes(name, namespaceURI).length > 0;
  }

  public hasNodePlaceholder(name: string, namespaceURI: string | null): boolean {
    return this.matchingNodes(name, namespaceURI).some(entry => entry.placeholder !== undefined);
  }

  public getNodePlaceholder(name: string, namespaceURI: string | null, locale: string): string | undefined {
    const placeholder = this.matchingNodes(name, namespaceURI).find(entry => entry.placeholder !== undefined)?.placeholder;
    if (typeof placeholder === 'string') return placeholder;
    if (!placeholder) return undefined;
    const canonical = Intl.getCanonicalLocales(locale)[0];
    return placeholder[canonical] ?? placeholder[new Intl.Locale(canonical).language] ?? placeholder.en;
  }

  public canSplitItem(container: ElementMapping, item: ElementMapping, content?: ElementMapping): boolean {
    const matches = (left: ElementMapping, right: ElementMapping) =>
      left.name === right.name && left.namespaceURI === right.namespaceURI;
    return this.splitItems.some((mapping) => matches(mapping.container, container) &&
      matches(mapping.item, item) && (!content || matches(mapping.content, content)));
  }

  public getSplitCleanup(container: ElementMapping, item: ElementMapping): SplitItemMapping['cleanupEmpty'] {
    return this.splitItems.find(mapping => mapping.cleanupEmpty &&
      mapping.container.name === container.name && mapping.container.namespaceURI === container.namespaceURI &&
      mapping.item.name === item.name && mapping.item.namespaceURI === item.namespaceURI)?.cleanupEmpty;
  }

  public getNodeHelp(): NodeConfig[] {
    return this.config.filter((entry) => !!entry.help?.trim());
  }

  public getContextNodeHelp(name: string, namespaceURI: string | null): string | undefined {
    return this.matchingNodes(name, namespaceURI).find(entry => entry.help?.trim())?.help;
  }

  public getAttributeHelp(nodeName: string, nodeNamespace: string | null,
    name: string, namespaceURI: string | null): string | undefined {
    return this.attributeEntries(nodeName, nodeNamespace).find(item =>
      item.attribute === name && (item.namespaceURI || null) === namespaceURI && item.help?.trim())?.help;
  }

  private attributeEntries(nodeName: string, nodeNamespace: string | null): AttributeConfig[] {
    return [...this.matchingNodes(nodeName, nodeNamespace).flatMap(entry => entry.attributes ?? []), ...this.attributes];
  }

  private matchingNodes(nodeName: string, namespaceURI: string | null): NodeConfig[] {
    const candidates = this.config.filter(entry =>
      entry.node.split(':').pop() === nodeName.split(':').pop() &&
      (entry.namespaceURI === undefined || (entry.namespaceURI || null) === namespaceURI));
    return [...candidates.filter(entry => entry.namespaceURI !== undefined),
      ...candidates.filter(entry => entry.namespaceURI === undefined)];
  }

  private resolveValues(config?: ValueConfiguration): ResolvedValues | undefined {
    return config?.values && { values: config.values.map(choice => ({ name: choice.name, value: String(choice.value) })),
      restrictValues: config.restrictValues !== false };
  }

  public getNodeValues(name: string, namespaceURI: string | null): ResolvedValues | undefined {
    return this.resolveValues(this.matchingNodes(name, namespaceURI).find(entry => entry.values));
  }

  public getAttributeValues(nodeName: string, nodeNamespace: string | null,
    name: string, namespaceURI: string | null): ResolvedValues | undefined {
    const entries = this.attributeEntries(nodeName, nodeNamespace).filter(item =>
      item.attribute === name && (item.namespaceURI || null) === namespaceURI);
    return this.resolveValues({ values: entries.find(entry => entry.values !== undefined)?.values,
      restrictValues: entries.find(entry => entry.restrictValues !== undefined)?.restrictValues });
  }

  public getAttributeOrder(nodeName: string, nodeNamespace: string | null,
    name: string, namespaceURI: string | null): number | undefined {
    let order = 0;
    const seen = new Set<string>();
    for (const attribute of this.attributeEntries(nodeName, nodeNamespace)) {
      const key = JSON.stringify([attribute.namespaceURI || null, attribute.attribute]);
      if (seen.has(key)) continue;
      if (attribute.attribute === name && (attribute.namespaceURI || null) === namespaceURI) return order;
      seen.add(key);
      order++;
    }
    return undefined;
  }

  public getAttributeAccess(nodeName: string, nodeNamespace: string | null,
    name: string, namespaceURI: string | null): { hidden: boolean; readOnly: boolean } {
    let hidden: boolean | undefined;
    let readOnly: boolean | undefined;
    for (const attribute of this.attributeEntries(nodeName, nodeNamespace)) {
      if (attribute.attribute !== name || (attribute.namespaceURI || null) !== namespaceURI) continue;
      hidden ??= attribute.hidden;
      readOnly ??= attribute.readOnly;
    }
    return { hidden: hidden ?? false, readOnly: readOnly ?? false };
  }

  public validateSchema(schema: SchemaDocument): void {
    for (const entry of [...this.defaultChildren, ...this.roleTargets.filter(entry => entry.parent)
      .map(entry => ({ parent: entry.parent!, child: entry.target }))]) {
      const parents = schema.elements.filter(element =>
        element.name === entry.parent.name && element.namespaceURI === entry.parent.namespaceURI);
      if (!parents.length || !parents.some(parent => schema.childElements(parent).some(child =>
        child.name === entry.child.name && child.namespaceURI === entry.child.namespaceURI))) {
        throw new Error('Editor construction policies must reference a declared parent and child in the schema.');
      }
    }
    for (const entry of this.insertPositions) {
      const parents = schema.elements.filter(element =>
        element.name === entry.parent.name && element.namespaceURI === entry.parent.namespaceURI);
      if (!parents.length || !parents.some(parent => schema.childElements(parent).some(child =>
        child.name === entry.child.name && child.namespaceURI === entry.child.namespaceURI))) {
        throw new Error('Editor insertPositions must reference a declared parent and child in the schema.');
      }
    }
    const validate = (config: ValueConfiguration, type: SchemaType,
      simpleType: Parameters<typeof validateSimpleValue>[1] | undefined, description: string, unsupported?: string | null) => {
      const resolved = this.resolveValues(config)!;
      if (unsupported || (type !== SchemaType.String && type !== SchemaType.Number && type !== SchemaType.Boolean)) {
        throw new Error(`Editor values for ${description} require a supported simple string, integer or boolean type.`);
      }
      const seen = new Set<string>();
      for (const choice of resolved.values) {
        const error = validateSimpleValue(choice.value, simpleType ?? { type, restrictions: [] });
        if (error) throw new Error(`Editor value '${choice.name}' for ${description} ${error}.`);
        const key = type === SchemaType.Number ? BigInt(choice.value).toString() :
          type === SchemaType.Boolean ? String(parseBooleanValue(choice.value)) : choice.value;
        if (seen.has(key)) throw new Error(`Duplicate editor value for ${description}.`);
        seen.add(key);
      }
    };
    for (const entry of this.config) {
      if (!entry.values && !entry.attributes?.some(attribute => attribute.values || attribute.restrictValues !== undefined)) continue;
      const elements = schema.elements.filter(element =>
        element.name === entry.node.split(':').pop() &&
        (entry.namespaceURI === undefined || (entry.namespaceURI || null) === element.namespaceURI));
      if (!elements.length) throw new Error(`Editor values refer to unknown element '${entry.node}'.`);
      for (const element of elements) {
        if (entry.values) validate(entry, element.valueType, element.simpleType, `element '${entry.node}'`);
        for (const attribute of entry.attributes ?? []) {
          if (!attribute.values && attribute.restrictValues === undefined) continue;
          const definition = element.attributes.find(item =>
            item.name === attribute.attribute && item.namespaceURI === (attribute.namespaceURI || null));
          if (!definition) throw new Error(`Editor values refer to undeclared attribute '${attribute.attribute}'.`);
          const effective = this.getAttributeValues(element.name, element.namespaceURI,
            definition.name, definition.namespaceURI);
          if (!effective) throw new Error('Editor restrictValues requires values, either locally or inherited.');
          validate(attribute.values ? attribute : effective, definition.type, definition.simpleType,
            `attribute '${attribute.attribute}'`, definition.unsupportedReason);
        }
      }
    }
    for (const global of this.attributes.filter(attribute => attribute.values)) {
      let declared = false;
      for (const element of schema.elements) {
        const definition = element.attributes.find(attribute =>
          attribute.name === global.attribute && attribute.namespaceURI === (global.namespaceURI || null));
        if (!definition) continue;
        declared = true;
        const effective = this.getAttributeValues(element.name, element.namespaceURI,
          definition.name, definition.namespaceURI)!;
        validate(effective, definition.type, definition.simpleType,
          `attribute '${global.attribute}'`, definition.unsupportedReason);
      }
      if (!declared) throw new Error(`Editor values refer to undeclared global attribute '${global.attribute}'.`);
    }
  }

  public getAttributePrettyName(nodeName: string, nodeNamespace: string | null, attributeName: string,
    attributeNamespace: string | null, fallback: string): string {
    return this.attributeEntries(nodeName, nodeNamespace).find(item =>
      item.attribute === attributeName && (item.namespaceURI || null) === attributeNamespace &&
      item.name !== undefined)?.name ?? fallback;
  }

  public getNodePrettyName(node: string, namespaceURI?: string | null): string {
    const c = namespaceURI === undefined ? this.config.find((con) => con.node === node)
      : this.matchingNodes(node, namespaceURI)[0];

    if (c) {
      return c.name;
    }

    return node;
  }

}
