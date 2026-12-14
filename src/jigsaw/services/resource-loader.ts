import { HTTPError, HTTPService } from './http.service';

export type ResourceKind = 'xml' | 'schema' | 'stylesheet' | 'config';
const names: Record<ResourceKind, string> = { xml: 'XML', schema: 'schema', stylesheet: 'stylesheet', config: 'editor config' };

export class ResourceLoadError extends Error {
  constructor(readonly resource: ResourceKind, message: string, readonly status?: number) {
    super(`Failed to load ${names[resource]} resource: ${message}`);
    this.name = 'ResourceLoadError';
  }
}

export async function loadResource(resource: ResourceKind, url: string, baseURI: string,
  headers: Headers, signal: AbortSignal): Promise<string> {
  try {
    return await new HTTPService().getText(new URL(url, baseURI).href, { headers, signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ResourceLoadError(resource, error instanceof HTTPError ? `HTTP ${error.status}.` : 'Request failed.',
      error instanceof HTTPError ? error.status : undefined);
  }
}

export function parseResourceConfig(text: string): unknown {
  try { return JSON.parse(text); }
  catch { throw new ResourceLoadError('config', 'Invalid JSON.'); }
}
