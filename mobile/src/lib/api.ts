import { API_URL } from './config';
import { session } from './store';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public data?: any,
  ) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

async function parse(res: Response) {
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (res.status === 401 && session().token) onUnauthorized?.();
    throw new ApiError(res.status, data?.error ?? 'error', data?.message ?? `Request failed (${res.status})`, data);
  }
  return data;
}

export async function api<T = any>(method: string, path: string, body?: unknown, token = session().token): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', 'No connection to the server');
  }
  return parse(res);
}

export interface LocalFile {
  uri: string;
  name: string;
  mimeType: string;
  durationMs?: number;
}

export async function uploadFile<T = any>(path: string, file: LocalFile): Promise<T> {
  const form = new FormData();
  // Fields must come before the file so the server sees them.
  if (file.durationMs) form.append('durationMs', String(Math.round(file.durationMs)));
  form.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as any);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${session().token}`, accept: 'application/json' },
      body: form,
    });
  } catch {
    throw new ApiError(0, 'network', 'Upload failed — no connection');
  }
  return parse(res);
}
