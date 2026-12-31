import { pointsAndClerks } from "./engine";
import { json, type Db, type Tx } from "./db";
import { matchIro, normalize, type KnownIro, type MatchResult } from "./matching";
import { notify } from "./notify";
import { today } from "./time";
import { BRANCH_LABEL } from "./types";
import type { Context } from "./questionnaire";

const val = (ctx: Context, key: string) => {
  const a = ctx.answers.get(key);
  return a && !a.is_unknown && a.value !== null ? a.value : null;
};
const str = (ctx: Context, key: string) => (val(ctx, key) === null ? null : String(val(ctx, key)));
const num = (ctx: Context, key: string) => (val(ctx, key) === null ? null : Number(val(ctx, key)));

const counts = (ctx: Context) => pointsAndClerks(str(ctx, "points_and_clerks")) ?? { points: num(ctx, "service_points"), clerks: num(ctx, "clerks") };

export async function knownIros(db: Db): Promise<KnownIro[]> {
  return db<KnownIro[]>`select i.id, i.name, i.location, i.branch_type, coalesce(array_agg(a.alias) filter (where a.id is not null), '{}') as aliases
    from iros i left join iro_aliases a on a.iro_id = i.id where i.merged_into is null group by i.id`;
}

const confirmedPreset = (ctx: Context) => (ctx.presetIro && val(ctx, "confirm_iro") === true ? ctx.presetIro : null);

async function match(db: Db, ctx: Context): Promise<MatchResult> {
  const preset = confirmedPreset(ctx);
  if (preset) return { kind: "match", iroId: preset.id };
  return matchIro({ name: str(ctx, "iro_name"), location: str(ctx, "iro_location"), branchType: str(ctx, "branch_type") }, await knownIros(db));
}

export async function matchReported(db: Db, ctx: Context): Promise<string | null> {
  const m = await match(db, ctx);
  return m.kind === "match" ? m.iroId : null;
}

/** Links a new submission to an IRO, creates an unconfirmed one, or asks the administrator. Returns the IRO name if known. */
export async function identifyIro(tx: Tx, ctx: Context): Promise<string | null> {
  // One at a time: two people reporting the same new place in the same second must not create it twice.
  await tx`select pg_advisory_xact_lock(4242)`;
  const result = await match(tx, ctx);
  const [who] = await tx<{ full_name: string; visit_type: string }[]>`
    select t.full_name, a.visit_type from assignment_members am join team_members t on t.id = am.member_id join assignments a on a.id = am.assignment_id where am.id = ${ctx.am.id}`;
  const flag = (title: string, body: string) =>
    notify(tx, { kind: "iro_check", title, body, href: `/submissions/${ctx.submissionId}`, key: `iro:${ctx.submissionId}` });

  if (result.kind === "ambiguous") {
    await tx`update submissions set match_status = 'needs_confirmation', match_note = ${result.reason}, match_candidates = ${json(result.candidates)} where id = ${ctx.submissionId}`;
    await flag(`Which IRO did ${who!.full_name} visit?`, `“${str(ctx, "iro_name") ?? "No name given"}”. ${result.reason}`);
    return null;
  }
  if (result.kind === "new") {
    const [iro] = await tx<{ id: string; name: string }[]>`
      insert into iros (name, location, branch_type, owner_name, service_points, clerks)
      values (${str(ctx, "iro_name")!}, ${str(ctx, "iro_location") ?? ""}, ${str(ctx, "branch_type")}, ${str(ctx, "owner_name")}, ${counts(ctx).points}, ${counts(ctx).clerks})
      returning id, name`;
    await linkSubmission(tx, ctx.submissionId, iro!.id, "unconfirmed", "New place. Please confirm that the name and location are correct.");
    await flag(`Confirm a new IRO: ${iro!.name}`, `Reported by ${who!.full_name}.`);
    return iro!.name;
  }
  const [iro] = await tx<{ id: string; name: string; is_confirmed: boolean; first_seen_on: string }[]>`select * from iros where id = ${result.iroId}`;
  const seenBefore = who!.visit_type === "new_iro" && iro!.first_seen_on < today();
  await linkSubmission(
    tx, ctx.submissionId, iro!.id, iro!.is_confirmed ? "matched" : "unconfirmed",
    seenBefore ? "This IRO was already known, so this may really be a follow-up visit." : null,
  );
  if (seenBefore) await flag(`${iro!.name} is not new`, `${who!.full_name} reported it as a new IRO, but it is already in your list.`);
  // Keep the outlet card current with what was just seen on site.
  await tx`update iros set owner_name = coalesce(${who!.visit_type === "new_iro" ? str(ctx, "owner_name") : null}, owner_name), service_points = coalesce(${counts(ctx).points}, service_points),
    clerks = coalesce(${counts(ctx).clerks}, clerks) where id = ${iro!.id}`;
  return iro!.name;
}

/** Attaches a submission to an IRO and to that day's field visit, then compares it with colleagues' answers. */
export async function linkSubmission(tx: Tx, submissionId: string, iroId: string, status: "matched" | "unconfirmed" | "confirmed", note: string | null) {
  const [visit] = await tx<{ id: string }[]>`
    insert into field_visits (iro_id, visit_date)
    select ${iroId}, a.assignment_date from submissions s join assignment_members am on am.id = s.assignment_member_id join assignments a on a.id = am.assignment_id where s.id = ${submissionId}
    on conflict (iro_id, visit_date) do update set iro_id = excluded.iro_id returning id`;
  const [before] = await tx<{ field_visit_id: string | null }[]>`select field_visit_id from submissions where id = ${submissionId}`;
  await tx`update submissions set iro_id = ${iroId}, field_visit_id = ${visit!.id}, match_status = ${status}, match_note = ${note}, match_candidates = '[]' where id = ${submissionId}`;
  if (before?.field_visit_id && before.field_visit_id !== visit!.id) await compareVisit(tx, before.field_visit_id);
  await compareVisit(tx, visit!.id);
}

const COMPARED: Record<string, string> = { service_points: "number of service points", clerks: "number of clerks", branch_type: "type of place" };

/** Raises a contradiction when people at the same place on the same day gave different facts. */
async function compareVisit(tx: Tx, visitId: string) {
  const rows = await tx<{ submission_id: string; full_name: string; key: string; value: string }[]>`
    select s.id as submission_id, t.full_name, an.question_key as key,
      coalesce((select c.value #>> '{}' from answer_corrections c where c.submission_id = s.id and c.question_key = an.question_key order by c.created_at desc limit 1), an.value #>> '{}') as value
    from submissions s join assignment_members am on am.id = s.assignment_member_id join team_members t on t.id = am.member_id
    join answers an on an.submission_id = s.id and an.question_key in ('service_points', 'clerks', 'branch_type') and an.value is not null
    where s.field_visit_id = ${visitId} and s.submitted_at is not null order by t.full_name`;
  const subs = await tx<{ id: string }[]>`select id from submissions where field_visit_id = ${visitId}`;
  for (const [key, label] of Object.entries(COMPARED)) {
    const same = rows.filter((r) => r.key === key);
    if (new Set(same.map((r) => r.value)).size <= 1) {
      await tx`update submission_flags set resolved_at = now() where kind = 'contradiction' and question_key = ${key} and resolved_at is null and submission_id = any(${subs.map((s) => s.id)})`;
      continue;
    }
    const detail = `Different ${label}: ${same.map((r) => `${r.full_name} said ${BRANCH_LABEL[r.value] ?? r.value}`).join(", ")}.`;
    for (const id of new Set(same.map((r) => r.submission_id))) {
      await tx`insert into submission_flags (submission_id, kind, question_key, detail) values (${id}, 'contradiction', ${key}, ${detail})
        on conflict (submission_id, kind, question_key) do update set detail = excluded.detail, resolved_at = null`;
    }
    await notify(tx, { kind: "contradiction", title: "Two people reported different facts", body: detail, href: `/submissions/${same[0]!.submission_id}`, key: `contradiction:${visitId}:${key}` });
  }
}

export async function recheckVisit(tx: Tx, submissionId: string) {
  const [s] = await tx<{ field_visit_id: string | null }[]>`select field_visit_id from submissions where id = ${submissionId}`;
  if (s?.field_visit_id) await compareVisit(tx, s.field_visit_id);
}

export async function addAlias(tx: Tx, iroId: string, alias: string | null) {
  const n = alias ? normalize(alias) : "";
  if (n) await tx`insert into iro_aliases (iro_id, alias, normalized) values (${iroId}, ${alias!.trim()}, ${n}) on conflict do nothing`;
}
