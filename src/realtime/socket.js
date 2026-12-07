/**
 * Live updates over Socket.IO.
 *
 * The server never sends data here, only "something changed" notices:
 *   socket.emit('changed', { topics: ['catalog'], action: 'data_refreshed' })
 * The websites then refetch the matching TanStack Query data through the
 * normal API, so permissions and response shapes stay in one place.
 *
 * Who receives what:
 *   - room `user:<id>`  the user's own changes (saved products, plan, activity)
 *   - room `admins`     everything the admin dashboard shows
 *   - room `members`    every logged-in user (new Top 10 lists)
 *
 * Only logged-in users connect: the browser sends the same access-token cookie
 * as for API calls. With more than one API server (AWS Auto Scaling), set
 * REALTIME_MONGO_ADAPTER=true: notices then pass through MongoDB, so a refresh
 * on one server still reaches users connected to the others. No Redis needed.
 */
import { createAdapter } from '@socket.io/mongo-adapter';
import mongoose from 'mongoose';
import { Server } from 'socket.io';

import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { ACCESS_COOKIE } from '../utils/authCookies.js';
import { verifyAccessToken } from '../utils/jwt.js';

let io = null;

function readCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > -1 && part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function initRealtime(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.CLIENT_ORIGINS, credentials: true },
    // Phones that lose signal for a moment get the missed notices replayed.
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 },
  });

  if (env.REALTIME_MONGO_ADAPTER) useMongoAdapter(io);

  io.use(async (socket, next) => {
    try {
      const token = readCookie(socket.handshake.headers.cookie, ACCESS_COOKIE) ?? socket.handshake.auth?.token ?? null;
      const payload = verifyAccessToken(token);
      if (!payload) return next(new Error('UNAUTHORIZED'));
      const user = await User.findById(payload.sub).select('role status').lean();
      if (!user || user.status === 'suspended') return next(new Error('UNAUTHORIZED'));
      socket.data.userId = String(user._id);
      socket.data.role = user.role;
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.data.userId}`);
    socket.join(socket.data.role === 'admin' ? 'admins' : 'members');
  });

  return io;
}

// Notices are kept for an hour, long enough for connection-state recovery,
// then MongoDB deletes them on its own (TTL index).
const ADAPTER_COLLECTION = 'socket_io_events';
const ADAPTER_TTL_SECONDS = 60 * 60;

function useMongoAdapter(server) {
  const collection = mongoose.connection.db.collection(ADAPTER_COLLECTION);
  collection
    .createIndex({ createdAt: 1 }, { expireAfterSeconds: ADAPTER_TTL_SECONDS })
    .catch((error) => console.error('[realtime] could not create the adapter TTL index:', error.message));
  server.adapter(createAdapter(collection, { addCreatedAtField: true }));
  console.info('[realtime] MongoDB adapter on: notices reach every API server');
}

export function closeRealtime() {
  return io ? new Promise((resolve) => io.close(() => resolve())) : Promise.resolve();
}

function send(room, topics, action) {
  if (!io || topics.length === 0) return;
  io.to(room).emit('changed', { topics, action, at: new Date().toISOString() });
}

export const notify = {
  user: (userId, topics, action) => userId && send(`user:${userId}`, topics, action),
  admins: (topics, action) => send('admins', topics, action),
  /** Every logged-in user and admin. */
  everyone: (topics, action) => {
    send('members', topics, action);
    send('admins', topics, action);
  },
  /** Closes a user's live connections (after a ban). */
  disconnectUser: (userId) => {
    if (io && userId) io.in(`user:${userId}`).disconnectSockets(true);
  },
};

// --- What each logged event changes -------------------------------------------------

const USER_TOPICS = {
  save_product: ['saved', 'catalog', 'activity'],
  unsave_product: ['saved', 'catalog', 'activity'],
  view_product: ['activity'],
  login: ['activity'],
  signup: ['activity'],
  email_verified: ['me', 'activity'],
  password_reset: ['activity'],
  password_changed: ['activity'],
  trial_started: ['access', 'activity'],
  subscription_updated: ['access', 'me', 'activity'],
  payment_received: ['access', 'activity'],
};

const ADMIN_TOPICS = {
  signup: ['users', 'stats'],
  login: ['users'],
  email_verified: ['users'],
  user_banned: ['users', 'stats'],
  user_unbanned: ['users', 'stats'],
  trial_started: ['subscriptions', 'users', 'stats'],
  subscription_updated: ['subscriptions', 'users', 'stats'],
  payment_received: ['subscriptions', 'stats'],
  product_updated: ['products', 'categories'],
  data_refreshed: ['refresh', 'products', 'categories', 'stats'],
  save_product: ['users'],
  unsave_product: ['users'],
  view_product: ['users', 'stats'],
};

/** Called for every activity log entry (see logActivity). */
export function notifyActivity(entry) {
  if (!io) return;
  const { action } = entry;
  const userId = entry.user ? String(entry.user) : null;

  if (userId && USER_TOPICS[action]) notify.user(userId, USER_TOPICS[action], action);
  notify.admins([...(ADMIN_TOPICS[action] ?? []), 'activity'], action);

  if (action === 'user_banned' && userId) {
    notify.user(userId, ['me'], action);
    notify.disconnectUser(userId);
  }
  // New Top 10 lists, or an admin renamed / moved a product.
  if ((action === 'data_refreshed' && entry.meta?.status !== 'failed') || action === 'product_updated') {
    notify.everyone(['catalog'], action);
  }
}
