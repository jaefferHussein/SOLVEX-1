-- 1. Private links that let the manager open approved reports without a login.
-- 2. Version 2 of both questionnaires. Reports already started keep their old questions.
-- Safe to run twice. A text question with options shows buttons and also accepts typed text.
-- show_if also understands {"key","not"}: every answer except this one.
begin;

create table if not exists report_shares (
  id uuid primary key default gen_random_uuid(),
  -- Only a fingerprint is kept, so a link cannot be read back from the database.
  token_hash text not null unique,
  created_by uuid references profiles,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_opened_at timestamptz
);
-- A link shows exactly the approved version it was made for.
create table if not exists report_share_items (
  share_id uuid not null references report_shares on delete cascade,
  report_id uuid not null references reports on delete cascade,
  version int not null,
  pdf_path text not null,
  primary key (share_id, report_id)
);
create index if not exists report_share_items_report on report_share_items (report_id);
alter table report_shares enable row level security;
alter table report_share_items enable row level security;
revoke all on report_shares, report_share_items from anon, authenticated;

do $$
declare new_id uuid; follow_id uuid;
begin
  if exists (select 1 from questions where key = 'rating') then
    raise notice 'Version 2 of the questions is already installed.';
    return;
  end if;
  update questionnaire_templates set is_active = false where is_active;
  insert into questionnaire_templates (visit_type, version)
    select 'new_iro', coalesce(max(version), 0) + 1 from questionnaire_templates where visit_type = 'new_iro' returning id into new_id;
  insert into questionnaire_templates (visit_type, version)
    select 'follow_up', coalesce(max(version), 0) + 1 from questionnaire_templates where visit_type = 'follow_up' returning id into follow_id;

  insert into questions (template_id, position, key, kind, prompt, options, required, show_if) values
  (new_id, 1, 'iro_name', 'text', 'What is the name of the IRO?', null, true, null),
  (new_id, 2, 'owner_name', 'text', 'What is the owner''s name?', null, false, null),
  (new_id, 3, 'iro_location', 'text', 'Where is it located? Give the area and a nearby landmark.', null, true, null),
  (new_id, 4, 'service_points', 'number', 'How many service points are there?', null, false, null),
  (new_id, 5, 'clerks', 'number', 'How many clerks work there?', null, false, null),
  (new_id, 6, 'activities', 'text', 'What did you do today? Choose one, or type your own answer.',
    '[{"value":"Orchestrated the system and trained the clerks","label":"Orchestrated the system and trained the clerks"},{"value":"Orchestrated the system only","label":"Orchestrated the system only"}]', true, null),
  (new_id, 7, 'training_result', 'text', 'How did the training go?', null, false, '{"any":[{"key":"activities","not":"Orchestrated the system only"}]}'),
  (new_id, 8, 'afropay_in_use', 'yesno', 'Have the clerks started using Afropay for transactions?', null, true, null),
  (new_id, 9, 'peak_hours', 'text', 'When are the peak hours? Choose one, or type your own answer.',
    '[{"value":"Morning","label":"Morning"},{"value":"Afternoon","label":"Afternoon"},{"value":"Evening","label":"Evening"}]', false, null),
  (new_id, 10, 'problems', 'text', 'What problems or challenges did you find? Press None, or type them.', '[{"value":"None","label":"None"}]', true, null),
  (new_id, 11, 'support_rating', 'choice', 'How supportive are the clerks and the owner?',
    '[{"value":"best","label":"Best"},{"value":"good","label":"Good"},{"value":"fine","label":"Fine"}]', false, null),
  (new_id, 12, 'follow_up_needed', 'yesno', 'Is a follow-up needed?', null, true, null),
  (new_id, 13, 'rating', 'choice', 'Rate this visit from 1 to 5. 5 is the best.',
    '[{"value":"1","label":"1"},{"value":"2","label":"2"},{"value":"3","label":"3"},{"value":"4","label":"4"},{"value":"5","label":"5"}]', true, null),

  (follow_id, 1, 'confirm_iro', 'yesno', 'Were you at {iro}?', null, true, '{"any":[{"preset":true}]}'),
  (follow_id, 2, 'iro_name', 'text', 'What is the name of the IRO?', null, true, '{"any":[{"preset":false},{"key":"confirm_iro","equals":false}]}'),
  (follow_id, 3, 'owner_name', 'text', 'What is the owner''s name?', null, false, null),
  (follow_id, 4, 'iro_location', 'text', 'Where is it located? Give the area and a nearby landmark.', null, true, '{"any":[{"preset":false},{"key":"confirm_iro","equals":false}]}'),
  (follow_id, 5, 'support_given', 'text', 'Did you give them support, retraining or other activities? Press Yes or No, or type what you did.',
    '[{"value":"Yes","label":"Yes"},{"value":"No","label":"No"}]', true, null),
  (follow_id, 6, 'understanding', 'choice', 'How well do they understand the system?',
    '[{"value":"best","label":"Best"},{"value":"good","label":"Good"},{"value":"fine","label":"Fine"}]', false, null),
  (follow_id, 7, 'has_problems', 'yesno', 'Was anything hard for the clerks to understand, or are there any new problems?', null, true, null),
  (follow_id, 8, 'problems', 'text', 'What was hard to understand, or what is the new problem?', null, true, '{"any":[{"key":"has_problems","equals":true}]}'),
  (follow_id, 9, 'afropay_usage', 'choice', 'How are they using Afropay?',
    '[{"value":"best","label":"Best"},{"value":"better","label":"Better"},{"value":"good","label":"Good"}]', false, null),
  (follow_id, 10, 'follow_up_needed', 'yesno', 'Is another follow-up or feedback needed?', null, true, null),
  (follow_id, 11, 'follow_up_detail', 'text', 'What is the reason?', null, true, '{"any":[{"key":"follow_up_needed","equals":true}]}'),
  (follow_id, 12, 'rating', 'choice', 'Rate this visit from 1 to 5. 5 is the best.',
    '[{"value":"1","label":"1"},{"value":"2","label":"2"},{"value":"3","label":"3"},{"value":"4","label":"4"},{"value":"5","label":"5"}]', true, null);
end $$;

commit;
