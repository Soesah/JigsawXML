import { ComplexNode, ComplexNodes } from './elements/complex-node';
import { isElement, isText } from './elements/complex-node-base';
import { attributeFields, buildAttributes } from './attribute-edit';
import { ElementMapping, NodeConfiguration, TableMapping } from '../node-config/node-configuration';
import type { TableAction, TableFailure, TablePlan } from './table-edit';
import type { CalsLayout } from './table-cals';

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

function grid(section: ComplexNode, cals?: CalsLayout): Grid | 'size' | 'structure' {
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
      const coordinates = cals?.read(cell, c);
      if (typeof coordinates === 'string') return coordinates;
      if (coordinates) c = coordinates.column;
      const width = coordinates?.width ?? span('colspan');
      const height = coordinates?.height ?? span('rowspan');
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
  if (!width || (cals && width !== cals.width) || slots.some(row => row.length !== width ||
    Array.from({ length: width }, (_, index) => row[index]).some(item => !item))) return 'structure';
  return { rows, slots, anchors };
}

export function validTableGeometry(sections: ComplexNode[], cals?: CalsLayout): boolean {
  const grids = sections.map(section => grid(section, cals));
  return grids.length > 0 && grids.every((item): item is Grid => typeof item !== 'string') &&
    grids.every(item => item.slots[0].length === grids[0].slots[0].length);
}

export function planCells(action: TableAction, sections: ComplexNode[], section: ComplexNode, row: ComplexNode, cell: ComplexNode,
  mapping: TableMapping, create: (parent: ComplexNode, mapping: ElementMapping) => ComplexNode | null,
  config?: NodeConfiguration, cals?: CalsLayout): TablePlan | TableFailure {
  const results = sections.map(section => grid(section, cals));
  const failure = results.find(item => typeof item === 'string');
  if (typeof failure === 'string') return failure;
  const grids = results.filter((item): item is Grid => typeof item !== 'string');
  if (grids.some(item => item.slots[0].length !== grids[0].slots[0].length)) return 'structure';
  const currentGrid = grids[sections.indexOf(section)];
  if (!currentGrid) return 'context';
  const current = currentGrid.anchors.find(item => item.cell === cell);
  if (!current) return 'context';
  if (cals && (action === 'deleteColumn' || action.startsWith('addColumn'))) {
    const column = current.column + (action === 'addColumnAfter' ? current.width : 0);
    if (action === 'deleteColumn' && cals.width <= 1) return 'schema';
    const failure = cals.resize(column, action === 'deleteColumn');
    if (failure) return failure;
  }
  const spanAttributes = (target: ComplexNode, width: number, height: number, column: number) => {
    if (cals) return cals.attributes(target, column, width, height);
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
  const makeCell = (parent: ComplexNode, currentSection: ComplexNode) => {
    const added = create(parent, same(currentSection, mapping.header) ? mapping.headerCell : mapping.cell);
    if (!added || added.attributes.some(attribute => attribute.namespaceURI === null &&
        ['colspan', 'rowspan', 'namest', 'nameend', 'colname', 'morerows', 'spanname'].includes(attribute.name))) return null;
    return added;
  };
  if (action === 'deleteRow') {
    const index = currentGrid.rows.indexOf(row);
    if (currentGrid.rows.length <= 1) return 'schema';
    const anchored = currentGrid.anchors.filter(anchor => anchor.row === index);
    if (row.attributes.some(attribute => attribute.namespaceURI !== 'http://www.w3.org/2000/xmlns/') ||
        row.childNodes.some(child => !isElement(child) && (!isText(child) || child.cdata)) ||
        anchored.some(anchor => anchor.height === 1 && (anchor.cell.hasXMLMetadata ||
          anchor.cell.attributes.some(attribute => attribute.namespaceURI !== null ||
            !(cals ? ['namest', 'nameend', 'colname', 'morerows'] : ['rowspan', 'colspan']).includes(attribute.name)))))
      return 'metadata';
    const affected = currentGrid.anchors.filter(anchor => anchor.row <= index && anchor.row + anchor.height > index);
    const attributes: NonNullable<TablePlan['attributes']> = [];
    for (const anchor of affected.filter(item => item.height > 1)) {
      const updated = spanAttributes(anchor.cell, anchor.width, anchor.height - 1, anchor.column);
      if (!updated) return 'schema';
      attributes.push({ node: anchor.cell, attributes: updated });
    }
    const siblings = section.childNodes.filter(child => child !== row);
    if (!section.acceptsChildStructure(siblings)) return 'schema';
    const changes: TablePlan['changes'] = [{ parent: section, children: siblings }];
    const moving = anchored.filter(anchor => anchor.height > 1);
    if (moving.length) {
      const target = currentGrid.rows[index + 1];
      const children = [...target.childNodes];
      for (const anchor of moving) {
        const next = currentGrid.anchors.find(item => item.row === index + 1 && item.column > anchor.column);
        children.splice(next ? children.indexOf(next.cell) : children.length, 0, anchor.cell);
      }
      if (!target.acceptsChildStructure(children)) return 'schema';
      changes.push({ parent: target, children });
    }
    const neighbor = index + 1 < currentGrid.rows.length ? index + 1 : index - 1;
    return { changes, attributes, focus: currentGrid.slots[neighbor][current.column].cell };
  }
  if (action === 'deleteColumn') {
    const column = current.column;
    const width = currentGrid.slots[0].length;
    if (width <= 1) return 'schema';
    const changes: TablePlan['changes'] = [];
    const attributes: NonNullable<TablePlan['attributes']> = [];
    for (const grid of grids) {
      const affected = grid.anchors.filter(anchor => anchor.column <= column && anchor.column + anchor.width > column);
      for (const anchor of affected) {
        if (anchor.width > 1) {
          const updated = spanAttributes(anchor.cell, anchor.width - 1, anchor.height, anchor.column);
          if (!updated) return 'schema';
          attributes.push({ node: anchor.cell, attributes: updated });
        } else {
          if (anchor.cell.hasXMLMetadata || anchor.cell.attributes.some(attribute => attribute.namespaceURI !== null ||
              !(cals ? ['namest', 'nameend', 'colname', 'morerows'] : ['rowspan', 'colspan']).includes(attribute.name)))
            return 'metadata';
          const parent = grid.rows[anchor.row];
          const children = parent.childNodes.filter(child => child !== anchor.cell);
          if (!parent.acceptsChildStructure(children)) return 'schema';
          changes.push({ parent, children });
        }
      }
    }
    const neighbor = column + 1 < width ? column + 1 : column - 1;
    return { changes, attributes, focus: currentGrid.slots[current.row][neighbor].cell };
  }
  if (action === 'addRowBefore' || action === 'addRowAfter') {
    if (currentGrid.rows.length >= 100) return 'size';
    const index = currentGrid.rows.indexOf(row) + (action === 'addRowAfter' ? 1 : 0);
    if (index < 0) return 'context';
    const newRow = create(section, mapping.row);
    if (!newRow) return 'schema';
    const crossing = currentGrid.anchors.filter(anchor => anchor.row < index && anchor.row + anchor.height > index);
    const attributes: NonNullable<TablePlan['attributes']> = [];
    for (const anchor of crossing) {
      const updated = spanAttributes(anchor.cell, anchor.width, anchor.height + 1, anchor.column);
      if (!updated) return 'schema';
      attributes.push({ node: anchor.cell, attributes: updated });
    }
    const cells: ComplexNode[] = [];
    for (let column = 0; column < currentGrid.slots[0].length; column++) {
      if (crossing.some(anchor => column >= anchor.column && column < anchor.column + anchor.width)) continue;
      const added = makeCell(newRow, section);
      if (!added) return 'schema';
      cells.push(added);
    }
    if (!cells.length || !newRow.acceptsChildStructure(cells)) return 'schema';
    newRow.setChildNodes(cells);
    const children = [...section.childNodes];
    children.splice(children.indexOf(row) + (action === 'addRowAfter' ? 1 : 0), 0, newRow);
    if (!section.acceptsChildStructure(children)) return 'schema';
    return { changes: [{ parent: section, children }], attributes, focus: cells[0] };
  }
  if (action === 'addColumnBefore' || action === 'addColumnAfter') {
    const width = currentGrid.slots[0].length;
    if (width >= 100) return 'size';
    const column = current.column + (action === 'addColumnAfter' ? current.width : 0);
    const changes: TablePlan['changes'] = [];
    const attributes: NonNullable<TablePlan['attributes']> = [];
    let focus: ComplexNode | undefined;
    for (let part = 0; part < grids.length; part++) {
      const grid = grids[part];
      const crossing = grid.anchors.filter(anchor => anchor.column < column && anchor.column + anchor.width > column);
      for (const anchor of crossing) {
        const updated = spanAttributes(anchor.cell, anchor.width + 1, anchor.height, anchor.column);
        if (!updated) return 'schema';
        attributes.push({ node: anchor.cell, attributes: updated });
      }
      for (let y = 0; y < grid.rows.length; y++) {
        if (crossing.some(anchor => y >= anchor.row && y < anchor.row + anchor.height)) continue;
        const currentRow = grid.rows[y];
        const added = makeCell(currentRow, sections[part]);
        if (!added) return 'schema';
        const children = [...currentRow.childNodes];
        const next = grid.anchors.find(anchor => anchor.row === y && anchor.column >= column);
        children.splice(next ? children.indexOf(next.cell) : children.length, 0, added);
        if (!currentRow.acceptsChildStructure(children)) return 'schema';
        changes.push({ parent: currentRow, children });
        if (currentRow === row) focus = added;
      }
    }
    return focus ? { changes, attributes, focus } : 'geometry';
  }
  if (action === 'splitRows' || action === 'splitColumns') {
    const intoRows = action === 'splitRows';
    const count = intoRows ? current.height : current.width;
    if (count === 1) return 'boundary';
    const attributes = spanAttributes(cell, intoRows ? current.width : 1, intoRows ? 1 : current.height, current.column);
    if (!attributes) return 'schema';
    const changes: TablePlan['changes'] = [];
    if (intoRows) {
      for (let y = current.row + 1; y < current.row + current.height; y++) {
        const target = currentGrid.rows[y];
        const added = makeCell(target, section);
        if (!added) return 'schema';
        const attrs = spanAttributes(added, current.width, 1, current.column);
        if (!attrs) return 'schema';
        added.setAttributes(attrs);
        const children = [...target.childNodes];
        const next = currentGrid.anchors.find(anchor => anchor.row === y &&
          anchor.column >= current.column + current.width);
        children.splice(next ? children.indexOf(next.cell) : children.length, 0, added);
        if (!target.acceptsChildStructure(children)) return 'schema';
        changes.push({ parent: target, children });
      }
    } else {
      const target = currentGrid.rows[current.row];
      const children = [...target.childNodes];
      let index = children.indexOf(cell) + 1;
      for (let x = 1; x < current.width; x++) {
        const added = makeCell(target, section);
        if (!added) return 'schema';
        const attrs = spanAttributes(added, 1, current.height, current.column + x);
        if (!attrs) return 'schema';
        added.setAttributes(attrs);
        children.splice(index++, 0, added);
      }
      if (!target.acceptsChildStructure(children)) return 'schema';
      changes.push({ parent: target, children });
    }
    return { changes, attributes: [{ node: cell, attributes }], focus: cell };
  }
  if (action === 'splitCell') {
    if (current.width === 1 && current.height === 1) return 'boundary';
    if (current.width * current.height - 1 > 1000) return 'size';
    const attributes = spanAttributes(cell, 1, 1, current.column);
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
      if (!row.acceptsChildStructure(children)) return 'schema';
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
  if (same(other.cell, mapping.headerCell) !== same(cell, mapping.headerCell)) return 'structure';
  if (horizontal
    ? other.row !== current.row || other.height !== current.height
    : other.column !== current.column || other.width !== current.width) return 'geometry';
  const survivor = action === 'mergeLeft' || action === 'mergeUp' ? other : current;
  const removed = survivor === current ? other : current;
  if (removed.cell.attributes.some(attribute => attribute.namespaceURI !== null ||
      !(cals ? ['namest', 'nameend', 'colname', 'morerows'] : ['rowspan', 'colspan']).includes(attribute.name)))
    return 'attributes';
  const width = horizontal ? current.width + other.width : current.width;
  const height = horizontal ? current.height : current.height + other.height;
  if (width > 100 || height > 100) return 'structure';
  const attributes = spanAttributes(survivor.cell, width, height, survivor.column);
  if (!attributes) return 'schema';
  const remaining = removed.cell.parentNode!;
  const siblings = remaining.childNodes.filter(child => child !== removed.cell);
  const contents: ComplexNodes[] = [...survivor.cell.childNodes, ...removed.cell.childNodes];
  if (!remaining.acceptsChildStructure(siblings) || !survivor.cell.acceptsChildStructure(contents)) return 'schema';
  return { changes: [{ parent: remaining, children: siblings }, { parent: survivor.cell, children: contents }],
    attributes: [{ node: survivor.cell, attributes }], focus: survivor.cell };
}
