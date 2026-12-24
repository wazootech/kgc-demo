import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createMemoryWorldsSdk } from "@wazootech/worlds-sdk/memory";
import { runScenario, SEED_URL } from "../src/scenario.ts";
import { runValidation } from "../src/validate.ts";

test("seed World loads 28 quads", async () => {
  const result = await runScenario();
  assert.deepStrictEqual(result.importedQuads, 28);
});

test("answer A1 traces to its source facts", async () => {
  const result = await runScenario();
  const answer = result.answersBefore.find((entry) => entry.id === "A1");
  assert.ok(answer !== undefined);
  assert.deepStrictEqual(answer.answer, "Yes, verified compatible at 144 Hz.");
  assert.deepStrictEqual(
    answer.claim,
    "https://demo.wazoo.dev/kgc2027#ClaimC1",
  );
  assert.deepStrictEqual(
    answer.source,
    "https://demo.wazoo.dev/kgc2027/sources/lab-test-2026-10-14",
  );
  assert.deepStrictEqual(answer.validUntil, "2027-01-31");
  assert.deepStrictEqual(answer.testReference, "LAB-2026-10-14-07");
});

test("seed claims pass all validation checks", async () => {
  const result = await runScenario();
  // One ASK per rule (V1–V4), each covering all claims in the World.
  assert.deepStrictEqual(result.validationSeed.length, 4);
  assert.ok(result.validationSeed.every((check) => check.outcome === "pass"));
});

test("candidate C2 is rejected and never imported", async () => {
  const result = await runScenario();
  assert.deepStrictEqual(result.candidateRejected, true);
  const violations = result.validationCandidate
    .filter((check) => check.outcome === "violation")
    .map((check) => check.id);
  assert.deepStrictEqual(violations, ["V1", "V2"]);
  // The World still holds only the seed quads minus the retraction.
  assert.deepStrictEqual(result.quadsAfterRetraction, 21);
});

test("retraction removes C1 and changes only A1", async () => {
  const result = await runScenario();
  assert.deepStrictEqual(result.retraction.quadsDeleted, 7);
  assert.deepStrictEqual(result.retraction.answersAffected, ["A1"]);
  const afterA1 = result.answersAfter.find((entry) => entry.id === "A1");
  const afterA2 = result.answersAfter.find((entry) => entry.id === "A2");
  assert.deepStrictEqual(
    afterA1?.answer,
    "No verified compatibility on record.",
  );
  assert.deepStrictEqual(afterA1?.claim, null);
  assert.deepStrictEqual(afterA2?.answer, "Yes, verified compatible.");
  assert.deepStrictEqual(
    afterA2?.claim,
    "https://demo.wazoo.dev/kgc2027#ClaimC3",
  );
});

test("each rule rejects a seed that breaks it", async () => {
  const seed = await readFile(SEED_URL, "utf8");
  // Each edit breaks claim C3 in one way.
  const edits: [rule: string, from: string, to: string][] = [
    ["V1", "sources/vendor-spec-halo-2026-07", "sources/forum-post-8841"],
    ["V2", 'schema:expires "2027-06-30"^^xsd:date ;', ""],
    ["V3", "2027-06-30", "2026-11-05"],
    ["V4", "schema:about ex:Beacon27Monitor", "schema:about ex:Unknown"],
    ["V4", "ex:object ex:HaloDock", "ex:object ex:Unknown"],
  ];
  for (const [rule, from, to] of edits) {
    const data = seed.replace(from, to);
    assert.notStrictEqual(data, seed);
    const sdk = createMemoryWorldsSdk();
    await sdk.import({
      source: { kind: "serialized", data, contentType: "text/turtle" },
    });
    const results = await runValidation((query) => sdk.sparql({ query }));
    const violations = results
      .filter((check) => check.outcome === "violation")
      .map((check) => check.id);
    assert.deepStrictEqual(violations, [rule]);
  }
});
