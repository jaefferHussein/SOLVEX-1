import type { Narrative, NarrativeInput, Source } from "./ai";

// Writes the report from the answers with fixed sentences. It is free, always available, and can only
// say what somebody answered: free text is copied, never reworded.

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
    a.activities === SYSTEM_AND_TRAINING ? "The system was orchestrated and the clerks were trained."
    : a.activities === SYSTEM_ONLY ? "The system was orchestrated. The clerks were not trained on this visit."
    : a.support_given === "Yes" ? "Support, retraining or other activities were given."
    : a.support_given === "No" ? "No support, retraining or other activities were given on this visit."
    : lines(i.source.activities);
  const training = a.understanding ? `The clerks' understanding of the system was rated “${a.understanding}”.` : lines(i.source.training);
  const support = a.support_rating ? `Support from the clerks and the owner was rated “${a.support_rating}”.` : lines(i.source.owner_feedback);
  const use =
    a.afropay_in_use === "Yes" ? "The clerks have started using Afropay for transactions."
    : a.afropay_in_use === "No" ? "The clerks have not started using Afropay for transactions yet."
    : a.afropay_usage ? `Their use of Afropay was rated “${a.afropay_usage}”.` : "";
  const problems = lines(i.source.problems);
  const decision = a.follow_up_needed === "Yes" ? "A follow-up is needed." : a.follow_up_needed === "No" ? "No follow-up is needed." : "";
  const extra = i.clarifications.map((c) => `Additional information. ${sentence(c.question)} ${sentence(c.reply)}`);
  const place = i.location === NONE ? i.iroName : `${i.iroName} (${i.location})`;
  const summary = [
    `${i.preparedBy} visited ${place} on ${i.date} for ${i.visitType === "Follow-up" ? "a follow-up" : "a new IRO"} visit.`,
    activities && !activities.includes("\n") && activities, use,
    problems && !problems.includes("\n") && (/^No problems/.test(problems) ? problems : `Problems reported: ${problems}`),
    decision, i.rating && i.rating !== NONE && `The visit was rated ${i.rating}.`,
  ];
  return {
    summary: summary.filter(Boolean).join(" "), activities, training, owner_feedback: support, problems,
    follow_up: [decision && a.follow_up_detail ? `${decision} Reason: ${sentence(a.follow_up_detail)}` : decision || lines(i.source.follow_up), ...extra].filter(Boolean).join("\n"),
  };
}
