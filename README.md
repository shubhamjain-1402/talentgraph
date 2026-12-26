# TalentGraph

A knowledge-graph agent over hiring documents, built for **India AI Open Round 2**
(AI Engineer track). TalentGraph ingests resumes, job descriptions, interview notes
and a skill taxonomy, extracts typed entities and relations into a persistent graph,
and answers questions with a **visible agentic multi-step loop** — planning, tool
calls, inspection and revision — grounded in **citations and graph paths**. When the
corpus cannot support an answer, it explicitly says **“insufficient evidence”**
instead of guessing.

> **Demo data notice:** every person, company, project and interview outcome in the
> seeded corpus is **fictional**, written for this project. There is no real
> candidate data, no API key, no payment and no network call: the whole app is
> dependency-free static HTML/CSS/JavaScript that runs locally in the browser and
> deploys as-is to GitHub Pages.

Contact: shubhamjain151983@gmail.com

## Live demo / run it

- **Live:** deployed on GitHub Pages from this repository (see the submission's live link).
- **Locally:** any static server works, e.g.

  ```bash
  python3 -m http.server 8000
  # open http://localhost:8000
  ```

  Opening `index.html` directly from disk also works in most browsers.
- **Tests:** `node --test tests/engine.test.js` (13 tests, no dependencies).
- **Evaluation:** `node eval.js` (18 questions, prints per-question results and metrics).

## What it does (brief must-haves → where they live)

| Requirement | Implementation |
| --- | --- |
| Ingestion of ≥2 document types, upload + seeded corpus, parse/chunk | Seeded corpus in `data.js`: 8 resumes, 4 job descriptions, 4 interview notes, 1 skill taxonomy (17 documents). Upload `.txt` / `.md` / `.json` in the UI; `parseUploadedDocument` + `chunkDocument` in `engine.js` parse, type and chunk (line-aware chunks keep structured fields intact for citation), then re-extract into the graph. |
| Typed entity/relation extraction | Entities: `Candidate`, `Company`, `Role`, `Skill`, `Project`, `Certification`. Relations: `worked_at`, `has_skill`, `requires`, `adjacent_to`, `interviewed_for`, derived `similar_to` (plus `built`, `has_certification`, `holds_role`). Every edge stores its source document id and the exact evidence line. |
| Persistent graph store | `GraphStore` in `engine.js` with adjacency queries, BFS path finding, and JSON `serialize()` / `deserialize()`. The UI persists the serialised graph in browser `localStorage`, so uploads survive reloads; Reset restores the seeded corpus. Persistence round-trip is unit-tested. |
| Hybrid graph + vector retrieval with justification | TF-IDF cosine vector search over document chunks (`VectorIndex`) combined with graph-neighbourhood traversal of entities mentioned in the question (`hybridRetrieve`). Every hit carries a justification string (matched terms + score, or the graph relation used). |
| Visible agentic multi-step loop | `runAgent` plans (intent classification + decomposition), calls tools (`graph_query`, `vector_search`, `doc_lookup`), **inspects** results, and **revises** when they are empty/weak: drops the project filter, expands skills via `adjacent_to`, falls back to document search. The full trace is rendered in the UI. It is not single-shot RAG. |
| Grounded citations + graph paths, insufficient evidence | Answers cite source documents with quoted evidence lines and list readable graph paths (e.g. `Aarav Mehta —has_skill→ Python`). Unsupported questions return an explicit insufficient-evidence answer. |
| Evaluation ≥15 questions with expected answers + metric | `eval.js`: 18 questions with expected substrings (two must return insufficient evidence). Metric: containment accuracy + citation coverage. Runnable in Node and from the UI. |
| Live UI: ask / answer / citations / subgraph | `index.html` + `app.js`: question box with presets, answer panel, citations, graph paths, SVG subgraph coloured by entity type, agent trace, ingestion panel, eval panel. |
| Observability | Every planner/tool/inspect step records its arguments, rationale, result summary and latency in milliseconds; total answer latency is shown. Eval rows report citations, tool-call count and latency per question. |

## Architecture

```
data.js    Seeded fictional corpus (17 documents, 4 types)
engine.js  Pure logic, shared by browser + Node (UMD, zero dependencies)
             ingest/chunk -> extract -> GraphStore -> VectorIndex (TF-IDF)
             -> hybridRetrieve -> runAgent (plan/act/inspect/revise/answer)
             -> runEval
eval.js    18-question eval set + Node runner (`node eval.js`)
app.js     UI wiring only: render stats/answer/citations/subgraph/trace,
           upload handling, localStorage persistence, eval panel
index.html Page structure        styles.css  Styling (no framework)
tests/engine.test.js  13 Node tests over the same engine the UI runs
```

The key design choice is that **the browser UI, the tests and the eval harness all
execute the identical `engine.js`**. There is no separate “demo logic”: what the
walkthrough shows is exactly what `node --test` and `node eval.js` verify.

### Agent loop in detail

1. **Plan.** `classifyIntent` recognises question shapes — candidates with skills
   X+Y who shipped Z, alumni interview pass rate, adjacent skills, similar
   candidates, role fit, general — and `mentionedEntities` finds named graph
   entities (word-boundary, longest-match, so “SQL” is not detected inside
   “PostgreSQL” and “Machine Learning Engineer” beats “Machine Learning”).
2. **Act.** Tools are called one at a time and timed:
   `graph_query` (typed patterns over edges), `vector_search` (TF-IDF over chunks),
   `doc_lookup` (fetch a source document).
3. **Inspect & revise.** Empty or weak results trigger visible revisions: drop the
   shipped-project filter, expand each skill to taxonomy-adjacent skills, retry
   vector search broader, or check documents before concluding.
4. **Answer.** Synthesis uses only tool results. Role fit scores exact required
   skills as 1 and adjacent-skill cover as 0.5, then verifies against the JD text.
   Alumni pass rate counts only recorded `interviewed_for` outcomes. If nothing
   supports an answer, the result is an explicit insufficient-evidence response.

### Design decisions and honest limitations

- **Rule-based extraction, deliberately.** Documents use a documented
  `Key: value` convention, so extraction is deterministic, explainable and every
  edge can quote its evidence line. The trade-off: free-form prose resumes without
  those fields will extract little. An LLM extractor could replace
  `extractFromDocument` behind the same interface; it was not used because the
  brief rewards explainable code and the app must run with no API keys.
- **TF-IDF instead of embeddings.** Vector retrieval is real TF-IDF cosine over
  chunks — inspectable matched terms, zero dependencies, works offline. It will
  miss pure-synonym matches that embeddings would catch; the graph side
  (adjacent skills, typed relations) compensates for the hiring-domain queries.
- **`similar_to` is derived, not stated:** candidates sharing ≥2 skills, with the
  shared skills recorded as the edge evidence and labelled `derived`.
- **Fictional corpus.** Names, companies and outcomes are invented demo data,
  labelled as such in the UI, `data.js` and here. Metrics below measure the
  engine against this corpus, not real-world hiring accuracy.
- **Persistence scope.** `localStorage` persistence is per-browser. The
  serialised JSON format is the same one a server/NetworkX store would consume.

## Results (measured, reproducible)

Seeded corpus graph: **17 documents** (8 resumes, 4 job descriptions,
4 interview notes, 1 taxonomy), **22 chunks**, **70 nodes**
(8 Candidate, 8 Company, 6 Role, 24 Skill, 16 Project, 8 Certification),
**175 edges**.

Evaluation (`node eval.js`, 18 questions):

```
Accuracy: 18/18 = 100.0% | Citation coverage: 100.0%
```

Per-question detail (expected answer, citations, tool calls, latency) is printed by
`node eval.js` and shown in the UI eval panel. Two of the 18 questions ask about
facts absent from the corpus (a company with no alumni, skills nobody has) and
pass only by returning insufficient evidence. Typical answer latency is under
5 ms locally; exact timings vary by machine and are reported per run, not claimed
as a benchmark.

Tests (`node --test tests/engine.test.js`): **13/13 passing**, covering ingestion
and upload parsing (txt/md/JSON), typed extraction, persistence round-trip, hybrid
retrieval justification, multi-step agent trace with revision, citations/paths,
pass-rate computation, role-fit ranking, insufficient-evidence behaviour,
re-extraction after upload, and the eval metric end to end.

## Example questions to try

- “Which candidates have Python and PostgreSQL and shipped payments projects?”
  → Aarav Mehta, with citations and `has_skill` / `built` paths.
- “What is the interview pass rate for FinEdge Labs alumni?”
  → 1 of 2 recorded interviews passed (50%), from `worked_at` + `interviewed_for`.
- “Which skills are adjacent to Docker?” → Kubernetes, plus who already holds it.
- “Who is the best fit for the Backend Engineer role?”
  → ranked coverage against the JD's `requires` edges, adjacent cover credited.
- “Which candidates are similar to Aarav Mehta?” → derived `similar_to` neighbours
  with shared skills.
- “What is the interview pass rate for Google alumni?”
  → insufficient evidence (no such company/alumni in the corpus) — by design.
- Upload a resume `.txt` with the documented fields, then re-ask: the new candidate
  is extracted, persisted and immediately queryable.

## Walkthrough guide (20-minute explanation)

1. **Problem (2 min).** Hiring knowledge is scattered across resumes, JDs and
   interview notes. Keyword search cannot answer relational questions (“alumni of
   X who passed”, “fits this role”, “adjacent skills”) or prove its answers.
   TalentGraph turns the documents into a typed graph and answers with evidence.
2. **Ingestion & extraction (4 min).** Show the corpus stats and document list.
   Explain chunking, the `Key: value` convention, typed entities/relations, and
   that every edge carries source doc + evidence line. Upload a small resume live
   and show node/edge counts change and persist after reload.
3. **Hybrid retrieval (3 min).** TF-IDF vector hits over chunks plus graph
   neighbourhood of mentioned entities, each with a justification. Mention the
   word-boundary entity matching (“SQL” ⊄ “PostgreSQL”) as a correctness detail.
4. **Agent loop (5 min).** Ask the Python+PostgreSQL+payments question; walk the
   trace: planner → `graph_query` → answer with citations/paths/subgraph. Then ask
   a question that forces revision (e.g. Python + Kubernetes + shipped payments)
   and show inspect-and-revise broadening via adjacent skills. Contrast with
   single-shot RAG: the agent checks its own results before answering.
5. **Grounding & refusal (3 min).** Show citations quoting evidence lines and the
   graph paths. Ask the Google alumni question: insufficient evidence, no guess.
   Explain pass-rate and role-fit scoring rules and that they use only recorded
   edges.
6. **Evaluation (3 min).** Run the eval panel (or `node eval.js`): 18 questions,
   expected answers, 18/18 containment accuracy, 100% citation coverage, including
   two refusal cases. Note the honest limits: fictional corpus, rule-based
   extraction, TF-IDF vs embeddings, and how each would be upgraded
   (LLM extractor behind the same interface, embedding index, server graph store)
   without changing the agent/citation design.

## Repository layout

```
index.html            Live UI
styles.css            Styling
app.js                UI wiring + localStorage persistence
engine.js             Ingestion, extraction, graph, retrieval, agent, eval
data.js               Seeded fictional corpus
eval.js               Eval set (18 Qs) + Node runner
tests/engine.test.js  13 tests (node --test)
README.md             This file
```
