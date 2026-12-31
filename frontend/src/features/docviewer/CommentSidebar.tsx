import React, { useState } from 'react';
import type { DocumentAnnotation } from './api/docviewerApi';
import { COLOR_HEX } from './geometry';

type CommentSidebarProps = {
  annotations: DocumentAnnotation[];
  selectedId: string | null;
  /** Total PDF pages — hide page chips when the doc is a single page */
  pageCount?: number;
  /** Staff can delete marks / geometry */
  canAnnotate: boolean;
  /** Anyone with read ACL can reply (students included) */
  canComment: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onAddComment: (id: string, body: string) => Promise<void>;
  onEditComment: (annotationId: string, commentId: string, body: string) => Promise<void>;
};

const CommentSidebar: React.FC<CommentSidebarProps> = ({
  annotations,
  selectedId,
  pageCount = 1,
  canAnnotate,
  canComment,
  onSelect,
  onDelete,
  onAddComment,
  onEditComment,
}) => {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const selected = annotations.find((a) => a.uuid === selectedId) || null;
  // The list is for teacher feedback. Student answers stay on the page and open here when clicked.
  const listed = annotations.filter((a) => !a.fromStudent || a.comments.some((c) => !c.fromStudent));
  const showPageLabel = pageCount > 1;

  return (
    <aside
      className="flex w-72 shrink-0 flex-col border-l border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900"
      data-testid="docviewer-comment-sidebar"
      aria-label="Annotation comments"
    >
      <div className="border-b border-gray-200 px-3 py-2 text-sm font-medium dark:border-gray-700">
        Comments ({listed.length})
      </div>
      <ul className="flex-1 overflow-auto p-2 text-sm">
        {listed.length === 0 && (
          <li className="px-2 py-3 text-gray-500">No teacher comments yet.</li>
        )}
        {listed.map((a) => {
          const hex = (COLOR_HEX as Record<string, string>)[a.color] || '#EE0612';
          const teacherComment = a.comments.find((c) => !c.fromStudent)?.body;
          const replyCount = a.comments.length;
          return (
            <li key={a.uuid}>
              <button
                type="button"
                className={`mb-1 w-full rounded border px-2 py-2 text-left ${
                  selectedId === a.uuid
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950'
                    : 'border-gray-200 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800'
                }`}
                onClick={() => onSelect(a.uuid)}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block h-3 w-3 rounded-sm"
                    style={{ backgroundColor: hex }}
                    aria-hidden
                  />
                  <span className="font-medium capitalize">{a.type}</span>
                  {showPageLabel && (
                    <span className="text-xs text-gray-500">Page {a.page}</span>
                  )}
                </div>
                <div className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                  {(teacherComment || a.comments[0]?.body || a.text || 'No comment').slice(0, 80)}
                </div>
                {replyCount > 0 && (
                  <div className="mt-0.5 text-xs text-gray-400">
                    {replyCount === 1 ? '1 reply' : `${replyCount} replies`}
                  </div>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {selected && (
        <div className="border-t border-gray-200 p-3 dark:border-gray-700">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium capitalize">
              {showPageLabel ? `${selected.type} · Page ${selected.page}` : selected.type}
            </span>
            {canAnnotate && (
              <button
                type="button"
                className="text-xs text-red-600 underline"
                onClick={() => onDelete(selected.uuid)}
              >
                Delete
              </button>
            )}
          </div>
          <ul className="mb-2 max-h-36 space-y-1 overflow-auto text-xs">
            {selected.comments.map((c) => (
              <li key={c.uuid} className="rounded bg-gray-50 px-2 py-1 dark:bg-gray-800">
                {editingId === c.uuid ? (
                  <form
                    className="flex flex-col gap-1"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!editBody.trim() || busy) return;
                      setBusy(true);
                      try {
                        await onEditComment(selected.uuid, c.uuid, editBody.trim());
                        setEditingId(null);
                        setEditBody('');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <textarea
                      className="min-h-[40px] w-full rounded border border-gray-300 bg-white p-1 text-xs dark:border-gray-600 dark:bg-gray-950"
                      value={editBody}
                      aria-label="Edit comment"
                      onChange={(e) => setEditBody(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy || !editBody.trim()}
                        className="rounded bg-indigo-600 px-2 py-0.5 text-white disabled:opacity-40"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="text-gray-500 underline"
                        onClick={() => {
                          setEditingId(null);
                          setEditBody('');
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <span>{c.body}</span>
                    {canComment && (
                      <button
                        type="button"
                        className="shrink-0 text-[10px] text-indigo-600 underline"
                        onClick={() => {
                          setEditingId(c.uuid);
                          setEditBody(c.body);
                        }}
                      >
                        Edit
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
            {selected.comments.length === 0 && (
              <li className="text-gray-400">No comments on this mark.</li>
            )}
          </ul>
          {canComment && (
            <form
              className="flex flex-col gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!draft.trim() || busy) return;
                setBusy(true);
                try {
                  await onAddComment(selected.uuid, draft.trim());
                  setDraft('');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="sr-only" htmlFor="dv-comment">
                Create comment
              </label>
              <textarea
                id="dv-comment"
                className="min-h-[56px] w-full rounded border border-gray-300 bg-white p-2 text-xs dark:border-gray-600 dark:bg-gray-950"
                placeholder="Create comment"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button
                type="submit"
                disabled={busy || !draft.trim()}
                className="rounded bg-indigo-600 px-2 py-1 text-xs text-white disabled:opacity-40"
              >
                Create comment
              </button>
            </form>
          )}
        </div>
      )}
    </aside>
  );
};

export default CommentSidebar;
