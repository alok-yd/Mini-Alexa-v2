CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY,
  title VARCHAR(240) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority VARCHAR(16) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  category VARCHAR(80) NOT NULL DEFAULT 'general',
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'completed', 'cancelled')),
  due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS tasks_status_due_idx ON tasks(status, due_at);

CREATE TABLE IF NOT EXISTS notes (
  id UUID PRIMARY KEY,
  title VARCHAR(240) NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  category VARCHAR(80) NOT NULL DEFAULT 'general',
  tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notes_updated_idx ON notes(updated_at DESC);

CREATE TABLE IF NOT EXISTS reminders (
  id UUID PRIMARY KEY,
  task VARCHAR(240) NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  recurrence JSONB,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'completed', 'cancelled')),
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders(status, due_at);

CREATE TABLE IF NOT EXISTS user_memory (
  id UUID PRIMARY KEY,
  memory_key VARCHAR(120) NOT NULL,
  memory_value TEXT NOT NULL,
  user_approved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_memory_key_idx ON user_memory(memory_key);

CREATE TABLE IF NOT EXISTS automation_workflows (
  id UUID PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  definition JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workflow_executions (
  id UUID PRIMARY KEY,
  workflow_id UUID REFERENCES automation_workflows(id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('preview', 'running', 'completed', 'failed', 'cancelled')),
  plan JSONB NOT NULL DEFAULT '[]'::jsonb,
  step_results JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS action_executions (
  id UUID PRIMARY KEY,
  action_name VARCHAR(80) NOT NULL,
  input JSONB NOT NULL DEFAULT '{}'::jsonb,
  outcome JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_subscriptions (
  id UUID PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  subscription JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
