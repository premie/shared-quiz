import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  QUESTIONS,
  SEVERITY_QUALIFYING_OPTIONS,
  computeScore,
  TIER_CONFIG,
  OUT_OF_COVERAGE_RESULT,
  WORKPLACE_EXPOSURE_RESULT,
  computeFlags,
  getTier,
  resolveResultConfig,
} from "./questions";
import { computeResult } from "./calculator-logic";
import type { CalculatorInputs } from "./calculator-types";

const rentalAnswers = {
  property_type: "Apartment or rental home",
  state: "Colorado",
  noticed_when: "Within the last few months",
  injury: "Yes — I personally have symptoms",
  doctor: "Yes — I have medical records",
  notified: "Yes — in writing (I can show the email, text, or letter)",
  unit_access: "Yes — I still live there",
  evidence: ["Photos or videos of mold"],
};

describe("workplace mold qualifier copy", () => {
  it("flags Workplace or office as WORKPLACE_EXPOSURE", () => {
    const flags = computeFlags({
      ...rentalAnswers,
      property_type: "Workplace or office",
    });
    assert.ok(flags.includes("WORKPLACE_EXPOSURE"));
  });

  it("flags I-work-there unit access as WORKPLACE_EXPOSURE", () => {
    const flags = computeFlags({
      ...rentalAnswers,
      unit_access: "Yes — I work there (it's not my home)",
    });
    assert.ok(flags.includes("WORKPLACE_EXPOSURE"));
  });

  it("routes workplace to unlikely tier", () => {
    assert.equal(getTier(["WORKPLACE_EXPOSURE"], 10), "unlikely");
  });

  it("uses dedicated workplace result copy, not the generic unlikely line", () => {
    const result = resolveResultConfig(["WORKPLACE_EXPOSURE"], "unlikely");
    assert.equal(result, WORKPLACE_EXPOSURE_RESULT);
    assert.equal(result.title, "We Don't Handle Workplace Mold");
    assert.match(result.body, /not a case we take|will not be able to take the case/i);
    assert.match(result.body, /residential tenants/i);
    assert.notEqual(result.body, TIER_CONFIG.unlikely.body);
  });

  it("workplace copy wins over out-of-coverage copy", () => {
    const result = resolveResultConfig(
      ["WORKPLACE_EXPOSURE", "OUT_OF_COVERAGE"],
      "strong",
    );
    assert.equal(result, WORKPLACE_EXPOSURE_RESULT);
    assert.notEqual(result, OUT_OF_COVERAGE_RESULT);
  });

  it("keeps generic unlikely copy for other hard flags", () => {
    const result = resolveResultConfig(["HOMEOWNER_NO_LANDLORD"], "unlikely");
    assert.equal(result, TIER_CONFIG.unlikely);
  });

  it("states the workplace limit on the first question", () => {
    const q1 = QUESTIONS.find((q) => q.id === "property_type");
    assert.ok(q1?.sub);
    assert.match(q1.sub, /Workplace mold is not a case we take/i);
  });
});

function baseCalculatorInputs(
  overrides: Partial<CalculatorInputs> = {},
): CalculatorInputs {
  return {
    property_type: "rental",
    state: "Colorado",
    unit_access: "living-there",
    notice: "written",
    severity: "moderate",
    medical_treatment: "pcp",
    vulnerable: "none",
    inspection: "basic",
    documentation: "some",
    medical_records: "partial",
    samples: "stored",
    landlord_response: "ignored",
    retaliation: "none",
    admission: "none",
    past_medical_usd: 0,
    lost_wages_usd: 0,
    property_damage_usd: 0,
    ...overrides,
  };
}

describe("workplace mold calculator path", () => {
  it("does not produce a dollar estimate for workplace exposure", () => {
    const result = computeResult(
      baseCalculatorInputs({ property_type: "workplace" }),
    );
    assert.equal(result.type, "unlikely-case");
    if (result.type !== "unlikely-case") return;
    assert.equal(result.reason, "workplace");
    assert.equal(result.title, "We Don't Handle Workplace Mold");
    assert.match(result.message, /will not put a value/i);
    assert.match(result.message, /leave your info/i);
  });

  it("still estimates a covered rental", () => {
    const result = computeResult(baseCalculatorInputs());
    assert.equal(result.type, "estimate");
  });
});

describe("injury severity question (Elliot 2026-11-30)", () => {
  const q = QUESTIONS.find((x) => x.id === "injury_severity")!;

  it("asks it right after the doctor question", () => {
    const ids = QUESTIONS.map((x) => x.id);
    assert.equal(ids.indexOf("injury_severity"), ids.indexOf("doctor") + 1);
  });

  it("skips it when nobody has health symptoms", () => {
    assert.equal(q.skip!({ injury: "No health symptoms, property damage only" }), true);
    assert.equal(q.skip!({ injury: "Yes — I personally have symptoms" }), false);
  });

  it("only surgery or a death clears the threshold", () => {
    assert.deepEqual(
      [...SEVERITY_QUALIFYING_OPTIONS].sort(),
      ["Someone in the household passed away", "Surgery"],
    );
    for (const o of SEVERITY_QUALIFYING_OPTIONS) assert.ok(q.options!.includes(o));
    assert.equal(computeFlags({ ...rentalAnswers, injury_severity: ["Surgery"] }).includes("BELOW_INJURY_THRESHOLD"), false);
    assert.equal(
      computeFlags({ ...rentalAnswers, injury_severity: ["Doctor or specialist visits", "Someone in the household passed away"] })
        .includes("BELOW_INJURY_THRESHOLD"),
      false,
    );
    assert.ok(
      computeFlags({ ...rentalAnswers, injury_severity: ["An overnight hospital stay"] }).includes("BELOW_INJURY_THRESHOLD"),
    );
  });

  it("sends a below answer to the unlikely screen, without naming injuries (Jon 2026-11-30)", () => {
    const below = computeFlags({ ...rentalAnswers, injury_severity: ["Doctor or specialist visits"] });
    const tier = getTier(below, computeScore(below));
    assert.equal(tier, "unlikely");
    const screen = resolveResultConfig(below, tier);
    assert.equal(screen, TIER_CONFIG.unlikely);
    assert.doesNotMatch(screen.body, /injur|symptom|surg|medical|serious|significant/i);
  });

  it("leaves a surgical case where the rest of the answers put it", () => {
    const base = computeFlags(rentalAnswers);
    const surgical = computeFlags({ ...rentalAnswers, injury_severity: ["Surgery"] });
    assert.equal(computeScore(surgical), computeScore(base));
    assert.equal(getTier(surgical, computeScore(surgical)), getTier(base, computeScore(base)));
  });

  it("reads as medical history, not a screen", () => {
    const copy = [q.text, q.sub, ...(q.options || [])].join(" ");
    assert.doesNotMatch(copy, /qualif|threshold|eligib|serious enough|significant|strong case|decline/i);
  });
});

describe("calculator non-surgical discount (Jon 2026-11-30)", () => {
  // Base inputs: moderate tier ($50k to $150k), no multipliers fire.
  it("halves the tier range when nobody had surgery and nobody died", () => {
    const surgical = computeResult(baseCalculatorInputs({ medical_treatment: "surgery" }));
    const pcp = computeResult(baseCalculatorInputs({ medical_treatment: "pcp" }));
    assert.equal(surgical.type, "estimate");
    assert.equal(pcp.type, "estimate");
    if (surgical.type !== "estimate" || pcp.type !== "estimate") return;
    assert.deepEqual(surgical.range, { low: 50_000, high: 150_000 });
    assert.deepEqual(pcp.range, { low: 25_000, high: 75_000 });
    assert.ok(pcp.multipliers.some((m) => m.percent === -50));
    assert.ok(pcp.breakdown.some((b) => /No surgery or wrongful death/.test(b.label)));
  });

  it("does not discount a death in the household", () => {
    const death = computeResult(baseCalculatorInputs({ medical_treatment: "death" }));
    if (death.type !== "estimate") return assert.fail("expected an estimate");
    assert.deepEqual(death.range, { low: 50_000, high: 150_000 });
    assert.ok(!death.multipliers.some((m) => m.percent === -50));
  });

  for (const t of ["none", "pcp", "specialist", "hospitalized", "ongoing"] as const) {
    it(`discounts ${t}`, () => {
      const r = computeResult(baseCalculatorInputs({ medical_treatment: t }));
      if (r.type !== "estimate") return assert.fail("expected an estimate");
      assert.ok(r.multipliers.some((m) => /No surgery/.test(m.label)));
    });
  }

  it("stacks with the other factors instead of being absorbed by the clamp", () => {
    // Retaliation +20, admission +10, Phase 1 +15, explicit records +10,
    // cosmetic +10, vulnerable +15 = +80, clamped to +70.
    const strong = baseCalculatorInputs({
      retaliation: "eviction", admission: "email-text", inspection: "phase1",
      medical_records: "explicit", landlord_response: "cosmetic", vulnerable: "child",
    });
    const surgical = computeResult({ ...strong, medical_treatment: "surgery" });
    const pcp = computeResult({ ...strong, medical_treatment: "pcp" });
    if (surgical.type !== "estimate" || pcp.type !== "estimate") return assert.fail("expected estimates");
    assert.deepEqual(surgical.range, { low: 85_000, high: 255_000 });
    assert.deepEqual(pcp.range, { low: 45_000, high: 130_000 });
  });

  it("leaves typed-in economic damages at face value", () => {
    const pcp = computeResult(baseCalculatorInputs({ medical_treatment: "pcp", past_medical_usd: 20_000 }));
    if (pcp.type !== "estimate") return assert.fail("expected an estimate");
    assert.deepEqual(pcp.range, { low: 45_000, high: 95_000 });
  });
});
