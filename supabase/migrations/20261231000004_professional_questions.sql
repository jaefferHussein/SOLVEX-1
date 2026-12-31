-- Version 3 of both questionnaires: professional wording and clear rating scales.
-- Reports already started keep their old questions. Safe to run twice.
begin;

do $$
declare
  new_id uuid; follow_id uuid;
  rating jsonb := '[{"value":"5","label":"5 - Excellent"},{"value":"4","label":"4 - Very good"},{"value":"3","label":"3 - Good"},{"value":"2","label":"2 - Fair"},{"value":"1","label":"1 - Poor"}]';
begin
  if exists (select 1 from questions where options::text like '%very_cooperative%') then
    raise notice 'Version 3 of the questions is already installed.';
    return;
  end if;
  update questionnaire_templates set is_active = false where is_active;
  insert into questionnaire_templates (visit_type, version)
    select 'new_iro', coalesce(max(version), 0) + 1 from questionnaire_templates where visit_type = 'new_iro' returning id into new_id;
  insert into questionnaire_templates (visit_type, version)
    select 'follow_up', coalesce(max(version), 0) + 1 from questionnaire_templates where visit_type = 'follow_up' returning id into follow_id;

  insert into questions (template_id, position, key, kind, prompt, options, required, show_if) values
  (new_id, 1, 'iro_name', 'text', 'What is the name of the IRO you visited?', null, true, null),
  (new_id, 2, 'owner_name', 'text', 'Who is the owner of the IRO?', null, false, null),
  (new_id, 3, 'iro_location', 'text', 'Where is the IRO located? Please include the area and a nearby landmark.', null, true, null),
  (new_id, 4, 'service_points', 'number', 'How many service points does the IRO have?', null, false, null),
  (new_id, 5, 'clerks', 'number', 'How many clerks work at the IRO?', null, false, null),
  (new_id, 6, 'activities', 'text', 'What work did you complete today? Select an option, or type your own answer.',
    '[{"value":"System setup and clerk training","label":"System setup and clerk training"},{"value":"System setup only","label":"System setup only"}]', true, null),
  (new_id, 7, 'training_result', 'text', 'How did the training go? Please describe it briefly.', null, false, '{"any":[{"key":"activities","not":"System setup only"}]}'),
  (new_id, 8, 'afropay_in_use', 'yesno', 'Have the clerks started processing transactions with Afropay?', null, true, null),
  (new_id, 9, 'peak_hours', 'text', 'What are the IRO''s peak hours? Select an option, or type your own answer.',
    '[{"value":"Morning","label":"Morning"},{"value":"Afternoon","label":"Afternoon"},{"value":"Evening","label":"Evening"},{"value":"Throughout the day","label":"Throughout the day"}]', false, null),
  (new_id, 10, 'problems', 'text', 'What problems or challenges did you encounter? Select None, or describe them.', '[{"value":"None","label":"None"}]', true, null),
  (new_id, 11, 'support_rating', 'choice', 'How cooperative were the owner and the clerks?',
    '[{"value":"very_cooperative","label":"Very cooperative"},{"value":"cooperative","label":"Cooperative"},{"value":"somewhat_cooperative","label":"Somewhat cooperative"},{"value":"not_cooperative","label":"Not cooperative"}]', false, null),
  (new_id, 12, 'follow_up_needed', 'yesno', 'Is a follow-up visit required?', null, true, null),
  (new_id, 13, 'rating', 'choice', 'How would you rate this visit overall?', rating, true, null),

  (follow_id, 1, 'confirm_iro', 'yesno', 'Did you visit {iro}?', null, true, '{"any":[{"preset":true}]}'),
  (follow_id, 2, 'iro_name', 'text', 'What is the name of the IRO you visited?', null, true, '{"any":[{"preset":false},{"key":"confirm_iro","equals":false}]}'),
  (follow_id, 3, 'owner_name', 'text', 'Who is the owner of the IRO?', null, false, null),
  (follow_id, 4, 'iro_location', 'text', 'Where is the IRO located? Please include the area and a nearby landmark.', null, true, '{"any":[{"preset":false},{"key":"confirm_iro","equals":false}]}'),
  (follow_id, 5, 'support_given', 'text', 'What support did you provide during this visit? Select an option, or type your own answer.',
    '[{"value":"Refresher training","label":"Refresher training"},{"value":"Technical support","label":"Technical support"},{"value":"Refresher training and technical support","label":"Refresher training and technical support"},{"value":"No support provided","label":"No support provided"}]', true, null),
  (follow_id, 6, 'understanding', 'choice', 'How well do the clerks understand the system?',
    '[{"value":"very_well","label":"Very well"},{"value":"well","label":"Well"},{"value":"fairly_well","label":"Fairly well"},{"value":"poorly","label":"Poorly"}]', false, null),
  (follow_id, 7, 'has_problems', 'yesno', 'Did the clerks have any difficulties, or have any new problems come up?', null, true, null),
  (follow_id, 8, 'problems', 'text', 'Please describe the difficulties or new problems.', null, true, '{"any":[{"key":"has_problems","equals":true}]}'),
  (follow_id, 9, 'afropay_usage', 'choice', 'How effectively are the clerks using Afropay?',
    '[{"value":"very_effectively","label":"Very effectively"},{"value":"effectively","label":"Effectively"},{"value":"with_difficulty","label":"With some difficulty"},{"value":"not_yet","label":"Not using it yet"}]', false, null),
  (follow_id, 10, 'follow_up_needed', 'yesno', 'Is another follow-up visit or further feedback required?', null, true, null),
  (follow_id, 11, 'follow_up_detail', 'text', 'Why is it required?', null, true, '{"any":[{"key":"follow_up_needed","equals":true}]}'),
  (follow_id, 12, 'rating', 'choice', 'How would you rate this visit overall?', rating, true, null);
end $$;

commit;
