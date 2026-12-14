import { SchemaElement } from './definition/schema-element';

export class SchemaDocument {
  public elements: SchemaElement[] = [];
  public validationIssues: string[] = [];

  public get rootElements(): SchemaElement[] {
    return this.elements.filter((el) => el.root);
  }

  public addElement(element: SchemaElement) {
    const existing = this.elements.find((el) => el.name === element.name && el.namespaceURI === element.namespaceURI);
    if (!existing) {
      this.elements = [...this.elements, element];
    } else {
      if (JSON.stringify([existing.type, existing.complexType, existing.simpleType, existing.attributes]) !==
          JSON.stringify([element.type, element.complexType, element.simpleType, element.attributes])) {
        this.validationIssues.push(`Conflicting declarations for element '${element.name}' are not supported`);
      }
      if (element.root) existing.root = true;
    }
  }

  public getElement(name: string, namespaceURI: string | null = null): SchemaElement {
    const element = this.elements.find((el) => el.name === name && el.namespaceURI === namespaceURI);

    if (!element) {
      throw new Error(`getElement Error: Element '${name}' not found.`);
    }

    return element;
  }

  public isMixed(name: string): boolean {
    return this.getElement(name).complexType?.mixed === true;
  }

}
