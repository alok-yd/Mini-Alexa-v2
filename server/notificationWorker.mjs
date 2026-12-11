import webpush from 'web-push';
import { ensureDatabase } from './database.mjs';

let timer;
let running = false;

function notificationConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@example.com';
  if (!publicKey || !privateKey || !/^mailto:|^https:/.test(subject)) return null;
  return { publicKey, privateKey, subject };
}

async function deliverDueReminders() {
  if (running) return;
  running = true;
  let client;
  try {
    const db = await ensureDatabase();
    client = await db.connect();
    await client.query('BEGIN');
    const due = await client.query(
      "SELECT id, task, due_at FROM reminders WHERE status = 'pending' AND due_at <= NOW() ORDER BY due_at ASC FOR UPDATE SKIP LOCKED LIMIT 20",
    );
    if (!due.rowCount) {
      await client.query('COMMIT');
      return;
    }
    const subscriptions = await client.query('SELECT id, endpoint, subscription FROM notification_subscriptions');
    if (!subscriptions.rowCount) {
      await client.query('COMMIT');
      return;
    }

    const staleIds = new Set();
    const delivered = new Set();
    for (const reminder of due.rows) {
      const payload = JSON.stringify({
        title: 'Mini Alexa reminder',
        body: reminder.task,
        url: '/',
        tag: `mini-alexa-reminder-${reminder.id}`,
      });
      for (const subscription of subscriptions.rows) {
        try {
          await webpush.sendNotification(subscription.subscription, payload, { TTL: 60 * 60 });
          delivered.add(reminder.id);
        } catch (error) {
          if (error?.statusCode === 404 || error?.statusCode === 410) staleIds.add(subscription.id);
          else console.warn('Reminder push delivery failed:', error?.statusCode || 'unknown');
        }
      }
    }

    if (staleIds.size) {
      await client.query('DELETE FROM notification_subscriptions WHERE id = ANY($1::uuid[])', [[...staleIds]]);
    }
    if (delivered.size) {
      await client.query(
        "UPDATE reminders SET status = 'delivered', delivered_at = NOW(), updated_at = NOW() WHERE id = ANY($1::uuid[])",
        [[...delivered]],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('Reminder worker cycle failed:', error);
  } finally {
    client?.release();
    running = false;
  }
}

export function startReminderWorker() {
  if (timer) return;
  if (!process.env.DATABASE_URL) {
    console.log('Reminder push worker is disabled (DATABASE_URL is not configured).');
    return;
  }
  const config = notificationConfig();
  if (!config) {
    console.log('Reminder push worker is disabled (VAPID keys or subject are not configured).');
    return;
  }
  try {
    webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  } catch (error) {
    console.error('Reminder push worker disabled because VAPID configuration is invalid:', error);
    return;
  }
  console.log('Persistent reminder push worker started.');
  void deliverDueReminders();
  timer = setInterval(() => void deliverDueReminders(), 15_000);
  timer.unref?.();
}

export function stopReminderWorker() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
