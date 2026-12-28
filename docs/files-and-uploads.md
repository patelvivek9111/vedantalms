# Files and uploads

Upload architecture, secure delivery, versioning, and role-specific workflows.

---

## Upload architecture

Canvas-style uploads: shared frontend on institutional `FileAsset` backend.

**Client flow:**

1. `FileUploadDropzone` — drag-drop, keyboard, mobile-safe
2. `useFileUploadQueue` — concurrency (default 2), progress, retry, cancel
3. `fileUploadApi.uploadFiles` → `POST /api/upload`
4. Completed assets attached via secure URLs (`/api/files/:id/download?token=…`)
5. `FileAttachmentPanel` — dropzone, list, preview, replace, governance badges, version history

| Component | Role |
|-----------|------|
| `FileUploadDropzone` | Input surface |
| `FileUploadList` / `FileUploadItem` | Queue + stable list |
| `FilePreviewModal` | Authenticated preview |
| `FileAttachmentPanel` | Reusable attachment manager |

**Submission versioning:** resubmits call `supersedeFileAssets` (append-only); UI shows replace confirmation and prior versions via `GET /api/files/:id/versions`.

---

## Secure file delivery

| Route | Purpose |
|-------|---------|
| `GET /api/files/:id/download` | Attachment download (HMAC token optional) |
| `GET /api/files/:id/stream` | Inline preview |
| `GET /api/files/:id/metadata` | Governance metadata |
| `POST /api/files/:id/download-token` | Refresh expired links |
| `GET /api/files/:id/versions` | Version group history |

**Frontend:** `useFileDownload` refreshes tokens; maps 401/403/410 to safe messages. Previews never use raw `/uploads/` paths. `resolveSecureFileUrl` prefixes API host.

**FERPA:** invalid tokens record `ferpa_suspicious_access`; UI shows session/permission/expiry messaging without exposing storage keys.

---

## Cloudflare R2

The bucket is private. Files are streamed through the API after the access check, so no CORS rule or public bucket address is needed. Profile pictures and school branding use `GET /api/files/:id/public`, which serves a resized copy without sign-in and refuses every other kind of file.

Each `FileAsset` records its own `provider`, so Cloudinary and R2 files work side by side.

**Settings:** `STORAGE_PROVIDER=r2`, `PREVIEW_STORAGE=r2`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. The R2 token needs **Object Read & Write** on that one bucket.

**Moving off Cloudinary** (keep the `CLOUDINARY_*` settings until the end):

1. `npm run verify:r2` with the `R2_*` settings in place.
2. Set `STORAGE_PROVIDER=r2` and `PREVIEW_STORAGE=r2` and restart. New files go to R2; old ones still load from Cloudinary.
3. `npm run migrate:r2:dry-run`, then `npm run migrate:r2`. Each file is copied, read back and compared before it is switched. Older profile pictures and submission files saved as a bare Cloudinary link get a file record and are copied too. Failures stay on Cloudinary; run it again to retry them.
4. `npm run migrate:r2:scan` lists records that still point at Cloudinary. Close the Cloudinary account only when nothing in use is left; entries marked `(deleted file)` need no action.

**Without a shell** (for example Render's free plan): the server runs the check itself on every start and reports it as `checks.r2.check` at `/health/ready`. For steps 2 to 4, also set `R2_COPY_ON_START=true` along with the two provider settings. Progress, failure reasons and the record types that still link to Cloudinary appear under `checks.r2.copy`; file names are only in the server log. Remove the setting when the copy has finished.

To go back, set `STORAGE_PROVIDER` and `PREVIEW_STORAGE` to `cloudinary` and run `node scripts/copyCloudinaryToR2.js --rollback --apply`. Keep the `R2_*` settings, because files uploaded since the switch exist only in R2.

---

## File versioning

**Backend (U7):** `FileAsset` fields — `versionGroupId`, `versionNumber`, `supersedes`, `supersededBy`, `isCurrentVersion`. Submissions supersede on resubmit; blobs and audit rows append-only.

**UI:** `FileVersionHistory` loads versions API; current version badge; prior versions collapsed; download historical versions; no restore when `lifecycleLocked` / finalized. Metadata compare only — no document diff.

---

## Instructor workflows

**Assignments:** `FileAttachmentPanel` with `category: 'assignment'` — reorder, replace, preview, remove.

**Pages & syllabus:** shared panel with `category: 'page'` and `courseId`.

**Announcements:** multipart create/update; list/detail render `fileAssets` / legacy `attachments` with secure download + preview.

**Governance:** when course grades are `FINALIZED`, uploads disabled with lifecycle lock messaging.

---

## Student submission workflows

`AssignmentFileUploadSection` wraps `FileAttachmentPanel`:

- Drag-drop + progress + retry/cancel
- Replace dialog on resubmit
- Version history when prior `fileAssetId` exists
- Lock when course lifecycle is `FINALIZED`

Submission APIs accept `uploadedFiles` as secure FileAsset URLs/IDs only (legacy `/uploads/` paths rejected). Local draft storage keeps normalized file metadata between sessions.

---

## Operations

Upload platform runbook (purge, recovery center, retention): see [operations.md](./operations.md#upload-platform).

E2E upload seed: see [testing.md](./testing.md).
