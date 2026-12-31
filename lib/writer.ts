import type { Narrative, NarrativeInput, Source } from "./ai";

// Writes the report from the answers with fixed sentences. It is free, always available, and can only
// say what somebody answered: free text is copied, never reworded. The team speaks as "we", because the
// manager gets one report from the whole team. Who answered stays visible to the administrator only.

const NONE = "Not provided";
export const SYSTEM_AND_TRAINING = "Orchestrated the system and trained the clerks";
export const SYSTEM_ONLY = "Orchestrated the system only";

/** Capital letter at the start and a full stop at the end. The words stay as typed. */
export const sentence = (s: string) => {
  const t = s.trim();
  return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?።…]$/.test(t) ? "" : ".");
};
const lines = (facts: Source[keyof Source]) => {
  const given = facts.filter(([, v]) => v);
  return given.map(([l, v]) => (given.length === 1 ? sentence(v!) : `${l}: ${v}`)).join("\n");
};

export function writeFromAnswers(i: NarrativeInput): Narrative {
  const a = i.answers;
  const activities =
    a.activities === SYSTEM_AND_TRAINING ? "We orchestrated the system and trained the clerks."
    : a.activities === SYSTEM_ONLY ? "We orchestrated the system. We did not train the clerks on this visit."
    : a.support_given === "Yes" ? "We provided support, retraining or other activities."
    : a.support_given === "No" ? "We did not provide support, retraining or other activities on this visit."
    : lines(i.source.activities);
  const training = a.understanding ? `We rated the clerks' understanding of the system “${a.understanding}”.` : lines(i.source.training);
  const support = a.support_rating ? `We rated the support from the clerks and the owner “${a.support_rating}”.` : lines(i.source.owner_feedback);
  const use =
    a.afropay_in_use === "Yes" ? "The clerks have started using Afropay for transactions."
    : a.afropay_in_use === "No" ? "The clerks have not started using Afropay for transactions yet."
    : a.afropay_usage ? `We rated their use of Afropay “${a.afropay_usage}”.` : "";
  const reported = lines(i.source.problems);
  const problems = /^No problems/.test(reported) ? "We found no problems or challenges." : reported;
  const decision = a.follow_up_needed === "Yes" ? "A follow-up is needed." : a.follow_up_needed === "No" ? "No follow-up is needed." : "";
  const extra = i.clarifications.map((c) => `Additional information. ${sentence(c.question)} ${sentence(c.reply)}`);
  const place = i.location === NONE ? i.iroName : `${i.iroName} (${i.location})`;
  const summary = [
    `We visited ${place} on ${i.date} for ${i.visitType === "Follow-up" ? "a follow-up" : "a new IRO"} visit.`,
    activities && !activities.includes("\n") && activities, use,
    problems && !problems.includes("\n") && (/^We found no/.test(problems) ? problems : `Problems we found: ${problems}`),
    decision, i.rating && i.rating !== NONE && `We rated the visit ${i.rating}.`,
  ];
  return {
    summary: summary.filter(Boolean).join(" "), activities, training, owner_feedback: support, problems,
    follow_up: [decision && a.follow_up_detail ? `${decision} Reason: ${sentence(a.follow_up_detail)}` : decision || lines(i.source.follow_up), ...extra].filter(Boolean).join("\n"),
  };
}
