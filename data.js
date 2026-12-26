/*
 * TalentGraph seeded corpus.
 *
 * IMPORTANT: every person, company, project and outcome below is fictional
 * demo data written for this project. It is not real candidate data.
 * The corpus deliberately spans four document types so ingestion,
 * extraction and retrieval can be inspected end to end:
 *   8 resumes, 4 job descriptions, 4 interview notes, 1 skill taxonomy.
 */
(function (root, factory) {
  const data = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = data;
  root.TalentGraphData = data;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const documents = [
    {
      id: "resume-aarav-mehta",
      type: "resume",
      title: "Resume — Aarav Mehta (fictional)",
      text: [
        "Candidate: Aarav Mehta",
        "Worked at: FinEdge Labs",
        "Role: Backend Engineer",
        "Skills: Python, PostgreSQL, Redis, Docker, REST APIs",
        "Projects: LedgerSync — shipped a real-time payments reconciliation service handling bank settlement files.",
        "Projects: FraudWatch — shipped a payments fraud scoring pipeline with rule checks and alerts.",
        "Certifications: AWS Certified Developer",
        "Summary: Backend engineer focused on payments systems, reconciliation and reliable APIs."
      ].join("\n")
    },
    {
      id: "resume-priya-nair",
      type: "resume",
      title: "Resume — Priya Nair (fictional)",
      text: [
        "Candidate: Priya Nair",
        "Worked at: HealthKart Systems",
        "Role: Machine Learning Engineer",
        "Skills: Python, PyTorch, SQL, Docker, NLP",
        "Projects: MediSummarise — shipped a clinical notes summarisation tool for discharge summaries.",
        "Projects: TriageBot — built a symptom triage chatbot with intent classification.",
        "Certifications: Google Professional Machine Learning Engineer",
        "Summary: ML engineer working on healthcare NLP, summarisation and model deployment."
      ].join("\n")
    },
    {
      id: "resume-rohan-sharma",
      type: "resume",
      title: "Resume — Rohan Sharma (fictional)",
      text: [
        "Candidate: Rohan Sharma",
        "Worked at: FinEdge Labs",
        "Role: Backend Engineer",
        "Skills: Java, Spring Boot, PostgreSQL, Kafka, Docker",
        "Projects: PayRail — shipped a payments routing service for card transactions.",
        "Projects: SettleHub — built a settlement dashboard for finance operations teams.",
        "Certifications: Oracle Certified Java Professional",
        "Summary: Java backend engineer in payments routing and settlement systems."
      ].join("\n")
    },
    {
      id: "resume-sneha-kulkarni",
      type: "resume",
      title: "Resume — Sneha Kulkarni (fictional)",
      text: [
        "Candidate: Sneha Kulkarni",
        "Worked at: DataNest",
        "Role: Data Engineer",
        "Skills: Python, SQL, Spark, Airflow, PostgreSQL",
        "Projects: PipeForge — shipped an ETL pipeline platform for analytics ingestion.",
        "Projects: QualityGate — built data quality checks for warehouse tables.",
        "Certifications: Databricks Certified Data Engineer",
        "Summary: Data engineer building ETL pipelines, warehouse models and data quality tooling."
      ].join("\n")
    },
    {
      id: "resume-vikram-reddy",
      type: "resume",
      title: "Resume — Vikram Reddy (fictional)",
      text: [
        "Candidate: Vikram Reddy",
        "Worked at: CloudSprint",
        "Role: DevOps Engineer",
        "Skills: Kubernetes, Docker, Terraform, Python, AWS",
        "Projects: DeployPilot — shipped a Kubernetes deployment automation tool with rollback support.",
        "Projects: CostLens — built cloud cost dashboards for engineering teams.",
        "Certifications: Certified Kubernetes Administrator",
        "Summary: DevOps engineer focused on Kubernetes platforms, infrastructure automation and reliability."
      ].join("\n")
    },
    {
      id: "resume-ananya-iyer",
      type: "resume",
      title: "Resume — Ananya Iyer (fictional)",
      text: [
        "Candidate: Ananya Iyer",
        "Worked at: HealthKart Systems",
        "Role: Machine Learning Engineer",
        "Skills: Python, TensorFlow, NLP, SQL, Redis",
        "Projects: CareChat — shipped a patient support chatbot answering appointment questions.",
        "Projects: ReportLens — built medical report extraction using OCR and NLP.",
        "Certifications: TensorFlow Developer Certificate",
        "Summary: ML engineer in healthcare chatbots, document extraction and NLP services."
      ].join("\n")
    },
    {
      id: "resume-kabir-singh",
      type: "resume",
      title: "Resume — Kabir Singh (fictional)",
      text: [
        "Candidate: Kabir Singh",
        "Worked at: ShopKart",
        "Role: Full Stack Engineer",
        "Skills: JavaScript, React, Node.js, PostgreSQL, Redis",
        "Projects: CartFlow — shipped a checkout flow for an e-commerce storefront.",
        "Projects: SellerHub — built a seller analytics dashboard with React charts.",
        "Certifications: Meta Front-End Developer Certificate",
        "Summary: Full stack engineer building e-commerce checkout and seller tooling."
      ].join("\n")
    },
    {
      id: "resume-meera-joshi",
      type: "resume",
      title: "Resume — Meera Joshi (fictional)",
      text: [
        "Candidate: Meera Joshi",
        "Worked at: DataNest",
        "Role: Data Scientist",
        "Skills: Python, SQL, Machine Learning, Statistics, Spark",
        "Projects: ChurnScope — shipped a customer churn prediction model for subscription analytics.",
        "Projects: ForecastLab — built demand forecasting models for retail planning.",
        "Certifications: Microsoft Certified Data Scientist",
        "Summary: Data scientist working on churn, forecasting and experimentation."
      ].join("\n")
    },
    {
      id: "jd-backend-payments",
      type: "job_description",
      title: "JD — Backend Engineer, Payments at PayNest (fictional)",
      text: [
        "Role: Backend Engineer",
        "Company: PayNest",
        "Requires: Python, PostgreSQL, Redis, Docker",
        "Project experience: shipped payments, reconciliation or settlement systems.",
        "Summary: Build payment APIs and reconciliation services for a fintech platform."
      ].join("\n")
    },
    {
      id: "jd-ml-engineer",
      type: "job_description",
      title: "JD — Machine Learning Engineer at MediAI (fictional)",
      text: [
        "Role: Machine Learning Engineer",
        "Company: MediAI",
        "Requires: Python, PyTorch, NLP, SQL",
        "Project experience: shipped NLP or healthcare ML products.",
        "Summary: Build clinical NLP models and deploy them as reliable services."
      ].join("\n")
    },
    {
      id: "jd-data-engineer",
      type: "job_description",
      title: "JD — Data Engineer at InsightWorks (fictional)",
      text: [
        "Role: Data Engineer",
        "Company: InsightWorks",
        "Requires: Python, SQL, Spark, Airflow",
        "Project experience: shipped ETL pipelines or warehouse platforms.",
        "Summary: Own ingestion pipelines and warehouse data quality."
      ].join("\n")
    },
    {
      id: "jd-devops-engineer",
      type: "job_description",
      title: "JD — DevOps Engineer at CloudSprint (fictional)",
      text: [
        "Role: DevOps Engineer",
        "Company: CloudSprint",
        "Requires: Kubernetes, Docker, Terraform, AWS",
        "Project experience: shipped deployment automation or platform tooling.",
        "Summary: Run Kubernetes platforms and infrastructure automation."
      ].join("\n")
    },
    {
      id: "interview-aarav-paynest",
      type: "interview_note",
      title: "Interview note — Aarav Mehta at PayNest (fictional)",
      text: [
        "Candidate: Aarav Mehta",
        "Company: PayNest",
        "Interviewed for: Backend Engineer",
        "Outcome: Pass",
        "Skills assessed: Python, PostgreSQL, Redis",
        "Notes: Strong on payments reconciliation design and idempotent APIs."
      ].join("\n")
    },
    {
      id: "interview-rohan-paynest",
      type: "interview_note",
      title: "Interview note — Rohan Sharma at PayNest (fictional)",
      text: [
        "Candidate: Rohan Sharma",
        "Company: PayNest",
        "Interviewed for: Backend Engineer",
        "Outcome: Fail",
        "Skills assessed: Java, PostgreSQL, Kafka",
        "Notes: Good payments domain knowledge, weaker on Python service design."
      ].join("\n")
    },
    {
      id: "interview-priya-mediai",
      type: "interview_note",
      title: "Interview note — Priya Nair at MediAI (fictional)",
      text: [
        "Candidate: Priya Nair",
        "Company: MediAI",
        "Interviewed for: Machine Learning Engineer",
        "Outcome: Pass",
        "Skills assessed: Python, PyTorch, NLP",
        "Notes: Clear explanation of clinical summarisation evaluation and error analysis."
      ].join("\n")
    },
    {
      id: "interview-sneha-insightworks",
      type: "interview_note",
      title: "Interview note — Sneha Kulkarni at InsightWorks (fictional)",
      text: [
        "Candidate: Sneha Kulkarni",
        "Company: InsightWorks",
        "Interviewed for: Data Engineer",
        "Outcome: Pass",
        "Skills assessed: Python, SQL, Spark, Airflow",
        "Notes: Strong pipeline design, partitioning and data quality discussion."
      ].join("\n")
    },
    {
      id: "taxonomy-skills",
      type: "taxonomy",
      title: "Skill taxonomy (fictional demo taxonomy)",
      text: [
        "Skills: Python, PostgreSQL, Redis, Docker, REST APIs, PyTorch, SQL, NLP, Java, Spring Boot, Kafka, Spark, Airflow, Kubernetes, Terraform, AWS, TensorFlow, JavaScript, React, Node.js, Machine Learning, Statistics",
        "Python adjacent_to Django",
        "Python adjacent_to Pandas",
        "Python adjacent_to SQL",
        "PostgreSQL adjacent_to SQL",
        "PostgreSQL adjacent_to Redis",
        "Redis adjacent_to Kafka",
        "Docker adjacent_to Kubernetes",
        "Kubernetes adjacent_to Terraform",
        "PyTorch adjacent_to TensorFlow",
        "PyTorch adjacent_to Machine Learning",
        "NLP adjacent_to Machine Learning",
        "Spark adjacent_to Airflow",
        "Spark adjacent_to SQL",
        "Java adjacent_to Spring Boot",
        "JavaScript adjacent_to React",
        "JavaScript adjacent_to Node.js",
        "React adjacent_to Node.js",
        "Machine Learning adjacent_to Statistics"
      ].join("\n")
    }
  ];

  return { documents, fictional: true };
});
