import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Brain, CalendarClock, Check, ClipboardList, FileText,
  LockKeyhole, LogOut, Plus, RefreshCw, Trash2, Workflow, X,
} from 'lucide-react';
import {
  clearPrivateApiToken, getPrivateApiToken, privateApiRequest, savePrivateApiToken,
} from '../services/privateApi';
import { executeClientAction } from '../services/actionExecutor';
import type { ClientActionCallbacks } from '../services/actionExecutor';
import './ProductivityPanel.css';

type Task = {
  id: string; title: string; description: string; priority: string; category: string;
  status: string; due_at: string | null; created_at: string;
};
type Note = { id: string; title: string; content: string; category: string; tags: string[]; updated_at: string };
type Reminder = { id: string; task: string; due_at: string; status: string };
type Memory = { id: string; memory_key: string; memory_value: string; updated_at: string };
type SavedWorkflow = { id: string; name: string; description: string; definition: { steps?: unknown[] } };
type WorkflowStep = {
  id: string; action: string; args: Record<string, unknown>;
  depends_on: string[]; retries: number; continue_on_error: boolean;
};
type WorkflowStepResult = {
  id: string; action: string; status: 'success' | 'failed' | 'skipped';
  attempts: number; message: string;
};
type WorkflowExecution = {
  id: string; status: string; started_at: string; completed_at?: string | null;
  step_results: WorkflowStepResult[];
};

type Tab = 'tasks' | 'notes' | 'reminders' | 'memory' | 'workflows' | 'google';
type GoogleStatus = { connected: boolean; configured: boolean; email?: string };
type CalendarEvent = { id?: string; summary: string; start?: string | null; end?: string | null; htmlLink?: string | null };

function formatDate(value?: string | null): string {
  if (!value) return 'No due date';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Invalid date';
}

type ProductivityPanelProps = { onClose: () => void } & ClientActionCallbacks;

export function ProductivityPanel({ onClose, onYouTubeSearch, onMediaControl, onActionLink }: ProductivityPanelProps) {
  const cancelWorkflowRef = useRef(false);
  const [token, setToken] = useState(getPrivateApiToken());
  const [connected, setConnected] = useState(false);
  const [tab, setTab] = useState<Tab>('tasks');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [workflows, setWorkflows] = useState<SavedWorkflow[]>([]);
  const [googleStatus, setGoogleStatus] = useState<GoogleStatus>({ connected: false, configured: false });
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [calendarTitle, setCalendarTitle] = useState('');
  const [calendarStart, setCalendarStart] = useState('');
  const [calendarEnd, setCalendarEnd] = useState('');
  const [calendarDescription, setCalendarDescription] = useState('');
  const [gmailTo, setGmailTo] = useState('');
  const [gmailSubject, setGmailSubject] = useState('');
  const [gmailBody, setGmailBody] = useState('');
  const [gmailDraftId, setGmailDraftId] = useState('');
  const [pushStatus, setPushStatus] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [memoryKey, setMemoryKey] = useState('');
  const [memoryValue, setMemoryValue] = useState('');
  const [memoryApproved, setMemoryApproved] = useState(false);
  const [workflowName, setWorkflowName] = useState('');
  const [workflowDescription, setWorkflowDescription] = useState('');
  const [workflowSteps, setWorkflowSteps] = useState('[\\n  { "id": "step-1", "action": "list_tasks", "args": {} }\\n]');
  const [workflowRunningId, setWorkflowRunningId] = useState<string | null>(null);
  const [workflowResults, setWorkflowResults] = useState<Record<string, WorkflowStepResult[]>>({});
  const [workflowHistory, setWorkflowHistory] = useState<Record<string, WorkflowExecution[]>>({});

  const loadData = useCallback(async () => {
    if (!getPrivateApiToken()) return;
    setLoading(true);
    setError('');
    try {
      const [taskData, noteData, reminderData, memoryData, workflowData, googleData] = await Promise.all([
        privateApiRequest<{ tasks: Task[] }>('tasks'),
        privateApiRequest<{ notes: Note[] }>('notes'),
        privateApiRequest<{ reminders: Reminder[] }>('reminders'),
        privateApiRequest<{ memories: Memory[] }>('memory'),
        privateApiRequest<{ workflows: SavedWorkflow[] }>('workflows'),
        privateApiRequest<GoogleStatus>('google/status'),
      ]);
      setTasks(taskData.tasks || []);
      setNotes(noteData.notes || []);
      setReminders(reminderData.reminders || []);
      setMemories(memoryData.memories || []);
      setWorkflows(workflowData.workflows || []);
      setGoogleStatus(googleData);
      setConnected(true);
    } catch (cause) {
      setConnected(false);
      setError(cause instanceof Error ? cause.message : 'Could not load productivity data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (getPrivateApiToken()) void loadData();
    const result = new URLSearchParams(window.location.search).get('google');
    if (result === 'connected') setNotice('Google account connected. Calendar and Gmail tools are ready.');
    if (result === 'error') setError('Google connection was not completed. Check Render OAuth configuration and the callback URL.');
    if (result === 'connected' || result === 'error' || result === 'cancelled') {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [loadData]);

  async function connect() {
    setLoading(true); setError(''); setNotice('');
    try {
      savePrivateApiToken(token.trim());
      await loadData();
      if (!getPrivateApiToken()) throw new Error('Private token was not saved.');
    } catch (cause) {
      clearPrivateApiToken();
      setConnected(false);
      setError(cause instanceof Error ? cause.message : 'Could not connect to private storage.');
    } finally { setLoading(false); }
  }

  function disconnect() {
    clearPrivateApiToken();
    setToken('');
    setConnected(false);
    setTasks([]); setNotes([]); setReminders([]); setMemories([]); setWorkflows([]);
    setNotice('Private productivity token cleared from this browser session.');
  }

  async function addTask(event: FormEvent) {
    event.preventDefault();
    if (!taskTitle.trim()) return;
    setLoading(true); setError('');
    try {
      await privateApiRequest('tasks', { method: 'POST', body: { title: taskTitle.trim(), dueAt: taskDue ? new Date(taskDue).toISOString() : null } });
      setTaskTitle(''); setTaskDue(''); await loadData();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create task.'); }
    finally { setLoading(false); }
  }

  async function updateTask(task: Task) {
    setError('');
    try {
      await privateApiRequest(`tasks/${task.id}`, { method: 'PATCH', body: { status: task.status === 'completed' ? 'open' : 'completed' } });
      await loadData();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update task.'); }
  }

  async function deleteTask(id: string) {
    try { await privateApiRequest(`tasks/${id}`, { method: 'DELETE' }); await loadData(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete task.'); }
  }

  async function addNote(event: FormEvent) {
    event.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim()) return;
    try {
      await privateApiRequest('notes', { method: 'POST', body: { title: noteTitle.trim(), content: noteContent.trim() } });
      setNoteTitle(''); setNoteContent(''); await loadData();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save note.'); }
  }

  async function deleteNote(id: string) {
    try { await privateApiRequest(`notes/${id}`, { method: 'DELETE' }); await loadData(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete note.'); }
  }

  async function addMemory(event: FormEvent) {
    event.preventDefault();
    if (!memoryApproved) { setError('Confirm approval before saving this memory.'); return; }
    try {
      await privateApiRequest('memory', { method: 'POST', body: { key: memoryKey.trim(), value: memoryValue.trim(), approved: true } });
      setMemoryKey(''); setMemoryValue(''); setMemoryApproved(false); await loadData();
      setNotice('Your approved memory was saved.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save memory.'); }
  }

  async function deleteMemory(id: string) {
    try { await privateApiRequest(`memory/${id}`, { method: 'DELETE' }); await loadData(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete memory.'); }
  }

  async function addWorkflow(event: FormEvent) {
    event.preventDefault();
    let definition: { steps?: unknown[] };
    try {
      const parsed = JSON.parse(workflowSteps);
      if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 20) {
        throw new Error('Add between 1 and 20 workflow steps.');
      }
      definition = { steps: parsed };
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Workflow JSON is invalid.'); return; }
    try {
      await privateApiRequest('workflows', { method: 'POST', body: { name: workflowName.trim(), description: workflowDescription.trim(), definition } });
      setWorkflowName(''); setWorkflowDescription(''); await loadData();
      setNotice('Workflow saved. Preview it to validate every action and dependency before execution.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save workflow.'); }
  }

  async function previewWorkflow(id: string) {
    setError('');
    try {
      const result = await privateApiRequest<{ preview: { plan: WorkflowStep[] } }>('workflows/' + id + '/preview', { method: 'POST', body: {} });
      setNotice('Workflow preview validated: ' + result.preview.plan.length + ' sequential step(s). No action was executed.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not preview workflow.'); }
  }

  async function loadWorkflowHistory(id: string) {
    try {
      const result = await privateApiRequest<{ executions: WorkflowExecution[] }>('workflows/' + id + '/executions');
      setWorkflowHistory((current) => ({ ...current, [id]: result.executions || [] }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load workflow history.'); }
  }

  async function updateWorkflowExecution(id: string, executionId: string, status: string, stepResults: WorkflowStepResult[]) {
    await privateApiRequest('workflows/' + id + '/executions/' + executionId, {
      method: 'PATCH',
      body: { status, stepResults },
    });
  }

  async function runWorkflow(workflow: SavedWorkflow) {
    if (workflowRunningId) return;
    if (!window.confirm('Run "' + workflow.name + '"? This runs up to 20 actions in sequence. Some actions require additional approvals. You can cancel between steps.')) return;

    cancelWorkflowRef.current = false;
    setWorkflowRunningId(workflow.id);
    setError('');
    setNotice('Starting "' + workflow.name + '"…');
    const results: WorkflowStepResult[] = [];
    let executionId = '';

    try {
      const started = await privateApiRequest<{ execution: { id: string }; plan: WorkflowStep[] }>(
        'workflows/' + workflow.id + '/execute',
        { method: 'POST', body: { confirmed: true } },
      );
      executionId = started.execution.id;
      let stopAfterFailure = false;

      for (const step of started.plan) {
        if (cancelWorkflowRef.current) break;

        const failedDependency = step.depends_on.find((dependency) =>
          results.some((result) => result.id === dependency && result.status !== 'success'),
        );
        if (stopAfterFailure || failedDependency) {
          results.push({
            id: step.id, action: step.action, status: 'skipped', attempts: 0,
            message: failedDependency ? 'Skipped because dependency "' + failedDependency + '" did not succeed.' : 'Skipped because an earlier step failed.',
          });
          setWorkflowResults((current) => ({ ...current, [workflow.id]: [...results] }));
          await updateWorkflowExecution(workflow.id, executionId, 'running', results);
          continue;
        }

        let outcome = { success: false, message: 'Step did not complete.' };
        let attempts = 0;
        for (let attempt = 0; attempt <= step.retries; attempt += 1) {
          attempts = attempt + 1;
          outcome = await executeClientAction(step.action, step.args, {
            onYouTubeSearch,
            onMediaControl,
            onActionLink,
          });
          if (outcome.success) break;
          if (attempt < step.retries) setNotice('Retrying read-only step "' + step.id + '"…');
        }

        const status: WorkflowStepResult['status'] = outcome.success ? 'success' : 'failed';
        results.push({ id: step.id, action: step.action, status, attempts, message: outcome.message });
        setWorkflowResults((current) => ({ ...current, [workflow.id]: [...results] }));
        await updateWorkflowExecution(workflow.id, executionId, 'running', results);
        if (!outcome.success && !step.continue_on_error) stopAfterFailure = true;
      }

      const finalStatus = cancelWorkflowRef.current
        ? 'cancelled'
        : results.some((result) => result.status === 'failed') ? 'failed' : 'completed';
      await updateWorkflowExecution(workflow.id, executionId, finalStatus, results);
      setNotice(
        finalStatus === 'completed'
          ? 'Workflow "' + workflow.name + '" completed. ' + results.filter((item) => item.status === 'success').length + ' step(s) succeeded.'
          : finalStatus === 'cancelled'
            ? 'Workflow "' + workflow.name + '" was cancelled between steps.'
            : 'Workflow "' + workflow.name + '" finished with one or more failed steps.',
      );
      await loadWorkflowHistory(workflow.id);
    } catch (cause) {
      if (executionId) await updateWorkflowExecution(workflow.id, executionId, 'failed', results).catch(() => undefined);
      setError(cause instanceof Error ? cause.message : 'Workflow execution failed.');
    } finally {
      cancelWorkflowRef.current = false;
      setWorkflowRunningId(null);
    }
  }

  function cancelWorkflow() {
    cancelWorkflowRef.current = true;
    setNotice('Cancellation requested. The current action will finish before the runner stops.');
  }


  function base64UrlToBytes(value: string): Uint8Array {
    const padding = '='.repeat((4 - (value.length % 4)) % 4);
    const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = window.atob(base64);
    const bytes = new Uint8Array(raw.length);
    for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
    return bytes;
  }

  async function enablePushNotifications() {
    setPushStatus('Requesting notification permission…');
    setError('');
    try {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        throw new Error('This browser does not support Web Push notifications.');
      }
      const permission = Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Notification permission was not granted.');
      const config = await privateApiRequest<{ publicKey: string }>('notifications/vapid-public-key');
      const registration = await navigator.serviceWorker.register('/service-worker.js');
      await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const publicKeyBytes = base64UrlToBytes(config.publicKey);
      const applicationServerKey = new ArrayBuffer(publicKeyBytes.byteLength);
      new Uint8Array(applicationServerKey).set(publicKeyBytes);
      const subscription = existing || await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
      await privateApiRequest('notifications/subscribe', {
        method: 'POST',
        body: subscription.toJSON(),
      });
      setPushStatus('Push notifications are enabled on this browser.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not enable push notifications.';
      setPushStatus('');
      setError(message);
    }
  }

  async function connectGoogle() {
    setLoading(true); setError(''); setNotice('');
    try {
      const result = await privateApiRequest<{ authUrl: string }>('google/connect', { method: 'POST', body: {} });
      window.location.assign(result.authUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start Google authorization.');
      setLoading(false);
    }
  }

  async function disconnectGoogle() {
    if (!window.confirm('Disconnect Google Calendar and Gmail from Mini Alexa?')) return;
    try {
      await privateApiRequest('google/disconnect', { method: 'DELETE' });
      setGoogleStatus((current) => ({ ...current, connected: false }));
      setCalendarEvents([]); setGmailDraftId('');
      setNotice('Google account disconnected and local tokens revoked where possible.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not disconnect Google.'); }
  }

  async function refreshCalendar() {
    setLoading(true); setError('');
    try {
      const result = await privateApiRequest<{ events: CalendarEvent[] }>('google/calendar/events');
      setCalendarEvents(result.events || []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load Calendar events.'); }
    finally { setLoading(false); }
  }

  async function createCalendarItem(event: FormEvent) {
    event.preventDefault();
    if (!calendarTitle.trim() || !calendarStart || !calendarEnd) return;
    setLoading(true); setError('');
    try {
      await privateApiRequest('google/calendar/events', {
        method: 'POST',
        body: {
          summary: calendarTitle.trim(),
          description: calendarDescription.trim(),
          start: new Date(calendarStart).toISOString(),
          end: new Date(calendarEnd).toISOString(),
        },
      });
      setCalendarTitle(''); setCalendarStart(''); setCalendarEnd(''); setCalendarDescription('');
      setNotice('Calendar event created.');
      await refreshCalendar();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create Calendar event.'); }
    finally { setLoading(false); }
  }

  async function createEmailDraft(event: FormEvent) {
    event.preventDefault();
    setLoading(true); setError('');
    try {
      const result = await privateApiRequest<{ draft: { id: string } }>('google/gmail/drafts', {
        method: 'POST',
        body: { to: gmailTo.trim(), subject: gmailSubject.trim(), body: gmailBody },
      });
      setGmailDraftId(result.draft.id);
      setNotice('Gmail draft saved. Review it in Gmail before sending.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create Gmail draft.'); }
    finally { setLoading(false); }
  }

  async function sendEmailDraft() {
    if (!gmailDraftId) return;
    if (!window.confirm(`Send the Gmail draft to ${gmailTo}? This sends a real email.`)) return;
    setLoading(true); setError('');
    try {
      await privateApiRequest('google/gmail/send', {
        method: 'POST',
        body: { draftId: gmailDraftId, confirmed: true },
      });
      setGmailDraftId('');
      setNotice('Gmail draft sent.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not send Gmail draft.'); }
    finally { setLoading(false); }
  }

  const nav: Array<{ id: Tab; label: string; icon: typeof ClipboardList }> = [
    { id: 'tasks', label: 'Tasks', icon: ClipboardList },
    { id: 'notes', label: 'Notes', icon: FileText },
    { id: 'reminders', label: 'Reminders', icon: CalendarClock },
    { id: 'memory', label: 'Memory', icon: Brain },
    { id: 'workflows', label: 'Workflows', icon: Workflow },
    { id: 'google', label: 'Google', icon: CalendarClock },
  ];

  return (
    <div className="productivity-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="productivity-panel" role="dialog" aria-modal="true" aria-labelledby="productivity-heading">
        <header className="productivity-header">
          <div><div className="productivity-eyebrow">MINI ALEXA WORKSPACE</div><h2 id="productivity-heading">Productivity Hub</h2><p>Private tasks, notes, reminders and approved memory</p></div>
          <button className="productivity-close" onClick={onClose} aria-label="Close productivity"><X size={18} /></button>
        </header>

        {!connected ? (
          <div className="productivity-connect">
            <div className="productivity-lock"><LockKeyhole size={22} /></div>
            <h3>Connect private storage</h3>
            <p>Enter the server-side MINI_ALEXA_ACCESS_TOKEN. Your token is kept only for this browser tab session.</p>
            <label htmlFor="private-api-token">Private API token</label>
            <input id="private-api-token" type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} placeholder="Paste your private access token" />
            <button className="productivity-primary" onClick={() => void connect()} disabled={loading || token.trim().length < 32}>{loading ? 'Connecting…' : 'Connect workspace'}</button>
            <small>PostgreSQL storage also requires DATABASE_URL on your server.</small>
          </div>
        ) : (
          <>
            <nav className="productivity-tabs" aria-label="Productivity sections">
              {nav.map(({ id, label, icon: Icon }) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}><Icon size={15} />{label}</button>)}
            </nav>
            <div className="productivity-toolbar">
              <span><span className="productivity-live-dot" /> Private storage connected</span>
              <button onClick={() => void loadData()} disabled={loading}><RefreshCw size={13} /> Refresh</button>
              <button onClick={disconnect}><LogOut size={13} /> Disconnect</button>
            </div>

            {tab === 'tasks' ? (
              <div className="productivity-content">
                <form className="productivity-form-row" onSubmit={(event) => void addTask(event)}>
                  <input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="What needs to be done?" maxLength={240} required />
                  <input type="datetime-local" value={taskDue} onChange={(event) => setTaskDue(event.target.value)} aria-label="Task due date" />
                  <button className="productivity-icon-primary" type="submit" disabled={loading || !taskTitle.trim()}><Plus size={16} /> Add</button>
                </form>
                <div className="productivity-record-list">
                  {tasks.map((task) => <article className="productivity-record" key={task.id}>
                    <button className={task.status === 'completed' ? 'productivity-check checked' : 'productivity-check'} onClick={() => void updateTask(task)} aria-label="Toggle task completion"><Check size={14} /></button>
                    <div className="productivity-record-copy"><strong className={task.status === 'completed' ? 'completed' : ''}>{task.title}</strong><small>{task.priority} · {formatDate(task.due_at)}</small></div>
                    <button className="productivity-delete" onClick={() => void deleteTask(task.id)} aria-label="Delete task"><Trash2 size={14} /></button>
                  </article>)}
                  {!tasks.length ? <div className="productivity-empty">No tasks yet. Add your first task above.</div> : null}
                </div>
              </div>
            ) : null}

            {tab === 'notes' ? (
              <div className="productivity-content">
                <form className="productivity-form-stack" onSubmit={(event) => void addNote(event)}>
                  <input value={noteTitle} onChange={(event) => setNoteTitle(event.target.value)} placeholder="Note title" maxLength={240} required />
                  <textarea value={noteContent} onChange={(event) => setNoteContent(event.target.value)} placeholder="Write a note…" rows={3} maxLength={12000} required />
                  <button className="productivity-primary" type="submit"><Plus size={15} /> Save note</button>
                </form>
                <div className="productivity-record-list">
                  {notes.map((note) => <article className="productivity-note" key={note.id}><div><strong>{note.title}</strong><small>{note.content}</small></div><button className="productivity-delete" onClick={() => void deleteNote(note.id)} aria-label="Delete note"><Trash2 size={14} /></button></article>)}
                  {!notes.length ? <div className="productivity-empty">Your saved notes will appear here.</div> : null}
                </div>
              </div>
            ) : null}

            {tab === 'reminders' ? (
              <div className="productivity-content">
                <div className="productivity-info">Reminders created while your private token is connected are stored in PostgreSQL. Add VAPID keys on the server, then enable notifications on this browser to receive reminders while the app is closed.</div>
                <button className="productivity-primary" onClick={() => void enablePushNotifications()}>Enable push notifications</button>
                {pushStatus ? <div className="productivity-notice">{pushStatus}</div> : null}
                <div className="productivity-record-list">
                  {reminders.map((item) => <article className="productivity-record" key={item.id}><div className="productivity-record-copy"><strong>{item.task}</strong><small>{formatDate(item.due_at)} · {item.status}</small></div><button className="productivity-delete" onClick={async () => { try { await privateApiRequest(`reminders/${item.id}`, { method: 'DELETE' }); await loadData(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete reminder.'); } }} aria-label="Delete reminder"><Trash2 size={14} /></button></article>)}
                  {!reminders.length ? <div className="productivity-empty">No persistent reminders are scheduled.</div> : null}
                </div>
              </div>
            ) : null}

            {tab === 'memory' ? (
              <div className="productivity-content">
                <div className="productivity-info">Mini Alexa stores only memories you explicitly approve here. You can inspect and delete saved memories at any time.</div>
                <form className="productivity-form-stack" onSubmit={(event) => void addMemory(event)}>
                  <input value={memoryKey} onChange={(event) => setMemoryKey(event.target.value)} placeholder="Memory label (e.g. study goal)" maxLength={120} required />
                  <textarea value={memoryValue} onChange={(event) => setMemoryValue(event.target.value)} placeholder="What should Mini Alexa remember?" rows={2} maxLength={2000} required />
                  <label className="productivity-approval"><input type="checkbox" checked={memoryApproved} onChange={(event) => setMemoryApproved(event.target.checked)} /> I approve saving this memory.</label>
                  <button className="productivity-primary" type="submit" disabled={!memoryApproved}><Brain size={15} /> Save approved memory</button>
                </form>
                <div className="productivity-record-list">
                  {memories.map((memory) => <article className="productivity-note" key={memory.id}><div><strong>{memory.memory_key}</strong><small>{memory.memory_value}</small></div><button className="productivity-delete" onClick={() => void deleteMemory(memory.id)} aria-label="Delete memory"><Trash2 size={14} /></button></article>)}
                  {!memories.length ? <div className="productivity-empty">No approved memories are saved.</div> : null}
                </div>
              </div>
            ) : null}

            {tab === 'google' ? (
              <div className="productivity-content">
                {!googleStatus.connected ? (
                  <div className="productivity-connect productivity-google-connect">
                    <div className="productivity-lock"><CalendarClock size={22} /></div>
                    <h3>Google Calendar & Gmail</h3>
                    <p>Connect your Google account using Google's consent screen. Tokens remain encrypted on the server; Mini Alexa does not need your Google password.</p>
                    {!googleStatus.configured ? <div className="productivity-info">Google OAuth is not configured on Render yet. Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI and OAUTH_TOKEN_ENCRYPTION_KEY.</div> : null}
                    <button className="productivity-primary" onClick={() => void connectGoogle()} disabled={!googleStatus.configured || loading}>Connect Google account</button>
                  </div>
                ) : (
                  <>
                    <div className="productivity-google-status">
                      <div><strong>Connected to Google</strong><small>{googleStatus.email || 'Authorized Google account'}</small></div>
                      <button className="productivity-secondary" onClick={() => void disconnectGoogle()}>Disconnect</button>
                    </div>
                    <div className="productivity-google-grid">
                      <section className="productivity-google-card">
                        <h3>Google Calendar</h3>
                        <form className="productivity-form-stack" onSubmit={(event) => void createCalendarItem(event)}>
                          <input value={calendarTitle} onChange={(event) => setCalendarTitle(event.target.value)} placeholder="Event title" maxLength={180} required />
                          <label className="productivity-field-label">Start</label>
                          <input type="datetime-local" value={calendarStart} onChange={(event) => setCalendarStart(event.target.value)} required />
                          <label className="productivity-field-label">End</label>
                          <input type="datetime-local" value={calendarEnd} onChange={(event) => setCalendarEnd(event.target.value)} required />
                          <textarea value={calendarDescription} onChange={(event) => setCalendarDescription(event.target.value)} placeholder="Event description (optional)" rows={2} maxLength={3000} />
                          <button className="productivity-primary" type="submit" disabled={loading}><Plus size={15} /> Create event</button>
                        </form>
                        <div className="productivity-google-events">
                          <button className="productivity-secondary" onClick={() => void refreshCalendar()} disabled={loading}>Load upcoming events</button>
                          {calendarEvents.map((item) => <article className="productivity-record" key={item.id || item.summary}><div className="productivity-record-copy"><strong>{item.summary}</strong><small>{formatDate(item.start)} – {formatDate(item.end)}</small></div>{item.htmlLink ? <a href={item.htmlLink} target="_blank" rel="noreferrer">Open</a> : null}</article>)}
                        </div>
                      </section>
                      <section className="productivity-google-card">
                        <h3>Gmail</h3>
                        <form className="productivity-form-stack" onSubmit={(event) => void createEmailDraft(event)}>
                          <input type="email" value={gmailTo} onChange={(event) => setGmailTo(event.target.value)} placeholder="Recipient email" required />
                          <input value={gmailSubject} onChange={(event) => setGmailSubject(event.target.value)} placeholder="Email subject" maxLength={240} required />
                          <textarea value={gmailBody} onChange={(event) => setGmailBody(event.target.value)} placeholder="Write email body…" rows={6} maxLength={10000} required />
                          <button className="productivity-primary" type="submit" disabled={loading}><Plus size={15} /> Save Gmail draft</button>
                        </form>
                        {gmailDraftId ? <div className="productivity-info">Draft created in Gmail. Review the recipient and contents before sending.</div> : null}
                        {gmailDraftId ? <button className="productivity-send" onClick={() => void sendEmailDraft()} disabled={loading}>Send email (confirmation required)</button> : null}
                      </section>
                    </div>
                  </>
                )}
              </div>
            ) : null}

            {tab === 'workflows' ? (
              <div className="productivity-content">
                <div className="productivity-info">Workflows run sequentially after your approval. Dependencies are checked, retries are restricted to read-only actions, and sensitive actions still require their own confirmation. Cancellation takes effect between steps.</div>
                <form className="productivity-form-stack" onSubmit={(event) => void addWorkflow(event)}>
                  <input value={workflowName} onChange={(event) => setWorkflowName(event.target.value)} placeholder="Workflow name" maxLength={160} required />
                  <input value={workflowDescription} onChange={(event) => setWorkflowDescription(event.target.value)} placeholder="Describe the workflow" maxLength={2000} />
                  <label className="productivity-field-label">Step plan (JSON array)</label>
                  <textarea className="productivity-code" value={workflowSteps} onChange={(event) => setWorkflowSteps(event.target.value)} rows={7} />
                  <small className="productivity-hint">Each step needs id, action and args. Optional fields: depends_on, retries (read-only only), continue_on_error.</small>
                  <button className="productivity-primary" type="submit" disabled={Boolean(workflowRunningId)}><Plus size={15} /> Save workflow</button>
                </form>
                {workflowRunningId ? <div className="productivity-running-bar"><span>Workflow is running. Cancellation is available between steps.</span><button onClick={cancelWorkflow}>Cancel workflow</button></div> : null}
                {workflows.map((workflow) => (
                  <section className="productivity-workflow-card" key={workflow.id}>
                    <div className="productivity-workflow-heading">
                      <div><strong>{workflow.name}</strong><small>{workflow.description || 'No description'} · {workflow.definition?.steps?.length || 0} step(s)</small></div>
                      <div className="productivity-workflow-actions">
                        <button className="productivity-secondary" disabled={Boolean(workflowRunningId)} onClick={() => void previewWorkflow(workflow.id)}>Preview</button>
                        <button className="productivity-primary" disabled={Boolean(workflowRunningId)} onClick={() => void runWorkflow(workflow)}>Run</button>
                        <button className="productivity-secondary" onClick={() => void loadWorkflowHistory(workflow.id)}>History</button>
                      </div>
                    </div>
                    {workflowResults[workflow.id]?.length ? (
                      <div className="productivity-workflow-results">
                        {workflowResults[workflow.id].map((step) => (
                          <div className="productivity-workflow-result" key={step.id}>
                            <span className={'workflow-step-status status-' + step.status}>{step.status}</span>
                            <div><strong>{step.id} · {step.action}</strong><small>{step.message} {step.attempts ? ' · ' + step.attempts + ' attempt(s)' : ''}</small></div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {workflowHistory[workflow.id]?.length ? (
                      <div className="productivity-workflow-history">
                        <strong>Recent executions</strong>
                        {workflowHistory[workflow.id].slice(0, 5).map((run) => (
                          <small key={run.id}>{run.status} · {formatDate(run.started_at)} · {(run.step_results || []).length} recorded step(s)</small>
                        ))}
                      </div>
                    ) : null}
                  </section>
                ))}
                {!workflows.length ? <div className="productivity-empty">Save a reusable workflow plan above.</div> : null}
              </div>
            ) : null}
          </>
        )}

        {error ? <div className="productivity-error" role="alert">{error}</div> : null}
        {notice ? <div className="productivity-notice" role="status">{notice}</div> : null}
        {loading ? <div className="productivity-loading">Loading private workspace…</div> : null}
        <div className="productivity-footer"><LockKeyhole size={13} /> Private endpoints require a server token. Never share the token or commit it to GitHub.</div>
      </section>
    </div>
  );
}
