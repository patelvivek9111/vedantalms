# Canvas DocViewer (Canvadocs) — Recreation Spec

**Feature name:** DocViewer (Instructure product surface also called **Canvadocs**)  
**Host observed:** `canvadocs.instructure.com` (iframe), launched from Canvas Lite `canvaslite.instructure.com`  
**Research course:** `40939` · Phases Task 4 / 4A / F3 / **F3A** / F3D  
**Status of research:** F3A **ACCEPTED_WITH_LIMITATIONS**; CAP-035/036/037 **L4**; CAP-027 student_annotation **L3/PASS** (F3D)  
**Purpose of this doc:** Evidence-backed blueprint to recreate the *behavior* of the whole DocViewer annotation experience (not just Download).  
**Authority:** Observed Canvas Lite only. Do not treat this as the internal Canvadocs source design. Labels: **SEEN** / **WORKED_OUT** / **UNKNOWN**.  
**Safe MySL8TE build plan (phases + tests):** [`docviewer_safe_implementation_plan.md`](./docviewer_safe_implementation_plan.md)

---

## 1. What this feature is

DocViewer is Canvas’s in-browser document preview + markup system used when a file submission (PDF/DOCX/PPTX/XLSX, etc.) is opened for review.

It is **not** SpeedGrader itself. SpeedGrader (and student submission / View Feedback surfaces) **embed** DocViewer in an iframe so graders and students can:

- page through / zoom / rotate / download an annotated PDF
- place on-document marks (pins, highlights, strikeouts, free text, freehand, area boxes)
- attach threaded comments to those marks
- persist marks against a specific submission attempt / attachment
- let the student reopen the same annotated preview later

The screenshot you pointed at is this whole DocViewer chrome: light nav bar (Download, page, zoom, fit), dark annotation toolbar, document canvas with marks, and right-hand comment cards.

Primary finding clusters: `CANVAS-ANN-*`, `CANVAS-PF3A-*`, BT-226–244, BT-305–308; data entity **DocumentAnnotation** in `data_model.md`.

---

## 2. Product entry points (how users reach it)

### 2.1 Instructor / TA — SpeedGrader (primary research path) — SEEN

1. Instructor opens assignment SpeedGrader for a file submission (PDF/DOCX/…).
2. Canvas loads `#submission-preview-iframe` (id **SEEN**).
3. Iframe navigates through Canvas ` /api/v1/canvadoc_session?blob=<JWT> ` then lands on `https://canvadocs.instructure.com/1/sessions/<sessionJWT>…`.
4. Session blob includes `enable_annotations: true` when markup is allowed (**SEEN**).
5. When hydrated, DocViewer shows document pages + toolbars + existing `Annotation-*` DOM nodes.

### 2.2 Student — annotated feedback preview — SEEN

1. Student opens their submission for an assignment that has instructor marks.
2. Exact visible link text “View Feedback” was **not** reliably found as an `<a>` in F3A automation (**SEEN restriction**).
3. Working entry path (**SEEN**): attachment / submission `preview_url` that resolves to `/api/v1/canvadoc_session?blob=…` and opens the same DocViewer with marks.
4. Student session JWT observed with `enrollment_type: "student"` and `enable_annotations: true` (student can see marks; reply create UI partially exercised).

### 2.3 Student Annotation assignment type — SEEN (F3D)

Separate workflow where the **student** annotates a course-provided document:

| Requirement | Observation |
|-------------|-------------|
| `submission_types` includes `student_annotation` | SEEN |
| Create requires `annotatable_attachment_id` (course file) | SEEN — create **400** without file |
| Student opens DocViewer iframe on assignment | SEEN (`canvadoc_session` iframe) |
| Submit → `submission_type=student_annotation` | SEEN (e.g. submission `4223395`) |
| Instructor grades; student sees grade + comment | SEEN (22/25 + feedback string) |
| Attempt 2 via New Attempt | SEEN |

This is the same DocViewer shell, different ownership of who creates marks first.

---

## 3. UI layout — recreate this chrome

Observed layout (matches the reference screenshot):

```
┌──────────────────────────────────────────────────────────────────────────┐
│ LIGHT NAV BAR                                                            │
│ [Download annotated PDF]  Page < n > of N   − ZOOM +   [Fit/Fullscreen] │
├──────────────────────────────────────────────────────────────────────────┤
│ DARK ANNOTATION TOOLBAR                                                  │
│ [Select] [Point] [Highlight] [T Freetext] [Strikeout] [Draw] [Area]      │
│ (+ color / size controls when a markup tool is active)                   │
├────────────────────────────────────────┬─────────────────────────────────┤
│ DOCUMENT CANVAS (PDF.js-style pages)   │ COMMENT SIDEBAR                 │
│  · page bitmaps / textLayer            │  · “↑ N More Comments”          │
│  · yellow highlight rects              │  · cards per annotation         │
│  · red strikeout lines                 │  · author name                  │
│  · blue pin glyphs                     │  · comment body                 │
│  · freehand paths / area rects         │  · reply count / Create comment │
│  · freetext overlays                   │                                 │
└────────────────────────────────────────┴─────────────────────────────────┘
```

### 3.1 Light navigation bar — SEEN

| Control | Accessible name / title | Behavior (observed) |
|---------|-------------------------|---------------------|
| Download | **Download annotated PDF** | Exports annotated PDF (arrow in your screenshot) |
| Page prev/next | Page controls | “Page \< n \> of N” |
| Zoom out / Zoom in | Zoom Out / Zoom In | Label “ZOOM” between buttons |
| Rotate | Rotate Page Clockwise By 90 Degrees | 90° clockwise |
| Fit / fullscreen | present on far right | Fit-to-view / expand (**SEEN** as control; exact fit algorithm UNKNOWN) |

### 3.2 Dark annotation toolbar — SEEN

Exact tool titles from live inventory (`task4_canvadoc_tools.json`, F3A):

| Order (approx.) | Title | Role |
|-----------------|-------|------|
| 1 | Selection | Mode only — select/move existing marks; does **not** create |
| 2 | Point annotation | Drop pin; opens comment |
| 3 | Highlight annotation | Drag over text → yellow (or chosen color) band |
| 4 | Freetext annotation | Place editable text box on page |
| 5 | Strikeout annotation | Drag over text → strike line |
| 6 | Free draw annotation | Freehand path (circle, underline, arrow, X, diagram exercised) |
| 7 | Area annotation | Drag rectangle (observed red `#EE0612` area) |

Also observed while marks selected: **Move Annotation**, **Create comment**, **delete comment entry**, **delete annotation** (+ Ok confirm).

### 3.3 Color palette — SEEN

When a markup tool is active, color buttons with aria `Annotation markup color <Name>`:

Red, Orange, Yellow, Brown, Green, Dark Blue, Blue, Pink, Purple, Dark Gray.

Freetext also exposes **size** controls when toolbar ready (**SEEN** inventory; exact size scale UNKNOWN).

### 3.4 Document canvas — SEEN / WORKED_OUT

- Multi-page document rendered as canvases (PDF.js presentation **WORKED_OUT** from JWT claim `r=pdfjs` for PDF **and** DOCX sessions).
- Text selection layer `.textLayer` used for highlight/strikeout gestures (**SEEN** in F3A scripts).
- On-document marks appear as SVG/DOM nodes with ids like `Annotation-<uuid>`.
- Pin icons, highlight fills, strike lines, freehand paths, area rects, freetext labels all **SEEN** on instructor PDF after F3A.

### 3.5 Comment sidebar — SEEN (UI) / PARTIAL (reply E2E)

- Stack of comment cards tied to marks.
- Author display (research fixtures used instructor / synthetic names).
- Card content = comment text; some tools create mark-only first (highlight/strikeout often `comment: null` in ledger until comment added).
- “N More Comments” / scroll affordance for overflow (**SEEN** in product UI pattern; screenshot reference).
- Student path: **Create comment** control **SEEN**; durable bidirectional reply receipt to instructor **not proven** (F3A-R01 **VERIFIED_LIMITATION** / PARTIAL).

---

## 4. Annotation tools — behavioral contract

Use this as the recreate matrix. Prefer F3A outcomes over earlier Task 4A PARTIAL toolbar-only rows.

### 4.1 Instructor PDF matrix (`819424`) — F3A

| Tool | Create visible | Edit | Delete | Persist reopen | Student-visible | Classification |
|------|----------------|------|--------|----------------|-----------------|----------------|
| Selection | N/A | — | — | — | — | mode only |
| Point | SEEN | SEEN (comment edit) | SEEN (`delete annotation` → Ok; id gone) | SEEN | SEEN | strongest E2E |
| Highlight | SEEN | — | — | WORKED_OUT | WORKED_OUT | create SEEN |
| Freetext | SEEN | — | — | SEEN | SEEN | labels like `PF3A VIS AR2` |
| Strikeout | WORKED_OUT | — | — | UNKNOWN | WORKED_OUT | weak strike line evidence |
| Free draw | SEEN | — | — | WORKED_OUT | SEEN (paths) | path count / pixel diff |
| Area | SEEN | — | — | SEEN | SEEN (red rect) | strong |

**Delete proof (SEEN):** Point selected → delete → confirm → annotation count 6→5; id `Annotation-54f1d612-…` absent after reload (BT-228).

**Autosave (WORKED_OUT):** No explicit global Save control required; marks survive SpeedGrader reload + attachment reopen.

### 4.2 Non-PDF formats — SEEN

| Format | Tools present | Instr create+persist | Student sees marks |
|--------|---------------|----------------------|--------------------|
| PDF | full set | SEEN | SEEN (`annCount=5` typical persist set) |
| DOCX | full set (PDF.js presentation) | Point+Area SEEN | SEEN (`annCount=2`) |
| PPTX | full set | Point+Area SEEN | SEEN (`annCount=2`) |
| XLSX | full set | Point+Area SEEN | SEEN (`annCount=2`) |

**Inference:** Office files are converted/presented through the same DocViewer PDF.js pipeline (`r=pdfjs`). Private conversion service internals **UNKNOWN**.

### 4.3 Gesture model (recreate)

| Tool | Input model (observed) | Output entity |
|------|------------------------|---------------|
| Point | Single click on canvas | Pin + optional comment thread |
| Highlight | Drag across textLayer spans | Colored highlight geometry + optional comment |
| Strikeout | Drag across textLayer | Strike geometry (durability weaker) |
| Freetext | Click/place + type | Text box annotation |
| Free draw | Pointer path | Path geometry (multiple strokes ok) |
| Area | Click-drag rectangle | Rect geometry (colorable) |
| Selection | Click existing mark | Enables move / delete / comment |

Clicks must land in the **visible iframe ∩ canvas** band; off-iframe clicks do not create marks (automation lesson → product constraint: annotation target is the DocViewer frame, not the SpeedGrader chrome).

---

## 5. How the session architecture works

### 5.1 Embedding chain — SEEN

```
Canvas page (SpeedGrader or student submission)
  └─ iframe#submission-preview-iframe   (Canvas origin)
       └─ /api/v1/canvadoc_session?blob=<Canvas-signed JWT>
            └─ redirect / session boot on canvadocs.instructure.com
                 └─ DocViewer app (PDF worker, file.pdf, annotation UI)
```

Cross-origin: Canvas origin ≠ `canvadocs.instructure.com` (**SEEN**). Parent page cannot freely read annotation DOM without attaching to the iframe document.

### 5.2 Session JWT claims (sanitized / truncated in evidence) — SEEN / WORKED_OUT

Observed claim themes (do **not** store live tokens in repos):

| Claim | Meaning |
|-------|---------|
| `type: "canvadoc"` | Session kind |
| `enable_annotations` | Markup allowed |
| `enrollment_type` | `student` / instructor-side equivalent |
| `user_id` | Acting user |
| `attachment_id` | File being previewed |
| `submission_id` | Submission binding (when applicable) |
| `annotation_context` | Opaque context id tying annotation set |
| `anonymous_instructor_annotations` | bool (student_annotation sessions observed `false`) |
| `disable_annotation_notifications` | bool |
| `send_usage_metrics` | bool |
| `exp` | Expiry |
| `r=pdfjs` (session/renderer hint) | PDF.js renderer for PDF and DOCX |

### 5.3 Client resources — WORKED_OUT (CANVAS-ANN-118)

Sanitized network inventory included CloudFront JS bundles, `pdf.worker`, `file.pdf`, session URLs. Exact bundle names/versions are environment-specific; recreate with any PDF.js-based viewer + annotation overlay, not by cloning Canvadocs proprietary bundles.

### 5.4 Identity of an annotation in the DOM — SEEN

- Pattern: `Annotation-<uuid>`
- Countable via DOM query after hydrate
- Used as persistence/delete oracle in F3A
- Comment UI associated via “Create comment” button ids containing annotation uuid fragments

Backend annotation table schema is **UNKNOWN** from browser observation alone; treat DOM + persist behavior as the contract.

---

## 6. Data model to recreate (logical)

### 6.1 Entities

**PreviewSession**

| Field | Status | Notes |
|-------|--------|-------|
| host | SEEN | `canvadocs.instructure.com` |
| canvas_session_url | SEEN | `/api/v1/canvadoc_session?blob=…` |
| attachment_id | SEEN | bound file |
| submission_id / attempt | SEEN | attempt-scoped marks |
| enable_annotations | SEEN | |
| enrollment_type / user_id | SEEN | permission context |
| renderer | WORKED_OUT | pdfjs |

**DocumentAnnotation**

| Field | Status | Notes |
|-------|--------|-------|
| id | SEEN | UUID (`Annotation-*`) |
| type | SEEN | point / highlight / freetext / strikeout / draw / area |
| page | SEEN (partial) | multi-page docs; page nav SEEN |
| geometry | SEEN | pin point, rect, path, text box; strikeout weaker |
| color | SEEN | palette above |
| size | SEEN (freetext) | controls present |
| content / comment text | SEEN | Point comments ledgered |
| author | SEEN (partial) | displayed; not fully ledgered per mark |
| created/updated | UNKNOWN | inferred via persist |
| deleted | SEEN | hard-remove from set; stays gone on reopen |
| attempt_scope | SEEN | attempt 2 marks absent on attempt 1 |

**AnnotationComment / thread**

| Field | Status | Notes |
|-------|--------|-------|
| create UI | SEEN | “Create comment” |
| student typed text | SEEN | |
| durable student→instructor receipt | UNKNOWN / limitation | not proven on Canvas Lite F3A |
| reply count UI | SEEN in product patterns | “N Replies” style cards in reference UI |

**AssignmentAnnotatable (student_annotation type)**

| Field | Status | Notes |
|-------|--------|-------|
| submission_types includes student_annotation | SEEN | |
| annotatable_attachment_id | SEEN | required |
| student submission_type | SEEN | `student_annotation` |

### 6.2 Relationships

```
Assignment 1—* Submission (per user, attempt N)
Submission 1—* Attachment (uploaded file)  OR  annotatable course file
Attachment 1—1 PreviewSession (time-limited)
PreviewSession 1—* DocumentAnnotation (attempt-scoped)
DocumentAnnotation 0—* AnnotationComment
```

Annotations are **not** global to the assignment file forever across attempts: attempt 2 VER mark present while attempt 1 `annCount=0` (**SEEN**, asn `819443`).

---

## 7. End-to-end workflows (recreate these)

### 7.1 Instructor annotates file submission

**Preconditions:** Published assignment; student uploaded PDF/DOCX/PPTX/XLSX; instructor (or TA) opens SpeedGrader.

**Steps:**

1. Open SpeedGrader → wait DocViewer hydrate (tools titles present, not stuck on Loading).
2. Select tool → optional color/size → gesture on canvas.
3. For Point (and when prompted): enter comment text.
4. Do **not** require a separate Save — reload SG / reopen attachment.
5. Confirm marks still present (ids + visible geometry).
6. Optional: select pin → delete annotation → confirm → reload → id absent.
7. Student opens canvadoc preview → sees remaining marks; deleted pin absent.

**Acceptance oracles used in research:** visible geometry, `Annotation-*` count/ids, comment text substrings (`PF3A…`), student iframe `annCount` / `hasDeletedPin=false`.

### 7.2 Student views instructor feedback

1. Student opens submission detail / preview_url / canvadoc_session iframe.
2. DocViewer loads with instructor marks.
3. Student may open Create comment on a mark (UI SEEN).
4. Bidirectional threaded reply receipt: treat as **unverified / limited** on Canvas Lite unless re-proven.

### 7.3 Student Annotation assignment

1. Instructor creates assignment with `student_annotation` + `annotatable_attachment_id`.
2. Student opens assignment → DocViewer on provided file.
3. Student marks document → Submit (`submission_type=student_annotation`).
4. Instructor grades in SG; student sees grade + text feedback.
5. New Attempt produces attempt 2 + history length 2.

### 7.4 Multi-attempt isolation

| Role | Behavior |
|------|----------|
| Instructor | Can switch attempts in SG; annotations isolated per attempt (**SEEN**) |
| Student | Sees current-attempt marks (**SEEN**); no student attempt `<select>` UI found (**SEEN restriction**); prior-attempt feedback via UI **UNKNOWN** (API may still expose prior `preview_url`) |

### 7.5 Permissions / roles

| Role | Annotate create | Edit/delete | Grade in SG | Student sees marks |
|------|-----------------|-------------|-------------|--------------------|
| Instructor | SEEN | SEEN | SEEN | SEEN |
| TA | Point create+persist SEEN | Edit/delete **USER_CONFIRMED_LIMITATION** on Canvas Lite | Grade SEEN | Student Viewed Document SEEN; student DOM annCount sometimes null (**PARTIAL**) |
| Student (feedback mode) | Reply create UI PARTIAL | — | — | Instructor marks SEEN |
| Student (student_annotation) | Create marks SEEN | — | — | Own submission workflow SEEN |
| Peer student B | Must not see A’s private feedback | — | — | A→B denial path SEEN when B invalid; full A↔B2 isolation **DEFERRED** |

---

## 8. Related SpeedGrader chrome (outside DocViewer but coupled)

DocViewer sits beside SpeedGrader controls that are **not** part of DocViewer but affect the grading context:

- Grade field, status, Post/Hide Grades, rubric, comments RCE, attach media, student prev/next, reassign, download submission comments (**SEEN** Task 4).
- Hide Grades (**CAP-033**): Options → Hide Grades clears `posted_at`, hides numeric grade; **comments / file / rubric shell stay VISIBLE**. Whether DocViewer annotations hide with grades was **NOT TESTED**.

Recreate DocViewer independently, but wire it into the same submission/attempt identity as the grade panel.

---

## 9. Failure modes & environment limits (do not “fix” by faking)

| Issue | Classification | Implication for recreation |
|-------|----------------|----------------------------|
| DocViewer stuck on **Loading** | SEEN (Task 4A races; intermittent) | Need robust session boot + retry; don’t claim marks until tools+canvas ready |
| OOPIF / CDP hard to instrument | SEEN (TA diagnose) | Automation concern; product still works for humans |
| Strikeout geometry weak | WORKED_OUT | Implement strikeout, but expect harder visual verification |
| Student reply receipt | VERIFIED_LIMITATION / PARTIAL | Sidebar create UI ≠ proven server thread |
| TA edit/delete on Canvas Lite | USER_CONFIRMED_LIMITATION | Scope to Canvas Lite; don’t generalize to all Canvas |
| A↔B annotation isolation | DEFERRED_USER_AUTHORIZED | Required for full privacy claim; not closed as VERIFIED |
| Hide grades vs annotation visibility | NOT TESTED | Explicit open question |
| Internal Canvadocs DB / algorithms | UNKNOWN | Recreate from behavioral contract, not reverse-engineered schema claims |

---

## 10. Recreation blueprint (implementation-oriented, evidence-only)

This is **not** authorization to build MySL8TE product code. It is the checklist a future authorized rebuild / audit would need.

### 10.1 Minimum viable DocViewer

1. **File preview** of PDF via PDF.js (or equivalent) with page nav, zoom, rotate, fit.
2. **Office → preview**: accept DOCX/PPTX/XLSX by converting to a PDF-like page stream (conversion service details UNKNOWN; UX must look like one viewer).
3. **Toolbar modes:** selection, point, highlight, freetext, strikeout, draw, area.
4. **Color palette** matching the ten named colors above.
5. **Annotation store** keyed by `(attachment_id or annotation_context, submission_attempt, user permissions)`.
6. **Autosave** on create/edit/delete.
7. **Comment sidebar** bound to annotation ids.
8. **Download annotated PDF** exporting page renders + overlays.
9. **Iframe-friendly** embedding from LMS parent with short-lived signed session.

### 10.2 Must-pass behavioral tests (from research catalog)

| Test | Must observe |
|------|--------------|
| BT-226 | Visible Point/HL/Area/FT/Draw on PDF |
| BT-227 | Edit comment + persist after reload |
| BT-228 | Delete point + absent after reload |
| BT-229 / 230B | DOCX/PPTX/XLSX point+area persist |
| BT-231 / 235 | Student preview shows same marks; deleted absent |
| BT-234 | Attempt-scoped annotations |
| BT-305–308 | student_annotation create/submit/grade/attempt2 |

### 10.3 Suggested logical API surface (WORKED_OUT from behavior — not Canvas private API dump)

```
POST   /sessions                 → { session_url, exp }  // signed, role-scoped
GET    /sessions/:id/document    → page assets
GET    /sessions/:id/annotations → Annotation[]
POST   /sessions/:id/annotations → Annotation
PATCH  /sessions/:id/annotations/:aid
DELETE /sessions/:id/annotations/:aid
POST   /sessions/:id/annotations/:aid/comments
GET    /sessions/:id/download.pdf  // annotated export
```

Actual Canvas uses `canvadoc_session` + Canvadocs host; names above are recreation targets derived from observed needs.

### 10.4 Annotation record shape (logical)

```json
{
  "id": "uuid",
  "type": "point|highlight|freetext|strikeout|draw|area",
  "page": 1,
  "color": "Red",
  "geometry": { "/* type-specific: point|rects|path|bbox|quads */": "..." },
  "text": "optional freetext body",
  "comments": [
    { "id": "...", "author_id": "...", "body": "...", "created_at": "..." }
  ],
  "submission_id": 123,
  "attempt": 2,
  "attachment_id": 456
}
```

Geometry encoding internals **UNKNOWN**; recreate with page-relative coordinates stable across zoom (zoom is view-only; marks must stick to document space — implied by persist/reopen SEEN).

---

## 11. Screenshot & evidence index (start here)

| Topic | Paths |
|-------|-------|
| Toolbar ready | `screenshots/instructor/speedgrader/CANVAS-ANN-011_pdf_after_click.jpeg` |
| Per-tool Task 4A | `CANVAS-ANN-110` … `117` under `instructor/speedgrader/` |
| F3A visible marks | `screenshots/instructor/docviewer/CANVAS-PF3A-*` |
| Student canvadoc | `screenshots/student_a/feedback/CANVAS-PF3A-STU-A-*-CANVA.jpeg` |
| Student annotation type | `screenshots/student_a/assignments/CANVAS-PF3D-R03_annot_*` |
| TA | `screenshots/ta/docviewer/`, `ta/speedgrader/` |
| Execution narrative | `phase_f3a_execution.md` |
| Ledger of created marks | `phase_f3a_annotation_ledger.json` |
| Student preview JSON | `phase_f3a_canvadoc_preview.json` |
| Tool aria inventory | `task4_canvadoc_tools.json` |
| BTs | `behavioral_tests.md` BT-226+ / BT-305+ |
| Data model | `data_model.md` § DocumentAnnotation |

---

## 12. One-paragraph product definition (for builders)

**DocViewer** is a session-scoped, iframe-embedded, PDF.js-presented document viewer with a dual toolbar (navigation + seven annotation modes), a comment sidebar, autosaved attempt-scoped mark geometry identified by UUIDs, annotated-PDF download, and role-sensitive create/view permissions — opened from SpeedGrader for graders and from submission `canvadoc_session` / `preview_url` for students, including a dedicated `student_annotation` assignment workflow where students mark an instructor-provided file before submit.

---

## 13. Explicit non-claims

- Not a claim of Canvadocs source code, proprietary SDK license, or exact REST paths inside `canvadocs.instructure.com`.
- Not a MySL8TE implementation plan or authorization.
- Not proof that institutional Canvas matches every Canvas Lite limitation (TA edit/delete, reply receipt).
- Strikeout durability, student historical-attempt UI, hide-grades×annotations, and A↔B2 isolation remain open or deferred as documented above.
