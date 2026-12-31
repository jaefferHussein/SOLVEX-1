import type { Narrative, NarrativeInput, Source } from "./ai";

// Writes the report from the answers with fixed sentences. It is free, always available, and can only
// say what somebody answered: free text is copied, never reworded. The team speaks as "we", because the
// manager gets one report from the whole team. Who answered stays visible to the administrator only.

const NONE = "Not provided";
/** Button answers of every questionnaire version, and how the team says them. */
const WORK: Record<string, string> = {
  "System setup and clerk training": "We set up the system and trained the clerks.",
  "System setup only": "We set up the system. We did not train the clerks on this visit.",
  "Orchestrated the system and trained the clerks": "We set up the system and trained the clerks.",
  "Orchestrated the system only": "We set up the system. We did not train the clerks on this visit.",
};
const SUPPORT: Record<string, string> = {
  "Refresher training": "We provided refresher training.",
  "Technical support": "We provided technical support.",
  "Refresher training and technical support": "We provided refresher training and technical support.",
  "No support provided": "We did not provide support on this visit.",
  Yes: "We provided support, retraining or other activities.",
  No: "We did not provide support, retraining or other activities on this visit.",
};
export const setupOnly = (activities: unknown) => activities === "System setup only" || activities === "Orchestrated the system only";

const understandingText = (v: string) => (/^(very |fairly )?well$|^poorly$/i.test(v) ? `The clerks understand the system ${v.toLowerCase()}.` : `We rated the clerks' understanding of the system “${v}”.`);
const cooperationText = (v: string) => (/cooperative$/i.test(v) ? `The owner and the clerks were ${v.toLowerCase()}.` : `We rated the support from the clerks and the owner “${v}”.`);
const usageText = (v: string) =>
  v === "Not using it yet" ? "The clerks are not using Afropay yet."
  : /effectively$|difficulty$/i.test(v) ? `The clerks are using Afropay ${v.toLowerCase()}.` : `We rated their use of Afropay “${v}”.`;

const volume = (count?: string | null, total?: string | null) =>
  count && total ? ` Transactions completed: ${count}, with a total value of ${total} birr.` : count ? ` Transactions completed: ${count}.` : total ? ` The total value was ${total} birr.` : "";

/** Capital letter at the start and a full stop at the end. The words stay as typed. */
export const sentence = (s: string) => {
  const t = s.trim();
  return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? "" : ".");
};
const lines = (facts: Source[keyof Source]) => {
  const given = facts.filter(([, v]) => v);
  return given.map(([l, v]) => (given.length === 1 ? sentence(v!) : `${l}: ${v}`)).join("\n");
};

export function writeFromAnswers(i: NarrativeInput): Narrative {
  const a = i.answers;
  const activities = WORK[a.activities ?? ""] ?? SUPPORT[a.support_given ?? ""] ?? lines(i.source.activities);
  const training = a.understanding ? understandingText(a.understanding) : lines(i.source.training);
  const support = a.support_rating ? cooperationText(a.support_rating) : lines(i.source.owner_feedback);
  const use =
    a.afropay_in_use === "Yes" ? `The clerks have started processing transactions with Afropay.${volume(a.transactions_count, a.transactions_total)}`
    : a.afropay_in_use === "No" ? "The clerks have not started processing transactions with Afropay yet."
    : a.afropay_usage ? usageText(a.afropay_usage) : "";
  const reported = lines(i.source.problems);
  const problems = /^No problems/.test(reported) ? "We encountered no problems or challenges." : reported;
  const decision = a.follow_up_needed === "Yes" ? "A follow-up visit is required." : a.follow_up_needed === "No" ? "No follow-up visit is required." : "";
  const extra = i.clarifications.map((c) => `Additional information. ${sentence(c.question)} ${sentence(c.reply)}`);
  const place = i.location === NONE ? i.iroName : `${i.iroName} (${i.location})`;
  const summary = [
    `We visited ${place} on ${i.date} for ${i.visitType === "Follow-up" ? "a follow-up" : "a new IRO"} visit.`,
    activities && !activities.includes("\n") && activities, use,
    problems && !problems.includes("\n") && (/^We encountered no/.test(problems) ? problems : `Problems encountered: ${problems}`),
    decision, i.rating && i.rating !== NONE && `We rated the visit ${i.rating}.`,
  ];
  return {
    summary: summary.filter(Boolean).join(" "), activities, training, owner_feedback: support, problems,
    follow_up: [decision && a.follow_up_detail ? `${decision} Reason: ${sentence(a.follow_up_detail)}` : decision || lines(i.source.follow_up), ...extra].filter(Boolean).join("\n"),
  };
}
