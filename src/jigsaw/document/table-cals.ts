import { ComplexNode } from './elements/complex-node';
import { isElement } from './elements/complex-node-base';
import { ComplexAttribute } from './elements/complex-attribute';
import { attributeFields, buildAttributes } from './attribute-edit';
import { ElementMapping, NodeConfiguration } from '../node-config/node-configuration';
import type { TableFailure, TablePlan } from './table-edit';

const value = (node: ComplexNode, name: string) =>
  node.attributes.find(attribute => attribute.namespaceURI === null && attribute.name === name)?.value;
const number = (text: string | undefined) => text !== undefined && /^[+]?\d+$/.test(text.trim())
  ? Number(text) : NaN;
const numeric = (node: ComplexNode, name: string, desired: number) =>
  number(value(node, name)) === desired ? value(node, name)! : String(desired);

export function tableAttributes(node: ComplexNode, updates: Record<string, string | undefined>,
  config?: NodeConfiguration): ComplexAttribute[] | null {
  const fields = attributeFields(node, config);
  for (const [name, desired] of Object.entries(updates)) {
    if (value(node, name) === desired) continue;
    if (!fields.some(field => field.namespaceURI === null && field.name === name && field.editable)) return null;
  }
  const result = buildAttributes(node, fields.filter(field => field.editable).map(field => {
    const managed = field.namespaceURI === null && Object.hasOwn(updates, field.name);
    const desired = managed ? updates[field.name] : undefined;
    return { name: field.name, namespaceURI: field.namespaceURI,
      present: managed ? desired !== undefined : field.present, value: managed ? desired ?? '' : field.value };
  }), config);
  return 'error' in result ? null : result.attributes;
}

interface Column { name: string; spec?: ComplexNode }

/** CALS coordinates are resolved once; all changes remain detached until the complete plan validates. */
export class CalsLayout {
  private columns: Column[] = [];
  private namesRequired = false;
  private resized = false;
  private removed: ComplexNode[] = [];

  constructor(private group: ComplexNode, private config?: NodeConfiguration) {}

  public initialize(): TableFailure | null {
    const count = number(value(this.group, 'cols'));
    if (!Number.isSafeInteger(count) || count < 1) return 'structure';
    if (count > 100) return 'size';
    const specs = this.group.elementChildNodes.filter(node =>
      node.namespaceURI === this.group.namespaceURI && node.schema.name === 'colspec');
    let position = 0;
    const used = new Set<string>();
    this.columns = Array.from({ length: count }, () => ({ name: '' }));
    for (const spec of specs) {
      const explicit = value(spec, 'colnum');
      position = explicit === undefined ? position + 1 : number(explicit);
      if (!Number.isSafeInteger(position) || position < 1 || position > count ||
          this.columns[position - 1].spec) return 'structure';
      const name = value(spec, 'colname') ?? '';
      if (name && (name.trim() !== name || /\s/.test(name) || used.has(name))) return 'structure';
      if (name) used.add(name);
      this.columns[position - 1] = { name, spec };
    }
    if (specs.some((spec, index) => index > 0 &&
        this.columns.findIndex(column => column.spec === spec) <=
          this.columns.findIndex(column => column.spec === specs[index - 1]))) return 'structure';
    for (const column of this.columns) {
      if (column.name) continue;
      let suffix = 1;
      while (used.has(`c${suffix}`)) suffix++;
      column.name = `c${suffix}`;
      used.add(column.name);
    }
    return null;
  }

  public get width(): number { return this.columns.length; }

  public read(cell: ComplexNode, next: number):
    { column: number; width: number; height: number } | 'structure' | 'size' {
    if (value(cell, 'spanname') !== undefined) return 'structure';
    const start = value(cell, 'namest');
    const end = value(cell, 'nameend');
    const single = value(cell, 'colname');
    if ((start === undefined) !== (end === undefined) || (start !== undefined && single !== undefined)) return 'structure';
    const find = (name: string) => this.columns.findIndex(column =>
      column.name === name && column.spec && value(column.spec, 'colname') === name);
    const column = start !== undefined ? find(start) : single !== undefined ? find(single) : next;
    const last = end === undefined ? column : find(end);
    const more = value(cell, 'morerows');
    const height = more === undefined ? 1 : number(more) + 1;
    if (column < next || last < column || !Number.isSafeInteger(height) || height < 1) return 'structure';
    if (height > 100) return 'size';
    return { column, width: last - column + 1, height };
  }

  public attributes(cell: ComplexNode, column: number, width: number, height: number): ComplexAttribute[] | null {
    if (!this.columns[column] || !this.columns[column + width - 1]) return null;
    if (width > 1) this.namesRequired = true;
    const positioned = value(cell, 'colname') !== undefined;
    return tableAttributes(cell, {
      colname: width === 1 && positioned ? this.columns[column].name : undefined,
      namest: width > 1 ? this.columns[column].name : undefined,
      nameend: width > 1 ? this.columns[column + width - 1].name : undefined,
      morerows: height > 1 ? numeric(cell, 'morerows', height - 1) : undefined,
    }, this.config);
  }

  public resize(column: number, remove: boolean): TableFailure | null {
    if (remove) {
      const spec = this.columns[column]?.spec;
      if (spec && (spec.hasXMLMetadata || spec.attributes.some(attribute =>
        attribute.namespaceURI !== 'http://www.w3.org/2000/xmlns/' &&
        !(attribute.namespaceURI === null && ['colnum', 'colname'].includes(attribute.name))))) return 'metadata';
      if (spec) this.removed.push(spec);
      this.columns.splice(column, 1);
    } else {
      let suffix = 1;
      while (this.columns.some(item => item.name === `c${suffix}`)) suffix++;
      this.columns.splice(column, 0, { name: `c${suffix}` });
    }
    this.resized = true;
    return null;
  }

  public finish(plan: TablePlan, create: (parent: ComplexNode, mapping: ElementMapping) => ComplexNode | null):
    TablePlan | TableFailure {
    if (!this.resized && !this.namesRequired) return plan;
    const attributes = [...(plan.attributes ?? [])];
    if (this.resized) {
      const updated = tableAttributes(this.group, { cols: numeric(this.group, 'cols', this.width) }, this.config);
      if (!updated) return 'schema';
      attributes.push({ node: this.group, attributes: updated });
    }
    const children = this.group.childNodes.filter(child => !this.removed.some(spec => spec === child));
    for (let index = 0; index < this.columns.length; index++) {
      const column = this.columns[index];
      const spec = column.spec ?? create(this.group, { name: 'colspec', namespaceURI: this.group.namespaceURI });
      if (!spec) return 'schema';
      const updated = tableAttributes(spec, {
        colname: column.name, colnum: numeric(spec, 'colnum', index + 1),
      }, this.config);
      if (!updated) return 'schema';
      if (column.spec) attributes.push({ node: spec, attributes: updated });
      else {
        spec.setAttributes(updated);
        const next = this.columns.slice(index + 1).find(item => item.spec)?.spec;
        const before = next ? children.indexOf(next) : children.findIndex(child =>
          isElement(child) && !(child.namespaceURI === this.group.namespaceURI && child.schema.name === 'colspec'));
        children.splice(before < 0 ? children.length : before, 0, spec);
      }
    }
    if (!this.group.acceptsChildStructure(children)) return 'schema';
    return { ...plan, attributes, changes: [{ parent: this.group, children }, ...plan.changes] };
  }
}
