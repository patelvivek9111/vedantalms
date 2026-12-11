# Canvas Peer Review — Recreation Spec

**Feature name:** Peer Review (assignment peer-assessment workflow)  
**Host observed:** Canvas Lite `https://canvaslite.instructure.com/` · course `40939`  
**Research phases:** Task 3 (flag config) · **Phase F2** (dual-student UI + allocation attempts) · Phase G (allocation reconcile)  
**Capability:** **CAP-026** — register level **L3** (not L4)  
**Status:** Dual submit + Peer Reviews management UI **SEEN**; durable reviewer↔reviewee **allocation incomplete / unavailable on Canvas Lite** (**VERIFIED_LIMITATION**, G-R11 / BT-377)  
**Purpose:** Evidence-backed blueprint to recreate Peer Review behavior.  
**Authority:** Observed Canvas Lite only. Labels: **SEEN** / **WORKED_OUT** / **UNKNOWN**.  
**Not authorization** to implement MySL8TE product code.

---

## 1. What this feature is

Peer Review lets an instructor turn an assignment into a peer-assessment cycle:

1. Students **submit** their own work.
2. Each student is **allocated** one or more other students’ submissions to review.
3. Reviewers open those submissions and leave **at least one comment** (completion rule **SEEN** on management page).
4. Instructor **monitors** who has reviews assigned/completed and still grades normally in SpeedGrader / Gradebook.

It is an **assignment setting + allocation/management surface + student assigned-reviews panel**, not a separate top-level Canvas app.

Primary evidence: `CANVAS-ASN-051`, `CANVAS-PF2-PEER-*`, BT-198, BT-377, `phase_f2_peer_ids.json`, `phase_f2_execution.md`, CAP-026.

---

## 2. What was verified vs blocked (honest scope)

| Stage | Result on Canvas Lite | Class |
|-------|----------------------|-------|
| Enable `peer_reviews` on assignment | Persists `true` | **SEEN** |
| `automatic_peer_reviews` + `peer_review_count` | Stored on create | **SEEN** |
| Related flags on Assignment API | `anonymous_peer_reviews`, `intra_group_peer_reviews` present | **SEEN** (fields); workflows **NOT fully exercised** |
| A + B text submissions on peer-enabled asn | Both submitted | **SEEN** |
| Assignment sidebar link **Peer Reviews** | Present when peer enabled | **SEEN** |
| `/assignments/:id/peer_reviews` management page | Loads with student list, Add UI, auto-assign copy | **SEEN** |
| Student assignment page **Assigned Peer Reviews** section | Shows (often “None Assigned”) | **SEEN** |
| Completion rule copy | “commented at least once on the page” | **SEEN** |
| Manual allocate via UI Select Student + **Add** | Controls SEEN; durable pairs **not** created E2E | **PARTIAL → VERIFIED_LIMITATION** |
| Auto-allocate after submit | Polled list stayed empty | **VERIFIED_LIMITATION** (Lite) |
| Assign API `POST …/peer_reviews` variants | **404** / non-creating on Lite | **VERIFIED_LIMITATION** |
| Full cycle: assign → student review UI → complete → instructor see done | **Not completed** as L4 | **UNKNOWN / blocked by allocation** |
| Anonymous peer reviews E2E | Flag exists; cycle not run | **UNKNOWN** |
| Rubric-required peer review E2E | Rubric buttons on asn page SEEN; peer+rubric cycle not run | **UNKNOWN** |

**Bottom line for recreators:** Implement the full product contract below; treat Canvas Lite allocation failure as an **environment limitation**, not as proof that Peer Review “only configures a flag.”

---

## 3. Product entry points

### 3.1 Instructor — enable on assignment — SEEN

- New/Edit Assignment form exposes peer review controls (Task 3 form inventory: peer reviews among create fields — `CANVAS-ASN-004`).
- API create/update accepts:
  - `peer_reviews: true|false`
  - `automatic_peer_reviews: true|false`
  - `peer_review_count: N` (F2 used `1`)
  - `anonymous_peer_reviews` (API field **SEEN**)
  - `intra_group_peer_reviews` (API field **SEEN**; group-set interaction **UNKNOWN** E2E)
- Example Task 3 fixture: assignment `801189` “REA Peer Review Essay”, `peer_reviews=true` (`CANVAS-ASN-051`).
- F2 labs: manual lab `…Peer Review Lab…` and auto lab `…Peer AutoCycle…` (ids in scripts / `phase_f2_peer_ids.json`: prior `819100`, auto `819108`).

Optional feature flag probe: `peer_reviews_for_a2` toggled on in F2 script (**SEEN** attempt; product necessity **UNKNOWN**).

### 3.2 Instructor — Peer Reviews management page — SEEN

Path:

```
/courses/{course_id}/assignments/{assignment_id}/peer_reviews
```

Reached from assignment show page **Related Items** sidebar → **Peer Reviews** (person + gear icon) — **SEEN** (`CANVAS-PF2-PEER-INSTR-ASSIGN-UI`, `CANVAS-PF2-PEER-AUTO-PAGE`).

### 3.3 Student — assignment page — SEEN

After submit, student assignment page shows:

- Submission status (“Submitted!” + timestamp + Submission Details link)
- Section **Assigned Peer Reviews**
- Value **None Assigned** when no allocations exist (**SEEN** on Student A/B shots)
- Peer review links appear when allocations exist (**WORKED_OUT** from product copy + scripts looking for `/peer review/i` anchors; not E2E-proven on Lite after successful assign)

### 3.4 APIs exercised (behavioral, not a public SDK dump)

| Call | Intent | Lite result |
|------|--------|-------------|
| `POST /api/v1/courses/:id/assignments` with peer fields | Create peer-enabled asn | **SEEN** 200 |
| `GET …/assignments/:id/peer_reviews` | List allocations | **SEEN** (empty list when unallocated) |
| `POST …/submissions/:user_id/peer_reviews` `{reviewer_id}` | Manual assign | **404 / fail** on Lite |
| Other POST body/path variants | Same | **fail** on Lite |
| Student `GET …/users/self/assignments/:id?include[]=peer_reviews` | Assigned reviews | probed; no durable assigns |
| Comment via `PUT …/submissions/:user_id` `{comment:{text_comment}}` | Leave review comment | attempted after assign; depends on allocation |

---

## 4. UI layout — recreate these surfaces

### 4.1 Assignment show (instructor) — SEEN

When `peer_reviews` is on, Related Items includes:

| Item | Notes |
|------|-------|
| SpeedGrader | Normal grading |
| Download Submissions | Batch download |
| **Peer Reviews** | Opens allocation manager |
| Grading Status | e.g. “2 out of 2 Submissions Graded” |

Rubric affordances (`+ Create Rubric`, `Find Rubric`) appear on assignment page (**SEEN**); peer-required-rubric coupling **UNKNOWN**.

### 4.2 Peer Reviews management page — SEEN

```
┌─────────────────────────────────────────────────────────────┬──────────────────────────┐
│ {Assignment Title} Peer Reviews                             │ ← Back to Assignment     │
│                                                             │                          │
│ “Peer reviews will be considered complete when students     │ Explainer: list shows    │
│  have commented at least once on the page.”                 │ who reviews whom         │
│                                                             │                          │
│ [Search…………] [All ▾] [Submit]                               │ Automatically Assign     │
│                                                             │ Reviews                  │
│ Student A                                                   │ Copy: assign to users    │
│   None Assigned                                             │ who submitted but have   │
│   Give {Name} another submission to assess +                │ no reviews yet →         │
│   [ Select Student ▾ ]  [ Add ]                             │ configure via Edit       │
│                                                             │ Assignment               │
│ Student B                                                   │                          │
│   None Assigned                                             │ [ Edit Assignment ]      │
│   Give … + / Select / Add                                   │                          │
└─────────────────────────────────────────────────────────────┴──────────────────────────┘
```

**Observed controls:**

| Control | Behavior (observed) |
|---------|---------------------|
| Search + All filter + Submit | Filter student list (**SEEN** chrome) |
| Per-student status | “None Assigned” until pairs exist |
| “Give X another submission to assess +” | Expands/enables manual picker |
| `[ Select Student ]` dropdown | Lists peer candidates (A/B names **SEEN** in options) |
| **Add** | Intended to create reviewer→submission assignment; on Lite did **not** yield API peer_review records / still “None Assigned” after clicks (**VERIFIED_LIMITATION**) |
| Automatically Assign Reviews (sidebar) | Points instructor to Edit Assignment for auto config |
| Edit Assignment | Returns to assignment settings |
| Back to Assignment | Return to show page |

### 4.3 Student assignment panel — SEEN

```
Submitted!  {timestamp}
Submission Details
Assigned Peer Reviews
  None Assigned          ← when unallocated
Comments:
```

When allocated (intended product behavior — **WORKED_OUT** from Canvas design + F2 scripts):

- One or more links to peer submissions to assess
- Opening link → submission view where reviewer comments
- Completion when ≥1 comment left (**SEEN** rule text)

---

## 5. Configuration model (Assignment fields)

| Field | Type | Observed | Notes |
|-------|------|----------|-------|
| `peer_reviews` | bool | **SEEN** | Master enable |
| `automatic_peer_reviews` | bool | **SEEN** | Auto-allocate after submit |
| `peer_review_count` | int | **SEEN** | Reviews per student (F2=`1`) |
| `anonymous_peer_reviews` | bool | **SEEN** field | Hide identities; E2E **UNKNOWN** |
| `intra_group_peer_reviews` | bool | **SEEN** field | Restrict to group; E2E **UNKNOWN** |

**WORKED_OUT product rules** (from UI copy + flags; not all Lite-proven):

- Auto-assign targets users who **have submitted** and **don’t already have** reviews assigned.
- Manual assign can add additional assessments (“another submission to assess”).
- Completion ≠ grade submission; completion = **commented at least once** on the reviewed submission page.
- Instructor grading remains independent (F2 still set instructor grades 8/7 on peer labs).

---

## 6. Data model to recreate (logical)

### 6.1 Entities

**AssignmentPeerConfig** (on Assignment)

| Field | Status |
|-------|--------|
| peer_reviews | SEEN |
| automatic_peer_reviews | SEEN |
| peer_review_count | SEEN |
| anonymous_peer_reviews | SEEN (field) |
| intra_group_peer_reviews | SEEN (field) |

**PeerReviewAllocation** (missing durable instances on Lite)

| Field | Status | Notes |
|-------|--------|-------|
| id | UNKNOWN on Lite | Would appear in GET list |
| assignment_id | WORKED_OUT | |
| user_id (reviewee / submission owner) | WORKED_OUT | Canvas API naming: submission user |
| assessor_id (reviewer) | WORKED_OUT | F2 scripts expected these keys |
| submission_id | WORKED_OUT | |
| workflow / completed | WORKED_OUT | completed after comment rule |
| anonymous display | UNKNOWN | |

**PeerReviewCompletion**

| Rule | Status |
|------|--------|
| Complete when reviewer left ≥1 comment on assessed submission page | **SEEN** (UI copy) |
| Whether rubric assessment also required | **UNKNOWN** |

Relationships:

```
Assignment 1—0..1 PeerConfig
Assignment 1—* Submission (student work)
Assignment 1—* PeerReviewAllocation
PeerReviewAllocation many-to-one Reviewer (User)
PeerReviewAllocation many-to-one Reviewee Submission
PeerReviewAllocation 0—* SubmissionComment (reviewer comments)
```

---

## 7. End-to-end workflows (recreate these)

### 7.1 Manual peer review cycle (intended / partially SEEN)

**Preconditions:** ≥2 StudentEnrollment users; peer_reviews enabled; both submitted.

1. Instructor publishes peer-enabled assignment.
2. Student A and B submit (text entry used in F2 — **SEEN**).
3. Instructor opens **Peer Reviews** page.
4. For Student A: Select Student → choose B → **Add** → A assigned to assess B’s submission.
5. For Student B: Select A → **Add** → mutual (or other graph) allocation.
6. Student A assignment page shows Assigned Peer Reviews link(s) (not “None Assigned”).
7. A opens B’s submission → leaves comment → review marked complete.
8. Instructor page updates assigned/completed state; instructor may still grade.

**Lite actual:** Steps 1–3 **SEEN**; step 4–5 controls **SEEN** but allocations did not persist; 6–8 **not verified**.

### 7.2 Automatic peer review cycle (intended / blocked on Lite)

1. Create assignment with `peer_reviews=true`, `automatic_peer_reviews=true`, `peer_review_count=1`.
2. A and B submit.
3. System allocates reviewers among submitters lacking reviews.
4. Students see assigned reviews; complete via comment.
5. Instructor monitors.

**Lite actual:** Config + dual submit + empty peer list + management UI **SEEN**; auto list never filled (**VERIFIED_LIMITATION**).

### 7.3 Instructor monitoring + grading — PARTIAL SEEN

- Peer Reviews page is the allocation dashboard (**SEEN**).
- SpeedGrader / posted grades still work on same assignment (**SEEN** instructor grades after peer probes).
- Whether peer comments appear distinctly labeled as peer reviews in SpeedGrader **UNKNOWN** (comments API used generically in scripts).

### 7.4 Isolation / privacy — UNKNOWN / deferred class

- Reviewer should see assigned peer submission, not necessarily all submissions (**WORKED_OUT** product expectation).
- Anonymous mode should hide names (**UNKNOWN** E2E).
- Student must not see unassigned peers’ work via peer UI (**UNKNOWN** E2E; related cross-submission 403 patterns exist elsewhere in F2/F3 research).

---

## 8. State machine (logical)

```
[Peer disabled]
     │ enable peer_reviews
     ▼
[Peer enabled — awaiting submissions]
     │ ≥1 student submits
     ▼
[Submitted pool]
     │ manual Add  OR  automatic_peer_reviews allocator
     ▼
[Allocated]  (reviewer has N assessments, N ≤ peer_review_count or manual extras)
     │ reviewer opens submission + leaves ≥1 comment
     ▼
[Review complete]
     │ instructor grades (independent)
     ▼
[Graded]  (peer complete may still be tracked separately)
```

On Canvas Lite research path, the graph stopped at **Submitted pool** with UI showing **None Assigned**.

---

## 9. Permissions & prerequisites

| Role | Can configure peer settings | Can open Peer Reviews manager | Can be allocated | Can complete review |
|------|----------------------------|-------------------------------|------------------|---------------------|
| Instructor | SEEN | SEEN | N/A | N/A |
| TA | UNKNOWN E2E for peer manager | UNKNOWN | N/A | N/A |
| Student | No | No | Yes (needs StudentEnrollment) | Yes when allocated |
| Student View / Test Student alone | Insufficient for real A↔B cycle | — | — | — |

**Hard prerequisite (research):** ≥2 real **StudentEnrollment** identities. Single Test Student / Student View cannot complete pairing (**documented** in verification audit / remaining gaps).

F2 used Student A `95635` and Student B `95629` successfully for **submit + UI**, but not for durable allocation on Lite.

---

## 10. Failure modes & limitations (do not fake as PASS)

| Issue | Classification | Recreate implication |
|-------|----------------|----------------------|
| Assign API 404 / non-create | VERIFIED_LIMITATION (Canvas Lite) | Your product should still implement assign; don’t omit because Lite failed |
| UI Add leaves “None Assigned” | VERIFIED_LIMITATION | Manual assign must persist allocation records |
| Auto assign empty after dual submit | VERIFIED_LIMITATION | Implement allocator over submitted users |
| Full comment-complete E2E | UNKNOWN on Lite | Still required for parity recreation |
| Anonymous / intra-group / rubric-required | UNKNOWN | Optional advanced modes; fields exist on Assignment |
| CAP-026 L3 not L4 | Register truth | Don’t claim full peer-cycle parity from research alone |

---

## 11. Recreation blueprint

### 11.1 Minimum viable Peer Review

1. Assignment flags: enable, automatic, count, anonymous, intra-group.
2. After submit, maintain a **submitted pool**.
3. **Manual allocator UI**: per reviewer, pick reviewee submission → create `PeerReviewAllocation`.
4. **Automatic allocator**: for each submitter with fewer than `peer_review_count` assignments, assign other submitters’ work (fair distribution algorithm — exact Canvas algorithm **UNKNOWN**; recreate with deterministic round-robin or random-without-self as a documented choice).
5. Student **Assigned Peer Reviews** list with deep links to assess.
6. Reviewer comment on submission; mark allocation complete when ≥1 comment from assessor on that submission.
7. Instructor dashboard: who is assigned what; None Assigned vs assigned vs complete.
8. Keep instructor grading orthogonal.

### 11.2 Suggested logical API (derived needs — not Canvas private dump)

```
GET    /assignments/:id/peer_reviews
POST   /assignments/:id/peer_reviews          { reviewer_id, user_id }  // allocate
DELETE /assignments/:id/peer_reviews/:prid    // unassign (UNKNOWN if Canvas supports; useful)
POST   /assignments/:id/peer_reviews/auto     // run automatic allocator
GET    /users/self/assignments/:id?include=peer_reviews
POST   /submissions/:id/comments              // reviewer comment → may complete PR
```

### 11.3 Logical allocation record

```json
{
  "id": 1,
  "assignment_id": 819108,
  "assessor_id": 95635,
  "user_id": 95629,
  "submission_id": 422xxxx,
  "workflow_state": "assigned|completed",
  "anonymous": false,
  "completed_at": null
}
```

### 11.4 Must-pass tests for a future rebuild / audit

| Test | Must observe |
|------|--------------|
| Config persist | `peer_reviews` / auto / count round-trip |
| Dual submit | A and B submissions exist |
| Manual allocate | GET list length ≥2 after Add; student pages leave “None Assigned” |
| Auto allocate | After dual submit with auto=true, both have ≥1 assignment |
| Complete via comment | Allocation → completed after reviewer comment |
| Instructor dashboard | Shows assigned names (not only None Assigned) |
| Negative | Reviewer cannot be assigned self; unassigned peer work not listed |

Research BT anchors: **BT-198** (PARTIAL→L3), **BT-377** (VERIFIED_LIMITATION allocation).

---

## 12. Screenshot & evidence index

| Topic | Paths |
|-------|-------|
| Peer flag / asn show | `screenshots/instructor/assignments/CANVAS-ASN-051_peer_review.jpeg` |
| Sidebar Peer Reviews link | `screenshots/instructor/peer_review/CANVAS-PF2-PEER-INSTR-ASSIGN-UI.jpeg` |
| Management page (None Assigned) | `CANVAS-PF2-PEER-AUTO-PAGE.jpeg`, `CANVAS-PF2-PEER-UI-ASSIGN-*.jpeg`, `CANVAS-PF2-PEER-UI-ADDED.jpeg` |
| Student Assigned Peer Reviews | `screenshots/student_a/peer_review/CANVAS-PF2-PEER-A-ASN.jpeg`, `…/student_b/…` |
| Auto student views | `CANVAS-PF2-PEER-AUTO-STU-A.jpeg`, `…-B.jpeg` |
| Scripts | `_pf2_peer.py`, `_pf2_peer_auto.py`, `_pf2_peer_fix.py`, `_pf2_peer_ui_assign.py`, `_pf2_peer_add_click.py` |
| IDs ledger | `phase_f2_peer_ids.json` (`assigned_ok: false`, `reviews: []`) |
| Phase narrative | `phase_f2_execution.md` |
| Register | `master_capability_register.md` CAP-026 |
| Gap / G reconcile | `remaining_gaps.md` GAP-05; `phase_g_loop_state.json` G-R11 |

---

## 13. One-paragraph product definition (for builders)

**Peer Review** is an assignment-scoped assessment mode that, after students submit, allocates other students’ submissions to reviewers (manually via a Peer Reviews manager with Select Student + Add, or automatically among submitters up to `peer_review_count`), shows those assignments on the student assignment page, treats a review as complete when the reviewer leaves at least one comment on the assessed submission, and leaves final scoring to the instructor — with optional anonymous and intra-group modes represented on the Assignment record.

---

## 14. Explicit non-claims

- Not a claim that Canvas Lite completed a full peer-review cycle (it did **not**).
- Not proof of Canvas’s exact auto-assignment algorithm or DB schema.
- Not proof of anonymous, rubric-gated, or intra-group peer E2E behavior.
- Not MySL8TE implementation authorization or parity PASS for CAP-026 L4.
- Allocation failure is scoped as **Canvas Lite limitation** in Phase G; do not silently generalize to all Canvas without re-test.
