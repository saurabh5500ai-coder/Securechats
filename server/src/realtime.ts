import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { authenticateToken } from './auth.js';

let io: Server | null = null;

export function attachRealtime(server: HttpServer, corsOrigin: string | boolean): Server {
  io = new Server(server, { cors: { origin: corsOrigin }, serveClient: false });
  io.use(async (socket, next) => {
    const token = (socket.handshake.auth as any)?.token;
    const session = typeof token === 'string' ? await authenticateToken(token) : null;
    if (!session || session.scope !== 'full') return next(new Error('unauthorized'));
    socket.data.userId = session.userId;
    socket.data.sessionId = session.sessionId;
    next();
  });
  io.on('connection', (socket) => {
    socket.join(`user:${socket.data.userId}`);
    socket.join(`session:${socket.data.sessionId}`);
  });
  return io;
}

export function emitToUsers(userIds: string[], event: string, payload: unknown): void {
  if (!io || !userIds.length) return;
  io.to(userIds.map((id) => `user:${id}`)).emit(event, payload);
}

/** Tell a user's devices their session is gone, then drop the sockets. */
export function revokeUserSockets(userId: string): void {
  if (!io) return;
  io.to(`user:${userId}`).emit('session:revoked', {});
  io.in(`user:${userId}`).disconnectSockets(true);
}

export function revokeAllSockets(): void {
  if (!io) return;
  io.emit('session:revoked', {});
  io.disconnectSockets(true);
}

export function closeRealtime(): Promise<void> {
  return new Promise((resolve) => (io ? io.close(() => resolve()) : resolve()));
}
