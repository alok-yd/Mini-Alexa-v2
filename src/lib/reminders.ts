import { loadReminders, saveReminders } from './storage';
import type { ReminderItem } from '../types';

const MAX_TIMEOUT = 2_147_000_000;
const activeTimers = new Map<string, number>();
let onReminder: ((item: ReminderItem) => void) | null = null;

function notify(item: ReminderItem): void {
  if (item.notified) return;
  item.notified = true;
  const reminders = loadReminders().map((current) => current.id === item.id ? item : current);
  saveReminders(reminders);
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification('Mini Alexa reminder', { body: item.task, icon: '/favicon.svg', tag: item.id });
  }
  onReminder?.(item);
}

function schedule(item: ReminderItem): void {
  const old = activeTimers.get(item.id);
  if (old !== undefined) window.clearTimeout(old);
  if (item.notified) return;
  const remaining = item.dueAt - Date.now();
  if (remaining <= 0) {
    notify(item);
    return;
  }
  const timer = window.setTimeout(() => {
    if (item.dueAt - Date.now() > 0) schedule(item);
    else notify(item);
  }, Math.min(remaining, MAX_TIMEOUT));
  activeTimers.set(item.id, timer);
}

export function initReminderScheduler(callback: (item: ReminderItem) => void): void {
  onReminder = callback;
  loadReminders().forEach(schedule);
}

export async function createReminder(task: string, delayMinutes: number): Promise<ReminderItem> {
  const cleanTask = task.trim().slice(0, 240);
  if (!cleanTask) throw new Error('A reminder needs a task description.');
  if (!Number.isFinite(delayMinutes) || delayMinutes <= 0 || delayMinutes > 30 * 24 * 60) {
    throw new Error('Reminder duration must be between 1 minute and 30 days.');
  }
  if ('Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission().catch(() => 'denied');
  }
  const item: ReminderItem = {
    id: crypto.randomUUID(),
    task: cleanTask,
    dueAt: Date.now() + Math.round(delayMinutes * 60_000),
    notified: false,
  };
  const reminders = loadReminders();
  reminders.push(item);
  saveReminders(reminders);
  schedule(item);
  return item;
}

export function dismissReminder(id: string): void {
  const timer = activeTimers.get(id);
  if (timer !== undefined) window.clearTimeout(timer);
  activeTimers.delete(id);
  saveReminders(loadReminders().filter((item) => item.id !== id));
}

export function getPendingReminders(): ReminderItem[] {
  return loadReminders().filter((item) => !item.notified).sort((a, b) => a.dueAt - b.dueAt);
}
