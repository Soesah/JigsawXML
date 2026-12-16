import { ComplexNode, ComplexNodes } from './elements/complex-node';
import { isText } from './elements/complex-node-base';
import { ElementMapping, TableMapping } from '../node-config/node-configuration';
import { insertionIndex } from './insertable-nodes';
import { ComplexAttribute } from './elements/complex-attribute';
import { NodeConfiguration } from '../node-config/node-configuration';
import { planCells } from './table-cells';

export type TableAction = 'insert' | 'addRowBefore' | 'addRowAfter' | 'deleteRow' |
  'addColumnBefore' | 'addColumnAfter' | 'deleteColumn' |
  'mergeLeft' | 'mergeRight' | 'mergeUp' | 'mergeDown' | 'splitCell' | 'splitRows' | 'splitColumns';
export type TableFailure = 'context' | 'spans' | 'structure' | 'schema' | 'metadata' | 'boundary' | 'attributes' | 'geometry' | 'size';
export interface TablePlan {
  changes: Array<{ parent: ComplexNode; children: ComplexNodes[] }>;
  attributes?: Array<{ node: ComplexNode; attributes: ComplexAttribute[] }>;
  focus: ComplexNode;
}

const matches = (node: ComplexNode, mapping: ElementMapping): boolean =>
  node.name.split(':').pop() === mapping.name && node.namespaceURI === mapping.namespaceURI;

/** Plans table changes without mutating live nodes.
 * The editor must validate the complete staged plan, including document-wide IDs.
 */
export function planTable(action: TableAction, context: ComplexNode, mapping: TableMapping,
  create: (parent: ComplexNode, mapping: ElementMapping) => ComplexNode | null,
  rows = 3, columns = 3, config?: NodeConfiguration,
  preferredIndex?: (parent: ComplexNode) => number | undefined): TablePlan | TableFailure {
  if (action === 'insert') {
    if (!Number.isInteger(rows) || rows < 2 || rows > 12 ||
        !Number.isInteger(columns) || columns < 1 || columns > 12) return 'schema';
    for (let parent: ComplexNode | null = context; parent; parent = parent.parentNode) {
      const table = create(parent, mapping.table);
      if (!table) continue;
      const header = create(table, mapping.header);
      const body = create(table, mapping.body);
      if (!header || !body) continue;
      const makeRow = (section: ComplexNode, cellMapping: ElementMapping): ComplexNode | null => {
        const row = create(section, mapping.row);
        if (!row) return null;
        const cells: ComplexNode[] = [];
        for (let index = 0; index < columns; index++) {
          const cell = create(row, cellMapping);
          if (!cell) return null;
          cells.push(cell);
        }
        if (!row.acceptsChildStructure(cells)) return null;
        row.setChildNodes(cells);
        return row;
      };
      const headerRow = makeRow(header, mapping.headerCell);
      const bodyRows = Array.from({ length: rows - 1 }, () => makeRow(body, mapping.cell));
      if (!headerRow || bodyRows.some(row => !row)) continue;
      if (!header.acceptsChildStructure([headerRow]) || !body.acceptsChildStructure(bodyRows as ComplexNode[]) ||
          !table.acceptsChildStructure([header, body])) continue;
      header.setChildNodes([headerRow]);
      body.setChildNodes(bodyRows as ComplexNode[]);
      table.setChildNodes([header, body]);
      const index = insertionIndex(parent, table, preferredIndex?.(parent));
      if (index === null) continue;
      const children = [...parent.childNodes];
      children.splice(index, 0, table);
      return { changes: [{ parent, children }], focus: headerRow.firstElementChild };
    }
    return 'context';
  }

  const path = context.getPath();
  const table = [...path].reverse().find(node => matches(node, mapping.table));
  if (!table) return 'context';
  const section = path.find(node => node.parentNode === table);
  const row = section && path.find(node => node.parentNode === section);
  const cell = row && (path.find(node => node.parentNode === row) ??
    (context === row && (action.startsWith('addRow') || action === 'deleteRow')
      ? row.elementChildNodes[0] : undefined));
  if (!section || !row || !cell || !matches(row, mapping.row) ||
      !(matches(section, mapping.header) || matches(section, mapping.body)) ||
      !matches(cell, matches(section, mapping.header) ? mapping.headerCell : mapping.cell)) return 'context';
  const sections = table.elementChildNodes;
  const headers = sections.filter(node => matches(node, mapping.header));
  const bodies = sections.filter(node => matches(node, mapping.body));
  if (headers.length > 1 || bodies.length !== 1 || sections.length !== headers.length + 1) return 'structure';
  const allRows = sections.flatMap(current => current.elementChildNodes);
  const allCells = allRows.flatMap(current => current.elementChildNodes);
  if (!allRows.length || sections.some(current => !current.elementChildNodes.length ||
      current.elementChildNodes.some(child => !matches(child, mapping.row))) ||
      allRows.some(current => !current.elementChildNodes.length ||
        current.elementChildNodes.some(child => !matches(child,
          matches(current.parentNode!, mapping.header) ? mapping.headerCell : mapping.cell)))) return 'structure';
  const xmlns = 'http://www.w3.org/2000/xmlns/';
  if ([table, ...sections, ...allRows].some(current =>
    current.attributes.some(attribute => attribute.namespaceURI !== xmlns) ||
    current.childNodes.some(child => isText(child) && child.value.trim() !== '')) ||
    allCells.some(current => current.attributes.some(attribute => attribute.namespaceURI !== xmlns &&
      !(attribute.namespaceURI === null && ['rowspan', 'colspan', 'align'].includes(attribute.name))))) return 'structure';
  if (action.startsWith('merge') || action.startsWith('split') ||
      action.startsWith('addRow') || action.startsWith('addColumn') ||
      action === 'deleteRow' || action === 'deleteColumn') {
    return planCells(action, sections, section, row, cell, mapping, create, config);
  }
  return 'context';
}
