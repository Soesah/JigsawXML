import { ComplexDocument } from './complex-document';
import { attributeFields, attributeSignature, AttributeValue, initialAttributeValue } from './attribute-edit';
import { JigsawEditor } from '../jigsaw-editor';
import { parseXMLDocument } from '../util/dom.util';
import { NodeConfiguration } from '../node-config/node-configuration';
import { ComplexNode } from './elements/complex-node';
import { ComplexAttribute } from './elements/complex-attribute';

const xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:doc"
  xmlns:xml="http://www.w3.org/XML/1998/namespace" targetNamespace="urn:doc" attributeFormDefault="qualified">
  <xs:element name="doc"><xs:complexType>
    <xs:attribute name="id" type="xs:integer" use="required"/>
    <xs:attribute name="note" type="xs:string" form="unqualified"/>
    <xs:attribute name="fixed" type="xs:string" fixed="constant" form="unqualified"/>
    <xs:attribute name="other" type="xs:date" form="unqualified"/>
    <xs:attribute ref="t:tag"/>
    <xs:attribute ref="xml:lang" use="required"/>
  </xs:complexType></xs:element>
  <xs:attribute name="tag" type="xs:string"/>
</xs:schema>`;

const make = (xml: string) => {
  const document = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(xsd));
  const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
  Object.assign(editor, { document, subscribers: [] });
  return editor;
};
const values = (editor: JigsawEditor): AttributeValue[] =>
  attributeFields(editor.document.root).filter((field) => field.editable)
    .map(({ name, namespaceURI, present, value }) => ({ name, namespaceURI, present, value }));

describe('attribute editing', () => {
  it('validates fixed attribute edits, allows optional removal, and restores them through history', () => {
    const editor = make('<d:doc xmlns:d="urn:doc" d:id="3" xml:lang="nl" fixed="constant"/>');
    let node = editor.document.root;
    const fixed = attributeFields(node).find(field => field.name === 'fixed')!;
    expect(initialAttributeValue(node, { ...fixed, present: false, value: '' })).toBe('constant');
    const selection = { id: node.uuid, offset: 0 };
    expect(editor.setAttributeValue(node, fixed, 'other', selection, selection)).toMatch(/fixed/);
    expect(editor.canUndo).toBe(false);
    const updates = values(editor);
    updates.find(field => field.name === 'fixed')!.present = false;
    expect(editor.editAttributes(node, updates, attributeSignature(node), null)).toBeNull();
    expect(editor.document.getXML().documentElement.hasAttribute('fixed')).toBe(false);
    editor.undo();
    node = editor.document.root;
    expect(editor.document.getXML().documentElement.getAttribute('fixed')).toBe('constant');
    editor.redo();
    expect(editor.document.getXML().documentElement.hasAttribute('fixed')).toBe(false);
  });

  it('refuses duplicate IDs in attribute edits and proposed insertions', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType><xs:sequence>
        <xs:element name="item" minOccurs="0" maxOccurs="unbounded"><xs:complexType>
          <xs:attribute name="id" type="xs:ID" use="required"/>
        </xs:complexType></xs:element>
      </xs:sequence></xs:complexType></xs:element></xs:schema>`;
    const doc = new ComplexDocument(parseXMLDocument('<doc><item id="first"/><item id="second"/></doc>'),
      parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document: doc, subscribers: [] });
    const second = doc.root.elementChildNodes[1];
    const updates = attributeFields(second).filter(field => field.editable)
      .map(({ name, namespaceURI, present, value }) =>
        ({ name, namespaceURI, present, value: name === 'id' ? 'first' : value }));
    expect(editor.editAttributes(second, updates, attributeSignature(second), null)).toMatch(/unique/i);
    expect(doc.getXML().documentElement.lastElementChild!.getAttribute('id')).toBe('second');
    const first = doc.root.firstElementChild;
    const copy = new ComplexNode('item', doc.root, first.schema, 2);
    copy.attributes = [new ComplexAttribute('id', 'first', first.attributes[0].schema, null)];
    expect(doc.root.acceptsChildren([...doc.root.childNodes, copy])).toBe(false);
    copy.attributes = [new ComplexAttribute('id', 'unique', first.attributes[0].schema, null)];
    expect(doc.root.acceptsChildren([...doc.root.childNodes, copy])).toBe(true);
    updates[0].value = 'third';
    expect(editor.editAttributes(second, updates, attributeSignature(second), null)).toBeNull();
    expect(doc.getXML().documentElement.lastElementChild!.getAttribute('id')).toBe('third');
    editor.undo();
    expect(doc.getXML().documentElement.lastElementChild!.getAttribute('id')).toBe('second');
    editor.redo();
    expect(doc.getXML().documentElement.lastElementChild!.getAttribute('id')).toBe('third');
  });

  it('preserves hidden and read-only attributes and rejects direct or forged edits', () => {
    const editor = make('<d:doc xmlns:d="urn:doc" d:id="3" xml:lang="nl" note="old"/>');
    editor.nodeConfig = new NodeConfiguration([{ node: 'doc', namespaceURI: 'urn:doc', name: 'Document', attributes: [
      { attribute: 'id', namespaceURI: 'urn:doc', name: 'ID', hidden: true },
      { attribute: 'note', name: 'Note', readOnly: true },
    ] }]);
    const root = editor.document.root;
    const fields = attributeFields(root, editor.nodeConfig);
    const hidden = fields.find(field => field.name === 'id')!;
    const readOnly = fields.find(field => field.name === 'note')!;
    expect(hidden).toMatchObject({ hidden: true, editable: false });
    expect(readOnly).toMatchObject({ readOnly: true, editable: false });
    const before = attributeSignature(root);
    const allowed = fields.filter(field => field.editable)
      .map(({ name, namespaceURI, present, value }) => ({ name, namespaceURI, present, value }));
    allowed.find(field => field.name === 'lang')!.value = 'en';
    expect(editor.editAttributes(root, allowed, before, null)).toBeNull();
    expect(root.attributes.find(attribute => attribute.name === 'd:id')!.value).toBe('3');
    expect(root.attributes.find(attribute => attribute.name === 'note')!.value).toBe('old');
    const selection = { id: root.uuid, offset: 0 };
    expect(editor.setAttributeValue(root, hidden, '9', selection, selection)).toContain('changed');
    expect(editor.setAttributeValue(root, readOnly, 'new', selection, selection)).toContain('changed');
    expect(editor.editAttributes(root, [...allowed, { name: 'note', namespaceURI: null, present: false, value: '' }],
      attributeSignature(root), null)).toContain('available attributes');
    editor.undo();
    expect(editor.document.getXML().documentElement.getAttribute('note')).toBe('old');
  });

  it('chooses valid initial values from choices and supported integer restrictions', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
      <xs:element name="doc"><xs:complexType>
        <xs:attribute name="plain" type="xs:integer"/>
        <xs:attribute name="positive" type="xs:positiveInteger"/>
        <xs:attribute name="bounded"><xs:simpleType><xs:restriction base="xs:integer">
          <xs:minExclusive value="9007199254740992"/><xs:maxInclusive value="9007199254740995"/>
        </xs:restriction></xs:simpleType></xs:attribute>
        <xs:attribute name="limited"><xs:simpleType><xs:restriction base="xs:integer">
          <xs:enumeration value="7"/><xs:enumeration value="9"/>
        </xs:restriction></xs:simpleType></xs:attribute>
        <xs:attribute name="flag" type="xs:boolean"/>
      </xs:complexType></xs:element></xs:schema>`;
    const root = new ComplexDocument(parseXMLDocument('<doc/>'), parseXMLDocument(schema)).root;
    const config = new NodeConfiguration([{ node: 'doc', name: 'Document', attributes: [
      { attribute: 'limited', name: 'Limited', values: [{ name: 'Nine', value: 9 }] },
      { attribute: 'flag', name: 'Flag', values: [{ name: 'Yes', value: 'true' }] },
    ] }]);
    const fields = attributeFields(root, config);
    const initial = (name: string) => initialAttributeValue(root, fields.find(field => field.name === name)!);
    expect(initial('plain')).toBe('0');
    expect(initial('positive')).toBe('1');
    expect(initial('bounded')).toBe('9007199254740993');
    expect(initial('limited')).toBe('9');
    expect(initial('flag')).toBe('true');
    const plain = fields.find(field => field.name === 'plain')!;
    plain.value = '+004';
    expect(initialAttributeValue(root, plain)).toBe('+004');
  });

  it('validates namespaced boolean attributes without rewriting their lexical values', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:doc"
      attributeFormDefault="qualified"><xs:element name="doc"><xs:complexType>
      <xs:attribute name="published" type="xs:boolean" use="required"/>
      <xs:attribute name="optional" type="xs:boolean"/>
      <xs:attribute name="note" type="xs:string" form="unqualified"/>
      </xs:complexType></xs:element></xs:schema>`;
    const xml = '<d:doc xmlns:d="urn:doc" d:published="1" note="old"/>';
    const document = new ComplexDocument(parseXMLDocument(xml), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document, subscribers: [] });
    const root = document.root;
    const changes = values(editor);
    changes.find(field => field.name === 'note')!.value = 'new';
    const optional = changes.find(field => field.name === 'optional')!;
    optional.present = true;
    optional.value = 'false';
    expect(editor.editAttributes(root, changes, attributeSignature(root), null)).toBeNull();
    expect(document.getXML().documentElement.getAttributeNS('urn:doc', 'published')).toBe('1');
    expect(document.getXML().documentElement.getAttributeNS('urn:doc', 'optional')).toBe('false');
    changes.find(field => field.name === 'published')!.value = 'yes';
    expect(editor.editAttributes(root, changes, attributeSignature(root), null)).toMatch(/boolean/);
    changes.find(field => field.name === 'published')!.value = '0';
    expect(editor.editAttributes(root, changes, attributeSignature(root), null)).toBeNull();
    expect(document.getXML().documentElement.getAttributeNS('urn:doc', 'published')).toBe('0');
    editor.undo();
    expect(document.getXML().documentElement.getAttributeNS('urn:doc', 'published')).toBe('1');
    editor.undo();
    expect(new XMLSerializer().serializeToString(document.getXML())).toBe(xml);
    editor.redo();
    expect(document.getXML().documentElement.getAttributeNS('urn:doc', 'optional')).toBe('false');
  });

  it('initializes extended types and preserves lexical values and history when editing', () => {
    const schema = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:doc"
      attributeFormDefault="qualified"><xs:element name="doc"><xs:complexType>
      <xs:attribute name="amount" type="xs:decimal"/><xs:attribute name="rate" type="xs:float"/>
      <xs:attribute name="duration" type="xs:duration"/><xs:attribute name="date" type="xs:date"/>
      <xs:attribute name="datetime" type="xs:dateTime"/><xs:attribute name="time" type="xs:time"/>
      </xs:complexType></xs:element></xs:schema>`;
    const original = '<d:doc xmlns:d="urn:doc" d:amount="+12345678901234567890.0001"/>';
    const document = new ComplexDocument(parseXMLDocument(original), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document, subscribers: [] });
    const root = document.root;
    const fields = attributeFields(root);
    for (const [name, expected] of [['rate', '0'], ['duration', 'P0D'], ['time', '00:00:00']]) {
      expect(initialAttributeValue(root, fields.find(field => field.name === name)!)).toBe(expected);
    }
    expect(initialAttributeValue(root, fields.find(field => field.name === 'date')!)).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(initialAttributeValue(root, fields.find(field => field.name === 'datetime')!)).toMatch(/^\d{4}-\d\d-\d\dT00:00:00$/);
    const changes = values(editor);
    const time = changes.find(field => field.name === 'time')!;
    time.present = true;
    time.value = '23:59:59.123456789+05:30';
    expect(editor.editAttributes(root, changes, attributeSignature(root), null)).toBeNull();
    expect(document.getXML().documentElement.getAttributeNS('urn:doc', 'amount')).toBe('+12345678901234567890.0001');
    expect(document.getXML().documentElement.getAttributeNS('urn:doc', 'time')).toBe(time.value);
    editor.undo();
    expect(new XMLSerializer().serializeToString(document.getXML())).toBe(original);
    editor.redo();
    expect(document.getXML().documentElement.getAttributeNS('urn:doc', 'time')).toBe(time.value);
  });
  it('edits a direct namespaced attribute with distinct before/after caret history and live validation', () => {
    const xml = '<d:doc xmlns:d="urn:doc" d:id="123" xml:lang="en" note="unchanged"/>';
    const editor = make(xml);
    const original = editor.document.root;
    const field = attributeFields(original).find(item => item.name === 'id')!;
    const before = { id: original.uuid, attribute: { name: 'id', namespaceURI: 'urn:doc' }, offset: 1, selectionEnd: 2 };
    const after = { ...before, offset: 2, selectionEnd: 2 };
    const changed = jest.fn();
    editor.on('changedDocument', changed);
    expect(editor.setAttributeValue(original, field, '', before, after)).toContain('integer');
    expect(editor.canUndo).toBe(false);
    expect(editor.setAttributeValue(original, field, '+0023', before, after)).toBeNull();
    expect(changed).toHaveBeenLastCalledWith({ name: 'changedDocument', data: after });
    expect(editor.document.getXML().documentElement.getAttributeNS('urn:doc', 'id')).toBe('+0023');
    expect(editor.document.getXML().documentElement.getAttribute('note')).toBe('unchanged');
    expect(editor.setAttributeValue(original, field, '99', before, after)).toContain('changed');
    editor.undo();
    expect(changed).toHaveBeenLastCalledWith({ name: 'changedDocument', data: before });
    expect(new XMLSerializer().serializeToString(editor.document.getXML())).toBe(xml);
    expect(editor.setAttributeValue(original, field, '99', before, after)).toContain('changed');
    editor.redo();
    expect(editor.document.getXML().documentElement.getAttributeNS('urn:doc', 'id')).toBe('+0023');
  });

  it('rechecks direct choices and preserves unedited namespaced attributes', () => {
    const editor = make('<d:doc xmlns:d="urn:doc" d:id="1" note="original" xml:lang="en"/>');
    editor.nodeConfig = new NodeConfiguration([{ node: 'doc', namespaceURI: 'urn:doc', name: 'Document', attributes: [
      { attribute: 'id', namespaceURI: 'urn:doc', name: 'ID', values: [{ name: 'One', value: 1 }, { name: 'Two', value: 2 }] },
    ] }]);
    const root = editor.document.root;
    const fields = attributeFields(root, editor.nodeConfig);
    const selection = { id: root.uuid, offset: 0 };
    expect(editor.setAttributeValue(root, fields.find(field => field.name === 'id')!, '3', selection, selection))
      .toContain('configured');
    expect(editor.canUndo).toBe(false);
    expect(editor.setAttributeValue(root, fields.find(field => field.name === 'note')!, 'new', selection, selection)).toBeNull();
    expect(editor.document.getXML().documentElement.getAttributeNS('urn:doc', 'id')).toBe('1');
    expect(editor.setAttributeValue(root, fields.find(field => field.name === 'tag')!, 'new', selection, selection)).toContain('changed');
    expect(editor.setAttributeValue(root, fields.find(field => field.name === 'fixed')!, 'new', selection, selection)).toContain('changed');
  });

  it('restricts configured choices by expanded name without changing unlisted existing values or their lexical form', () => {
    const xml = '<d:doc xmlns:d="urn:doc" d:id="3" xml:lang="nl" note="old"/>';
    const editor = make(xml);
    editor.nodeConfig = new NodeConfiguration([{ node: 'doc', namespaceURI: 'urn:doc', name: 'Document', attributes: [
      { attribute: 'id', namespaceURI: 'urn:doc', name: 'ID', values: [{ name: 'One', value: 1 }, { name: 'Two', value: 2 }] },
    ] }]);
    const node = editor.document.root;
    const updates = values(editor);
    updates.find(field => field.name === 'note')!.value = 'new';
    expect(editor.editAttributes(node, updates, attributeSignature(node), null)).toBeNull();
    expect(node.attributes.find(field => field.name === 'd:id')!.value).toBe('3');
    updates.find(field => field.name === 'id')!.value = '4';
    expect(editor.editAttributes(node, updates, attributeSignature(node), null)).toMatch(/configured values/);
    updates.find(field => field.name === 'id')!.value = '+02';
    expect(editor.editAttributes(node, updates, attributeSignature(node), null)).toBeNull();
    expect(node.attributes.find(field => field.name === 'd:id')!.value).toBe('+02');
    editor.undo();
    expect(editor.document.getXML().documentElement.getAttributeNS('urn:doc', 'id')).toBe('3');
    editor.undo();
    expect(new XMLSerializer().serializeToString(editor.document.getXML())).toBe(xml);
  });
  it('updates and adds supported attributes while preserving metadata and undo', () => {
    const xml = '<d:doc xmlns:d="urn:doc" d:id="3" xml:lang="nl" note="old" fixed="constant"/>';
    const editor = make(xml);
    const node = editor.document.root;
    const fields = attributeFields(node);
    expect(fields.find((field) => field.name === 'fixed')?.editable).toBe(true);
    expect(fields.find((field) => field.name === 'other')?.editable).toBe(true);
    expect(fields.find((field) => field.name === 'lang')?.required).toBe(true);
    expect(fields.find((field) => field.namespaceURI === 'http://www.w3.org/2000/xmlns/')?.editable).toBe(false);
    const updates = values(editor);
    updates.find((field) => field.name === 'id')!.value = '+42';
    updates.find((field) => field.name === 'lang')!.value = 'en';
    updates.find((field) => field.name === 'note')!.value = 'updated';
    const tag = updates.find((field) => field.name === 'tag')!;
    tag.present = true;
    tag.value = 'new';
    expect(editor.editAttributes(node, updates, attributeSignature(node), null)).toBeNull();
    const result = editor.document.getXML().documentElement;
    expect(result.getAttributeNS('urn:doc', 'id')).toBe('+42');
    expect(result.getAttributeNS('urn:doc', 'tag')).toBe('new');
    expect(result.getAttributeNodeNS('urn:doc', 'tag')?.name).toBe('d:tag');
    expect(result.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang')).toBe('en');
    expect(result.getAttribute('note')).toBe('updated');
    expect(result.getAttribute('fixed')).toBe('constant');
    editor.undo();
    expect(new XMLSerializer().serializeToString(editor.document.getXML())).toBe(xml);
    editor.redo();
    expect(editor.document.getXML().documentElement.getAttributeNS('urn:doc', 'tag')).toBe('new');
  });

  it('creates a non-conflicting prefix for a newly added namespaced attribute', () => {
    const document = new ComplexDocument(
      parseXMLDocument('<doc xmlns="urn:doc" xmlns:ns1="urn:other" xml:lang="en"/>'),
      parseXMLDocument(xsd.replace('type="xs:integer" use="required"', 'type="xs:integer"')),
    );
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document, subscribers: [] });
    const node = editor.document.root;
    const tag = values(editor);
    tag.find((field) => field.name === 'tag')!.present = true;
    tag.find((field) => field.name === 'tag')!.value = 'yes';
    expect(editor.editAttributes(node, tag, attributeSignature(node), null)).toBeNull();
    const result = editor.document.getXML().documentElement;
    expect(result.getAttributeNodeNS('urn:doc', 'tag')?.name).toBe('ns2:tag');
    expect(result.getAttributeNS('http://www.w3.org/2000/xmlns/', 'ns2')).toBe('urn:doc');
  });

  it('rejects invalid, required, unknown and stale changes without recording history', () => {
    const editor = make('<d:doc xmlns:d="urn:doc" d:id="3" xml:lang="nl"/>');
    const node = editor.document.root;
    const original = attributeSignature(node);
    const invalid = values(editor);
    invalid.find((field) => field.name === 'id')!.value = '1.5';
    expect(editor.editAttributes(node, invalid, original, null)).toMatch(/integer/);
    invalid.find((field) => field.name === 'id')!.value = '3';
    invalid.find((field) => field.name === 'lang')!.present = false;
    expect(editor.editAttributes(node, invalid, original, null)).toMatch(/required/);
    invalid.find((field) => field.name === 'lang')!.present = true;
    invalid.find((field) => field.name === 'lang')!.value = '\u0000';
    expect(editor.editAttributes(node, invalid, original, null)).toMatch(/invalid XML/);
    expect(editor.editAttributes(node, [...values(editor), { name: 'unknown', namespaceURI: null, present: true, value: 'x' }], original, null))
      .toMatch(/available attributes/);
    expect(editor.editAttributes(node, values(editor), 'stale', null)).toMatch(/changed/);
    expect(editor.canUndo).toBe(false);
  });

  it('removes optional attributes without disturbing required fields or namespace bindings', () => {
    const xml = '<d:doc xmlns:d="urn:doc" d:id="3" xml:lang="nl" note="old" d:tag="yes" fixed="constant"/>';
    const editor = make(xml);
    const node = editor.document.root;
    expect(editor.editAttributes(node, values(editor), attributeSignature(node), null)).toBeNull();
    expect(editor.canUndo).toBe(false);
    const updates = values(editor);
    updates.find((field) => field.name === 'note')!.present = false;
    updates.find((field) => field.name === 'tag')!.present = false;
    expect(editor.editAttributes(node, updates, attributeSignature(node), null)).toBeNull();
    let result = editor.document.getXML().documentElement;
    expect(result.hasAttribute('note')).toBe(false);
    expect(result.hasAttributeNS('urn:doc', 'tag')).toBe(false);
    expect(result.getAttributeNS('urn:doc', 'id')).toBe('3');
    expect(result.getAttribute('fixed')).toBe('constant');
    expect(result.lookupNamespaceURI('d')).toBe('urn:doc');
    editor.undo();
    expect(new XMLSerializer().serializeToString(editor.document.getXML())).toBe(xml);
    editor.redo();
    result = editor.document.getXML().documentElement;
    expect(result.hasAttribute('note')).toBe(false);
    expect(result.hasAttributeNS('urn:doc', 'tag')).toBe(false);
  });

  it('can restore an undeclared xml:lang attribute after removing it', () => {
    const schema = xsd.replace('<xs:attribute ref="xml:lang" use="required"/>', '');
    const document = new ComplexDocument(
      parseXMLDocument('<d:doc xmlns:d="urn:doc" d:id="3" xml:lang="nl"/>'), parseXMLDocument(schema));
    const editor = Object.create(JigsawEditor.prototype) as JigsawEditor;
    Object.assign(editor, { document, subscribers: [] });
    const node = document.root;
    const lang = values(editor).find((field) => field.name === 'lang')!;
    lang.present = false;
    expect(editor.editAttributes(node, values(editor).map((field) => field.name === 'lang' ? lang : field),
      attributeSignature(node), null)).toBeNull();
    expect(document.getXML().documentElement.hasAttributeNS(lang.namespaceURI, lang.name)).toBe(false);
    lang.present = true;
    expect(editor.editAttributes(node, [...values(editor), lang], attributeSignature(node), null)).toBeNull();
    expect(document.getXML().documentElement.getAttributeNS(lang.namespaceURI, lang.name)).toBe('nl');
  });
});
