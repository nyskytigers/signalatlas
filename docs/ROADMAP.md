# **SignalAtlas — Development Roadmap**

**Version:** 1.0 \| **Date:** December 17, 2026 \| **Status:** Proposed for approval

## **1\. Product direction**

SignalAtlas is evolving from a marine intelligence aggregator into a configurable personal academic research intelligence platform. Its purpose is to discover credible scholarship, organize reading, support critical inquiry, and connect research concepts without presenting AI interpretations as established facts.

The active subjects are defined in the companion `SignalAtlas_Research_Profile.md`. The evergreen project instructions govern development and safety. This roadmap governs priorities and sequencing; it does not authorize implementation or release operations by itself.

## **2\. Starting baseline**

Repository: [https\://github.com/nyskytigers/signalatlas](https://github.com/nyskytigers/signalatlas)

Expected local workspace: `C:\Projects\signalatlas`. Preferred implementation agent: Google Antigravity; use ChatGPT for planning and review as needed.

Previously reported foundations include Phase 0 quality improvements, Phase 1 taxonomy, Phase 2 source adapters, Phase 3 unified Signal model, and Phase 4 deterministic relevance, NVIDIA classification, 1024-dimensional embeddings, hybrid retrieval, reranking and evaluation. Phase 4.7 stabilization and migration-history reconciliation require verification. These are historical reports, not a fresh repository audit.

Retain Next.js, TypeScript, Prisma/PostgreSQL, pgvector, existing ingestion and evaluation infrastructure where verified. Do not rebuild the application merely to change research domains.

## **3\. Phase 4.7 — Baseline verification (first gate)**

* Inspect AGENTS.md, repository state, branches, tags, schema, migrations, test scripts and deployment configuration.  
* Verify completed milestones and identify unfinished changes; preserve unrelated work.  
* Reproduce the reported migration-history issue using an isolated empty PostgreSQL database with pgvector support. Never reset production or modify applied migration history casually.  
* Establish a reproducible lint, type-check, test and build baseline; document existing failures separately from regressions.  
* Record the verified commit, database safety checks and remaining blockers.

**Exit gate:** baseline documented; migration path proven safe or explicitly blocked; user approves the next scope.

## **4\. Phase 5 — Academic research pivot**

**Goal:** a usable academic discovery feed driven by configurable research profiles.

### **5.1 — Audit and transition design**

Map existing domain-specific taxonomy, queries, adapters, routes, UI and data dependencies. Classify each as reusable, configurable, inactive or deferred. Keep marine records and code intact where practical; disable irrelevant ingestion through configuration rather than deletion. Define migration and rollback plans.

### **5.2 — Research profiles and taxonomy**

Introduce a profile abstraction compatible with the existing Signal model. Support stable domain identifiers, English/Korean aliases, subtopics, inclusion/exclusion rules, source preferences and multi-domain classification. Seed the six domains from the companion profile. Avoid hard-coding a single research subject into the ingestion pipeline.

### **5.3 — Academic ingestion**

Adapt existing OpenAlex, Crossref and Semantic Scholar queries to active domains. Preserve source IDs, DOI, canonical URL, title, authors, dates, publication type and provenance. Distinguish missing values from inferred values. Add bounded queries, deduplication, idempotent persistence and adapter failure isolation. Keep irrelevant sources disabled by default.

### **5.4 — Relevance and retrieval**

Adapt deterministic rules and classification prompts to the new profile. Reuse embeddings and reranking where compatible; version embedding inputs and reindex only when necessary. Separate topical relevance, source credibility, uncertainty and publication recency. Build a small labeled evaluation set covering all six domains and ambiguous terms.

### **5.5 — Academic dashboard**

Provide an overview, searchable signal feed, domain/source/type filters, source links and distinct Latest Research and Foundational Literature views. Show why an item matched and distinguish metadata-only records from accessible full text. Keep existing visual language where practical.

**Exit gate:** all six domains configurable; repeated ingestion does not duplicate records; representative records trace to original sources; search and filters work; evaluation and regression tests pass; existing data remains intact.

## **5\. Phase 6 — Humanities sources and relevance calibration**

* 6.1: Audit source coverage, licensing, API permissions, quotas and metadata quality. Evaluate PhilPapers, Stanford Encyclopedia of Philosophy, PubMed and DOAJ; do not assume programmatic access.  
* 6.2: Integrate approved sources individually with fixtures, provenance and rate limits. Support manual entry for books, reference works and inaccessible sources.  
* 6.3: Expand a human-labeled evaluation set with positive, negative, ambiguous and cross-domain examples. Compare deterministic, semantic and hybrid retrieval; measure precision at K, recall on the labeled set, and ranking quality where labels permit.  
* 6.4: Tune relevance thresholds and weights, document limitations, and test cost and fallback behavior. Keep paid evaluators optional and explicitly approved.

**Exit gate:** source access documented; approved adapters tested; relevance results reproducible and reviewed; no unsupported claims of scholarly quality.

## **6\. Phase 7 — Reading library and research notes**

* 7.1: Saved items, reading status (to read, reading, completed, archived), collections and tags.  
* 7.2: Private structured notes with central question, argument, concepts, evidence, counterarguments, source locators and further questions.  
* 7.3: Human-reviewed AI-assisted summaries, clearly separated from original material and personal reflections. Do not infer full-text findings from abstracts alone.  
* 7.4: Export notes and citations in practical formats; enforce ownership and access controls before exposing private data.

**Exit gate:** a user can save, annotate, retrieve and export a source; notes remain private; provenance and reading status survive updates.

## **7\. Phase 8 — Research briefs and scheduled collection**

* 8.1: Opt-in ingestion scheduling with bounded retries, idempotency, logs, failure isolation and cost limits.  
* 8.2: Daily/weekly research briefs with source links, novelty context, uncertainty and explicit separation of evidence and AI interpretation.  
* 8.3: Optional research questions aligned with the Tuesday–Saturday study routine; rotate domains without forcing unrelated connections.  
* 8.4: Review queue, pause controls and operational monitoring. No automatic external publishing.

**Exit gate:** scheduled runs are observable, bounded and recoverable; briefs cite traceable sources; user can disable automation.

## **8\. Phase 9 — Thinkers and concept relationships**

* 9.1: Author/thinker identity resolution and curated concept records; distinguish people with similar names.  
* 9.2: Evidence-backed relationships between works, thinkers, concepts and domains. Record relationship type, source and confidence; distinguish documented influence from proposed comparison.  
* 9.3: Simple relationship exploration and research trails; consider graph visualization only after the underlying data proves useful.

**Exit gate:** relationships are traceable and editable; unsupported connections are labeled as hypotheses; interface supports meaningful exploration.

## **9\. Scope boundaries and release policy**

Defer the Korean Ancient Shipwreck Atlas, expedition tracking, advanced graph visualization, unrestricted autonomous agents and broad multi-user expansion until explicitly reprioritized. Do not delete historical marine data. Prioritize a personal research workflow over feature volume.

For every milestone: inspect → plan → approve → implement on a feature branch → test → review → obtain release authorization → commit/merge/tag/push as authorized. Record changed files, exact checks, known limitations and rollback considerations. Do not deploy or run destructive database operations without explicit authorization.

No calendar deadlines are imposed. Complete one small milestone at a time. The immediate next action is baseline verification, not a new schema migration.

