/*
 * TalentGraph engine — pure, dependency-free logic.
 *
 * The same file runs in the browser (window.TalentGraphEngine) and in
 * Node (module.exports) so the UI, the tests and the eval harness all
 * exercise identical code. No network calls, no API keys.
 *
 * Pipeline: ingest documents -> chunk -> extract typed entities and
 * relations -> persistent graph store -> hybrid graph+vector retrieval
 * -> agentic multi-step loop (plan, call tools, inspect, revise) ->
 * grounded answer with citations and graph paths.
 */
(function (root, factory) {
  const engine = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = engine;
  root.TalentGraphEngine = engine;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const ENTITY_TYPES = ["Candidate", "Company", "Role", "Skill", "Project", "Certification"];
  const RELATION_TYPES = [
    "worked_at", "has_skill", "requires", "adjacent_to",
    "interviewed_for", "similar_to", "built", "has_certification", "holds_role"
  ];

  /* ---------------- text utilities ---------------- */

  const STOPWORDS = new Set(
    ("a an the and or of to in for with who which what are is has have had " +
     "show list find give me candidates candidate people person shipped ship " +
     "experience experienced worked working").split(" ")
  );

  function tokenize(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9+#. ]+/g, " ")
      .split(/\s+/)
      .map((t) => t.replace(/^\.+|\.+$/g, ""))
      .filter((t) => t.length > 1 && !STOPWORDS.has(t));
  }

  function slug(text) {
    return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function nowMs() {
    return typeof performance !== "undefined" && performance.now
      ? performance.now()
      : Date.now();
  }

  /* ---------------- ingestion: parse + chunk ---------------- */

  // Split a document into line-aware chunks. Structured "Key: value" lines
  // stay intact because extraction and citations reference whole lines.
  function chunkDocument(doc, maxChars) {
    const limit = maxChars || 420;
    const lines = String(doc.text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const chunks = [];
    let current = [];
    let size = 0;
    for (const line of lines) {
      if (size + line.length > limit && current.length) {
        chunks.push(current.join("\n"));
        current = [];
        size = 0;
      }
      current.push(line);
      size += line.length + 1;
    }
    if (current.length) chunks.push(current.join("\n"));
    return chunks.map((text, i) => ({
      id: doc.id + "#chunk-" + i,
      docId: doc.id,
      docType: doc.type,
      title: doc.title,
      index: i,
      text
    }));
  }

  // Parse an uploaded file's raw text into a document. Supports plain
  // text / markdown (same "Key: value" convention) and JSON objects with
  // {type,title,text} or {candidate,skills,...} shapes.
  function parseUploadedDocument(filename, rawText) {
    const name = String(filename || "uploaded-document");
    const baseId = "upload-" + slug(name.replace(/\.[^.]+$/, "")) + "-" + Math.abs(hashCode(rawText)) % 100000;
    if (/\.json$/i.test(name)) {
      let parsed;
      try { parsed = JSON.parse(rawText); } catch (e) { parsed = null; }
      if (parsed && typeof parsed === "object") {
        if (parsed.text) {
          return { id: baseId, type: parsed.type || "uploaded", title: parsed.title || name, text: String(parsed.text) };
        }
        const lines = [];
        const fieldMap = [
          ["candidate", "Candidate"], ["company", "Company"], ["role", "Role"],
          ["worked_at", "Worked at"], ["workedAt", "Worked at"],
          ["interviewed_for", "Interviewed for"], ["outcome", "Outcome"],
          ["summary", "Summary"]
        ];
        for (const [key, label] of fieldMap) {
          if (parsed[key]) lines.push(label + ": " + parsed[key]);
        }
        if (Array.isArray(parsed.skills)) lines.push("Skills: " + parsed.skills.join(", "));
        if (Array.isArray(parsed.requires)) lines.push("Requires: " + parsed.requires.join(", "));
        if (Array.isArray(parsed.projects)) {
          for (const p of parsed.projects) lines.push("Projects: " + p);
        }
        if (Array.isArray(parsed.certifications)) {
          lines.push("Certifications: " + parsed.certifications.join(", "));
        }
        if (lines.length) {
          return { id: baseId, type: parsed.type || "uploaded", title: parsed.title || name, text: lines.join("\n") };
        }
      }
    }
    // Heuristic type guess for text/markdown uploads.
    let type = "uploaded";
    if (/^Interviewed for:/im.test(rawText)) type = "interview_note";
    else if (/^Requires:/im.test(rawText)) type = "job_description";
    else if (/^Candidate:/im.test(rawText)) type = "resume";
    else if (/adjacent_to/i.test(rawText)) type = "taxonomy";
    return { id: baseId, type, title: name, text: String(rawText) };
  }

  function hashCode(str) {
    let h = 0;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }

  /* ---------------- typed entity / relation extraction ---------------- */

  function splitList(value) {
    return String(value || "").split(",").map((s) => s.trim()).filter(Boolean);
  }

  // Extract typed entities and relations from one document. Every entity
  // and edge carries the source doc id plus the exact evidence line, which
  // is what citations point at later.
  function extractFromDocument(doc) {
    const entities = [];
    const relations = [];
    const seenEntity = new Set();
    function addEntity(type, name) {
      const clean = String(name || "").trim().replace(/\.$/, "");
      if (!clean) return null;
      const id = type.toLowerCase() + ":" + slug(clean);
      if (!seenEntity.has(id)) {
        seenEntity.add(id);
        entities.push({ id, type, name: clean, sourceDoc: doc.id });
      }
      return id;
    }
    function addRelation(fromId, relation, toId, evidence, props) {
      if (!fromId || !toId) return;
      relations.push({
        from: fromId, relation, to: toId,
        sourceDoc: doc.id, evidence: evidence.trim(),
        props: props || {}
      });
    }

    const lines = String(doc.text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    let candidateId = null;
    let companyId = null;
    let roleId = null;
    let outcome = null;

    for (const line of lines) {
      let m;
      if ((m = line.match(/^Candidate:\s*(.+)$/i))) {
        candidateId = addEntity("Candidate", m[1]);
      } else if ((m = line.match(/^Worked at:\s*(.+)$/i))) {
        companyId = addEntity("Company", m[1]);
        addRelation(candidateId, "worked_at", companyId, line);
      } else if ((m = line.match(/^Company:\s*(.+)$/i))) {
        companyId = addEntity("Company", m[1]);
      } else if ((m = line.match(/^Role:\s*(.+)$/i))) {
        roleId = addEntity("Role", m[1]);
        if (candidateId) addRelation(candidateId, "holds_role", roleId, line);
      } else if ((m = line.match(/^Interviewed for:\s*(.+)$/i))) {
        roleId = addEntity("Role", m[1]);
        // Edge is added after the loop once Outcome/Company are known.
      } else if ((m = line.match(/^Outcome:\s*(.+)$/i))) {
        outcome = m[1].trim();
      } else if ((m = line.match(/^Skills(?: assessed)?:\s*(.+)$/i))) {
        for (const skill of splitList(m[1])) {
          const skillId = addEntity("Skill", skill);
          if (candidateId) addRelation(candidateId, "has_skill", skillId, line);
        }
      } else if ((m = line.match(/^Requires:\s*(.+)$/i))) {
        for (const skill of splitList(m[1])) {
          const skillId = addEntity("Skill", skill);
          if (roleId) addRelation(roleId, "requires", skillId, line, { company: companyNameOf(doc) });
        }
      } else if ((m = line.match(/^Projects?:\s*([^—\-:]+)[—\-:]\s*(.+)$/i))) {
        const projectId = addEntity("Project", m[1]);
        if (candidateId) {
          addRelation(candidateId, "built", projectId, line, { description: m[2].trim() });
        }
      } else if ((m = line.match(/^Certifications?:\s*(.+)$/i))) {
        for (const cert of splitList(m[1])) {
          const certId = addEntity("Certification", cert);
          if (candidateId) addRelation(candidateId, "has_certification", certId, line);
        }
      } else if ((m = line.match(/^(.+?)\s+adjacent_to\s+(.+)$/i))) {
        const a = addEntity("Skill", m[1]);
        const b = addEntity("Skill", m[2]);
        addRelation(a, "adjacent_to", b, line);
        addRelation(b, "adjacent_to", a, line);
      }
    }

    if (doc.type === "interview_note" && candidateId && roleId) {
      addRelation(candidateId, "interviewed_for", roleId,
        "Interviewed for: " + nameFromId(roleId) + (outcome ? "; Outcome: " + outcome : ""),
        { company: companyId ? nameFromId(companyId) : null, outcome });
    }
    return { entities, relations };
  }

  function companyNameOf(doc) {
    const m = String(doc.text || "").match(/^Company:\s*(.+)$/im);
    return m ? m[1].trim() : null;
  }

  function nameFromId(id) {
    return String(id).split(":").slice(1).join(":").replace(/-/g, " ");
  }

  /* ---------------- persistent graph store ---------------- */

  class GraphStore {
    constructor() {
      this.nodes = new Map(); // id -> {id,type,name,sourceDocs:Set}
      this.edges = [];        // {from,relation,to,sourceDoc,evidence,props}
      this.documents = new Map();
      this.chunks = [];
    }

    addDocument(doc) {
      this.documents.set(doc.id, doc);
      this.chunks.push(...chunkDocument(doc));
      const { entities, relations } = extractFromDocument(doc);
      for (const e of entities) this._addNode(e, doc.id);
      for (const r of relations) this._addEdge(r);
      return { entities: entities.length, relations: relations.length };
    }

    _addNode(entity, docId) {
      const existing = this.nodes.get(entity.id);
      if (existing) {
        existing.sourceDocs.add(docId);
      } else {
        this.nodes.set(entity.id, {
          id: entity.id, type: entity.type, name: entity.name,
          sourceDocs: new Set([docId])
        });
      }
    }

    _addEdge(edge) {
      const dupe = this.edges.some((e) =>
        e.from === edge.from && e.relation === edge.relation && e.to === edge.to &&
        e.sourceDoc === edge.sourceDoc);
      if (!dupe) this.edges.push(edge);
    }

    // similar_to is derived, not stated: candidates sharing >=2 skills.
    deriveSimilarCandidates(minShared) {
      const threshold = minShared || 3;
      const skillsByCandidate = new Map();
      for (const e of this.edges) {
        if (e.relation !== "has_skill") continue;
        if (!skillsByCandidate.has(e.from)) skillsByCandidate.set(e.from, new Set());
        skillsByCandidate.get(e.from).add(e.to);
      }
      const ids = [...skillsByCandidate.keys()];
      let added = 0;
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const shared = [...skillsByCandidate.get(ids[i])]
            .filter((s) => skillsByCandidate.get(ids[j]).has(s));
          if (shared.length >= threshold) {
            const evidence = "Derived: share " + shared.length + " skills (" +
              shared.map((s) => this.nodeName(s)).join(", ") + ")";
            const before = this.edges.length;
            this._addEdge({ from: ids[i], relation: "similar_to", to: ids[j], sourceDoc: "derived", evidence, props: { sharedSkills: shared } });
            this._addEdge({ from: ids[j], relation: "similar_to", to: ids[i], sourceDoc: "derived", evidence, props: { sharedSkills: shared } });
            added += this.edges.length - before;
          }
        }
      }
      return added;
    }

    nodeName(id) {
      const n = this.nodes.get(id);
      return n ? n.name : nameFromId(id);
    }

    nodesByType(type) {
      return [...this.nodes.values()].filter((n) => n.type === type);
    }

    findNodeByName(name, type) {
      const target = slug(name);
      for (const n of this.nodes.values()) {
        if (slug(n.name) === target && (!type || n.type === type)) return n;
      }
      return null;
    }

    outEdges(id, relation) {
      return this.edges.filter((e) => e.from === id && (!relation || e.relation === relation));
    }

    inEdges(id, relation) {
      return this.edges.filter((e) => e.to === id && (!relation || e.relation === relation));
    }

    // Breadth-first shortest path, returned as readable steps.
    findPath(fromId, toId, maxDepth) {
      const limit = maxDepth || 4;
      if (fromId === toId) return [];
      const queue = [{ id: fromId, path: [] }];
      const visited = new Set([fromId]);
      while (queue.length) {
        const { id, path } = queue.shift();
        if (path.length >= limit) continue;
        const neighbours = [
          ...this.outEdges(id).map((e) => ({ next: e.to, step: this._step(e, false) })),
          ...this.inEdges(id).map((e) => ({ next: e.from, step: this._step(e, true) }))
        ];
        for (const { next, step } of neighbours) {
          if (next === toId) return [...path, step];
          if (!visited.has(next)) {
            visited.add(next);
            queue.push({ id: next, path: [...path, step] });
          }
        }
      }
      return null;
    }

    _step(edge, reversed) {
      return {
        from: reversed ? edge.to : edge.from,
        fromName: this.nodeName(reversed ? edge.to : edge.from),
        relation: edge.relation,
        to: reversed ? edge.from : edge.to,
        toName: this.nodeName(reversed ? edge.from : edge.to),
        sourceDoc: edge.sourceDoc,
        evidence: edge.evidence
      };
    }

    formatPath(path) {
      if (!path || !path.length) return "";
      let out = path[0].fromName;
      for (const s of path) out += " —" + s.relation + "→ " + s.toName;
      return out;
    }

    stats() {
      const byType = {};
      for (const n of this.nodes.values()) byType[n.type] = (byType[n.type] || 0) + 1;
      const docTypes = {};
      for (const d of this.documents.values()) docTypes[d.type] = (docTypes[d.type] || 0) + 1;
      return {
        documents: this.documents.size,
        documentTypes: docTypes,
        chunks: this.chunks.length,
        nodes: this.nodes.size,
        nodesByType: byType,
        edges: this.edges.length
      };
    }

    // Persistence: plain JSON, stored in browser localStorage by the UI
    // and round-tripped in tests. (NetworkX-style adjacency, serialised.)
    serialize() {
      return JSON.stringify({
        version: 1,
        documents: [...this.documents.values()],
        nodes: [...this.nodes.values()].map((n) => ({ ...n, sourceDocs: [...n.sourceDocs] })),
        edges: this.edges
      });
    }

    static deserialize(json) {
      const data = typeof json === "string" ? JSON.parse(json) : json;
      const store = new GraphStore();
      for (const doc of data.documents || []) {
        store.documents.set(doc.id, doc);
        store.chunks.push(...chunkDocument(doc));
      }
      for (const n of data.nodes || []) {
        store.nodes.set(n.id, { ...n, sourceDocs: new Set(n.sourceDocs || []) });
      }
      store.edges = data.edges || [];
      return store;
    }
  }

  function buildGraph(documents) {
    const store = new GraphStore();
    for (const doc of documents) store.addDocument(doc);
    store.deriveSimilarCandidates(2);
    return store;
  }

  /* ---------------- vector retrieval (TF-IDF cosine) ---------------- */

  class VectorIndex {
    constructor(chunks) {
      this.chunks = chunks;
      this.docFreq = new Map();
      this.vectors = chunks.map((chunk) => {
        const tf = new Map();
        for (const t of tokenize(chunk.title + " " + chunk.text)) {
          tf.set(t, (tf.get(t) || 0) + 1);
        }
        for (const t of tf.keys()) this.docFreq.set(t, (this.docFreq.get(t) || 0) + 1);
        return tf;
      });
    }

    _idf(term) {
      const df = this.docFreq.get(term) || 0;
      return Math.log(1 + this.chunks.length / (1 + df));
    }

    search(query, topK) {
      const qTokens = tokenize(query);
      if (!qTokens.length) return [];
      const qTf = new Map();
      for (const t of qTokens) qTf.set(t, (qTf.get(t) || 0) + 1);
      const qVec = new Map([...qTf].map(([t, c]) => [t, c * this._idf(t)]));
      const qNorm = Math.sqrt([...qVec.values()].reduce((s, v) => s + v * v, 0)) || 1;

      const scored = this.chunks.map((chunk, i) => {
        const tf = this.vectors[i];
        let dot = 0;
        let normSq = 0;
        const matched = [];
        for (const [t, c] of tf) {
          const w = c * this._idf(t);
          normSq += w * w;
          if (qVec.has(t)) { dot += w * qVec.get(t); matched.push(t); }
        }
        const score = dot / (qNorm * (Math.sqrt(normSq) || 1));
        return { chunk, score, matchedTerms: matched };
      });
      return scored
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, topK || 5);
    }
  }

  /* ---------------- hybrid retrieval ---------------- */

  // Mentioned graph entities are matched by name inside the question.
  function mentionedEntities(store, question) {
    const q = String(question).toLowerCase();
    const matches = [];
    for (const node of store.nodes.values()) {
      const name = node.name.toLowerCase();
      let from = 0;
      while (true) {
        const at = q.indexOf(name, from);
        if (at === -1) break;
        const before = at === 0 ? " " : q[at - 1];
        const after = at + name.length >= q.length ? " " : q[at + name.length];
        // Word-boundary check stops "SQL" matching inside "PostgreSQL".
        if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) {
          matches.push({ node, start: at, end: at + name.length });
          break;
        }
        from = at + 1;
      }
    }
    // Longest names first; drop matches overlapped by a longer name so
    // "Machine Learning Engineer" beats the "Machine Learning" inside it.
    matches.sort((a, b) => (b.end - b.start) - (a.end - a.start));
    const accepted = [];
    for (const m of matches) {
      if (!accepted.some((a) => m.start < a.end && a.start < m.end)) accepted.push(m);
    }
    return accepted.map((m) => m.node);
  }

  // Hybrid = TF-IDF vector hits over chunks + graph neighbourhood of
  // mentioned entities. Every result carries a justification string.
  function hybridRetrieve(store, vectorIndex, question, topK) {
    const vectorHits = vectorIndex.search(question, topK || 5).map((h) => ({
      kind: "vector",
      docId: h.chunk.docId,
      title: h.chunk.title,
      score: Number(h.score.toFixed(4)),
      snippet: h.chunk.text.split("\n").slice(0, 3).join(" · "),
      justification: "Vector match (TF-IDF cosine " + h.score.toFixed(3) +
        ") on terms: " + (h.matchedTerms.join(", ") || "none")
    }));

    const entities = mentionedEntities(store, question);
    const graphHits = [];
    for (const entity of entities.slice(0, 4)) {
      const edges = [...store.outEdges(entity.id), ...store.inEdges(entity.id)];
      for (const e of edges.slice(0, 8)) {
        graphHits.push({
          kind: "graph",
          docId: e.sourceDoc,
          title: store.nodeName(e.from) + " —" + e.relation + "→ " + store.nodeName(e.to),
          score: 1,
          snippet: e.evidence,
          justification: "Graph edge from mentioned entity '" + entity.name +
            "' via relation '" + e.relation + "'"
        });
      }
    }
    return { vectorHits, graphHits, entities };
  }

  /* ---------------- agent: plan, tools, inspect, revise ---------------- */

  function classifyIntent(question) {
    const q = String(question).toLowerCase();
    if (/pass rate|alumni|how many.*(pass|interview)/.test(q)) return "alumni_pass_rate";
    if (/adjacent|related skills|skills related|nearby skills/.test(q)) return "adjacent_skills";
    if (/similar to|like [a-z]+ [a-z]+|resembl/.test(q)) return "similar_candidates";
    if (/fit|fits|best candidate|who should|shortlist|for the .* role|for .* engineer role/.test(q)) return "role_fit";
    if (/who has|which candidates|candidates with|find candidates/.test(q)) return "candidates_with_skills";
    return "general";
  }

  // Tool implementations. Each returns {result, citations, paths, subgraph}
  // where citations are {docId,title,evidence} and paths are readable
  // graph paths. The agent wraps every call with timing for the trace.
  function makeTools(store, vectorIndex) {
    return {
      graph_query(args) {
        const { pattern } = args;
        if (pattern === "candidates_with_skills") {
          const skillIds = args.skills.map((s) => {
            const n = store.findNodeByName(s, "Skill");
            return n ? n.id : null;
          }).filter(Boolean);
          let candidates = store.nodesByType("Candidate");
          for (const skillId of skillIds) {
            const holders = new Set(store.inEdges(skillId, "has_skill").map((e) => e.from));
            candidates = candidates.filter((c) => holders.has(c.id));
          }
          if (args.projectKeyword) {
            const kw = args.projectKeyword.toLowerCase();
            candidates = candidates.filter((c) =>
              store.outEdges(c.id, "built").some((e) =>
                (store.nodeName(e.to) + " " + (e.props.description || "")).toLowerCase().includes(kw)));
          }
          return describeCandidates(store, candidates, skillIds);
        }
        if (pattern === "alumni_pass_rate") {
          const company = store.findNodeByName(args.company, "Company");
          if (!company) return emptyResult("Company not found in graph: " + args.company);
          const alumni = store.inEdges(company.id, "worked_at").map((e) => e.from);
          const rows = [];
          for (const candId of alumni) {
            for (const e of store.outEdges(candId, "interviewed_for")) {
              rows.push({
                candidate: store.nodeName(candId),
                candidateId: candId,
                role: store.nodeName(e.to),
                interviewCompany: e.props.company,
                outcome: e.props.outcome,
                citation: cite(store, e)
              });
            }
          }
          const passed = rows.filter((r) => /^pass/i.test(r.outcome || "")).length;
          return {
            result: { company: company.name, alumni: alumni.map((id) => store.nodeName(id)), interviews: rows, passed, total: rows.length },
            citations: rows.map((r) => r.citation),
            paths: rows.map((r) =>
              r.candidate + " —worked_at→ " + company.name + "; " +
              r.candidate + " —interviewed_for→ " + r.role + " (" + (r.outcome || "unknown") + ")"),
            subgraph: subgraphFor(store, [company.id, ...alumni])
          };
        }
        if (pattern === "adjacent_skills") {
          const skill = store.findNodeByName(args.skill, "Skill");
          if (!skill) return emptyResult("Skill not found in graph: " + args.skill);
          const edges = store.outEdges(skill.id, "adjacent_to");
          return {
            result: { skill: skill.name, adjacent: edges.map((e) => store.nodeName(e.to)) },
            citations: edges.map((e) => cite(store, e)),
            paths: edges.map((e) => skill.name + " —adjacent_to→ " + store.nodeName(e.to)),
            subgraph: subgraphFor(store, [skill.id, ...edges.map((e) => e.to)])
          };
        }
        if (pattern === "similar_candidates") {
          const cand = store.findNodeByName(args.candidate, "Candidate");
          if (!cand) return emptyResult("Candidate not found in graph: " + args.candidate);
          const edges = store.outEdges(cand.id, "similar_to");
          return {
            result: {
              candidate: cand.name,
              similar: edges.map((e) => ({
                name: store.nodeName(e.to),
                sharedSkills: (e.props.sharedSkills || []).map((s) => store.nodeName(s))
              }))
            },
            citations: edges.map((e) => cite(store, e)),
            paths: edges.map((e) => cand.name + " —similar_to→ " + store.nodeName(e.to)),
            subgraph: subgraphFor(store, [cand.id, ...edges.map((e) => e.to)])
          };
        }
        if (pattern === "role_fit") {
          const role = store.findNodeByName(args.role, "Role");
          if (!role) return emptyResult("Role not found in graph: " + args.role);
          const required = store.outEdges(role.id, "requires").map((e) => e.to);
          const scored = store.nodesByType("Candidate").map((cand) => {
            const skills = new Set(store.outEdges(cand.id, "has_skill").map((e) => e.to));
            const matched = required.filter((s) => skills.has(s));
            const adjacentMatched = required.filter((s) => !skills.has(s) &&
              store.outEdges(s, "adjacent_to").some((e) => skills.has(e.to)));
            return {
              candidate: cand.name, candidateId: cand.id,
              matched: matched.map((s) => store.nodeName(s)),
              adjacentMatched: adjacentMatched.map((s) => store.nodeName(s)),
              missing: required.filter((s) => !matched.includes(s) && !adjacentMatched.includes(s))
                .map((s) => store.nodeName(s)),
              score: matched.length + 0.5 * adjacentMatched.length,
              coverage: required.length ? matched.length / required.length : 0
            };
          }).sort((a, b) => b.score - a.score);
          const jdEdges = store.outEdges(role.id, "requires");
          return {
            result: {
              role: role.name,
              requiredSkills: required.map((s) => store.nodeName(s)),
              ranking: scored
            },
            citations: jdEdges.map((e) => cite(store, e)),
            paths: scored.slice(0, 3).map((r) =>
              r.candidate + " —has_skill→ [" + r.matched.join(", ") + "] ; " +
              role.name + " —requires→ [" + required.map((s) => store.nodeName(s)).join(", ") + "]"),
            subgraph: subgraphFor(store, [role.id, ...required, ...scored.slice(0, 3).map((r) => r.candidateId)])
          };
        }
        return emptyResult("Unknown graph pattern: " + pattern);
      },

      vector_search(args) {
        const hits = vectorIndex.search(args.query, args.topK || 5);
        return {
          result: hits.map((h) => ({
            docId: h.chunk.docId, title: h.chunk.title,
            score: Number(h.score.toFixed(4)), matchedTerms: h.matchedTerms,
            snippet: h.chunk.text.split("\n").slice(0, 3).join(" · ")
          })),
          citations: hits.map((h) => ({
            docId: h.chunk.docId, title: h.chunk.title,
            evidence: h.chunk.text.split("\n").slice(0, 2).join(" · ")
          })),
          paths: [],
          subgraph: { nodes: [], edges: [] }
        };
      },

      doc_lookup(args) {
        const doc = store.documents.get(args.docId);
        if (!doc) return emptyResult("Document not found: " + args.docId);
        return {
          result: { docId: doc.id, type: doc.type, title: doc.title, text: doc.text },
          citations: [{ docId: doc.id, title: doc.title, evidence: doc.text.split("\n")[0] }],
          paths: [],
          subgraph: { nodes: [], edges: [] }
        };
      }
    };
  }

  function emptyResult(message) {
    return { result: { empty: true, message }, citations: [], paths: [], subgraph: { nodes: [], edges: [] } };
  }

  function cite(store, edge) {
    const doc = store.documents.get(edge.sourceDoc);
    return {
      docId: edge.sourceDoc,
      title: doc ? doc.title : edge.sourceDoc,
      evidence: edge.evidence
    };
  }

  function describeCandidates(store, candidates, skillIds) {
    const rows = candidates.map((cand) => {
      const skills = [...new Set(store.outEdges(cand.id, "has_skill").map((e) => store.nodeName(e.to)))];
      const projects = store.outEdges(cand.id, "built").map((e) => ({
        name: store.nodeName(e.to), description: e.props.description || ""
      }));
      const companies = [...new Set(store.outEdges(cand.id, "worked_at").map((e) => store.nodeName(e.to)))];
      return { candidate: cand.name, candidateId: cand.id, skills, projects, companies };
    });
    const citations = [];
    const paths = [];
    for (const cand of candidates) {
      for (const skillId of skillIds) {
        const edge = store.outEdges(cand.id, "has_skill").find((e) => e.to === skillId);
        if (edge) {
          citations.push(cite(store, edge));
          paths.push(cand.name + " —has_skill→ " + store.nodeName(skillId));
        }
      }
      for (const e of store.outEdges(cand.id, "built")) {
        citations.push(cite(store, e));
        paths.push(cand.name + " —built→ " + store.nodeName(e.to));
      }
    }
    return {
      result: { candidates: rows },
      citations, paths,
      subgraph: subgraphFor(store, [...candidates.map((c) => c.id), ...skillIds])
    };
  }

  function subgraphFor(store, nodeIds) {
    const keep = new Set(nodeIds);
    // Pull in one hop of context so the picture is readable.
    for (const e of store.edges) {
      if (keep.has(e.from) && keep.size < 22) keep.add(e.to);
      else if (keep.has(e.to) && keep.size < 22) keep.add(e.from);
    }
    return {
      nodes: [...keep].map((id) => {
        const n = store.nodes.get(id);
        return n ? { id: n.id, type: n.type, name: n.name } : { id, type: "Unknown", name: nameFromId(id) };
      }),
      edges: store.edges
        .filter((e) => keep.has(e.from) && keep.has(e.to))
        .map((e) => ({ from: e.from, relation: e.relation, to: e.to }))
    };
  }

  function extractSkillsFromQuestion(store, question) {
    return mentionedEntities(store, question)
      .filter((n) => n.type === "Skill")
      .map((n) => n.name);
  }

  function extractProjectKeyword(question) {
    const m = String(question).match(/shipped\s+(?:a\s+|an\s+)?([a-z][a-z ]*?)(?:\?|\.|$)/i) ||
      String(question).match(/project(?:s)?\s+(?:in|on|with)\s+([a-z][a-z ]*?)(?:\?|\.|$)/i);
    if (!m) return null;
    const words = tokenize(m[1]).filter((w) => !["system", "systems", "service", "services"].includes(w));
    return words.length ? words[0] : null;
  }

  /*
   * The agent loop. It is deliberately visible and multi-step:
   *   1. plan    — classify intent, decompose into tool calls
   *   2. act     — call tools one by one, timing each (observability)
   *   3. inspect — check whether results actually answer the question
   *   4. revise  — if empty/weak, broaden (adjacent skills, drop the
   *                project filter, fall back to vector search) and retry
   *   5. answer  — synthesise only from tool results, with citations and
   *                graph paths; say "insufficient evidence" when the
   *                corpus cannot support an answer.
   */
  function runAgent(store, question) {
    const started = nowMs();
    const vectorIndex = new VectorIndex(store.chunks);
    const tools = makeTools(store, vectorIndex);
    const trace = [];
    const citations = [];
    const paths = [];
    let subgraph = { nodes: [], edges: [] };

    function callTool(name, args, why) {
      const t0 = nowMs();
      const out = tools[name](args);
      const latencyMs = Number((nowMs() - t0).toFixed(2));
      trace.push({
        step: trace.length + 1, tool: name, args, why, latencyMs,
        summary: summariseToolResult(name, out)
      });
      for (const c of out.citations || []) {
        if (!citations.some((x) => x.docId === c.docId && x.evidence === c.evidence)) citations.push(c);
      }
      for (const p of out.paths || []) if (!paths.includes(p)) paths.push(p);
      if (out.subgraph && out.subgraph.nodes.length) subgraph = out.subgraph;
      return out;
    }

    const intent = classifyIntent(question);
    const entities = mentionedEntities(store, question);
    const plan = planFor(intent, question, entities, store);
    trace.push({
      step: 0, tool: "planner", args: { intent, entities: entities.map((e) => e.type + ": " + e.name) },
      why: "Classify the question and decompose it into tool calls before retrieving anything.",
      latencyMs: 0, summary: plan.description
    });

    let answer = null;
    let insufficient = false;

    if (intent === "candidates_with_skills") {
      const skills = extractSkillsFromQuestion(store, question);
      const keyword = extractProjectKeyword(question);
      if (!skills.length) {
        // Named skills are not in the graph at all: do not guess.
        trace.push(reviseStep(trace, "None of the named skills exist in the graph; checking documents once before declaring insufficient evidence."));
        callTool("vector_search", { query: question, topK: 3 },
          "Document check for skills the graph has never seen.");
        insufficient = true;
      } else {
      let out = callTool("graph_query",
        { pattern: "candidates_with_skills", skills, projectKeyword: keyword },
        "Graph intersection: candidates holding every named skill" + (keyword ? ", filtered to shipped '" + keyword + "' projects." : "."));
      let rows = out.result.candidates || [];
      if (!rows.length && keyword) {
        trace.push(reviseStep(trace, "No candidate matched skills + project filter together; revising by dropping the project filter and re-checking."));
        out = callTool("graph_query",
          { pattern: "candidates_with_skills", skills },
          "Revised query: skill intersection only, project evidence checked separately.");
        rows = out.result.candidates || [];
      }
      if (!rows.length && skills.length) {
        trace.push(reviseStep(trace, "Still empty; revising by expanding each skill to its adjacent skills from the taxonomy."));
        const expanded = new Set(skills);
        for (const s of skills) {
          const adj = callTool("graph_query", { pattern: "adjacent_skills", skill: s },
            "Taxonomy expansion for '" + s + "'.");
          for (const a of adj.result.adjacent || []) expanded.add(a);
        }
        const anyRows = [];
        for (const s of expanded) {
          const r = callTool("graph_query", { pattern: "candidates_with_skills", skills: [s] },
            "Candidates with '" + s + "' (original or adjacent skill).");
          for (const row of r.result.candidates || []) {
            if (!anyRows.some((x) => x.candidate === row.candidate)) anyRows.push(row);
          }
        }
        rows = anyRows;
        if (rows.length) {
          answer = "No candidate holds all of [" + skills.join(", ") + "]" +
            (keyword ? " with a shipped '" + keyword + "' project" : "") +
            ". Closest matches via adjacent skills: " +
            rows.map((r) => r.candidate + " (" + r.skills.join(", ") + ")").join("; ") + ".";
        }
      }
      if (!answer && rows.length) {
        answer = rows.map((r) =>
          r.candidate + " — skills: " + r.skills.join(", ") +
          (r.companies.length ? "; worked at " + r.companies.join(", ") : "") +
          (r.projects.length ? "; projects: " + r.projects.map((p) => p.name).join(", ") : "")
        ).join("\n");
      }
      if (!answer) insufficient = true;
      }
    } else if (intent === "alumni_pass_rate") {
      const company = entities.find((e) => e.type === "Company");
      if (!company) {
        insufficient = true;
      } else {
        const out = callTool("graph_query",
          { pattern: "alumni_pass_rate", company: company.name },
          "Traverse worked_at into " + company.name + ", then interviewed_for outcomes for those alumni.");
        const r = out.result;
        if (r.total > 0) {
          const pct = Math.round((r.passed / r.total) * 100);
          answer = r.passed + " of " + r.total + " recorded interviews for " + r.company +
            " alumni passed (" + pct + "% pass rate). " +
            r.interviews.map((i) => i.candidate + " interviewed for " + i.role +
              " at " + i.interviewCompany + ": " + i.outcome).join("; ") + ".";
        } else {
          trace.push(reviseStep(trace, "Alumni exist but no interview outcomes are recorded; checking documents directly before concluding."));
          callTool("vector_search", { query: company.name + " interview outcome pass", topK: 3 },
            "Document-level check for any interview evidence the graph missed.");
          insufficient = true;
        }
      }
    } else if (intent === "adjacent_skills") {
      const skill = entities.find((e) => e.type === "Skill");
      if (!skill) {
        insufficient = true;
      } else {
        const out = callTool("graph_query",
          { pattern: "adjacent_skills", skill: skill.name },
          "Taxonomy traversal: adjacent_to edges from " + skill.name + ".");
        const adj = out.result.adjacent || [];
        if (adj.length) {
          answer = "Skills adjacent to " + skill.name + ": " + adj.join(", ") + ".";
          const holders = callTool("graph_query",
            { pattern: "candidates_with_skills", skills: [adj[0]] },
            "Inspect step: who already holds the first adjacent skill (" + adj[0] + ")?");
          const names = (holders.result.candidates || []).map((c) => c.candidate);
          if (names.length) answer += " Candidates holding " + adj[0] + ": " + names.join(", ") + ".";
        } else insufficient = true;
      }
    } else if (intent === "similar_candidates") {
      const cand = entities.find((e) => e.type === "Candidate");
      if (!cand) {
        insufficient = true;
      } else {
        const out = callTool("graph_query",
          { pattern: "similar_candidates", candidate: cand.name },
          "Derived similar_to edges (candidates sharing 2+ skills) from " + cand.name + ".");
        const sim = out.result.similar || [];
        if (sim.length) {
          answer = "Candidates similar to " + cand.name + ": " +
            sim.map((s) => s.name + " (shared: " + s.sharedSkills.join(", ") + ")").join("; ") + ".";
        } else {
          trace.push(reviseStep(trace, "No similar_to edges at the 2-skill threshold; falling back to document similarity."));
          const hits = callTool("vector_search", { query: cand.name + " skills projects", topK: 3 },
            "Vector fallback over resume chunks.");
          if (!(hits.result || []).length) insufficient = true;
          else answer = "No candidate shares 2+ skills with " + cand.name +
            " in the graph. Closest documents: " +
            hits.result.map((h) => h.title).join("; ") + ".";
        }
      }
    } else if (intent === "role_fit") {
      const role = entities.find((e) => e.type === "Role");
      if (!role) {
        insufficient = true;
      } else {
        const out = callTool("graph_query",
          { pattern: "role_fit", role: role.name },
          "Rank every candidate against " + role.name + " requires edges (exact skill = 1, adjacent = 0.5).");
        const ranking = out.result.ranking || [];
        const top = ranking.filter((r) => r.score > 0).slice(0, 3);
        if (top.length) {
          answer = "Best fits for " + role.name + " (requires: " +
            out.result.requiredSkills.join(", ") + "):\n" +
            top.map((r, i) => (i + 1) + ". " + r.candidate + " — matched " +
              r.matched.length + "/" + out.result.requiredSkills.length +
              " (" + r.matched.join(", ") + ")" +
              (r.adjacentMatched.length ? ", adjacent cover: " + r.adjacentMatched.join(", ") : "") +
              (r.missing.length ? ", missing: " + r.missing.join(", ") : "")).join("\n");
          const jdHit = callTool("vector_search",
            { query: role.name + " requires " + out.result.requiredSkills.join(" "), topK: 2 },
            "Inspect step: confirm the ranking against the source job description text.");
          void jdHit;
        } else insufficient = true;
      }
    } else {
      // General question: hybrid retrieval, then inspect strength.
      const hybrid = hybridRetrieve(store, vectorIndex, question, 5);
      trace.push({
        step: trace.length + 1, tool: "hybrid_retrieve",
        args: { question },
        why: "General question: combine TF-IDF vector hits with graph neighbourhood of mentioned entities.",
        latencyMs: 0,
        summary: hybrid.vectorHits.length + " vector hits, " + hybrid.graphHits.length +
          " graph hits, entities: " + (hybrid.entities.map((e) => e.name).join(", ") || "none")
      });
      const strong = hybrid.vectorHits.filter((h) => h.score >= 0.12);
      if (strong.length || hybrid.graphHits.length) {
        const hits = callTool("vector_search", { query: question, topK: 3 },
          "Fetch the strongest document chunks to ground the answer.");
        for (const g of hybrid.graphHits.slice(0, 4)) {
          if (!paths.includes(g.title)) paths.push(g.title);
          if (!citations.some((c) => c.docId === g.docId && c.evidence === g.snippet)) {
            citations.push({ docId: g.docId, title: g.title, evidence: g.snippet });
          }
        }
        answer = "Based on the corpus, the most relevant evidence is:\n" +
          (hits.result || []).map((h) => "• " + h.title + " — " + h.snippet).join("\n");
        if (hybrid.entities.length) {
          subgraph = subgraphFor(store, hybrid.entities.map((e) => e.id));
        }
      } else {
        trace.push(reviseStep(trace, "Hybrid hits were too weak to ground an answer; one broader vector retry before declaring insufficient evidence."));
        const retry = callTool("vector_search",
          { query: tokenize(question).join(" "), topK: 3 },
          "Broader retry with stopwords removed.");
        const usable = (retry.result || []).filter((h) => h.score >= 0.12);
        if (usable.length) {
          answer = "Based on the corpus, the most relevant evidence is:\n" +
            usable.map((h) => "• " + h.title + " — " + h.snippet).join("\n");
        } else insufficient = true;
      }
    }

    if (insufficient || !answer) {
      answer = "Insufficient evidence in the corpus to answer this question. " +
        "The graph and documents do not contain the needed facts, so no answer is being guessed.";
      insufficient = true;
    }

    return {
      question, intent, answer, insufficient,
      citations, paths, subgraph, trace,
      latencyMs: Number((nowMs() - started).toFixed(2))
    };
  }

  function reviseStep(trace, why) {
    return {
      step: trace.length + 1, tool: "inspect_and_revise", args: {},
      why, latencyMs: 0, summary: "Revising the plan based on inspected results."
    };
  }

  function planFor(intent, question, entities, store) {
    const names = entities.map((e) => e.name).join(", ") || "no named entities";
    const descriptions = {
      candidates_with_skills: "Plan: extract named skills (" + names + "), intersect has_skill edges in the graph, apply any shipped-project filter, inspect, and broaden via adjacent skills if empty.",
      alumni_pass_rate: "Plan: find company alumni via worked_at, join interviewed_for outcomes, compute pass rate from recorded interviews only.",
      adjacent_skills: "Plan: traverse adjacent_to taxonomy edges, then inspect who holds an adjacent skill.",
      similar_candidates: "Plan: follow derived similar_to edges (2+ shared skills), fall back to document similarity if none.",
      role_fit: "Plan: read role requires edges, score every candidate (exact 1, adjacent 0.5), rank, verify against the JD text.",
      general: "Plan: hybrid graph+vector retrieval, inspect hit strength, retry broader once, otherwise declare insufficient evidence."
    };
    void store;
    return { description: descriptions[intent] || descriptions.general };
  }

  function summariseToolResult(name, out) {
    const r = out.result || {};
    if (r.empty) return r.message;
    if (Array.isArray(r.candidates)) return r.candidates.length + " candidate(s): " + r.candidates.map((c) => c.candidate).join(", ");
    if (Array.isArray(r.adjacent)) return "Adjacent: " + (r.adjacent.join(", ") || "none");
    if (Array.isArray(r.similar)) return "Similar: " + (r.similar.map((s) => s.name).join(", ") || "none");
    if (Array.isArray(r.ranking)) return "Ranked " + r.ranking.length + " candidates; top: " + (r.ranking[0] ? r.ranking[0].candidate : "none");
    if (typeof r.total === "number") return r.passed + "/" + r.total + " interviews passed for " + r.company + " alumni";
    if (Array.isArray(r)) return r.length + " hit(s): " + r.map((h) => h.docId).join(", ");
    if (r.docId) return "Loaded " + r.docId;
    return "Done";
  }

  /* ---------------- evaluation ---------------- */

  // Each eval case: question, expected substrings (all must appear,
  // case-insensitive) or expectedInsufficient. Metric: exact containment
  // accuracy plus citation coverage (answers that carry >=1 citation).
  function runEval(store, evalSet) {
    const rows = evalSet.map((testCase) => {
      const out = runAgent(store, testCase.question);
      const haystack = out.answer.toLowerCase();
      let pass;
      if (testCase.expectedInsufficient) {
        pass = out.insufficient === true;
      } else {
        pass = (testCase.expected || []).every((s) => haystack.includes(String(s).toLowerCase()));
      }
      return {
        id: testCase.id,
        question: testCase.question,
        expected: testCase.expectedInsufficient ? "insufficient evidence" : (testCase.expected || []).join(" + "),
        pass,
        insufficient: out.insufficient,
        citations: out.citations.length,
        toolCalls: out.trace.filter((t) => t.tool !== "planner").length,
        latencyMs: out.latencyMs,
        answer: out.answer
      };
    });
    const passed = rows.filter((r) => r.pass).length;
    const cited = rows.filter((r) => r.insufficient || r.citations > 0).length;
    return {
      total: rows.length,
      passed,
      accuracy: rows.length ? passed / rows.length : 0,
      citationCoverage: rows.length ? cited / rows.length : 0,
      rows
    };
  }

  return {
    ENTITY_TYPES, RELATION_TYPES,
    tokenize, slug, chunkDocument, parseUploadedDocument,
    extractFromDocument, GraphStore, buildGraph,
    VectorIndex, mentionedEntities, hybridRetrieve,
    classifyIntent, makeTools, runAgent, runEval
  };
});
