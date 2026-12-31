# Instructor Student View (help)

**Feature:** Course-scoped Student View (Canvas-style Test Student preview)  
**Flags (kill switch):** `STUDENT_VIEW_ENABLED` (API) · `VITE_STUDENT_VIEW` (UI) — both must be on

## What it is

Student View lets you experience **this course** as a synthetic **Test Student** without creating a real student account. It is not platform impersonation and not the same as assignment **Student preview (not saved)**.

## How to use it

1. Open a course you teach (or admin/TA manage).
2. Click **Student View** on any course tab, or on an open discussion, page or assignment. You stay on that page. If students cannot see it, the nearest page they can see opens instead.
3. Work as the Test Student (modules, assignments, quizzes, discussions, course grades).
4. Use the amber banner to **Leave Student View** (returns you to instructor, on the same page) or **Reset Student View** (wipes Test Student history for this course only).

## Reset Student View

Reset permanently deletes the Test Student’s activity for **this course** — submissions, quiz attempts, grades, discussion posts/replies, poll votes, attendance records, and QuizWave participation. Course content and real students are untouched. Confirm before continuing — it cannot be undone.

## Limits (v1)

While in Student View, Test Student **cannot**:

- Use **Inbox** messaging
- Join or be added to **groups**
- Participate in **peer reviews**

Leave Student View to use those features as yourself.

## Student preview vs Student View

| | Assignment “Student preview (not saved)” | Course “Student View (Test Student)” |
|--|--|--|
| Scope | One assignment page | Whole course |
| Saves work? | No | Yes (as Test Student) |
| How | `?studentPreview=1` on the assignment | **View as Student** |

## Operations / rollout

1. Deploy with both flags **false** (default).
2. Enable on staging: `STUDENT_VIEW_ENABLED=true`, `VITE_STUDENT_VIEW=true`.
3. Run must-pass suite (`tests/unit/studentView/mustPass.test.js` + FE studentView tests).
4. Run browser E2E: `npm run test:e2e:student-view` (API flag on; script enables `VITE_STUDENT_VIEW` for Vite).
5. Soak, then enable for a pilot school in production.
6. **Kill switch:** set both flags to `false` if incidents occur.

Audit events: `student_view_entered`, `student_view_left`, `student_view_reset`.
