import { SchemaElement } from './definition/schema-element';
import { hasUnsupportedContent, isSchemaElementOccurance, SchemaComplexTypeStructure } from './definition/schema-complex-type';

export class SchemaDocument {
  public elements: SchemaElement[] = [];
  public validationIssues: string[] = [];

  public get rootElements(): SchemaElement[] {
    return this.elements.filter((el) => el.root);
  }

  public addElement(element: SchemaElement) {
    if (!this.elements.includes(element)) this.elements.push(element);
  }

  public getElement(name: string, namespaceURI: string | null = null): SchemaElement {
    const matches = this.elements.filter((el) => el.name === name && el.namespaceURI === namespaceURI);
    const roots = matches.filter(el => el.root);
    const candidates = roots.length ? roots : matches;
    if (candidates.length > 1) throw new Error(`Ambiguous declaration for element '${name}'.`);
    const element = candidates[0];

    if (!element) {
      throw new Error(`getElement Error: Element '${name}' not found.`);
    }

    return element;
  }

  public childElements(parent: SchemaElement): SchemaElement[] {
    const definitions: SchemaElement[] = [];
    const seen = new Set<SchemaComplexTypeStructure>();
    const collect = (particle: SchemaComplexTypeStructure): void => {
      if (seen.has(particle)) return;
      seen.add(particle);
      if (isSchemaElementOccurance(particle)) {
        if (particle.definition && !definitions.includes(particle.definition)) definitions.push(particle.definition);
      } else {
        particle.structure?.forEach(collect);
      }
    };
    if (parent.complexType) collect(parent.complexType);
    return definitions;
  }

  public getChildElement(parent: SchemaElement, name: string, namespaceURI: string | null): SchemaElement {
    const candidates = this.childElements(parent).filter(element => element.name === name && element.namespaceURI === namespaceURI);
    if (candidates.length !== 1) {
      if (!candidates.length && hasUnsupportedContent(parent.complexType)) {
        throw new Error(`Unsupported schema wildcard on '${parent.name}'.`);
      }
      throw new Error(`${candidates.length ? 'Ambiguous' : 'Unknown'} child '${name}' on '${parent.name}'.`);
    }
    return candidates[0];
  }

  public isMixed(name: string): boolean {
    return this.getElement(name).complexType?.mixed === true;
  }

}
