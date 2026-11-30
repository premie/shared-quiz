import type { Answers, Question, Tier } from "./types";
import { US_STATE_NAMES, STATE_ABBREV, isCoveredState } from "./us-states";

/** Severity answers that clear the injury threshold (Elliot 2026-11-30). */
export const SEVERITY_QUALIFYING_OPTIONS = [
  "Surgery",
  "Someone in the household passed away",
];

export const QUESTIONS: Question[] = [
  {
    id: "property_type",
    type: "single",
    text: "Where were you exposed to mold?",
    sub: "Select where the exposure happened. We represent residential tenants. Workplace mold is not a case we take — you can still tell us so we have a record.",
    options: [
      "Apartment or rental home",
      "Home I own",
      "Workplace or office",
      "Hotel or vacation rental",
      "HOA-managed property",
      "Other",
    ],
    flag: (v) => {
      if (v === "Home I own") return "HOMEOWNER_NO_LANDLORD";
      if (v === "Workplace or office") return "WORKPLACE_EXPOSURE";
      if (v === "HOA-managed property") return "HOA_DISPUTE";
      if (v === "Other") return "UNUSUAL_PROPERTY_TYPE";
      return null;
    },
  },
  {
    id: "state",
    type: "select",
    text: "Which state is the property located in?",
    sub: "We take mold cases directly in Arizona, California, Colorado, and Kansas. Elsewhere we can review it and help you find local counsel.",
    options: US_STATE_NAMES,
    // Not a case-quality signal — just a routing tag. Weighted 0 so it never
    // penalizes the score; a strong out-of-coverage case still reads as strong.
    flag: (v) => (isCoveredState(v as string) ? null : "OUT_OF_COVERAGE"),
  },
  {
    id: "noticed_when",
    type: "single",
    text: "When did you first suspect mold was affecting your health?",
    sub: "An approximate timeframe is fine — this helps us understand your situation.",
    options: [
      "Within the last few months",
      "About 6 months to a year ago",
      "About 1 – 2 years ago",
      "More than 2 years ago",
      "I'm not sure",
    ],
    flag: (v) => {
      if (v === "More than 2 years ago") return "SOL_LIKELY_EXPIRED";
      return null;
    },
  },
  {
    id: "injury",
    type: "single",
    text: "Have you or someone in your household experienced health issues from the mold?",
    sub: "Examples: respiratory problems, skin rashes, chronic cough, headaches, fatigue, asthma flares, hair loss.",
    options: [
      "Yes — I personally have symptoms",
      "Yes — a family member or co-occupant",
      "Both — multiple people affected",
      "No health symptoms, property damage only",
    ],
    flag: (v) =>
      v === "No health symptoms, property damage only"
        ? "NO_PERSONAL_INJURY"
        : null,
  },
  {
    id: "doctor",
    type: "single",
    text: "Have you seen a doctor for these symptoms?",
    sub: "Medical documentation significantly strengthens a mold case.",
    options: [
      "Yes — I have medical records",
      "Yes — but I don't have records yet",
      "No — I haven't seen a doctor",
    ],
    flag: (v) =>
      v === "No — I haven't seen a doctor" ? "NO_MEDICAL_TREATMENT" : null,
    skip: (a) => a.injury === "No health symptoms, property damage only",
  },
  // Injury threshold (Elliot + Jon 2026-11-30): the firm takes a new mold case
  // only when someone in the household had surgery or someone died, while
  // about 100 open mold cases are settled. The question reads as ordinary
  // medical history. A lower answer sends the visitor to the "unlikely"
  // result screen, which says we likely cannot take it without saying why
  // (getTier). os-conduit raises the decline card.
  {
    id: "injury_severity",
    type: "multi",
    text: "What medical care has anyone in your household needed because of the mold?",
    sub: "Select all that apply, for anyone who lived in the home.",
    options: [
      "Doctor or specialist visits",
      "Emergency room or urgent care visits",
      "An overnight hospital stay",
      "Surgery",
      "Someone in the household passed away",
      "None of these",
    ],
    flag: (v) =>
      Array.isArray(v) &&
      v.length > 0 &&
      !v.some((o) => SEVERITY_QUALIFYING_OPTIONS.includes(o as string))
        ? "BELOW_INJURY_THRESHOLD"
        : null,
    skip: (a) => a.injury === "No health symptoms, property damage only",
  },
  {
    id: "notified",
    type: "single",
    text: "Did you notify the responsible party about the mold?",
    sub: "Written notice (text, email, letter) is much stronger than a verbal complaint.",
    options: [
      "Yes — in writing (I can show the email, text, or letter)",
      "Yes — but only verbally or in person (no written record)",
      "No — not yet",
      "No — I moved out before notifying them",
    ],
    flag: (v) => {
      if (v === "No — not yet" || v === "No — I moved out before notifying them")
        return "NO_NOTICE";
      if (v === "Yes — but only verbally or in person (no written record)")
        return "VERBAL_NOTICE_ONLY";
      return null;
    },
  },
  // Written-notice follow-ups — only shown when the visitor claims written
  // notice. A bare click on "in writing" proved unreliable (clients read a
  // casual text as "in writing" even when nothing exists), so we pin the claim
  // to a method + approximate date and invite them to paste the actual message.
  {
    id: "notice_method",
    type: "single",
    text: "How was that written notice sent?",
    sub: "We'll ask you to share a copy during review — pick the one you can still find.",
    options: [
      "Email",
      "Text message",
      "Letter or certified mail",
      "Maintenance portal or repair ticket",
      "I'm not sure I can still find it",
    ],
    flag: (v) =>
      v === "I'm not sure I can still find it" ? "NOTICE_UNVERIFIABLE" : null,
    skip: (a) =>
      a.notified !== "Yes — in writing (I can show the email, text, or letter)",
  },
  {
    id: "notice_date",
    type: "date",
    text: "About when did you send it?",
    sub: "An approximate date is fine — pick the closest day you remember.",
    skip: (a) =>
      a.notified !== "Yes — in writing (I can show the email, text, or letter)",
  },
  {
    id: "notice_excerpt",
    type: "text",
    optional: true,
    text: "Paste the message you sent (optional)",
    sub: "Copy and paste the email or text you sent about the mold. If it's a letter or you can't find it right now, skip this — we'll ask for a copy later.",
    skip: (a) =>
      a.notified !== "Yes — in writing (I can show the email, text, or letter)" ||
      a.notice_method === "I'm not sure I can still find it",
  },
  {
    id: "response",
    type: "single",
    text: "How did they respond?",
    sub: "Inaction or denial by the responsible party is a key element of your claim.",
    options: [
      "They ignored me or didn't respond",
      "They acknowledged it but took no action",
      "They attempted a fix but mold returned",
      "They denied there was a problem",
      "They remediated it fully — problem resolved",
      "I haven't notified them yet",
    ],
    skip: (a) =>
      a.notified === "No — not yet" ||
      a.notified === "No — I moved out before notifying them",
    flag: (v) =>
      v === "They remediated it fully — problem resolved"
        ? "FULLY_REMEDIATED"
        : null,
  },
  {
    id: "unit_access",
    type: "single",
    text: "Do you still have access to the property where the mold is?",
    sub: "Our mold expert may need to inspect the property to evaluate your case and document conditions.",
    options: [
      "Yes — I still live there",
      "Yes — I work there (it's not my home)",
      "Yes — but I expect to lose access soon",
      "Yes — I moved out but can still access it",
      "No — but I have a mold inspection report",
      "No — I no longer have access",
      "Not sure",
    ],
    flag: (v) => {
      // "I work there" means the mold site is a workplace, not the visitor's
      // rental — an employer claim (comp exclusivity), not a landlord claim.
      // Gated the same as the workplace property type.
      if (v === "Yes — I work there (it's not my home)") return "WORKPLACE_EXPOSURE";
      if (v === "Yes — but I expect to lose access soon") return "UNIT_ACCESS_AT_RISK";
      if (v === "Yes — I moved out but can still access it") return "UNIT_ACCESS_LIMITED";
      if (v === "No — but I have a mold inspection report" || v === "No — I no longer have access") {
        return "NO_UNIT_ACCESS";
      }
      return null;
    },
  },
  {
    id: "unit_access_loss_date",
    type: "date",
    text: "When will or did you lose access to the property?",
    sub: "If you still have access, enter the date you expect access to end. If you no longer have access, enter the date access ended.",
    skip: (a) =>
      !a.unit_access ||
      a.unit_access === "Yes — I still live there" ||
      a.unit_access === "Yes — I work there (it's not my home)" ||
      a.unit_access === "Not sure",
  },
  {
    id: "evidence",
    type: "multi",
    text: "What evidence do you currently have?",
    sub: "Select all that apply. Don't worry if you don't have everything — this helps us prepare.",
    options: [
      "Photos or videos of mold",
      "Written complaints (texts, emails)",
      "Medical records or doctor's notes",
      "Mold inspection or test results",
      "Witness statements",
      "Nothing yet",
    ],
    flag: (v) =>
      Array.isArray(v) && v.length === 1 && v[0] === "Nothing yet"
        ? "NO_EVIDENCE"
        : null,
  },
];

const FLAG_WEIGHTS: Record<string, number> = {
  HOMEOWNER_NO_LANDLORD: 10,
  WORKPLACE_EXPOSURE: 10,
  NOTICE_UNVERIFIABLE: 1,
  // Out-of-coverage is a routing tag, not a merit signal — don't dock the
  // score. A strong case elsewhere should still surface as strong so we can
  // decide whether to associate local counsel.
  OUT_OF_COVERAGE: 0,
  HOA_DISPUTE: 5,
  SOL_LIKELY_EXPIRED: 4,
  NO_PERSONAL_INJURY: 3,
  SOL_BORDERLINE: 2,
  FULLY_REMEDIATED: 2,
  NO_MEDICAL_TREATMENT: 1,
  // Weighs nothing: getTier sends it straight to "unlikely" instead, so the
  // score stays a measure of the rest of the case.
  BELOW_INJURY_THRESHOLD: 0,
  NO_NOTICE: 1,
  VERBAL_NOTICE_ONLY: 1,
  UNIT_ACCESS_AT_RISK: 0,
  UNIT_ACCESS_LIMITED: 0,
  NO_UNIT_ACCESS: 2,
  NO_EVIDENCE: 1,
  UNUSUAL_PROPERTY_TYPE: 1,
};

export function computeFlags(answers: Answers): string[] {
  return QUESTIONS.reduce<string[]>((acc, q) => {
    if (!q.flag) return acc;
    const val = answers[q.id];
    if (val === undefined || val === null) return acc;
    const f = q.flag(val);
    if (f) acc.push(f);
    return acc;
  }, []);
}

export function computeScore(flags: string[]): number {
  const totalWeight = flags.reduce(
    (sum, f) => sum + (FLAG_WEIGHTS[f] ?? 1),
    0
  );
  return Math.max(0, 10 - totalWeight);
}

export function getTier(flags: string[], score: number): Tier {
  // Note: OUT_OF_COVERAGE is intentionally NOT a hard-unlikely trigger. The
  // result screen shows an honest out-of-coverage message regardless of tier
  // (see OUT_OF_COVERAGE_RESULT), but the underlying tier keeps reflecting real
  // case strength so staff can spot a referral worth associating counsel on.
  if (
    flags.includes("HOMEOWNER_NO_LANDLORD") ||
    flags.includes("WORKPLACE_EXPOSURE") ||
    flags.includes("HOA_DISPUTE") ||
    // Injury threshold (Jon 2026-11-30): "adjust the qualifier to give the
    // indication". The generic unlikely copy says we likely cannot help,
    // without naming the injuries as the reason.
    flags.includes("BELOW_INJURY_THRESHOLD")
  )
    return "unlikely";
  if (score >= 7) return "strong";
  if (score >= 4) return "promising";
  return "unlikely";
}

export const TIER_CONFIG: Record<
  Tier,
  { icon: string; title: string; body: string }
> = {
  strong: {
    icon: "✅",
    title: "Your Case Looks Strong",
    body: "Based on your answers, your situation has the elements a mold injury claim needs. That is not the same as a case we can take — most mold submissions do not become cases. Enter your contact info and we will review it.",
  },
  promising: {
    icon: "👍",
    title: "Some Gaps Worth a Look",
    body: "Based on your answers, there are factors that could keep this from becoming a viable claim. Enter your info and we will review it. Most mold submissions do not become cases.",
  },
  unlikely: {
    icon: "📋",
    title: "We May Not Be the Right Fit",
    body: "Based on your answers, this likely falls outside what we can take on. You are welcome to enter your info, but expect that we will not be able to help with this one.",
  },
};

// Full state name -> USPS code for every state we list, so the submitted lead
// always carries a real, structured state (never null for out-of-area leads).
export const STATE_CODES: Record<string, string> = STATE_ABBREV;

/** Honest out-of-coverage message shown on the result screen (any tier) when
 *  the property is outside AZ/CA/CO/KS. Sets expectations up front: we may not
 *  be able to take it, but we'll still review and help point them somewhere. */
export const OUT_OF_COVERAGE_RESULT = {
  icon: "🧭",
  title: "We May Not Be Able to Take This One",
  body: "Your property is outside the states where we're licensed (Arizona, California, Colorado, and Kansas), so we can't promise to represent you. Share your details and we'll review your case. If it's strong we may be able to bring in local counsel, and if we can't help directly we'll point you toward a qualified mold attorney in your state.",
} as const;

/** Shown when the visitor said the exposure was at work. Still captures the
 *  lead (they may have mis-clicked, or we want a record) but states the
 *  practice limit in plain language — workplace mold is not a case we take. */
export const WORKPLACE_EXPOSURE_RESULT = {
  icon: "📋",
  title: "We Don't Handle Workplace Mold",
  body: "Our mold practice is limited to residential tenants — apartments and rental homes where a landlord or property manager is responsible. Workplace mold goes through workers' compensation, not our team. If the exposure was actually in a home you rent, leave your info and we'll look again. If it was at work, you can still submit so we have a record, but we will not be able to take the case.",
} as const;

export function resolveResultConfig(flags: string[], tier: Tier) {
  if (flags.includes("WORKPLACE_EXPOSURE")) return WORKPLACE_EXPOSURE_RESULT;
  if (flags.includes("OUT_OF_COVERAGE")) return OUT_OF_COVERAGE_RESULT;
  return TIER_CONFIG[tier];
}
