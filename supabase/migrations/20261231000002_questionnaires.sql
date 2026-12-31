-- Version 1 of both questionnaires. show_if: {"any":[...]} where each condition is
-- {"key","equals"} (an earlier answer) or {"preset": bool} (the admin picked the IRO).
with t as (insert into questionnaire_templates (visit_type, version) values ('new_iro', 1) returning id)
insert into questions (template_id, position, key, kind, prompt, options, required, show_if)
select t.id, q.* from t, (values
 (1, 'iro_name', 'text', 'What is the name of the DHL IRO or branch you visited?', null::jsonb, true, null::jsonb),
 (2, 'iro_location', 'text', 'Where is it located? Give the area and a nearby landmark.', null, true, null),
 (3, 'branch_type', 'choice', 'What kind of place is it?', '[{"value":"iro","label":"IRO"},{"value":"branch","label":"DHL branch"},{"value":"headquarters","label":"DHL Headquarters"}]', true, null),
 (4, 'owner_name', 'text', 'Who is the owner or responsible person?', null, false, null),
 (5, 'service_points', 'number', 'How many service points (counters) are there?', null, false, null),
 (6, 'clerks', 'number', 'How many clerks work there?', null, false, null),
 (7, 'activities', 'text', 'What activities did you complete today?', null, true, null),
 (8, 'people_trained', 'number', 'How many people did you train? Send 0 if none.', null, false, null),
 (9, 'training_topics', 'text', 'What did you train them on?', null, false, null),
 (10, 'training_result', 'text', 'How did the training go? Can the clerks use Afropay on their own?', null, false, null),
 (11, 'transactions_made', 'yesno', 'Were any transactions made?', null, false, null),
 (12, 'transactions_count', 'number', 'How many transactions were made?', null, false, '{"any":[{"key":"transactions_made","equals":true}]}'),
 (13, 'transactions_total', 'number', 'What was the total amount in birr?', null, false, '{"any":[{"key":"transactions_made","equals":true}]}'),
 (14, 'owner_feedback', 'text', 'What feedback did the owner or responsible person give?', null, false, null),
 (15, 'problems', 'text', 'What problems did you find? Write "none" if there were none.', null, true, null),
 (16, 'follow_up_needed', 'yesno', 'Is a follow-up visit needed?', null, true, null),
 (17, 'follow_up_detail', 'text', 'What is the follow-up for, and when should it happen?', null, true, '{"any":[{"key":"follow_up_needed","equals":true}]}')
) as q(position, key, kind, prompt, options, required, show_if);

with t as (insert into questionnaire_templates (visit_type, version) values ('follow_up', 1) returning id)
insert into questions (template_id, position, key, kind, prompt, options, required, show_if)
select t.id, q.* from t, (values
 (1, 'confirm_iro', 'yesno', 'Were you at {iro}?', null::jsonb, true, '{"any":[{"preset":true}]}'::jsonb),
 (2, 'iro_name', 'text', 'What is the name of the DHL IRO or branch you visited?', null, true, '{"any":[{"preset":false},{"key":"confirm_iro","equals":false}]}'),
 (3, 'iro_location', 'text', 'Where is it located? Give the area and a nearby landmark.', null, true, '{"any":[{"preset":false},{"key":"confirm_iro","equals":false}]}'),
 (4, 'branch_type', 'choice', 'What kind of place is it?', '[{"value":"iro","label":"IRO"},{"value":"branch","label":"DHL branch"},{"value":"headquarters","label":"DHL Headquarters"}]', true, '{"any":[{"preset":false},{"key":"confirm_iro","equals":false}]}'),
 (5, 'owner_name', 'text', 'Who did you meet?', null, false, null),
 (6, 'service_points', 'number', 'How many service points (counters) are there now?', null, false, null),
 (7, 'clerks', 'number', 'How many clerks work there now?', null, false, null),
 (8, 'activities', 'text', 'What support, retraining or other activities did you complete today?', null, true, null),
 (9, 'people_trained', 'number', 'How many people did you retrain? Send 0 if none.', null, false, null),
 (10, 'earlier_problems', 'choice', 'Were the earlier problems solved?{open_problems}', '[{"value":"all","label":"All solved"},{"value":"some","label":"Some solved"},{"value":"no","label":"Not solved"},{"value":"none","label":"There were none"}]', false, null),
 (11, 'training_result', 'text', 'Are the clerks using Afropay by themselves? Please describe.', null, false, null),
 (12, 'transactions_made', 'yesno', 'Were there any transactions since the last visit?', null, false, null),
 (13, 'transactions_count', 'number', 'How many transactions since the last visit?', null, false, '{"any":[{"key":"transactions_made","equals":true}]}'),
 (14, 'transactions_total', 'number', 'What was the total amount in birr?', null, false, '{"any":[{"key":"transactions_made","equals":true}]}'),
 (15, 'owner_feedback', 'text', 'What feedback did the owner or responsible person give?', null, false, null),
 (16, 'problems', 'text', 'Are there any new problems? Write "none" if there are none.', null, true, null),
 (17, 'follow_up_needed', 'yesno', 'Is another follow-up needed?', null, true, null),
 (18, 'follow_up_detail', 'text', 'What should happen next, and when?', null, true, '{"any":[{"key":"follow_up_needed","equals":true}]}')
) as q(position, key, kind, prompt, options, required, show_if);
