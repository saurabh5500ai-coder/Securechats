import { io, Socket } from 'socket.io-client';
import { API_URL } from './config';
import { emit } from './events';

let socket: Socket | null = null;

export function connectSocket(token: string, onRevoked: () => void): void {
  disconnectSocket();
  socket = io(API_URL, {
    auth: { token },
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
  socket.on('message:new', (m) => emit('message:new', m));
  socket.on('message:deleted', (p) => emit('message:deleted', p));
  socket.on('conversation:updated', (p) => emit('conversation:updated', p));
  socket.on('conversation:removed', (p) => emit('conversation:removed', p));
  socket.on('session:revoked', () => onRevoked());
  socket.on('connect_error', (err) => {
    if (err.message === 'unauthorized') onRevoked();
  });
  // After reconnecting, screens refetch so anything that expired offline disappears.
  socket.io.on('reconnect', () => emit('conversation:updated', { conversationId: '*' }));
}

export function disconnectSocket(): void {
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
}
