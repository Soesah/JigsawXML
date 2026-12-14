export interface AjaxResponse<T = any> {
  data: T;
  status: number;
  statusText: string;
}

export interface AjaxOptions {
  // Resolve instead of reject when this returns true (defaults to 2xx)
  validateStatus?: (status: number) => boolean;
}

export class AjaxError extends Error {
  public response: AjaxResponse;

  constructor(response: AjaxResponse) {
    super(
      response.statusText || `Request failed with status ${response.status}`,
    );
    this.name = 'AjaxError';
    this.response = response;
  }
}

type ErrorHandler = (error: any) => any;

let errorHandler: ErrorHandler | undefined;

async function request<T = any>(
  method: string,
  url: string,
  body?: unknown,
  options: AjaxOptions = {},
): Promise<AjaxResponse<T>> {
  const init: RequestInit = {
    method,
    headers: { Accept: 'application/json, text/plain, */*' },
  };
  if (body !== undefined) {
    init.headers = { ...init.headers, 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, init);
    const text = await response.text();
    let data: unknown = text;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    const result: AjaxResponse<T> = {
      data: data as T,
      status: response.status,
      statusText: response.statusText,
    };
    const validate =
      options.validateStatus || ((s: number) => s >= 200 && s < 300);
    if (!validate(response.status)) {
      throw new AjaxError(result);
    }
    return result;
  } catch (error) {
    if (errorHandler) {
      return errorHandler(error);
    }
    throw error;
  }
}

const ajax = {
  // Global response error handler; its return value replaces the result
  onError: (handler?: ErrorHandler) => {
    errorHandler = handler;
  },
  get: <T = any>(url: string, options?: AjaxOptions) =>
    request<T>('GET', url, undefined, options),
  post: <T = any>(url: string, body?: unknown, options?: AjaxOptions) =>
    request<T>('POST', url, body, options),
  put: <T = any>(url: string, body?: unknown, options?: AjaxOptions) =>
    request<T>('PUT', url, body, options),
  delete: <T = any>(url: string, options?: AjaxOptions) =>
    request<T>('DELETE', url, undefined, options),
};

export default ajax;
