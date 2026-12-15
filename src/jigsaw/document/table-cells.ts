import { ComplexNode, ComplexNodes } from './elements/complex-node';
import { attributeFields, buildAttributes } from './attribute-edit';
import { ElementMapping, NodeConfiguration, TableMapping } from '../node-config/node-configuration';
import type { TableAction, TableFailure, TablePlan } from './table-edit';

interface Anchor {
  cell: ComplexNode;
  row: number;
  column: number;
  width: number;
  height: number;
}

interface Grid {
  rows: ComplexNode[];
  slots: Anchor[][];
  anchors: Anchor[];
}

const same = (node: ComplexNode, mapping: ElementMapping): boolean =>
  node.name.split(':').pop() === mapping.name && node.namespaceURI === mapping.namespaceURI;

function grid(section: ComplexNode): Grid | 'size' | 'structure' {
  const rows = section.elementChildNodes;
  if (rows.length > 100) return 'size';
  const slots: Anchor[][] = rows.map(() => []);
  const anchors: Anchor[] = [];
  for (let r = 0; r < rows.length; r++) {
    let c = 0;
    for (const cell of rows[r].elementChildNodes) {
      while (slots[r][c]) c++;
      const span = (name: string): number | 'size' | 'structure' => {
        const attribute = cell.attributes.find(item => item.namespaceURI === null && item.name === name);
        if (!attribute) return 1;
        if (!/^[+]?\d+$/.test(attribute.value.trim())) return 'structure';
        const value = Number(attribute.value.trim());
        if (!Number.isSafeInteger(value) || value > 100) return 'size';
        return value >= 1 ? value : 'structure';
      };
      const width = span('colspan');
      const height = span('rowspan');
      if (typeof width === 'string') return width;
      if (typeof height === 'string') return height;
      if (c + width > 100) return 'size';
      if (r + height > rows.length) return 'structure';
      const anchor = { cell, row: r, column: c, width, height };
      for (let y = r; y < r + height; y++) for (let x = c; x < c + width; x++) {
        if (slots[y][x]) return 'structure';
        slots[y][x] = anchor;
      }
      anchors.push(anchor);
      c += width;
    }
  }
  const width = slots[0]?.length ?? 0;
  if (!width || slots.some(row => row.length !== width ||
    Array.from({ length: width }, (_, index) => row[index]).some(item => !item))) return 'structure';
  return { rows, slots, anchors };
}

export function planCells(action: TableAction, sections: ComplexNode[], section: ComplexNode, cell: ComplexNode,
  mapping: TableMapping, create: (parent: ComplexNode, mapping: ElementMapping) => ComplexNode | null,
  config?: NodeConfiguration): TablePlan | TableFailure {
  const results = sections.map(grid);
  const failure = results.find(item => typeof item === 'string');
  if (typeof failure === 'string') return failure;
  const grids = results.filter((item): item is Grid => typeof item !== 'string');
  if (grids.some(item => item.slots[0].length !== grids[0].slots[0].length)) return 'structure';
  const currentGrid = grids[sections.indexOf(section)];
  if (!currentGrid) return 'context';
  const current = currentGrid.anchors.find(item => item.cell === cell);
  if (!current) return 'context';
  const spanAttributes = (target: ComplexNode, width: number, height: number) => {
    const available = attributeFields(target, config);
    for (const [name, value] of [['colspan', width], ['rowspan', height]] as const) {
      const field = available.find(item => item.namespaceURI === null && item.name === name);
      if ((value > 1 || field?.present) && (!field || !field.editable)) return null;
    }
    const values = available.filter(item => item.editable).map(item => {
      const value = item.name === 'colspan' && item.namespaceURI === null ? width :
        item.name === 'rowspan' && item.namespaceURI === null ? height : null;
      return { name: item.name, namespaceURI: item.namespaceURI,
        present: value === null ? item.present : value > 1 || (item.required && item.present),
        value: value === null ? item.value : String(value) };
    });
    const result = buildAttributes(target, values, config);
    return 'error' in result ? null : result.attributes;
  };
  if (action === 'splitCell') {
    if (current.width === 1 && current.height === 1) return 'boundary';
    if (current.width * current.height - 1 > 1000) return 'size';
    const attributes = spanAttributes(cell, 1, 1);
    if (!attributes) return 'schema';
    const changes: TablePlan['changes'] = [];
    for (let y = current.row; y < current.row + current.height; y++) {
      const row = currentGrid.rows[y];
      const children = [...row.childNodes];
      const next = currentGrid.anchors.find(anchor => anchor.row === y &&
        anchor.column >= current.column + current.width);
      let index = y === current.row ? children.indexOf(cell) + 1 :
        next ? children.indexOf(next.cell) : children.length;
      const count = current.width - (y === current.row ? 1 : 0);
      for (let x = 0; x < count; x++) {
        const added = create(row, same(section, mapping.header) ? mapping.headerCell : mapping.cell);
        if (!added) return 'schema';
        children.splice(index++, 0, added);
      }
      if (!row.acceptsChildren(children)) return 'schema';
      changes.push({ parent: row, children });
    }
    return { changes, attributes: [{ node: cell, attributes }], focus: cell };
  }

  const horizontal = action === 'mergeLeft' || action === 'mergeRight';
  const x = action === 'mergeLeft' ? current.column - 1 :
    action === 'mergeRight' ? current.column + current.width : current.column;
  const y = action === 'mergeUp' ? current.row - 1 :
    action === 'mergeDown' ? current.row + current.height : current.row;
  const other = currentGrid.slots[y]?.[x];
  if (!other || other === current) return 'boundary';
  if (horizontal
    ? other.row !== current.row || other.height !== current.height
    : other.column !== current.column || other.width !== current.width) return 'geometry';
  const survivor = action === 'mergeLeft' || action === 'mergeUp' ? other : current;
  const removed = survivor === current ? other : current;
  if (removed.cell.attributes.some(attribute => attribute.namespaceURI !== null ||
      !['rowspan', 'colspan'].includes(attribute.name))) return 'attributes';
  const width = horizontal ? current.width + other.width : current.width;
  const height = horizontal ? current.height : current.height + other.height;
  if (width > 100 || height > 100) return 'structure';
  const attributes = spanAttributes(survivor.cell, width, height);
  if (!attributes) return 'schema';
  const remaining = removed.cell.parentNode!;
  const siblings = remaining.childNodes.filter(child => child !== removed.cell);
  const contents: ComplexNodes[] = [...survivor.cell.childNodes, ...removed.cell.childNodes];
  if (!remaining.acceptsChildren(siblings) || !survivor.cell.acceptsChildren(contents)) return 'schema';
  return { changes: [{ parent: remaining, children: siblings }, { parent: survivor.cell, children: contents }],
    attributes: [{ node: survivor.cell, attributes }], focus: survivor.cell };
}
