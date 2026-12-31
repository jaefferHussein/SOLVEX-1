-- AFORS schema. Only the administrator ever reads this data through the API;
-- the server connects directly and always checks the admin role first.

create type channel as enum ('whatsapp', 'telegram', 'internal', 'email');
create type visit_type as enum ('new_iro', 'follow_up');
create type member_status as enum ('not_sent', 'sent', 'in_progress', 'submitted', 'failed', 'excused');
create type match_status as enum ('pending', 'matched', 'needs_confirmation', 'unconfirmed', 'confirmed');
create type report_status as enum ('generating', 'ready', 'approved', 'sent', 'generation_failed', 'sending_failed');
create type message_status as enum ('queued', 'sent', 'delivered', 'read', 'failed', 'received');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  full_name text not null default '',
  role text not null default 'none' check (role in ('admin', 'none')),
  created_at timestamptz not null default now()
);

create table team_members (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) > 0),
  whatsapp_number text unique check (whatsapp_number ~ '^\+[1-9][0-9]{7,14}$'),
  whatsapp_consent_at timestamptz,
  telegram_chat_id text unique,
  telegram_username text,
  telegram_linked_at timestamptz,
  preferred_channel channel check (preferred_channel in ('whatsapp', 'telegram')),
  is_available boolean not null default true,
  is_active boolean not null default true,
  -- Set only for an administrator who also visits the field. It never grants permissions.
  profile_id uuid unique references profiles on delete set null,
  -- What the next incoming chat message from this person belongs to.
  conversation jsonb,
  created_at timestamptz not null default now()
);

create table telegram_link_tokens (
  token_hash text primary key,
  member_id uuid not null references team_members on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table iros (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  location text not null default '',
  branch_type text check (branch_type in ('iro', 'branch', 'headquarters')),
  owner_name text,
  service_points int,
  clerks int,
  is_confirmed boolean not null default false,
  merged_into uuid references iros,
  first_seen_on date not null default (now() at time zone 'Africa/Addis_Ababa')::date,
  created_at timestamptz not null default now()
);

create table iro_aliases (
  id uuid primary key default gen_random_uuid(),
  iro_id uuid not null references iros on delete cascade,
  alias text not null,
  normalized text not null,
  unique (iro_id, normalized)
);

create table field_visits (
  id uuid primary key default gen_random_uuid(),
  iro_id uuid not null references iros,
  visit_date date not null,
  unique (iro_id, visit_date)
);

create table questionnaire_templates (
  id uuid primary key default gen_random_uuid(),
  visit_type visit_type not null,
  version int not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (visit_type, version)
);
create unique index one_active_template on questionnaire_templates (visit_type) where is_active;

create table questions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references questionnaire_templates on delete cascade,
  position int not null,
  key text not null,
  kind text not null check (kind in ('text', 'number', 'choice', 'yesno')),
  prompt text not null,
  options jsonb,
  required boolean not null default false,
  show_if jsonb,
  unique (template_id, key),
  unique (template_id, position)
);

create table assignments (
  id uuid primary key default gen_random_uuid(),
  visit_type visit_type not null,
  assignment_date date not null,
  preset_iro_id uuid references iros,
  -- Same key = same button press, so a double click cannot send twice.
  client_key uuid not null unique,
  completed_at timestamptz,
  created_by uuid references profiles,
  created_at timestamptz not null default now()
);

create table assignment_members (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references assignments on delete cascade,
  member_id uuid not null references team_members,
  channels channel[] not null,
  status member_status not null default 'not_sent',
  -- Where this person is in the questionnaire.
  step text not null default 'start' check (step in ('start', 'question', 'summary', 'another', 'done')),
  current_submission_id uuid,
  current_key text,
  excused_reason text,
  sent_at timestamptz,
  submitted_at timestamptz,
  last_reminder_at timestamptz,
  created_at timestamptz not null default now(),
  unique (assignment_id, member_id)
);

create table submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_member_id uuid not null references assignment_members on delete cascade,
  template_id uuid not null references questionnaire_templates,
  seq int not null default 1,
  iro_id uuid references iros,
  field_visit_id uuid references field_visits,
  match_status match_status not null default 'pending',
  match_note text,
  match_candidates jsonb not null default '[]',
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (assignment_member_id, seq)
);
alter table assignment_members add foreign key (current_submission_id) references submissions on delete set null;

create table answers (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions on delete cascade,
  question_key text not null,
  raw text not null,
  value jsonb,
  is_unknown boolean not null default false,
  channel channel not null,
  answered_at timestamptz not null default now(),
  unique (submission_id, question_key)
);

create table answer_corrections (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions on delete cascade,
  question_key text not null,
  value jsonb,
  corrected_by uuid references profiles,
  created_at timestamptz not null default now()
);

create table submission_flags (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions on delete cascade,
  kind text not null check (kind in ('missing', 'contradiction')),
  question_key text not null,
  detail text not null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (submission_id, kind, question_key)
);

create table clarifications (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submissions on delete cascade,
  question text not null,
  reply text,
  asked_at timestamptz not null default now(),
  replied_at timestamptz
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references submissions on delete cascade,
  status report_status not null default 'generating',
  current_version int not null default 0,
  approved_version int,
  approved_by uuid references profiles,
  approved_at timestamptz,
  pdf_path text,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  -- An approved or sent report always names the exact version and its stored PDF.
  check (status not in ('approved', 'sent', 'sending_failed')
         or (approved_version is not null and approved_by is not null and pdf_path is not null))
);

create table report_versions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references reports on delete cascade,
  version int not null,
  source text not null check (source in ('ai', 'ai_simulated', 'edit', 'iro_update')),
  content jsonb not null,
  warnings jsonb not null default '[]',
  created_by uuid references profiles,
  created_at timestamptz not null default now(),
  unique (report_id, version)
);

create table report_deliveries (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references reports on delete cascade,
  version int not null,
  channel channel not null default 'email',
  recipient_name text not null,
  recipient text not null,
  pdf_path text not null,
  file_name text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  simulated boolean not null default false,
  error text,
  created_by uuid references profiles,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references team_members on delete cascade,
  assignment_member_id uuid references assignment_members on delete cascade,
  channel channel not null,
  direction text not null check (direction in ('in', 'out')),
  body text not null,
  payload jsonb,
  provider_message_id text,
  status message_status not null,
  simulated boolean not null default false,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index messages_provider_id on messages (channel, direction, provider_message_id) where provider_message_id is not null;
create index messages_member on messages (member_id, created_at);
create index messages_am on messages (assignment_member_id, created_at);

-- Every provider event we have already handled. A repeat delivery hits the primary key.
create table inbound_events (
  channel channel not null,
  event_id text not null,
  received_at timestamptz not null default now(),
  primary key (channel, event_id)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  title text not null,
  body text not null default '',
  href text not null default '/',
  dedupe_key text not null unique,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table jobs (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null,
  -- Jobs in one lane run strictly in order (a person's messages must not overtake each other).
  lane text not null,
  dedupe_key text unique,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  attempts int not null default 0,
  max_attempts int not null default 4,
  run_after timestamptz not null default now(),
  started_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index jobs_open on jobs (lane, id) where status in ('pending', 'running');

create table settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table integrations (
  provider text primary key check (provider in ('whatsapp', 'telegram', 'email', 'ai')),
  verified_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);
create table audit_log (
  id bigint generated always as identity primary key,
  actor uuid references profiles,
  action text not null,
  entity text not null,
  entity_id text,
  detail jsonb,
  created_at timestamptz not null default now()
);

create index on assignment_members (assignment_id);
create index on assignment_members (member_id);
create index on submissions (iro_id);
create index on submissions (field_visit_id);
create index on notifications (updated_at desc);
create index on assignments (assignment_date desc);
create index on report_deliveries (report_id);

-- Original answers are frozen once submitted. Corrections go in answer_corrections.
create function protect_submitted_answers() returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from submissions s where s.id = coalesce(new.submission_id, old.submission_id) and s.submitted_at is not null)
     and (tg_op <> 'DELETE' or pg_trigger_depth() = 1) then
    raise exception 'Original answers cannot be changed after submission';
  end if;
  return coalesce(new, old);
end $$;
create trigger answers_frozen before insert or update or delete on answers
  for each row execute function protect_submitted_answers();

create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name) values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();
revoke execute on function handle_new_user() from public, anon, authenticated;
revoke execute on function protect_submitted_answers() from public, anon, authenticated;

create function is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = (select auth.uid()) and role = 'admin')
$$;
revoke execute on function is_admin() from public, anon;
grant execute on function is_admin() to authenticated;

-- The browser may only READ, and only as admin. Every change goes through the server.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if t not in ('telegram_link_tokens', 'jobs', 'inbound_events') then
      execute format('grant select on public.%I to authenticated', t);
      execute format('create policy admin_read on public.%I for select to authenticated using ((select is_admin()))', t);
    end if;
  end loop;
end $$;

alter publication supabase_realtime add table notifications, assignment_members, reports, messages;

insert into storage.buckets (id, name, public, allowed_mime_types)
values ('reports', 'reports', false, array['application/pdf']) on conflict (id) do nothing;
