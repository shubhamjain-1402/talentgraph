/*
 * TalentGraph evaluation set — 18 questions with expected answers.
 *
 * Metric: containment accuracy (every expected substring must appear in
 * the answer, case-insensitive) plus citation coverage. Two questions
 * deliberately ask about facts absent from the fictional corpus; the
 * correct behaviour there is an explicit "insufficient evidence".
 *
 * Run:  node eval.js        (prints per-question results + metrics)
 * The browser UI runs the same set through the same engine code.
 */
(function (root, factory) {
  const evalModule = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = evalModule;
  root.TalentGraphEval = evalModule;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const evalSet = [
    { id: "E01", question: "Which candidates have Python and PostgreSQL and shipped payments projects?", expected: ["Aarav Mehta"] },
    { id: "E02", question: "Who has Python and NLP?", expected: ["Priya Nair", "Ananya Iyer"] },
    { id: "E03", question: "Find candidates with Kubernetes and Docker", expected: ["Vikram Reddy"] },
    { id: "E04", question: "Which candidates have SQL and Spark?", expected: ["Sneha Kulkarni", "Meera Joshi"] },
    { id: "E05", question: "What is the interview pass rate for FinEdge Labs alumni?", expected: ["1 of 2", "50%"] },
    { id: "E06", question: "What is the pass rate for HealthKart Systems alumni?", expected: ["1 of 1", "100%"] },
    { id: "E07", question: "Which skills are adjacent to Docker?", expected: ["Kubernetes"] },
    { id: "E08", question: "Show adjacent skills for PyTorch", expected: ["TensorFlow", "Machine Learning"] },
    { id: "E09", question: "Which skills are adjacent to PostgreSQL?", expected: ["SQL", "Redis"] },
    { id: "E10", question: "Who is the best fit for the Backend Engineer role?", expected: ["Aarav Mehta", "4/4"] },
    { id: "E11", question: "Who fits the Machine Learning Engineer role best?", expected: ["Priya Nair"] },
    { id: "E12", question: "Shortlist candidates for the Data Engineer role", expected: ["Sneha Kulkarni"] },
    { id: "E13", question: "Who should we shortlist for the DevOps Engineer role?", expected: ["Vikram Reddy"] },
    { id: "E14", question: "Which candidates are similar to Aarav Mehta?", expected: ["Rohan Sharma"] },
    { id: "E15", question: "Find candidates with React and Node.js", expected: ["Kabir Singh"] },
    { id: "E16", question: "Who has Python and Redis?", expected: ["Aarav Mehta", "Ananya Iyer"] },
    { id: "E17", question: "What is the interview pass rate for Google alumni?", expectedInsufficient: true },
    { id: "E18", question: "Which candidates have Rust and Haskell and shipped blockchain projects?", expectedInsufficient: true }
  ];

  return { evalSet };
});

// Node entry point: `node eval.js`
if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  const engine = require("./engine.js");
  const data = require("./data.js");
  const { evalSet } = require("./eval.js");
  const store = engine.buildGraph(data.documents);
  const report = engine.runEval(store, evalSet);
  console.log("TalentGraph eval — " + report.total + " questions over the seeded fictional corpus");
  console.log("Graph: " + JSON.stringify(store.stats()));
  for (const row of report.rows) {
    console.log(
      (row.pass ? "PASS" : "FAIL") + " " + row.id +
      " | expected: " + row.expected +
      " | citations: " + row.citations +
      " | tool calls: " + row.toolCalls +
      " | " + row.latencyMs + " ms"
    );
    if (!row.pass) console.log("     answer was: " + row.answer.replace(/\n/g, " / "));
  }
  console.log(
    "Accuracy: " + report.passed + "/" + report.total +
    " = " + (report.accuracy * 100).toFixed(1) + "%" +
    " | Citation coverage: " + (report.citationCoverage * 100).toFixed(1) + "%"
  );
  process.exit(report.passed === report.total ? 0 : 1);
}
