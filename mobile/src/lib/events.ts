import type { Message } from './types';

/** Minimal typed pub/sub for realtime events coming from the socket. */
export interface EventMap {
  'message:new': Message;
  'message:deleted': { conversationId: string; ids: string[] };
  'conversation:updated': { conversationId: string };
  'conversation:removed': { conversationId: string };
}

const handlers = new Map<keyof EventMap, Set<(payload: any) => void>>();

export function on<K extends keyof EventMap>(event: K, handler: (payload: EventMap[K]) => void): () => void {
  let set = handlers.get(event);
  if (!set) handlers.set(event, (set = new Set()));
  set.add(handler);
  return () => {
    set!.delete(handler);
  };
}

export function emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
  handlers.get(event)?.forEach((h) => h(payload));
}
