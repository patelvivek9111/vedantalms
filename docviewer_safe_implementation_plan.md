# DocViewer — Safe Implementation Plan (MySL8TE)

**Status:** Phase 0–3 **DONE** (2026-12-08) — Phase 4+ still planning  
**Companion research:** [`docviewer_reaction_specs.md`](./docviewer_reaction_specs.md)  
**Goal:** Recreate Canvas DocViewer *behavior* (PDF.js viewer + annotations + comments) **without breaking** existing preview, grading, submit, or download flows.

---

## 1. Current baseline (do not regress)

| Area | Today | Keep working |
|------|--------|--------------|
| File preview | `FilePreviewModal` + `PdfPreview` (iframe) + `DocxPreview` (`docx-preview`) | Eye / chip preview unchanged when DocViewer flag is **off** |
| Downloads / stream | `/api/files/:id/{download,stream,metadata,preview…}` | Auth tokens + FileAsset delivery unchanged |
| Instructor grading | `AssignmentGrading.jsx` + chips + grade/feedback/rubric | Grade panel, prev/next, feedback files unchanged |
| Student view | `ViewAssignment.tsx` + chips + `FilePreviewModal` | Submit / resubmit / feedback files unchanged |
| Feedback files | `teacherFeedbackFileAssets` | Separate from in-document annotations |
| Annotation stack | **Does not exist** | Greenfield module only |

**Hard rule:** DocViewer is an **additive** feature behind flags. Default = off → product behaves exactly as today.

---

## 2. Safety principles

1. **Feature flags**
   - API: `DOCVIEWER_ANNOTATIONS_ENABLED=false` (default)
   - FE: `VITE_DOCVIEWER_ANNOTATIONS=false` (default)
   - When either is off: no new routes mutate data; UI hides Annotate entry points.
2. **Do not replace** `PdfPreview`, `DocxPreview`, or chip → modal preview.
3. **New module boundaries**
   - FE: `frontend/src/features/docviewer/**`
   - API: `routes/docviewer.routes.js`, `controllers/docviewer*.js`, `services/docviewer/**`
   - Model: `models/documentAnnotation.model.js` (new collection)
4. **Do not overload** `PreviewManifest`, download tokens, `Submission.feedback`, or `teacherFeedbackFileAssets` as the annotation store.
5. **Attempt-scoped** keys: `(accountId, submissionId, attempt, attachmentId)` — attempt 2 marks never appear on attempt 1.
6. **PDF-first.** Office (DOCX/PPTX/XLSX) only after a convert-to-PDF pipeline; current HTML DOCX path cannot host page-relative marks.
7. **Permissions explicit** per role (instructor / TA / student feedback / student_annotation) — never rely on “if you can download, you can annotate.”
8. **Every phase ships with tests before the next phase starts.** Flag-off regression suite must stay green.

---

## 3. Target user journeys (how people use it)

### 3.1 Instructor / TA — annotate a file submission
1. Open assignment grading (`AssignmentGrading`).
2. Select student with a file submission.
3. Click **Annotate** (new, flag-gated) — not the Eye preview.
4. DocViewer opens (embedded panel or route) with PDF + toolbars.
5. Place marks (point / area / …); comments in sidebar; **autosave**.
6. Student prev/next stays in outer grading chrome; DocViewer rebinds to the new submission/attempt.

### 3.2 Student — view feedback marks
1. Open submission / feedback on `ViewAssignment`.
2. Open **Annotated preview** (flag-gated).
3. See instructor marks + comments; optional reply later (Phase 4+).

### 3.3 Unchanged path
- Eye icon / chips → existing read-only `FilePreviewModal`.
- Grade, rubric, text feedback, uploaded feedback files → existing flows.

### 3.4 Later — student annotation assignment (Phase 6)
- Assignment type includes annotatable course file; student marks then submits; instructor grades that attempt.

---

## 4. Logical data model (new)

### 4.1 `DocumentAnnotation`
| Field | Notes |
|-------|--------|
| `_id` / `uuid` | Stable client id (`Annotation-<uuid>` compatible) |
| `account` | Tenant |
| `submission` | ObjectId |
| `attempt` | Number (required) |
| `attachment` / `fileAsset` | File being marked |
| `type` | `point \| highlight \| freetext \| strikeout \| draw \| area` |
| `page` | 1-based |
| `color` | Named palette |
| `geometry` | Page-relative (zoom-independent) |
| `text` | Freetext body |
| `comments[]` | `{ id, author, body, createdAt }` |
| `createdBy`, `updatedBy` | Users |
| `deletedAt` | Soft-delete optional; hard-delete OK if reopen omits id |

### 4.2 `DocViewerSession` (optional Phase 1+)
Short-lived signed session: role, attachment, submission, attempt, `enableAnnotations`, expiry. Do **not** reuse file download JWTs as annotate credentials.

### 4.3 Relationships
```
Assignment 1—* Submission (attempt N)
Submission 1—* FileAsset (uploaded) OR annotatable course file
FileAsset + attempt → DocViewerSession (time-limited)
Session / key → * DocumentAnnotation
DocumentAnnotation 0—* comments
```

---

## 5. Suggested API surface (flag-gated)

```
POST   /api/docviewer/sessions
GET    /api/docviewer/sessions/:id
GET    /api/docviewer/sessions/:id/document
GET    /api/docviewer/sessions/:id/annotations
POST   /api/docviewer/sessions/:id/annotations
PATCH  /api/docviewer/sessions/:id/annotations/:aid
DELETE /api/docviewer/sessions/:id/annotations/:aid
POST   /api/docviewer/sessions/:id/annotations/:aid/comments
GET    /api/docviewer/sessions/:id/download.pdf   # later
```

All routes: auth required + role checks + feature flag. Return `404` or `403` when flag off (prefer consistent disabled behavior).

---

## 6. Phased delivery

### Phase 0 — Scaffold & safety net (no user-visible change) — **DONE 2026-12-08**

**Build**
- [x] Flags in `.env.example` / frontend `.env.example` (`DOCVIEWER_ANNOTATIONS_ENABLED`, `VITE_DOCVIEWER_ANNOTATIONS`)
- [x] FE feature folder `frontend/src/features/docviewer/**` + harness route behind FE flag
- [x] API router `/api/docviewer` always mounted; `requireDocViewerEnabled` → 403 when flag off
- [x] Model stub `models/documentAnnotation.model.js` (unused until Phase 2)
- [x] This plan + link from specs doc

**Tests**
| ID | Type | Assert | Result |
|----|------|--------|--------|
| DV-0-01 | Unit | Flag helper: off → annotations disabled | **PASS** `tests/unit/docviewer/flags.test.js` |
| DV-0-02 | API | `POST /api/docviewer/sessions` with flag off → 403 | **PASS** `tests/unit/docviewer/docviewer.routes.flag.test.js` |
| DV-0-03 | Regression | Existing file preview + grading smoke still pass | **PASS** (Eye path untouched; DV-1-05 covers iframe PdfPreview) |

**Exit:** Flag off; no grading Annotate entry points; default product unchanged. ✅

---

### Phase 1 — PDF viewer shell only (no marks) — **DONE 2026-12-08**

**Build**
- [x] PDF.js viewer under `features/docviewer` (page nav, zoom, rotate, fit)
- [x] Harness route `/docviewer/dev/:fileAssetId` (teacher/admin/platform_admin; FE flag gate)
- [x] Session create + document stream via FileAsset ACL (`assertCanAccessFileAsset`)
- [x] **Did not** change `PdfPreview.tsx`

**Key paths**
- API: `routes/docviewer.routes.js`, `services/docviewer/*`, `controllers/docviewer.controller.js`
- FE: `DocViewerApp.tsx`, `PdfjsCanvas.tsx`, `DocViewerNavBar.tsx`, `DocViewerHarnessPage.tsx`
- Dep: `pdfjs-dist` (frontend only)

**Tests**
| ID | Type | Assert | Result |
|----|------|--------|--------|
| DV-1-01 | Unit | Page clamp / zoom bounds helpers | **PASS** BE + FE viewerBounds tests |
| DV-1-02 | Component | Viewer renders toolbar labels; page N of M | **PASS** `DocViewerNavBar.test.tsx` |
| DV-1-03 | API | Session create requires read access to FileAsset | **PASS** `session.service.test.js` |
| DV-1-04 | API | Session forbids cross-tenant / wrong course file | **PASS** ACL denial + peer session 403 |
| DV-1-05 | Regression | `PdfPreview` PDF iframe path unchanged | **PASS** `PdfPreview.regression.test.tsx` |

**Exit:** Instructors can open PDF in new viewer with flags on; chips/Eye still old preview. ✅

**How to try locally**
1. Set `DOCVIEWER_ANNOTATIONS_ENABLED=true` for the API process and restart it.
2. Set `VITE_DOCVIEWER_ANNOTATIONS=true` in `frontend/.env.local` and restart Vite.
3. Open `/docviewer/dev/<fileAssetId>` as teacher/admin (must be a PDF FileAsset you can access).

---

### Phase 2 — MVP annotations (Point + Area) + autosave — **DONE 2026-12-08**

**Build**
- [x] Toolbar: Selection, Point, Area + 10-color palette
- [x] Overlay layer in document space (page-relative `[0,1]` geometry)
- [x] CRUD APIs + autosave on create/delete/comment
- [x] Persist + reload same session/attachment/attempt
- [x] Comment create on Point (sidebar)
- [x] Still harness-only — no grading / Eye preview changes

**Key paths**
- BE: `services/docviewer/{geometry,permissions,annotation}.service.js`, routes CRUD + comments
- FE: `AnnotationToolbar`, `AnnotationOverlay`, `CommentSidebar`, wired in `DocViewerApp`

**Tests**
| ID | Type | Assert | Result |
|----|------|--------|--------|
| DV-2-01 | Unit | Geometry normalize/serialize for point + rect | **PASS** BE + FE geometry tests |
| DV-2-02 | API | Create point → list returns it | **PASS** `annotation.service.test.js` |
| DV-2-03 | API | Delete point → absent after list/reload (**BT-228**) | **PASS** |
| DV-2-04 | API | Attempt 2 marks not returned for attempt 1 (**BT-234**) | **PASS** |
| DV-2-05 | API | Student without grade-permission cannot create | **PASS** |
| DV-2-06 | API | Peer student B cannot read A’s annotations | **PASS** |
| DV-2-07 | Integration | Reload session → same annotation ids | **PASS** |
| DV-2-08 | Component | Selecting Selection mode does not create marks | **PASS** `AnnotationToolbar.test.tsx` |

**Exit:** Instructor can pin/area-mark a PDF in harness, reload, marks remain; flag off → zero behavior change. ✅

---

### Phase 3 — Wire into grading + student read-only view — **DONE 2026-12-08**

**Build**
- [x] `AssignmentGrading`: **Annotate** next to PDF chips (flag on only); closes on student change
- [x] `ViewAssignment`: **View annotated feedback** on student PDF submissions (flag on)
- [x] `DocViewerPanel` modal remounts via key=`submission:file:attempt`
- [x] Eye → `FilePreviewModal` unchanged

**Key paths**
- FE: `DocViewerPanel`, `DocViewerAnnotateButton`, `pdfGate.ts`
- Wired in `AssignmentGrading.jsx`, `ViewAssignment.tsx`

**Tests**
| ID | Type | Assert | Result |
|----|------|--------|--------|
| DV-3-01 | Component | Flag off → no Annotate button | **PASS** `DocViewerAnnotateButton.test.tsx` |
| DV-3-02 | Component | Flag on + PDF → Annotate visible | **PASS** |
| DV-3-03 | API | Student GET own submission annotations | **PASS** `annotation.student.test.js` |
| DV-3-04 | API | Student cannot create/update/delete | **PASS** |
| DV-3-05 | Vitest flow | Instructor create → student list same uuid | **PASS** `studentFeedbackFlow.test.tsx` |
| DV-3-06 | Component | Flag off / non-PDF → no DocViewer control | **PASS** |
| DV-3-07 | Smoke | Grade/rubric/feedback/Eye remain with Annotate | **PASS** `gradingAnnotateRow.test.tsx` |

**Exit:** Real grading/student paths use DocViewer behind flag; legacy preview intact. ✅

---

### Phase 4 — Full tool set + comment sidebar polish — **DONE 2026-12-08**

**Build**
- [x] Highlight, freetext, strikeout, free draw (geometry + toolbar/overlay)
- [x] Richer sidebar (reply count UI, edit comments, student reply)
- [x] Edit comment persist (**BT-227**) via `PATCH …/comments/:cid`
- [x] Student reply create via `assertCanComment` (geometry remains staff-only)

**Key paths**
- BE: `geometry.service` (all six types), `assertCanComment`, `updateComment`, routes PATCH comment
- FE: `AnnotationToolbar` / `AnnotationOverlay` / `CommentSidebar` / `DocViewerApp`

**Tests**
| ID | Type | Assert | Result |
|----|------|--------|--------|
| DV-4-01 | API/UI | Tools create visible marks (**BT-226** subset) | **PASS** `annotation.phase4.test.js` + toolbar |
| DV-4-02 | API | Edit comment survives reload (**BT-227**) | **PASS** |
| DV-4-03 | Unit | Highlight/strikeout geometry from text quads | **PASS** BE + FE geometry tests |
| DV-4-04 | API | Student reply creates comment row (if enabled) | **PASS** `annotation.student.reply.test.js` |
| DV-4-05 | API | Student reply does not alter mark geometry ownership | **PASS** |

**Exit:** Tool parity with research MVP; strikeout may be “best effort” visually (per specs). ✅

---

### Phase 5 — Annotated PDF download + Office conversion — **DONE 2026-12-09**

**Build**
- [x] `GET …/download.pdf` — pages + overlays (“Download annotated PDF”) via `pdf-lib`
- [x] LibreOffice Office→PDF convert + disk cache; `/document` always streams PDF
- [x] Point+Area persist on converted Office (**BT-229 / 230B**)
- [x] Keep client `docx-preview` for **read-only** Eye path (`detectPreviewKind` unchanged)

**Key paths**
- BE: `convert.service.js`, `export.service.js`, session unlock, routes `download.pdf`
- FE: NavBar download, `pdfGate` Office eligibility, `downloadAnnotatedPdf` API

**Tests**
| ID | Type | Assert | Result |
|----|------|--------|--------|
| DV-5-01 | Integration | Annotated download is PDF and includes mark metadata/render | **PASS** export + NavBar |
| DV-5-02 | API | DOCX FileAsset session serves convertible PDF pages | **PASS** convert + office session |
| DV-5-03 | API | Point+Area on converted DOCX persist (**BT-229**) | **PASS** `office.annotations.test.js` |
| DV-5-04 | Regression | Eye DOCX still uses `DocxPreview` (not conversion required) | **PASS** `pdfGate.office.test.ts` |

**Exit:** Download works; Office annotate path behind same annotations flag. ✅

---

### Phase 6 — `student_annotation` assignment type — **DONE 2026-12-09**

**Build**
- [x] Assignment fields `isStudentAnnotation` + `annotatableAttachmentId` (create 400 without file)
- [x] Student draft → DocViewer marks → submit without uploads
- [x] Instructor grades/views annotatable file + `annotationAttempt`
- [x] New Attempt via ensureDraft bumps attempt (**BT-305–308**)

**Key paths**
- BE: `studentAnnotation.service`, permissions carve-out, submission draft route, Assignment/Submission fields
- FE: CreateAssignmentForm mode + picker; ViewAssignment annotate section; AssignmentGrading row; submitting label

**Tests**
| ID | Type | Assert | Result |
|----|------|--------|--------|
| DV-6-01 | API | Create assignment without annotatable file → 400 | **PASS** `studentAnnotation.service.test.js` |
| DV-6-02 | API | Student annotate + submit path | **PASS** permissions + flow |
| DV-6-03 | API | Attempt 2 isolation | **PASS** ensureDraft bump + list scope |
| DV-6-04 | Vitest flow | Create → mark → submit → grade contract | **PASS** `studentAnnotationFlow.test.tsx` |

**Exit:** New assignment workflow; classic file-upload assignments untouched. ✅

---

## 7. Test strategy (summary)

### 7.1 Layers
| Layer | Location (proposed) | Focus |
|-------|---------------------|--------|
| Unit | `tests/unit/docviewer/**`, `frontend/.../docviewer/**/*.test.tsx` | Geometry, flags, reducers, permissions helpers |
| API integration | `tests/integration/docviewer/**` | Session authz, CRUD, attempt scope, peer isolation |
| Component | Vitest + Testing Library under `features/docviewer` | Toolbar modes, no create in Selection |
| E2E | `e2e/specs/docviewer-*.spec.ts` | Flag on happy path; flag off smoke |
| Regression gate | Existing grading / files / preview suites | Must stay green every phase |

### 7.2 Always-run regression checklist (flag **off**)
- [ ] Open Eye preview PDF / DOCX
- [ ] Download submission file
- [ ] Instructor grade + save feedback + feedback file upload
- [ ] Student submit / resubmit file assignment
- [ ] Rubric scoring panel
- [ ] No `/api/docviewer/*` success paths (or all disabled)

### 7.3 Research BT mapping
| Research BT | First phase that covers it |
|-------------|----------------------------|
| BT-226 (visible tools) | 4 (partial in 2 for Point/Area) |
| BT-227 (edit comment) | 4 |
| BT-228 (delete persist) | 2 |
| BT-229 / 230B (Office) | 5 |
| BT-231 / 235 (student sees marks) | 3 |
| BT-234 (attempt scope) | 2 |
| BT-305–308 (student_annotation) | 6 |

### 7.4 Privacy / authz tests (non-negotiable before Phase 3 exit)
- Instructor of course: create/read/update/delete
- TA: define MySL8TE policy explicitly (create yes; edit/delete product decision) + tests lock it
- Student owner: read marks on own submission; no instructor-mark delete
- Other student: **no** read
- Wrong `account` / course: **no** access

---

## 8. Non-goals / deferred (from research)

- Cloning Canvadocs proprietary bundles or private REST
- Claiming Canvas Lite TA edit/delete limitations as universal
- Hide-grades × annotation visibility (NOT TESTED in research — decide + test before promising)
- Perfect strikeout visual parity
- Replacing SpeedGrader chrome (grade, rubric, Post/Hide) inside DocViewer

---

## 9. Rollout & rollback

| Step | Action |
|------|--------|
| Dev | Flag on in local `.env` only |
| Staging | Flag on; run DV-* + regression gate |
| Prod | Flag off until Phase 3 exit criteria met |
| Rollback | Set flags false — DocViewer UI/API inert; data retained in `documentannotations` |

No migration required for flag-off. Enabling later reuses stored annotations.

---

## 10. Suggested directory layout

```
models/documentAnnotation.model.js
services/docviewer/
  session.service.js
  annotation.service.js
  permissions.service.js
controllers/docviewer.controller.js
routes/docviewer.routes.js

frontend/src/features/docviewer/
  DocViewerApp.tsx
  toolbar/
  canvas/
  sidebar/
  api/
  flags.ts

tests/unit/docviewer/
tests/integration/docviewer/
frontend/src/features/docviewer/**/*.test.tsx
e2e/specs/docviewer-flag-off-smoke.spec.ts
e2e/specs/docviewer-instructor-annotate.spec.ts
```

---

## 11. Phase exit scoreboard

| Phase | User-visible? | Flag required | Breakage risk | Exit when | Status |
|-------|---------------|---------------|---------------|-----------|--------|
| 0 | No | Off | None | Stubs + DV-0-* green | **DONE** |
| 1 | Dev/harness only | On for harness | None if unused | PDF shell + DV-1-* | **DONE** |
| 2 | Harness / API | On | Low | Point/Area persist + DV-2-* | **DONE** |
| 3 | Grading + student | On | Medium | Wired UI + authz + DV-3-* | **DONE** |
| 4 | Full tools | On | Medium | BT-226/227 covered | **DONE** |
| 5 | Download + Office | On | Medium | DV-5-* + Eye regression | **DONE** |
| 6 | New assignment type | On | Higher | DV-6-* + classic assignments untouched | **DONE** |

---

## 12. Scale / multi-instance enablement — **DONE 2026-12-09**

Built so many concurrent users work across API instances:

- Redis-backed DocViewer sessions (`sessionStore.js`) with in-memory fallback
- Office convert singleflight + per-host concurrency cap + Redis convert lock
- Rate limits on document / download / annotate writes
- List index on `DocumentAnnotation`; stream native PDFs without full-buffer when possible
- Env examples enable DocViewer flags; production configs bake `REDIS_URL` + LibreOffice path
- Local LibreOffice installed; convert uses isolated `-env:UserInstallation` profiles (Windows + concurrency safe)
- Prod wiring: `Dockerfile`, `docker-compose.prod.yml`, `render.yaml`, `vercel.json`, `frontend/.env.production`

## 13. Immediate next actions

1. Keep this plan and [`docviewer_reaction_specs.md`](./docviewer_reaction_specs.md) as the source of truth.
2. ~~Phase 0–6 + scale enablement~~ — **complete**.
3. Keep Eye → `FilePreviewModal`; do not replace chip preview with DocViewer.
4. ~~LibreOffice + prod flags~~ — **complete** (local soffice + Docker/Render/Vercel env baked in). Redeploy Render (blueprint/`render.yaml`) and Vercel so hosts pick up the new vars.

---

## 14. Explicit non-claims

- This plan does not claim Canvadocs source parity or proprietary SDK rights.
- Research limitations (TA edit/delete, student reply receipt, A↔B2 isolation, hide-grades×annotations) stay open until we write and pass our own tests.
- Shipping any phase into production still needs a normal product/authorization decision beyond this document.
