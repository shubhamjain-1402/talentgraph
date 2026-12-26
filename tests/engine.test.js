"use strict";
/* TalentGraph engine tests — run with: node --test tests/ */
const test = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../engine.js");
const data = require("../data.js");
const { evalSet } = require("../eval.js");

function freshStore() {
  return engine.buildGraph(data.documents);
}

test("seeded corpus spans at least two document types and is labelled fictional", () => {
  assert.equal(data.fictional, true);
  const types = new Set(data.documents.map((d) => d.type));
  assert.ok(types.has("resume"));
  assert.ok(types.has("job_description"));
  assert.ok(types.has("interview_note"));
  assert.ok(types.has("taxonomy"));
  assert.equal(data.documents.filter((d) => d.type === "resume").length, 8);
});

test("ingestion chunks documents and keeps source ids", () => {
  const chunks = engine.chunkDocument(data.documents[0]);
  assert.ok(chunks.length >= 1);
  assert.equal(chunks[0].docId, data.documents[0].id);
  assert.match(chunks[0].id, /#chunk-0$/);
});

test("uploaded text, markdown and JSON documents are parsed and typed", () => {
  const txt = engine.parseUploadedDocument("new-resume.txt",
    "Candidate: Test Person\nWorked at: ExampleCo\nSkills: Python, SQL");
  assert.equal(txt.type, "resume");
  const jd = engine.parseUploadedDocument("role.md",
    "Role: Backend Engineer\nCompany: ExampleCo\nRequires: Python, Redis");
  assert.equal(jd.type, "job_description");
  const json = engine.parseUploadedDocument("cand.json", JSON.stringify({
    candidate: "Json Person", skills: ["Go", "SQL"],
    projects: ["ToolX — shipped a CLI tool"]
  }));
  assert.match(json.text, /Candidate: Json Person/);
  assert.match(json.text, /Skills: Go, SQL/);
});

test("extraction produces all typed entities and core relations", () => {
  const store = freshStore();
  const stats = store.stats();
  for (const type of engine.ENTITY_TYPES) {
    assert.ok(stats.nodesByType[type] > 0, "missing entity type " + type);
  }
  const relations = new Set(store.edges.map((e) => e.relation));
  for (const rel of ["worked_at", "has_skill", "requires", "adjacent_to", "interviewed_for", "similar_to"]) {
    assert.ok(relations.has(rel), "missing relation " + rel);
  }
  // Every non-derived edge cites a real source document and evidence line.
  for (const edge of store.edges) {
    if (edge.sourceDoc === "derived") continue;
    assert.ok(store.documents.has(edge.sourceDoc), "edge without source doc");
    assert.ok(edge.evidence.length > 0, "edge without evidence");
  }
});

test("graph persistence serialises and restores identically", () => {
  const store = freshStore();
  const restored = engine.GraphStore.deserialize(store.serialize());
  assert.deepEqual(restored.stats(), store.stats());
  assert.equal(restored.edges.length, store.edges.length);
  const aarav = restored.findNodeByName("Aarav Mehta", "Candidate");
  assert.ok(aarav);
  assert.ok(restored.outEdges(aarav.id, "worked_at").length >= 1);
});

test("hybrid retrieval returns justified vector and graph hits", () => {
  const store = freshStore();
  const index = new engine.VectorIndex(store.chunks);
  const hybrid = engine.hybridRetrieve(store, index,
    "Which candidates have Python and PostgreSQL?", 5);
  assert.ok(hybrid.vectorHits.length > 0);
  assert.ok(hybrid.graphHits.length > 0);
  for (const hit of [...hybrid.vectorHits, ...hybrid.graphHits]) {
    assert.ok(hit.justification.length > 0, "hit without justification");
    assert.ok(hit.docId, "hit without source doc");
  }
  // "SQL" must not be detected inside "PostgreSQL".
  const names = hybrid.entities.map((e) => e.name);
  assert.ok(names.includes("PostgreSQL"));
  assert.ok(!names.includes("SQL"));
});

test("agent loop is multi-step: plan, tool calls, inspect/revise", () => {
  const store = freshStore();
  const out = engine.runAgent(store,
    "Which candidates have Python and PostgreSQL and shipped payments projects?");
  assert.match(out.answer, /Aarav Mehta/);
  assert.equal(out.trace[0].tool, "planner");
  const toolCalls = out.trace.filter((t) => t.tool !== "planner");
  assert.ok(toolCalls.length >= 1);
  for (const step of out.trace) {
    assert.ok("latencyMs" in step, "trace step without latency");
    assert.ok(step.why.length > 0, "trace step without rationale");
  }
  // A question that needs revision shows the inspect_and_revise step.
  const revised = engine.runAgent(store,
    "Which candidates have Python and Kubernetes and shipped payments projects?");
  assert.ok(revised.trace.some((t) => t.tool === "inspect_and_revise"));
  assert.ok(revised.trace.filter((t) => t.tool === "graph_query").length >= 2);
});

test("answers carry citations and graph paths", () => {
  const store = freshStore();
  const out = engine.runAgent(store, "Who has Python and NLP?");
  assert.match(out.answer, /Priya Nair/);
  assert.ok(out.citations.length > 0);
  for (const c of out.citations) {
    assert.ok(store.documents.has(c.docId) || c.docId === "derived");
    assert.ok(c.evidence.length > 0);
  }
  assert.ok(out.paths.some((p) => p.includes("has_skill")));
  assert.ok(out.subgraph.nodes.length > 0);
  assert.ok(out.subgraph.edges.length > 0);
});

test("alumni pass rate is computed from recorded interviews only", () => {
  const store = freshStore();
  const out = engine.runAgent(store,
    "What is the interview pass rate for FinEdge Labs alumni?");
  assert.match(out.answer, /1 of 2/);
  assert.match(out.answer, /50%/);
});

test("role fit ranks by required-skill coverage with adjacent credit", () => {
  const store = freshStore();
  const out = engine.runAgent(store, "Who is the best fit for the Backend Engineer role?");
  assert.match(out.answer, /Aarav Mehta/);
  assert.match(out.answer, /4\/4/);
});

test("unknown facts produce insufficient evidence, not a guess", () => {
  const store = freshStore();
  const out = engine.runAgent(store,
    "What is the interview pass rate for Google alumni?");
  assert.equal(out.insufficient, true);
  assert.match(out.answer, /Insufficient evidence/);
  const out2 = engine.runAgent(store,
    "Which candidates have Rust and Haskell?");
  assert.equal(out2.insufficient, true);
});

test("uploaded document re-extracts into the graph", () => {
  const store = freshStore();
  const before = store.stats().nodes;
  const doc = engine.parseUploadedDocument("zoe.txt", [
    "Candidate: Zoe Khan",
    "Worked at: ExampleCo",
    "Role: Backend Engineer",
    "Skills: Python, PostgreSQL, Redis, Docker",
    "Projects: PayLite — shipped a payments API for small merchants.",
    "Certifications: Example Cloud Certificate"
  ].join("\n"));
  store.addDocument(doc);
  store.deriveSimilarCandidates(2);
  assert.ok(store.stats().nodes > before);
  const out = engine.runAgent(store,
    "Which candidates have Python and PostgreSQL and shipped payments projects?");
  assert.match(out.answer, /Zoe Khan/);
  assert.match(out.answer, /Aarav Mehta/);
});

test("eval set has 15+ questions and the metric runs end to end", () => {
  assert.ok(evalSet.length >= 15);
  for (const c of evalSet) {
    assert.ok(c.question.length > 0);
    assert.ok(c.expectedInsufficient || (c.expected && c.expected.length > 0));
  }
  const report = engine.runEval(freshStore(), evalSet);
  assert.equal(report.total, evalSet.length);
  assert.ok(report.accuracy >= 0 && report.accuracy <= 1);
  assert.ok(report.citationCoverage >= 0 && report.citationCoverage <= 1);
  assert.equal(report.passed, report.total,
    "failing: " + report.rows.filter((r) => !r.pass).map((r) => r.id).join(", "));
});
