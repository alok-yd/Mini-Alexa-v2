import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Brain, CalendarClock, Check, ClipboardList, FileText,
  LockKeyhole, LogOut, Plus, RefreshCw, Trash2, Workflow, X,
} from 'lucide-react';
import {
  clearPrivateApiToken, getPrivateApiToken, privateApiRequest, savePrivateApiToken,
} from '../services/privateApi';
import './ProductivityPanel.css';

type Task = {
  id: string; title: string; description: string; priority: string; category: string;
  status: string; due_at: string | null; created_at: string;
};
type Note = { id: string; title: string; content: string; category: string; tags: string[]; updated_at: string };
type Reminder = { id: string; task: string; due_at: string; status: string };
type Memory = { id: string; memory_key: string; memory_value: string; updated_at: string };
type SavedWorkflow = { id: string; name: string; description: string; definition: { steps?: unknown[] } };

type Tab = 'tasks' | 'notes' | 'reminders' | 'memory' | 'workflows';

function formatDate(value?: string | null): string {
  if (!value) return 'No due date';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Invalid date';
}

export function ProductivityPanel({ onClose }: { onClose: () => void }) {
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
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [memoryKey, setMemoryKey] = useState('');
  const [memoryValue, setMemoryValue] = useState('');
  const [memoryApproved, setMemoryApproved] = useState(false);
  const [workflowName, setWorkflowName] = useState('');
  const [workflowDescription, setWorkflowDescription] = useState('');
  const [workflowSteps, setWorkflowSteps] = useState('[\n  { "id": "step-1", "type": "manual", "description": "Review before running" }\n]');

  const loadData = useCallback(async () => {
    if (!getPrivateApiToken()) return;
    setLoading(true);
    setError('');
    try {
      const [taskData, noteData, reminderData, memoryData, workflowData] = await Promise.all([
        privateApiRequest<{ tasks: Task[] }>('tasks'),
        privateApiRequest<{ notes: Note[] }>('notes'),
        privateApiRequest<{ reminders: Reminder[] }>('reminders'),
        privateApiRequest<{ memories: Memory[] }>('memory'),
        privateApiRequest<{ workflows: SavedWorkflow[] }>('workflows'),
      ]);
      setTasks(taskData.tasks || []);
      setNotes(noteData.notes || []);
      setReminders(reminderData.reminders || []);
      setMemories(memoryData.memories || []);
      setWorkflows(workflowData.workflows || []);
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

  async function addNote(event: React.FormEvent) {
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

  async function addMemory(event: React.FormEvent) {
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

  async function addWorkflow(event: React.FormEvent) {
    event.preventDefault();
    let definition: { steps?: unknown[] };
    try {
      const parsed = JSON.parse(workflowSteps);
      if (!Array.isArray(parsed)) throw new Error('Workflow steps must be a JSON array.');
      definition = { steps: parsed.slice(0, 20) };
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Workflow JSON is invalid.'); return; }
    try {
      await privateApiRequest('workflows', { method: 'POST', body: { name: workflowName.trim(), description: workflowDescription.trim(), definition } });
      setWorkflowName(''); setWorkflowDescription(''); await loadData();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save workflow.'); }
  }

  async function previewWorkflow(id: string) {
    try {
      await privateApiRequest(`workflows/${id}/preview`, { method: 'POST', body: {} });
      setNotice('Workflow preview created. No steps were executed; execution requires an approval workflow that is not yet enabled.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not preview workflow.'); }
  }

  const nav: Array<{ id: Tab; label: string; icon: typeof ClipboardList }> = [
    { id: 'tasks', label: 'Tasks', icon: ClipboardList },
    { id: 'notes', label: 'Notes', icon: FileText },
    { id: 'reminders', label: 'Reminders', icon: CalendarClock },
    { id: 'memory', label: 'Memory', icon: Brain },
    { id: 'workflows', label: 'Workflows', icon: Workflow },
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
                <div className="productivity-info">Reminders created while your private token is connected are stored in PostgreSQL. Delivery while the app is closed still requires the background notification worker and push credentials.</div>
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

            {tab === 'workflows' ? (
              <div className="productivity-content">
                <div className="productivity-info">Workflows can currently be saved and previewed. Preview does not run steps; an approved workflow runner is not yet enabled.</div>
                <form className="productivity-form-stack" onSubmit={(event) => void addWorkflow(event)}>
                  <input value={workflowName} onChange={(event) => setWorkflowName(event.target.value)} placeholder="Workflow name" maxLength={160} required />
                  <input value={workflowDescription} onChange={(event) => setWorkflowDescription(event.target.value)} placeholder="Describe the workflow" maxLength={2000} />
                  <label className="productivity-field-label">Step plan (JSON array)</label>
                  <textarea className="productivity-code" value={workflowSteps} onChange={(event) => setWorkflowSteps(event.target.value)} rows={5} />
                  <button className="productivity-primary" type="submit"><Plus size={15} /> Save workflow</button>
                </form>
                <div className="productivity-record-list">
                  {workflows.map((workflow) => <article className="productivity-note" key={workflow.id}><div><strong>{workflow.name}</strong><small>{workflow.description || 'No description'} · {workflow.definition?.steps?.length || 0} steps</small></div><button className="productivity-secondary" onClick={() => void previewWorkflow(workflow.id)}>Preview</button></article>)}
                  {!workflows.length ? <div className="productivity-empty">Save a reusable workflow plan above.</div> : null}
                </div>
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
