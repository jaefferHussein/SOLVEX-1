-- New IRO: service points and clerks become one question. All other questions, and any wording
-- changed in the app, are copied. Reports already started keep their old questions. Safe to run twice.
begin;

do $$
declare old_id uuid; new_id uuid;
begin
  select t.id into old_id from questionnaire_templates t where t.visit_type = 'new_iro' and t.is_active
    and exists (select 1 from questions q where q.template_id = t.id and q.key = 'service_points')
    and exists (select 1 from questions q where q.template_id = t.id and q.key = 'clerks');
  if old_id is null then
    raise notice 'Service points and clerks are already one question.';
    return;
  end if;
  update questionnaire_templates set is_active = false where id = old_id;
  insert into questionnaire_templates (visit_type, version)
    select 'new_iro', max(version) + 1 from questionnaire_templates where visit_type = 'new_iro' returning id into new_id;
  insert into questions (template_id, position, key, kind, prompt, options, required, show_if)
  select new_id, row_number() over (order by position),
    case when key = 'service_points' then 'points_and_clerks' else key end,
    case when key = 'service_points' then 'text' else kind end,
    case when key = 'service_points' then 'How many service points and clerks does the IRO have? For example: 2 service points and 4 clerks.' else prompt end,
    options, required, show_if
  from questions where template_id = old_id and key <> 'clerks';
end $$;

commit;
