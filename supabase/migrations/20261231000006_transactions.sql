-- New IRO: when the clerks have started using Afropay, also ask how many transactions and the total
-- value. All other questions, and any wording changed in the app, are copied. Safe to run twice.
begin;

do $$
declare old_id uuid; new_id uuid; after_position int;
begin
  select t.id, q.position into old_id, after_position from questionnaire_templates t join questions q on q.template_id = t.id and q.key = 'afropay_in_use'
    where t.visit_type = 'new_iro' and t.is_active and not exists (select 1 from questions x where x.template_id = t.id and x.key = 'transactions_count');
  if old_id is null then
    raise notice 'The transaction questions are already installed.';
    return;
  end if;
  update questionnaire_templates set is_active = false where id = old_id;
  insert into questionnaire_templates (visit_type, version)
    select 'new_iro', max(version) + 1 from questionnaire_templates where visit_type = 'new_iro' returning id into new_id;
  insert into questions (template_id, position, key, kind, prompt, options, required, show_if)
  select new_id, position + case when position > after_position then 2 else 0 end, key, kind, prompt, options, required, show_if from questions where template_id = old_id;
  insert into questions (template_id, position, key, kind, prompt, options, required, show_if) values
  (new_id, after_position + 1, 'transactions_count', 'number', 'How many transactions has the IRO completed with Afropay?', null, true, '{"any":[{"key":"afropay_in_use","equals":true}]}'),
  (new_id, after_position + 2, 'transactions_total', 'number', 'What is the total value of these transactions, in birr?', null, true, '{"any":[{"key":"afropay_in_use","equals":true}]}');
end $$;

commit;
