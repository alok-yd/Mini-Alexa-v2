import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeActionCall } from '../shared/actionRegistry.mjs';

test('accepts only safe public HTTP(S) website URLs', () => {
  assert.equal(normalizeActionCall('open_url', { url: 'https://github.com/alok-yd' })?.args.url, 'https://github.com/alok-yd');
  assert.equal(normalizeActionCall('open_url', { url: 'javascript:alert(1)' }), null);
  assert.equal(normalizeActionCall('open_url', { url: 'https://user:pass@example.com' }), null);
  assert.equal(normalizeActionCall('open_url', { url: 'http://127.0.0.1:3000' }), null);
});

test('normalizes YouTube searches and rejects short queries', () => {
  assert.deepEqual(normalizeActionCall('search_youtube', { query: '  deep   learning  ' })?.args, {
    query: 'deep learning', autoplay: true,
  });
  assert.equal(normalizeActionCall('search_youtube', { query: 'x' }), null);
});

test('validates media commands against the allowlist', () => {
  assert.deepEqual(normalizeActionCall('control_media', { action: 'pause' })?.args, { action: 'pause' });
  assert.equal(normalizeActionCall('control_media', { action: 'delete_files' }), null);
});

test('validates reminder description and duration', () => {
  assert.deepEqual(normalizeActionCall('set_reminder', { task: ' Revise DBMS ', delay_minutes: 60 })?.args, {
    task: 'Revise DBMS', delay_minutes: 60,
  });
  assert.equal(normalizeActionCall('set_reminder', { task: 'Study', delay_minutes: 0 }), null);
  assert.equal(normalizeActionCall('set_reminder', { task: 'Study', delay_minutes: 43201 }), null);
});

test('validates page automation requests and rejects sensitive selectors', () => {
  assert.deepEqual(normalizeActionCall('browser_switch_tab', { direction: 'previous' })?.args, { direction: 'previous' });
  assert.deepEqual(normalizeActionCall('browser_find_text', { query: 'important topic' })?.args, { query: 'important topic' });
  assert.equal(normalizeActionCall('browser_fill_field', { selector: 'input[type=password]', value: 'secret' }), null);
  assert.equal(normalizeActionCall('browser_click_text', { text: '' }), null);
});

test('validates desktop application and workspace allowlists', () => {
  assert.deepEqual(normalizeActionCall('desktop_open_app', { app: 'vscode' })?.args, { app: 'vscode' });
  assert.equal(normalizeActionCall('desktop_open_app', { app: 'powershell' }), null);
  assert.deepEqual(normalizeActionCall('desktop_open_workspace_path', { path: 'Projects/FitAI' })?.args, { path: 'Projects/FitAI' });
  assert.equal(normalizeActionCall('desktop_open_workspace_path', { path: '../secrets.txt' }), null);
  assert.equal(normalizeActionCall('desktop_open_workspace_path', { path: 'C:\\Windows\\System32' }), null);
});

test('validates tasks, notes and saved-memory inputs', () => {
  assert.deepEqual(normalizeActionCall('create_task', { title: 'Revise OS', priority: 'high' })?.args, {
    title: 'Revise OS', description: '', priority: 'high',
  });
  assert.equal(normalizeActionCall('create_task', { title: 'Task', priority: 'urgent' }), null);
  assert.deepEqual(normalizeActionCall('create_note', { title: 'Idea', content: 'Build an agent' })?.args, {
    title: 'Idea', content: 'Build an agent',
  });
  assert.deepEqual(normalizeActionCall('save_approved_memory', { key: 'goal', value: 'Study daily' })?.args, {
    key: 'goal', value: 'Study daily',
  });
});

test('validates calendar date ranges and Gmail draft payloads', () => {
  assert.equal(normalizeActionCall('create_calendar_event', {
    summary: 'Study block', start: '2026-12-11T09:00:00+05:30', end: '2026-12-11T10:00:00+05:30',
  })?.name, 'create_calendar_event');
  assert.equal(normalizeActionCall('create_calendar_event', {
    summary: 'Invalid', start: '2026-12-11T10:00:00Z', end: '2026-12-11T09:00:00Z',
  }), null);
  assert.equal(normalizeActionCall('create_gmail_draft', {
    to: 'alok@example.com', subject: 'Update', body: 'Hello',
  })?.name, 'create_gmail_draft');
  assert.equal(normalizeActionCall('create_gmail_draft', {
    to: 'not-an-email', subject: 'Update', body: 'Hello',
  }), null);
  assert.equal(normalizeActionCall('send_gmail_draft', { draft_id: 'draft-123' })?.name, 'send_gmail_draft');
});

test('exposes an argument-free approved-memory retrieval action', () => {
  assert.deepEqual(normalizeActionCall('list_approved_memories', {})?.args, {});
  assert.equal(normalizeActionCall('list_approved_memories', { include_unapproved: true }), null);
});
