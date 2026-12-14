import { parseXMLDocument } from '../util/dom.util';

export class HTTPError extends Error {
  constructor(readonly status: number) { super(`HTTP ${status}`); }
}

export class HTTPService {
  public async getText(filename: string, options: { headers?: HeadersInit; signal?: AbortSignal } = {}): Promise<string> {
    const response = await fetch(filename, options);
    if (!response.ok) throw new HTTPError(response.status);
    return response.text();
  }

  public async getDocument(filename: string): Promise<Document> {
    return parseXMLDocument(await this.getText(filename));
  }

  public async getJSON(filename: string): Promise<unknown> {
    return JSON.parse(await this.getText(filename));
  }
}
