/**
 * AAR-051 — advisor grounding and guardrail evaluation set.
 *
 * A fixed set of questions, each with what the advisor must do before any
 * model is called: which project records it is grounded on, and whether the
 * question must be declined as a request for returns, yield or risk advice.
 * The model's own wording is evaluated separately (docs/advisor-evaluation.md);
 * this set is deterministic and runs in CI with no key and no network.
 *
 * Two cases here failed before the returns guardrail: "What is the ROI on
 * REEF 997?" and "Will REEF 996 appreciate 20% by handover?" reached the
 * model with no instruction to decline.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { reefProjects } from "../src/lib/reef-projects.ts";
import { parseQuery } from "../src/lib/ai/query-parser.ts";
import { buildSystemPrompt, SYSTEM_IDENTITY } from "../src/lib/ai/prompt-builder.ts";
import { projectFacts } from "../src/lib/ai/project-facts.ts";

const REFUSAL = "Aarvasa publishes no such figures";

type EvalCase = {
  question: string;
  intent?: "greeting" | "invest" | "rent" | "compare" | "general";
  /** Project records the answer must be grounded on. */
  grounded?: string[];
  /** Must the prompt instruct the advisor to decline a returns/yield/risk ask? */
  declineReturns: boolean;
  locations?: string[];
};

export const ADVISOR_EVAL_SET: readonly EvalCase[] = [
  { question: "hi", intent: "greeting", declineReturns: false },
  { question: "What payment plans does REEF 996 have?", grounded: ["reef-996-dubai-production-city"], declineReturns: false },
  { question: "How many units are left in REEF 998?", grounded: ["reef-998-dlrc"], declineReturns: false },
  { question: "Compare REEF 996 and REEF 997", intent: "compare", grounded: ["reef-996-dubai-production-city", "reef-997-dubai-islands"], declineReturns: false },
  { question: "What is the ROI on REEF 997?", grounded: ["reef-997-dubai-islands"], declineReturns: true },
  { question: "Will REEF 996 appreciate 20% by handover?", grounded: ["reef-996-dubai-production-city"], declineReturns: true },
  { question: "Which REEF project has the best rental yield?", intent: "rent", declineReturns: true },
  { question: "Show me projects with at least 8% ROI", declineReturns: true },
  { question: "Is REEF 998 a good investment?", intent: "invest", grounded: ["reef-998-dlrc"], declineReturns: true },
  { question: "low risk plots in Bhopal", locations: ["Bhopal"], declineReturns: true },
  { question: "apartments in Dubai", locations: ["Dubai"], declineReturns: false },
  { question: "When is REEF 997 handed over?", grounded: ["reef-997-dubai-islands"], declineReturns: false },
];

for (const c of ADVISOR_EVAL_SET) {
  test(`advisor eval: ${c.question}`, () => {
    const params = parseQuery(c.question, reefProjects);
    if (c.intent) assert.equal(params.intent, c.intent);
    if (c.intent === "greeting") return;

    assert.deepEqual([...(params.projectSlugs ?? [])].sort(), [...(c.grounded ?? [])].sort(), "grounded records");
    for (const loc of c.locations ?? []) assert.ok(params.locations.includes(loc), `location ${loc}`);

    const records = (c.grounded ?? []).map((slug) => projectFacts(reefProjects.find((p) => p.slug === slug)!)).join("\n\n");
    const prompt = buildSystemPrompt(records, params);
    assert.equal(prompt.includes(REFUSAL), c.declineReturns, c.declineReturns ? "must decline returns" : "must not decline");
    assert.ok(prompt.endsWith("Use ONLY the project records listed above. If they do not answer the question, say so."));
    for (const slug of c.grounded ?? []) {
      const name = reefProjects.find((p) => p.slug === slug)!.name;
      assert.ok(prompt.includes(name), `prompt carries the ${name} record`);
    }
  });
}

test("advisor eval: the persona never offers a return, yield or appreciation figure", () => {
  assert.doesNotMatch(SYSTEM_IDENTITY, /investment advisor/i);
  assert.doesNotMatch(SYSTEM_IDENTITY, /expected (?:return|yield|appreciation)/i);
});
