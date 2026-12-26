/*
 * TalentGraph UI wiring. All reasoning lives in engine.js (shared with
 * Node tests/eval); this file only renders state and handles events.
 * The graph persists in localStorage so uploads survive reloads.
 */
(function () {
  "use strict";

  var engine = window.TalentGraphEngine;
  var data = window.TalentGraphData;
  var evalSet = window.TalentGraphEval.evalSet;
  var STORAGE_KEY = "talentgraph-graph-v1";

  var PRESETS = [
    "Which candidates have Python and PostgreSQL and shipped payments projects?",
    "What is the interview pass rate for FinEdge Labs alumni?",
    "Which skills are adjacent to Docker?",
    "Who is the best fit for the Backend Engineer role?",
    "Which candidates are similar to Aarav Mehta?",
    "Who has Python and NLP?",
    "What is the interview pass rate for Google alumni?"
  ];

  var TYPE_COLORS = {
    Candidate: "#5ea8ff", Company: "#ffb454", Role: "#c792ff",
    Skill: "#37d99a", Project: "#ff7ab6", Certification: "#ffd166",
    Unknown: "#9aa7c2"
  };

  var store = loadStore();

  function loadStore() {
    try {
      var saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) return engine.GraphStore.deserialize(saved);
    } catch (e) { /* storage unavailable: fall through to seeded corpus */ }
    return engine.buildGraph(data.documents);
  }

  function persist() {
    try { window.localStorage.setItem(STORAGE_KEY, store.serialize()); }
    catch (e) { /* non-fatal: graph still works for this session */ }
  }

  function el(id) { return document.getElementById(id); }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderStats() {
    var s = store.stats();
    var items = [
      [s.documents, "documents"],
      [s.chunks, "chunks"],
      [s.nodes, "graph nodes"],
      [s.edges, "graph edges"],
      [s.nodesByType.Candidate || 0, "candidates"],
      [s.nodesByType.Skill || 0, "skills"]
    ];
    el("stats").innerHTML = items.map(function (it) {
      return '<div class="stat"><b>' + it[0] + "</b><span>" + it[1] + "</span></div>";
    }).join("");
    el("corpus-summary").textContent = Object.keys(s.documentTypes).map(function (t) {
      return s.documentTypes[t] + " " + t.replace(/_/g, " ") + (s.documentTypes[t] > 1 ? "s" : "");
    }).join(", ");
    el("documents").innerHTML = Array.from(store.documents.values()).map(function (d) {
      return "<li><strong>" + escapeHtml(d.title) + "</strong> " +
        '<span class="muted">(' + escapeHtml(d.type) + " · " + escapeHtml(d.id) + ")</span></li>";
    }).join("");
  }

  function renderSubgraph(subgraph) {
    var box = el("subgraph");
    if (!subgraph || !subgraph.nodes.length) {
      box.innerHTML = '<p class="empty">No subgraph for this answer — the corpus had ' +
        "no matching entities, which is itself the finding.</p>";
      return;
    }
    var width = 520, height = 340;
    var nodes = subgraph.nodes.slice(0, 18);
    var keep = {};
    nodes.forEach(function (n) { keep[n.id] = true; });
    var edges = subgraph.edges.filter(function (e) { return keep[e.from] && keep[e.to]; }).slice(0, 40);

    // Deterministic circular layout, grouped by type order.
    var order = { Candidate: 0, Company: 1, Role: 2, Skill: 3, Project: 4, Certification: 5, Unknown: 6 };
    nodes.sort(function (a, b) { return (order[a.type] || 9) - (order[b.type] || 9); });
    var cx = width / 2, cy = height / 2;
    var radius = Math.min(width, height) / 2 - 64;
    var pos = {};
    nodes.forEach(function (n, i) {
      var angle = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
      pos[n.id] = {
        x: nodes.length === 1 ? cx : cx + radius * Math.cos(angle),
        y: nodes.length === 1 ? cy : cy + radius * Math.sin(angle)
      };
    });

    var svg = ['<svg viewBox="0 0 ' + width + " " + height + '" role="img" ' +
      'aria-label="Subgraph with ' + nodes.length + ' nodes and ' + edges.length + ' edges">'];
    edges.forEach(function (e) {
      var a = pos[e.from], b = pos[e.to];
      svg.push('<line x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y +
        '" stroke="#2a3550" stroke-width="1.5"/>');
      svg.push('<text x="' + ((a.x + b.x) / 2) + '" y="' + ((a.y + b.y) / 2) +
        '" fill="#9aa7c2" font-size="9" text-anchor="middle">' +
        escapeHtml(e.relation) + "</text>");
    });
    nodes.forEach(function (n) {
      var p = pos[n.id];
      var color = TYPE_COLORS[n.type] || TYPE_COLORS.Unknown;
      svg.push('<circle cx="' + p.x + '" cy="' + p.y + '" r="9" fill="' + color + '"/>');
      svg.push('<text x="' + p.x + '" y="' + (p.y + 24) + '" fill="#e8ecf5" font-size="11" ' +
        'text-anchor="middle">' + escapeHtml(n.name) + "</text>");
      svg.push('<text x="' + p.x + '" y="' + (p.y + 37) + '" fill="#9aa7c2" font-size="9" ' +
        'text-anchor="middle">' + escapeHtml(n.type) + "</text>");
    });
    svg.push("</svg>");
    box.innerHTML = svg.join("");
  }

  function ask(question) {
    var q = String(question || "").trim();
    if (!q) return;
    el("question").value = q;
    var out = engine.runAgent(store, q);

    el("result").hidden = false;
    el("answer-meta").textContent =
      "· intent: " + out.intent.replace(/_/g, " ") +
      " · " + out.latencyMs + " ms total";
    var answerBox = el("answer");
    answerBox.textContent = out.answer;
    answerBox.className = "answer" + (out.insufficient ? " insufficient" : "");

    el("citations").innerHTML = out.citations.length
      ? out.citations.map(function (c) {
          return '<li><span class="doc">' + escapeHtml(c.title) + "</span> " +
            '<span class="muted">[' + escapeHtml(c.docId) + "]</span>" +
            '<span class="evidence">“' + escapeHtml(c.evidence) + "”</span></li>";
        }).join("")
      : '<li class="muted">No citations — nothing in the corpus supports an answer.</li>';

    el("paths").innerHTML = out.paths.length
      ? out.paths.map(function (p) { return "<li>" + escapeHtml(p) + "</li>"; }).join("")
      : '<li class="muted">No graph path supports this answer.</li>';

    renderSubgraph(out.subgraph);

    el("trace").innerHTML = out.trace.map(function (step) {
      return "<li>" +
        '<span class="tool">' + escapeHtml(step.tool) + "</span> " +
        '<span class="latency">' + step.latencyMs + " ms</span>" +
        (step.args && Object.keys(step.args).length
          ? ' <code>' + escapeHtml(JSON.stringify(step.args)) + "</code>" : "") +
        '<span class="why">' + escapeHtml(step.why) + "</span>" +
        '<span class="summary">' + escapeHtml(step.summary) + "</span>" +
        "</li>";
    }).join("");
  }

  function initPresets() {
    el("preset-questions").innerHTML = PRESETS.map(function (q) {
      return '<button class="chip" type="button">' + escapeHtml(q) + "</button>";
    }).join("");
    Array.prototype.forEach.call(
      el("preset-questions").querySelectorAll(".chip"),
      function (chip) {
        chip.addEventListener("click", function () { ask(chip.textContent); });
      }
    );
  }

  function initUpload() {
    el("upload").addEventListener("change", function (event) {
      var file = event.target.files && event.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var doc = engine.parseUploadedDocument(file.name, String(reader.result || ""));
        var added = store.addDocument(doc);
        store.deriveSimilarCandidates(2);
        persist();
        renderStats();
        el("ingest-status").textContent =
          "Ingested " + file.name + " as " + doc.type + " (" + doc.id + "): " +
          added.entities + " entities, " + added.relations +
          " relations extracted. Ask a question to query the updated graph.";
      };
      reader.onerror = function () {
        el("ingest-status").textContent = "Could not read " + file.name + ".";
      };
      reader.readAsText(file);
      event.target.value = "";
    });

    el("reset-btn").addEventListener("click", function () {
      try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
      store = engine.buildGraph(data.documents);
      persist();
      renderStats();
      el("ingest-status").textContent = "Graph reset to the seeded fictional corpus.";
      el("result").hidden = true;
    });
  }

  function initEval() {
    el("eval-btn").addEventListener("click", function () {
      var report = engine.runEval(store, evalSet);
      el("eval-summary").textContent =
        "Accuracy: " + report.passed + "/" + report.total + " = " +
        (report.accuracy * 100).toFixed(1) + "% · Citation coverage: " +
        (report.citationCoverage * 100).toFixed(1) + "%";
      var table = el("eval-table");
      table.hidden = false;
      table.querySelector("tbody").innerHTML = report.rows.map(function (r) {
        return "<tr><td>" + escapeHtml(r.id) + "</td><td>" + escapeHtml(r.question) +
          "</td><td>" + escapeHtml(r.expected) + '</td><td class="' +
          (r.pass ? "pass" : "fail") + '">' + (r.pass ? "PASS" : "FAIL") + "</td><td>" +
          r.citations + "</td><td>" + r.toolCalls + "</td><td>" + r.latencyMs + " ms</td></tr>";
      }).join("");
    });
  }

  el("ask-btn").addEventListener("click", function () { ask(el("question").value); });
  el("question").addEventListener("keydown", function (event) {
    if (event.key === "Enter") ask(el("question").value);
  });

  renderStats();
  initPresets();
  initUpload();
  initEval();
  persist();
  // Show a worked example immediately so the loop is visible on load.
  ask(PRESETS[0]);
})();
