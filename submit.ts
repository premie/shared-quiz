import type { Answers, CaseQualifierConfig, Tier } from "./types";
import { STATE_CODES } from "./questions";
import { isCoveredState } from "./us-states";
import { captureAttribution } from "./attribution";
import { deliverLead } from "./deliver";

export interface ContactData {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  unitAddress: string;
  city: string;
  notes: string;
}

export interface SubmitArgs {
  config: CaseQualifierConfig;
  answers: Answers;
  contact: ContactData;
  consentShare: boolean;
  tier: Tier;
  score: number;
  flags: string[];
  /** Only sent when the site opted into Turnstile (config.turnstileSiteKey). */
  captchaToken?: string;
  honeypot?: string;
  /** Lead qualifier token from a pre-filled link (config.prefillUrl only). */
  qualifierToken?: string | null;
}

export async function submitLead({
  config,
  answers,
  contact,
  consentShare,
  tier,
  score,
  flags,
  captchaToken,
  honeypot,
  qualifierToken,
}: SubmitArgs): Promise<void> {
  const descLines = [
    `Tier: ${tier} (score ${score}/10)`,
    flags.length > 0 ? `Flags: ${flags.join(", ")}` : "Flags: None",
    `Consent to share with expert: ${consentShare ? "Yes" : "No"}`,
    "",
    `Property: ${answers.property_type || "—"}`,
    `State: ${answers.state || "—"}`,
    `Contaminated unit address: ${contact.unitAddress.trim() || "—"}`,
    `Timeline: ${answers.noticed_when || "—"}`,
    `Health injury: ${answers.injury || "—"}`,
    answers.doctor ? `Seen doctor: ${answers.doctor}` : null,
    Array.isArray(answers.injury_severity) && answers.injury_severity.length
      ? `Medical care needed: ${answers.injury_severity.join(", ")}`
      : null,
    `Notified party: ${answers.notified || "—"}`,
    answers.notice_method ? `Notice method: ${answers.notice_method}` : null,
    answers.notice_date ? `Notice date (approx): ${answers.notice_date}` : null,
    answers.notice_excerpt
      ? `Pasted notice text: ${answers.notice_excerpt}`
      : null,
    answers.response ? `Response: ${answers.response}` : null,
    `Unit access: ${answers.unit_access || "—"}`,
    answers.unit_access_loss_date
      ? `Unit access loss date: ${answers.unit_access_loss_date}`
      : null,
    `Evidence: ${
      Array.isArray(answers.evidence)
        ? answers.evidence.join(", ")
        : answers.evidence || "—"
    }`,
    contact.notes ? `\nAdditional notes: ${contact.notes}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const stateCode = STATE_CODES[answers.state as string] || null;

  const fullName = `${contact.firstName.trim()} ${contact.lastName.trim()}`
    .replace(/\s+/g, " ")
    .trim();
  // os-conduit receives city + state as separate fields and composes the
  // "Brighton, CO" location line in its lead notification.
  const cityClean = contact.city.trim();

  const searchParams =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : null;

  const sharedMeta = {
    submitted_at: new Date().toISOString(),
    landing_page:
      typeof window !== "undefined" ? window.location.pathname : "",
    referrer:
      typeof document !== "undefined" ? document.referrer || "(direct)" : "",
    page_url: typeof window !== "undefined" ? window.location.href : "",
    utm_source: searchParams?.get("utm_source") || "",
    utm_medium: searchParams?.get("utm_medium") || "",
    utm_campaign: searchParams?.get("utm_campaign") || "",
    utm_content: searchParams?.get("utm_content") || "",
    // Paid-ads click IDs (gclid/…) + GA4 client_id — for offline conversion
    // import and server-side Measurement Protocol session join.
    ...captureAttribution(),
  };

  const conduitPayload = {
    name: fullName,
    first_name: contact.firstName.trim(),
    last_name: contact.lastName.trim(),
    phone: contact.phone,
    email: contact.email,
    address: contact.unitAddress.trim(),
    property_address: contact.unitAddress.trim(),
    contaminated_unit_address: contact.unitAddress.trim(),
    city: cityClean,
    state: stateCode,
    practice_area: "mold",
    injury_type: "mold_exposure",
    // True when the property is outside AZ/CA/CO/KS — a captured referral lead,
    // not a lost one. Staff route these to local counsel (or associate in).
    out_of_coverage: !isCoveredState(answers.state as string),
    description: descLines,
    unit_access: answers.unit_access || null,
    // Top level as well as in quiz_answers: os-conduit's injury-threshold
    // detector reads either.
    injury_severity: Array.isArray(answers.injury_severity) ? answers.injury_severity : null,
    unit_access_loss_date: answers.unit_access_loss_date || null,
    campaign: config.campaign,
    ...sharedMeta,
    quiz_answers: answers,
    tier,
    priority_score: score,
    flags,
    consent_expert_share: consentShare,
    ...(config.turnstileSiteKey
      ? { captchaToken: captchaToken || "", honeypot: honeypot || "" }
      : {}),
    // Binds the submission to the lead the pre-filled link was minted for.
    ...(config.prefillUrl && qualifierToken ? { qualifier_token: qualifierToken } : {}),
  };

  // Deliver to the single central receiver via the shared hardened path.
  // Throws on final failure so the caller shows a real fallback (see deliver.ts).
  // A single-use captcha token gets exactly one attempt: after a timeout or 5xx
  // the relay may already have spent it, so a retry could only fail. The UI
  // remounts the widget on failure and the next submit carries a fresh token.
  await deliverLead(
    config.conduitWebhookUrl,
    conduitPayload,
    captchaToken ? { maxAttempts: 1 } : {},
  );
}
