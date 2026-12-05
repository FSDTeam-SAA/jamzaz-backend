import './env.js';

import crypto from 'node:crypto';

import mongoose from 'mongoose';

import { createApp } from '../../src/app.js';
import { connectDB, disconnectDB } from '../../src/config/db.js';
import { User } from '../../src/models/User.js';
import { hashPassword } from '../../src/modules/auth/auth.service.js';
import { outbox } from '../../src/utils/mailer.js';

let mongo;

/**
 * Uses TEST_MONGODB_URI when set (e.g. a separate Atlas cluster/user for tests):
 * each test file gets its own throw-away database that is dropped afterwards.
 * Otherwise starts an in-memory MongoDB (needs the Microsoft Visual C++
 * Redistributable on Windows).
 */
export async function startTestServer() {
  const externalUri = process.env.TEST_MONGODB_URI;

  if (externalUri) {
    const dbName = `trendburst_test_${crypto.randomBytes(4).toString('hex')}`;
    await mongoose.connect(externalUri, { dbName, serverSelectionTimeoutMS: 10_000 });
  } else {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongo = await MongoMemoryServer.create();
    await connectDB(mongo.getUri());
  }

  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  return createApp();
}

export async function stopTestServer() {
  if (process.env.TEST_MONGODB_URI && mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectDB();
  await mongo?.stop();
}

export async function resetDatabase() {
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  outbox.length = 0;
}

/** Last 6-digit code emailed to this address. */
export function lastOtpFor(email) {
  const mail = outbox.findLast((entry) => entry.to === email);
  return mail?.text.match(/\b(\d{6})\b/)?.[1];
}

export async function createUser({ email, password = 'Password123!', role = 'user', ...rest } = {}) {
  return User.create({
    firstName: 'Test',
    lastName: 'User',
    email,
    passwordHash: await hashPassword(password),
    role,
    emailVerified: true,
    ...rest,
  });
}
