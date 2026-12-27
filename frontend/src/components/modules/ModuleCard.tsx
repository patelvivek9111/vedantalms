import React, { useState, useEffect } from 'react';
import { getMemoryAuthToken, authFetchInit } from '../../utils/authToken';
import { Module, useModule } from '../../contexts/ModuleContext';
import { useAuth } from '../../contexts/AuthContext';
import { ChevronDown, ChevronRight, FileText, Plus, ClipboardList, Trash2, Lock, Unlock, Pencil } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import CreatePageForm from '../pages/CreatePageForm';
import axios from 'axios';
import { API_URL } from '../../config';
import ConfirmationModal from '../common/ConfirmationModal';
import { usePhoneDevice } from '../../utils/adminPhoneAccess';

// Vite env type for TypeScript
interface ImportMeta {
  env: {
    VITE_API_URL?: string;
    [key: string]: any;
  };
}

interface ModuleCardProps {
  module: Module & { published?: boolean };
  onAddPage: (moduleId: string) => void;
}

// Discussion icon SVG component
const DiscussionIcon = () => (
  <svg className="h-5 w-5 text-blue-400 group-hover:text-blue-600" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path d="M7 8h10M7 12h6m-6 4h8M5 20l1.5-4.5M19 20l-1.5-4.5M12 4a8 8 0 100 16 8 8 0 000-16z" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const DiscussionBadges = ({ discussion }: { discussion: any }) => {
  const unreadCount = discussion.unreadCount ?? discussion.currentUserParticipation?.unreadCount ?? 0;
  const hasInstructorReply = discussion.hasInstructorReply ?? discussion.currentUserParticipation?.hasInstructorReply ?? false;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {unreadCount > 0 && (
        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-medium text-blue-800 dark:bg-blue-900/50 dark:text-blue-300" aria-label={`${unreadCount} unread replies`}>
          {unreadCount} unread
        </span>
      )}
      {discussion.locked && (
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
          Locked
        </span>
      )}
      {hasInstructorReply && (
        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-medium text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-300">
          Instructor replied
        </span>
      )}
    </span>
  );
};

const ModuleCard: React.FC<ModuleCardProps> = ({ module, onAddPage }) => {
  const [searchParams] = useSearchParams();
  const expandModuleId = searchParams.get('expand');
  const [isExpanded, setIsExpanded] = useState(expandModuleId === module._id);
  const [pages, setPages] = useState<any[]>([]);
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  const isPhone = usePhoneDevice();
  const { getPages, deleteModule, toggleModulePublish } = useModule();
  const navigate = useNavigate();
  const [showCreatePageForm, setShowCreatePageForm] = useState(false);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [isLoadingAssignments, setIsLoadingAssignments] = useState(false);
  const [assignmentsError, setAssignmentsError] = useState<string | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [assignmentPublishing, setAssignmentPublishing] = useState<string | null>(null);
  const [assignmentPublished, setAssignmentPublished] = useState<{ [id: string]: boolean }>({});
  const [discussions, setDiscussions] = useState<any[]>([]);
  const [isLoadingDiscussions, setIsLoadingDiscussions] = useState(false);
  const [discussionsError, setDiscussionsError] = useState<string | null>(null);
  // Confirmation modal states
  const [showDeletePageConfirm, setShowDeletePageConfirm] = useState(false);
  const [showDeleteAssignmentConfirm, setShowDeleteAssignmentConfirm] = useState(false);
  const [showDeleteModuleConfirm, setShowDeleteModuleConfirm] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<{ type: 'page' | 'assignment' | 'module'; id: string } | null>(null);

  useEffect(() => {
    const fetchPages = async () => {
      if (isExpanded) {
        setIsLoadingPages(true);
        setError(null);
        try {
          const fetchedPages = await getPages(module._id);
          setPages(fetchedPages);
        } catch (err) {
          setError('Failed to load pages');
        } finally {
          setIsLoadingPages(false);
        }
      }
    };

    fetchPages();
  }, [isExpanded, module._id, getPages]);

  useEffect(() => {
    if (Array.isArray((module as any).assignments)) {
      setAssignments((module as any).assignments);
      setIsLoadingAssignments(false);
      return;
    }
    const fetchAssignments = async () => {
      if (isExpanded) {
        setIsLoadingAssignments(true);
        setAssignmentsError(null);
        try {
          const token = getMemoryAuthToken();
          const res = await axios.get(`${API_URL}/api/assignments/module/${module._id}`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          setAssignments(res.data);
        } catch (err) {
          setAssignmentsError('Failed to load assignments');
        } finally {
          setIsLoadingAssignments(false);
        }
      }
    };
    fetchAssignments();
  }, [isExpanded, module._id, (module as any).assignments]);

  useEffect(() => {
    const fetchDiscussions = async () => {
      if (isExpanded) {
        setIsLoadingDiscussions(true);
        setDiscussionsError(null);
        try {
          const token = getMemoryAuthToken();
          const res = await axios.get(`${API_URL}/api/threads/module/${module._id}`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          const discussions = res.data.data || res.data || [];
          setDiscussions(discussions);
        } catch (err) {
          setDiscussionsError('Failed to load discussions');
        } finally {
          setIsLoadingDiscussions(false);
        }
      }
    };
    fetchDiscussions();
  }, [isExpanded, module._id]);

  const handleModuleClick = () => {
    setIsExpanded(!isExpanded);
  };

  const handlePageClick = (e: React.MouseEvent, pageId: string) => {
    e.stopPropagation();
    const cid = typeof module.course === 'string' ? module.course : (module.course as any)?._id;
    if (cid) {
      navigate(`/courses/${cid}/pages/${pageId}`);
    } else {
      navigate(`/pages/${pageId}`);
    }
  };

  const handleAddPageClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowCreatePageForm(true);
    // Ensure module is expanded when adding a page
    if (!isExpanded) {
      setIsExpanded(true);
    }
  };

  const handlePageCreated = async () => {
    setShowCreatePageForm(false);
    await getPages(module._id);
  };

  const handleTogglePublish = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsPublishing(true);
    try {
      await toggleModulePublish(module._id);
    } catch (err) {
      } finally {
      setIsPublishing(false);
    }
  };

  const handleToggleAssignmentPublish = async (assignment: any) => {
    setAssignmentPublishing(assignment._id);
    try {
      const token = getMemoryAuthToken();
      const res = await axios.patch(
        `${API_URL}/api/assignments/${assignment._id}/publish`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setAssignmentPublished(prev => ({ ...prev, [assignment._id]: res.data.published }));
    } catch (err) {
      } finally {
      setAssignmentPublishing(null);
    }
  };

  const handleDeletePage = (pageId: string) => {
    setItemToDelete({ type: 'page', id: pageId });
    setShowDeletePageConfirm(true);
  };

  const confirmDeletePage = async () => {
    if (!itemToDelete || itemToDelete.type !== 'page') return;
    setShowDeletePageConfirm(false);
      try {
        const token = getMemoryAuthToken();
      await axios.delete(`${API_URL}/api/pages/${itemToDelete.id}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
      setPages(pages.filter((p) => p._id !== itemToDelete.id));
      setItemToDelete(null);
      } catch (err) {
        alert('Error deleting page');
      }
  };

  const handleDeleteAssignment = (assignmentId: string) => {
    setItemToDelete({ type: 'assignment', id: assignmentId });
    setShowDeleteAssignmentConfirm(true);
  };

  const confirmDeleteAssignment = async () => {
    if (!itemToDelete || itemToDelete.type !== 'assignment') return;
    setShowDeleteAssignmentConfirm(false);
      try {
        const token = getMemoryAuthToken();
      await axios.delete(`${API_URL}/api/assignments/${itemToDelete.id}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
      setAssignments(assignments.filter((a) => a._id !== itemToDelete.id));
      setItemToDelete(null);
      } catch (err) {
        alert('Error deleting assignment');
    }
  };

  const actionButtonClassName =
    'inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-transparent p-2 transition-colors touch-manipulation';

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-900 mb-3 sm:mb-4">
      <div 
        className="flex cursor-pointer items-center justify-between gap-2 border-b border-transparent px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800 sm:gap-3 sm:px-5"
        onClick={handleModuleClick}
      >
        <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
          {isExpanded ? <ChevronDown className="h-4 w-4 sm:h-5 sm:w-5 text-gray-900 dark:text-gray-100 flex-shrink-0" /> : <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-gray-900 dark:text-gray-100 flex-shrink-0" />}
          <h3 className="text-sm sm:text-base md:text-lg font-medium text-gray-900 dark:text-gray-100 truncate">{module.title}</h3>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1 rounded-lg bg-gray-50 px-1.5 py-1 dark:bg-gray-800">
          {(user?.role === 'teacher' || user?.role === 'admin') && (
            <>
              <button
                onClick={handleTogglePublish}
                className={`${actionButtonClassName} ${module.published ? 'text-green-600 dark:text-green-400 hover:bg-green-100 dark:hover:bg-green-900/50' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
                title={module.published ? 'Unpublish Module (lock)' : 'Publish Module (unlock)'}
                disabled={isPublishing}
              >
                {module.published ? <Unlock className="h-4 w-4 sm:h-5 sm:w-5" /> : <Lock className="h-4 w-4 sm:h-5 sm:w-5" />}
              </button>
              {!isPhone && (
              <button
                onClick={handleAddPageClick}
                className={`${actionButtonClassName} text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700`}
                title="Add Content"
              >
                <Plus className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
              )}
              {!isPhone && (
              <button
                onClick={e => {
                  e.stopPropagation();
                  navigate(`/modules/${module._id}/edit`);
                }}
                className={`${actionButtonClassName} text-amber-600 hover:bg-amber-100 dark:text-amber-400 dark:hover:bg-amber-900/40`}
                title="Edit Module"
              >
                <Pencil className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
              )}
              <button
                onClick={e => {
                  e.stopPropagation();
                  setItemToDelete({ type: 'module', id: module._id });
                  setShowDeleteModuleConfirm(true);
                }}
                className={`${actionButtonClassName} text-red-600 hover:bg-red-100 dark:text-red-400 dark:hover:bg-red-900/40`}
                title="Delete Module"
              >
                <Trash2 className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
            </>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="border-t border-gray-200 dark:border-gray-700">
          {showCreatePageForm && (
            <div className="p-3 sm:p-4 border-b border-gray-200 dark:border-gray-700">
              <CreatePageForm
                modules={[module]}
                courseId={module.course}
                onSuccess={handlePageCreated}
                onCancel={() => setShowCreatePageForm(false)}
              />
            </div>
          )}
          
          {/* Pages Section */}
          {isLoadingPages ? (
            <div className="p-3 sm:p-4 text-center text-xs sm:text-sm text-gray-500 dark:text-gray-400">Loading pages...</div>
          ) : error ? (
            <div className="p-3 sm:p-4 text-center text-xs sm:text-sm text-red-500 dark:text-red-400">{error}</div>
          ) : pages.length === 0 ? null : (
            <div className="divide-y divide-gray-200 dark:divide-gray-700">
              {pages.map((page) => (
                <div
                  key={page._id}
                  className="p-3 sm:p-4 hover:bg-gray-50 dark:hover:bg-gray-800 active:bg-gray-100 dark:active:bg-gray-700 flex justify-between items-center group gap-2 sm:gap-3"
                  onClick={(e) => handlePageClick(e, page._id)}
                >
                  <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
                    <FileText className="h-4 w-4 sm:h-5 sm:w-5 text-gray-400 dark:text-gray-500 group-hover:text-blue-500 dark:group-hover:text-blue-400 flex-shrink-0" />
                    <span className="text-xs sm:text-sm md:text-base truncate text-gray-500 dark:text-gray-300 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                      {page.title}
                    </span>
                  </div>
                  {(user?.role === 'teacher' || user?.role === 'admin') && (
                    <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
                      <button
                        onClick={e => {
                          e.stopPropagation();
                          navigate(`/pages/${page._id}/edit`);
                        }}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-yellow-600 hover:bg-yellow-100 active:bg-yellow-200 touch-manipulation dark:text-yellow-400 dark:hover:bg-yellow-900/50 dark:active:bg-yellow-900/70"
                        title="Edit Page"
                      >
                        <Pencil className="h-4 w-4 sm:h-4 sm:w-4" />
                      </button>
                      <button
                        onClick={e => {
                          e.stopPropagation();
                          handleDeletePage(page._id);
                        }}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-red-600 hover:bg-red-100 active:bg-red-200 touch-manipulation dark:text-red-400 dark:hover:bg-red-900/50 dark:active:bg-red-900/70"
                        title="Delete Page"
                      >
                        <Trash2 className="h-4 w-4 sm:h-4 sm:w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Assignments and discussions: latest due date first (then earlier / past) */}
          {isLoadingAssignments || isLoadingDiscussions ? (
            <div className={`p-3 sm:p-4 text-center text-xs sm:text-sm text-gray-500 dark:text-gray-400 ${pages.length > 0 ? 'border-t border-gray-200 dark:border-gray-700' : ''}`}>
              {isLoadingAssignments && isLoadingDiscussions ? 'Loading assignments and discussions...' : isLoadingAssignments ? 'Loading assignments...' : 'Loading discussions...'}
            </div>
          ) : assignmentsError || discussionsError ? (
            <div className={`p-3 sm:p-4 text-center text-xs sm:text-sm text-red-500 dark:text-red-400 ${pages.length > 0 ? 'border-t border-gray-200 dark:border-gray-700' : ''}`}>
              {assignmentsError || discussionsError}
            </div>
          ) : (() => {
            // Combine assignments and discussions
            const combinedItems = [
              ...assignments.map(a => ({
                ...a,
                type: 'assignment' as const,
                dueDateValue: a.dueDate ? new Date(a.dueDate).getTime() : null
              })),
              ...discussions.map(d => ({
                ...d,
                type: 'discussion' as const,
                dueDateValue: (d.dueDate || (d as any).due_date || (d as any).discussionDueDate) ? new Date(d.dueDate || (d as any).due_date || (d as any).discussionDueDate).getTime() : null
              }))
            ];

            // Sort by due date descending (latest first); items without due dates last
            combinedItems.sort((a, b) => {
              if (a.dueDateValue && !b.dueDateValue) return -1;
              if (!a.dueDateValue && b.dueDateValue) return 1;
              if (a.dueDateValue && b.dueDateValue) {
                return b.dueDateValue - a.dueDateValue;
              }
              return 0;
            });

            return combinedItems.length === 0 ? null : (
              <div className={`divide-y divide-gray-200 dark:divide-gray-700 ${pages.length > 0 ? 'border-t border-gray-200 dark:border-gray-700' : ''}`}>
                {combinedItems.map(item => {
                  if (item.type === 'assignment') {
                    const a = item as any;
                    return (
                      <div
                        key={`assignment-${a._id}`}
                        className="group flex min-h-[3.25rem] items-center justify-between gap-2 p-3 hover:bg-gray-50 active:bg-gray-100 dark:hover:bg-gray-800 dark:active:bg-gray-700 sm:min-h-[3.5rem] sm:gap-3 sm:p-4"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/assignments/${a._id}/view`);
                        }}
                      >
                        <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
                          <ClipboardList className="h-4 w-4 sm:h-5 sm:w-5 text-green-400 dark:text-green-500 group-hover:text-green-600 dark:group-hover:text-green-400 flex-shrink-0" />
                          <div className="min-w-0 flex-1">
                            <span className="block group-hover:text-green-600 dark:group-hover:text-green-400 text-gray-900 dark:text-gray-100 text-xs sm:text-sm md:text-base truncate">{a.title}</span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">
                              ({a.isOfflineAssignment && a.totalPoints 
                                ? a.totalPoints 
                                : (a.questions ? a.questions.reduce((sum: number, q: any) => sum + (q.points || 0), 0) : (a.totalPoints || 0))} pts)
                            </span>
                          </div>
                        </div>
                        {(user?.role === 'teacher' || user?.role === 'admin') && (
                          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
                            <button
                              onClick={e => {
                                e.stopPropagation();
                                handleToggleAssignmentPublish(a);
                              }}
                              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 touch-manipulation ${
                                (assignmentPublished[a._id] ?? a.published)
                                  ? 'text-green-600 dark:text-green-400 hover:bg-green-100 dark:hover:bg-green-900/50 active:bg-green-200 dark:active:bg-green-900/70'
                                  : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-200 dark:active:bg-gray-600'
                              }`}
                              title={
                                (assignmentPublished[a._id] ?? a.published)
                                  ? 'Unpublish Assignment (lock)'
                                  : 'Publish Assignment (unlock)'
                              }
                              disabled={assignmentPublishing === a._id}
                            >
                              {(assignmentPublished[a._id] ?? a.published)
                                ? <Unlock className="h-4 w-4 sm:h-5 sm:w-5" />
                                : <Lock className="h-4 w-4 sm:h-5 sm:w-5" />}
                            </button>
                            <button
                              onClick={e => {
                                e.stopPropagation();
                                navigate(`/assignments/${a._id}/edit`);
                              }}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-yellow-600 hover:bg-yellow-100 active:bg-yellow-200 touch-manipulation dark:text-yellow-400 dark:hover:bg-yellow-900/50 dark:active:bg-yellow-900/70"
                              title="Edit Assignment"
                            >
                              <Pencil className="h-4 w-4 sm:h-4 sm:w-4" />
                            </button>
                            <button
                              onClick={e => {
                                e.stopPropagation();
                                handleDeleteAssignment(a._id);
                              }}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-red-600 hover:bg-red-100 active:bg-red-200 touch-manipulation dark:text-red-400 dark:hover:bg-red-900/50 dark:active:bg-red-900/70"
                              title="Delete Assignment"
                            >
                              <Trash2 className="h-4 w-4 sm:h-4 sm:w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  } else {
                    const d = item as any;
                    return (
                      <div
                        key={`discussion-${d._id}`}
                        className="group flex min-h-[3.25rem] items-center justify-between gap-2 p-3 hover:bg-gray-50 active:bg-gray-100 dark:hover:bg-gray-800 dark:active:bg-gray-700 sm:min-h-[3.5rem] sm:gap-3 sm:p-4"
                        onClick={e => {
                          e.stopPropagation();
                          navigate(`/courses/${d.course}/threads/${d._id}`);
                        }}
                      >
                        <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
                          <div className="flex-shrink-0">
                            <DiscussionIcon />
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="block group-hover:text-blue-600 dark:group-hover:text-blue-400 text-gray-900 dark:text-gray-100 text-xs sm:text-sm md:text-base truncate">{d.title}</span>
                            {d.totalPoints ? (
                              <span className="text-xs text-gray-500 dark:text-gray-400">({d.totalPoints} pts)</span>
                            ) : null}
                            <DiscussionBadges discussion={d} />
                          </div>
                        </div>
                        {(user?.role === 'teacher' || user?.role === 'admin') && (
                          <div
                            className="pointer-events-none flex flex-shrink-0 select-none items-center gap-1 opacity-0 sm:gap-2"
                            aria-hidden
                          >
                            <span className="h-9 w-9 rounded sm:h-8 sm:w-8" />
                            <span className="h-9 w-9 rounded sm:h-8 sm:w-8" />
                            <span className="h-9 w-9 rounded sm:h-8 sm:w-8" />
                          </div>
                        )}
                      </div>
                    );
                  }
                })}
              </div>
            );
          })()}

          {/* Empty expanded module state */}
          {!isLoadingPages &&
            !error &&
            pages.length === 0 &&
            !isLoadingAssignments &&
            !isLoadingDiscussions &&
            !assignmentsError &&
            !discussionsError &&
            assignments.length === 0 &&
            discussions.length === 0 && (
              <div className={`p-3 sm:p-4 text-center text-xs sm:text-sm text-gray-500 dark:text-gray-400 ${showCreatePageForm ? 'border-t border-gray-200 dark:border-gray-700' : ''}`}>
                This module is empty. Add a page, assignment, or discussion to get started.
              </div>
            )}
        </div>
      )}

      {/* Delete Page Confirmation Modal */}
      <ConfirmationModal
        isOpen={showDeletePageConfirm}
        onClose={() => {
          setShowDeletePageConfirm(false);
          setItemToDelete(null);
        }}
        onConfirm={confirmDeletePage}
        title="Delete Page"
        message="Are you sure you want to delete this page? This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
      />

      {/* Delete Assignment Confirmation Modal */}
      <ConfirmationModal
        isOpen={showDeleteAssignmentConfirm}
        onClose={() => {
          setShowDeleteAssignmentConfirm(false);
          setItemToDelete(null);
        }}
        onConfirm={confirmDeleteAssignment}
        title="Delete Assignment"
        message="Are you sure you want to delete this assignment? This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
      />

      {/* Delete Module Confirmation Modal */}
      <ConfirmationModal
        isOpen={showDeleteModuleConfirm}
        onClose={() => {
          setShowDeleteModuleConfirm(false);
          setItemToDelete(null);
        }}
        onConfirm={() => {
          if (itemToDelete && itemToDelete.type === 'module') {
            deleteModule(itemToDelete.id, module.course);
            setShowDeleteModuleConfirm(false);
            setItemToDelete(null);
          }
        }}
        title="Delete Module"
        message="Are you sure you want to delete this module? This will remove all its pages and assignments. This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
      />
    </div>
  );
};

export default ModuleCard; 