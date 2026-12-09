# Session Note — Knowledge-Enabled Development Workflow

## Session metadata

- Date: 2026-12-08
- Project: Almetal Integrated Margin System
- Path: `.opencode/sessions/2026-12-08_knowledge_workflow_session.md`
- Status: Draft; ready for requester review
- Primary topic: cross-project knowledge layer for human developers and AI agents

## Purpose of this note

This note captures the state of the conversation about replacing or complementing
manual, project-local narrative files (`README.md`, `TESTS.md`) with a navigable
knowledge layer based on stable IDs and explicit relationships.

The goal is to let an agent continue this work later without re-reading the
entire conversation or large repository files.

## How an agent should use this file

1. Read the "Current decisions" section first.
2. Read the original conversation only if a specific detail is missing.
3. Do not implement anything before the requester approves the approach.
4. Start from the "Next actions" section.
5. Keep every proposed rule traceable to a source record or repository file.

## Resume instructions for the next agent

- Treat this note as a checkpoint, not as the full conversation.
- The user wants to reduce uncontrolled growth of `README.md` and `TESTS.md`
  across multiple projects.
- The proposed solution is a record-based index with IDs and relationships,
  similar to NetSuite related records.
- Implement progressively: first profile one project, then evaluate a host
  platform, then pilot one initiative.

## Original request

The user wants a more adequate way to manage plan, test, and status data than
writing long Markdown files. The goal is a development ecosystem that is more
organized, structured, and precise for both the project and the agent.

## Requirements extracted from the conversation

1. Support multiple projects, not just one.
2. Expose stable identifiers that an AI agent can query directly.
3. Keep local `README.md` and `TESTS.md` from growing without limits.
4. Separate per-project content from reusable cross-project knowledge.
5. Allow an agent to widen its context only when needed and only with permission.
6. Enable reuse of knowledge from previous projects.
7. Provide explicit relationships between records, similar to NetSuite related
   records.
8. Let an agent avoid unnecessary token consumption by navigating relationships
   instead of scanning whole files.
9. Treat vector search as optional discovery, not as the source of truth.
10. Preserve human approval for code changes, account test results, policy
    changes, and promotion of reusable knowledge.

## Current decisions

These are decisions discussed but not yet formally approved:

1. Keep the repository and Git as the source of truth.
2. Add a navigable index layer with stable IDs and explicit relationships.
3. Start with a minimal record model:
   - Project
   - Policy
   - Requirement / Initiative
   - Slice
   - Test case
   - Test run
   - Change link
   - Decision
   - Reusable knowledge
4. Preserve narrative Markdown for plans and reasoning.
5. Use selective retrieval by ID rather than loading large documents.
6. Treat vector search as a complement, not a primary mechanism.
7. Enforce progressive context for agents.
8. Require explicit permission for cross-project access.
9. Treat the NetSuite related-record model as the primary navigation metaphor.
10. Evaluate existing tools before building a custom platform.

## What already exists in the current project

The current project already demonstrates the problems discussed:

- `README.md` mixes business rules, script reference, object catalog, known
  issues, history, and initiative status.
- `TESTS.md` stores test cases, results, risks, and findings.
- Plan files in `planes/` repeat some status information and reference narrative
  requirements.
- The SmartLinks and file-attachment navigation in this editor show how an agent
  can follow files without loading everything at once.

## Concepts that need clarification

The following terms may need a short definition when the proposal is shared with
other people:

- **Vector index**: a search method that compares text by meaning rather than by
  exact keywords.
- **Related records**: explicit links between records, like NetSuite's related
  records between source and target transactions.
- **Progressive context**: loading only the record or relationship needed for the
  current task, then loading more on demand.
- **Source of truth**: the single authoritative location for a fact.
- **Reusable knowledge**: a validated solution promoted from one project to a
  shared scope, with clear reuse limits.

## Workflow proposal to resume

### Step 1 — Validate the approach

- Confirm that the scope is cross-project, not a single repository.
- Define what the knowledge layer will and will not store.
- Get explicit approval from the requester before selecting a platform.

### Step 2 — Define record schemas

For each record type, define:

- Stable ID format.
- Required fields.
- Response format for agents.
- Relationship types.
- Ownership and approval workflow.
- Archived and deprecated states.

### Step 3 — Evaluate existing platforms

Compare these platforms against the record model and API access:

- Issue and work trackers already connected to the repositories.
- Test management tools that expose cases and runs through an API.
- Engineering knowledge portals that provide a project catalog.
- If no tool supports explicit relationships and progressive access, evaluate a
  thin custom index layer.

### Step 4 — Build a pilot

Use an existing initiative, ideally a small one, to test the model.

Possible source materials already in this project:

- The Single Transformation draft plan.
- The `TESTS.md` section for a closed or draft initiative.
- The `README.md` capability map.

### Step 5 — Define agent access

- Allow the agent to start with only the current project profile.
- Add retrieval operations for records and relationships.
- Log each retrieval, including the source record ID and version.

### Step 6 — Migrate gradually

Do not migrate all files at once. Move one initiative or one test suite, verify
consistency, then migrate the next project.

## Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Index drifts from repository | Medium | Wrong context | Link records to repo path and commit |
| Cross-project data leak | Medium | Confidentiality | Permissions and safe querying |
| Record duplication | High | Maintenance cost | Define one owner per fact |
| Too many record types early | Medium | Complexity | Start minimal, expand after pilot |
| Unvalidated knowledge reuse | Medium | Incorrect decisions | Promotion and review process |
| Tool lacks API or stable IDs | Medium | Lock-in | Evaluate API before committing |
| Vector results look relevant but are wrong | Medium | Wrong context | Treat vectors as suggestions only |
| Agent owns updates without approval | High | Unreliable state | Read/write scopes and audit log |

## Findings

1. The current project already has a strong separation between narrative rules,
   script reference, and plan history.
2. Repeated status data across `README.md`, `TESTS.md`, and plan files indicates
   a need for a single status owner.
3. Explicit IDs and relationships would let agents retrieve small, precise
   records instead of scanning long Markdown files.
4. The NetSuite related-record metaphor matches the desired navigation model
   better than a general search index.
5. Vector search can help find related knowledge across different wording but
   cannot replace verified relationships.
6. Token savings must come from selective retrieval, not from the existence of a
   separate database.
7. The current session already produced a draft proposal earlier in the
   conversation; that proposal can be reused and refined.

## Next actions

1. Confirm the file path and format where the proposal should live.
2. Get the requester's decision on whether the solution applies to one project
   or multiple projects.
3. Choose one small initiative as a pilot.
4. Draft the minimal record schemas and ID rules.
5. Evaluate at least one existing tool against the required capabilities.
6. Return with a small report comparing the chosen tool and the required workflow.

## End of session

- Last input: create a detailed session note to resume later.
- No code changes were made.
- No test cases were proposed or executed.
- The next step is to save this note, then continue with the workflow evaluation.
