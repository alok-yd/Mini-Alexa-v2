import test from 'node:test';
import assert from 'node:assert/strict';
import { startReminderWorker, stopReminderWorker } from './notificationWorker.mjs';

test('reminder worker safely remains disabled without database and VAPID configuration', () => {
  const previous = {
    database: process.env.DATABASE_URL,
    publicKey: process.env.VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
  };
  delete process.env.DATABASE_URL;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  try {
    assert.doesNotThrow(() => startReminderWorker());
  } finally {
    stopReminderWorker();
    if (previous.database === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previous.database;
    if (previous.publicKey === undefined) delete process.env.VAPID_PUBLIC_KEY; else process.env.VAPID_PUBLIC_KEY = previous.publicKey;
    if (previous.privateKey === undefined) delete process.env.VAPID_PRIVATE_KEY; else process.env.VAPID_PRIVATE_KEY = previous.privateKey;
  }
});
