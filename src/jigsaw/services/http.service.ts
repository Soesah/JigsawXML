import ajax from '../../services/ajax';
import { parseXMLDocument } from '../util/dom.util';

export class HTTPService {
  public async getDocument(filename: string): Promise<Document> {
    const result = await ajax.get(filename);

    return parseXMLDocument(result.data);
  }

  public async getJSON(filename: string): Promise<object> {
    const result = await ajax.get(filename);

    return result.data;
  }
}
