import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SquarePen } from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { isInboxWebSocketEnabled } from '../utils/messagingSocket';
import { BurgerMenu } from '../components/layout/BurgerMenu';
import ConfirmationModal from '../components/common/ConfirmationModal';
import MobileTopNav from '../components/common/MobileTopNav';
import PullToRefresh from '../components/common/PullToRefresh';
import SwipeableContainer from '../components/common/SwipeableContainer';
import { useBottomNavSwipe } from '../hooks/useBottomNavSwipe';
import { useMobileLayout } from '../hooks/useMobileLayout';
import { matchesInboxFilters } from '../utils/inboxFilters';
import type { NormalizedFile } from '../utils/fileTypes';
import { fileAssetIdsFromFiles } from '../utils/fileTypes';
import InboxToolbar from '../components/inbox/InboxToolbar';
import ConversationList from '../components/inbox/ConversationList';
import NoticeList from '../components/inbox/NoticeList';
import NoticeReader from '../components/inbox/NoticeReader';
import MessageThread from '../components/inbox/MessageThread';
import ComposeModal, { type ComposeSeed } from '../components/inbox/ComposeModal';
import { useInboxUrlState, type InboxFolder } from '../hooks/inbox/useInboxUrlState';
import { useInboxConversationsQuery } from '../hooks/inbox/useInboxConversationsQuery';
import { useInboxMessagesQuery } from '../hooks/inbox/useInboxMessagesQuery';
import { useInboxMutations } from '../hooks/inbox/useInboxMutations';
import { useInboxRealtime } from '../hooks/inbox/useInboxRealtime';
import { useInboxInvalidate } from '../hooks/inbox/useInboxInvalidate';
import { useSchoolNoticesQuery } from '../hooks/inbox/useSchoolNoticesQuery';
import { markSchoolNoticeRead } from '../services/schoolNotices';
import { useQueryClient } from '@tanstack/react-query';
import { inboxQueryKeys } from '../hooks/inbox/inboxQueryKeys';
import { buildForwardBody, buildForwardSubject } from '../components/inbox/inboxUtils';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

const EMPTY: any[] = [];

type Draft = { body: string; files: NormalizedFile[] };
const EMPTY_DRAFT: Draft = { body: '', files: [] };

const EMPTY_FOLDER: Record<InboxFolder, { title: string; text: string }> = {
  inbox: { title: 'No messages', text: 'Messages people send you appear here.' },
  sent: { title: 'Nothing sent yet', text: 'Messages you send appear here.' },
  archived: { title: 'Nothing archived', text: 'Archive a conversation to clear it from your inbox and keep it.' },
  favorite: { title: 'Nothing starred', text: 'Star a conversation to find it here later.' },
  deleted: { title: 'Nothing deleted', text: 'Deleted conversations stay here until you remove them for good.' },
  notices: { title: 'No school notices', text: 'Notices from the school office and your class teacher appear here.' },
};

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, index) => id === b[index]);
const lastActivity = (conv: any) => new Date(conv.lastMessage?.createdAt ?? conv.updatedAt ?? 0).getTime();

const Inbox: React.FC = () => {
  const { user, token } = useAuth();
  const currentUserId = user?._id || '';
  const isAdmin = user?.role === 'admin';
  const isDesktop = !useMobileLayout();

  const {
    folder,
    course: selectedCourse,
    conversationId,
    noticeId,
    search,
    composeOpen,
    patchUrl,
    setCourse,
    setConversationId,
    setNoticeId,
    setSearch,
    setComposeOpen,
  } = useInboxUrlState();

  const conversationsQuery = useInboxConversationsQuery(currentUserId);
  const noticesQuery = useSchoolNoticesQuery(currentUserId, user?.role);
  const queryClient = useQueryClient();
  const notices = noticesQuery.data ?? [];
  const conversations = conversationsQuery.data ?? EMPTY;
  const conversation = useMemo(
    () => (conversationId ? conversations.find((conv: any) => conv._id === conversationId) ?? null : null),
    [conversations, conversationId]
  );

  const messagesQuery = useInboxMessagesQuery(conversationId || undefined, Boolean(conversationId));
  const messages = messagesQuery.data ?? EMPTY;

  const mutations = useInboxMutations(currentUserId);
  const { invalidateConversations } = useInboxInvalidate(currentUserId);
  useInboxRealtime({
    token,
    conversationId: conversationId || undefined,
    enabled: isInboxWebSocketEnabled(),
  });

  const [showBurgerMenu, setShowBurgerMenu] = useState(false);
  const [courses, setCourses] = useState<any[]>([]);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [seed, setSeed] = useState<ComposeSeed | null>(null);

  // One draft per conversation, so a half-written reply can't be sent to someone else.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const [sendError, setSendError] = useState<{ id: string; text: string } | null>(null);
  const draft = drafts[conversationId] ?? EMPTY_DRAFT;
  const updateDraft = (change: Partial<Draft>) =>
    setDrafts((all) => ({ ...all, [conversationId]: { ...(all[conversationId] ?? EMPTY_DRAFT), ...change } }));

  const matches = useCallback(
    (conv: any, inFolder: InboxFolder, text: string, inCourse: string) =>
      matchesInboxFilters({
        conversation: conv,
        currentUserId,
        selectedCourse: inCourse,
        selectedFolder: inFolder,
        search: text,
        userRole: user?.role,
      }),
    [currentUserId, user?.role]
  );

  const visible = useMemo(
    () =>
      conversations
        .filter((conv: any) => matches(conv, folder, search, selectedCourse))
        .sort((a: any, b: any) => lastActivity(b) - lastActivity(a)),
    [conversations, matches, folder, search, selectedCourse]
  );

  const unreadCount = useMemo(
    () => conversations.filter((conv: any) => conv.unreadCount > 0 && matches(conv, 'inbox', '', 'all')).length,
    [conversations, matches]
  );

  const visibleNotices = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = q
      ? notices.filter((notice) => `${notice.title} ${notice.body}`.toLowerCase().includes(q))
      : notices;
    return [...rows].sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
  }, [notices, search]);

  const noticeUnreadCount = useMemo(() => notices.filter((notice) => !notice.readAt).length, [notices]);
  const openNotice = useMemo(
    () => (noticeId ? notices.find((notice) => notice._id === noticeId) ?? null : null),
    [notices, noticeId]
  );
  const showingNotices = folder === 'notices' || Boolean(noticeId);

  useEffect(() => {
    const visibleIds = new Set(visible.map((conv: any) => conv._id));
    setCheckedIds((previous) => {
      const next = previous.filter((id) => visibleIds.has(id));
      return sameIds(previous, next) ? previous : next;
    });
  }, [visible]);

  useEffect(() => {
    if (!user || user.role === 'admin') return undefined;
    let current = true;
    api
      .get('/courses')
      .then((res) => current && setCourses(res.data.data || []))
      .catch(() => {
        // The course filter is a convenience; the inbox works without it.
      });
    return () => {
      current = false;
    };
  }, [user]);

  const markingNoticeRead = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!openNotice || openNotice.readAt || markingNoticeRead.current.has(openNotice._id)) return;
    const id = openNotice._id;
    markingNoticeRead.current.add(id);
    void markSchoolNoticeRead(id)
      .then(() => {
        queryClient.setQueryData(inboxQueryKeys.notices(currentUserId), (rows: typeof notices | undefined) =>
          rows?.map((notice) => (notice._id === id ? { ...notice, readAt: new Date().toISOString() } : notice))
        );
      })
      .catch(() => {
        // The next refresh of the list corrects the read mark.
      })
      .finally(() => markingNoticeRead.current.delete(id));
  }, [openNotice, currentUserId, queryClient]);

  const markingRead = useRef<Set<string>>(new Set());
  const { mutateAsync: markRead } = mutations.markRead;
  useEffect(() => {
    const id = conversation?._id;
    if (!id || !(conversation.unreadCount > 0) || markingRead.current.has(id)) return;
    markingRead.current.add(id);
    markRead(id)
      .catch(() => {
        // The next refresh of the list corrects the count.
      })
      .finally(() => markingRead.current.delete(id));
  }, [conversation?._id, conversation?.unreadCount, markRead]);

  const moveLabel = folder === 'archived' ? 'Unarchive' : folder === 'deleted' ? 'Restore' : 'Archive';

  const afterMove = (ids: string[]) => {
    setCheckedIds((checked) => checked.filter((id) => !ids.includes(id)));
    if (ids.includes(conversationId)) setConversationId(null);
  };

  const moveConversations = async (ids: string[]) => {
    setBusy(true);
    try {
      if (moveLabel === 'Archive') await mutations.archiveConversations.mutateAsync(ids);
      else await mutations.unarchiveConversations.mutateAsync(ids);
      afterMove(ids);
      toast.success(moveLabel === 'Archive' ? 'Archived' : 'Moved to your inbox');
    } catch {
      toast.error("That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteIds) return;
    setBusy(true);
    try {
      await mutations.deleteConversations.mutateAsync({ ids: deleteIds, permanent: folder === 'deleted' });
      afterMove(deleteIds);
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.response?.data?.message || "That wasn't deleted. Try again.");
    } finally {
      setDeleteIds(null);
      setBusy(false);
    }
  };

  const toggleStar = (conv: any) =>
    mutations.starConversation.mutate(conv._id, {
      onError: () => {
        toast.error("The star didn't change. Try again.");
      },
    });

  const sendReply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!conversation || !draft.body.trim()) return;
    const id = conversation._id;
    setSendingTo(id);
    setSendError(null);
    try {
      await mutations.sendReply.mutateAsync({
        conversationId: id,
        body: draft.body,
        fileAssetIds: fileAssetIdsFromFiles(draft.files),
      });
      setDrafts(({ [id]: _sent, ...rest }) => rest);
      setReplyingTo((open) => (open === id ? null : open));
    } catch (err: any) {
      setSendError({ id, text: err.response?.data?.error || "Your reply wasn't sent. Try again." });
    } finally {
      setSendingTo(null);
    }
  };

  const forward = () => {
    if (!conversation) return;
    setSeed({
      subject: buildForwardSubject(conversation.subject || ''),
      body: buildForwardBody(messages, conversation),
      courseId: conversation.course ? String(conversation.course) : undefined,
    });
    setComposeOpen(true);
  };

  const { handleSwipeLeft, handleSwipeRight, enabled: swipeEnabled } = useBottomNavSwipe();

  const courseOptions =
    isAdmin || showingNotices
      ? undefined
      : [
          { value: 'all', label: 'All courses' },
          ...courses.map((course) => ({ value: course._id, label: course.catalog?.courseCode || course.title })),
        ];

  const filtered = Boolean(search) || (!showingNotices && selectedCourse !== 'all');
  const starred = Boolean(
    conversation?.participants?.find((person: any) => String(person._id) === String(currentUserId))?.starred
  );

  const notice = (title: string, text: string, action?: React.ReactNode, role?: 'alert') => (
    <div role={role} className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center">
      <p className={ms.h3}>{title}</p>
      <p className={`${ms.body} mt-1 max-w-[42ch]`}>{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );

  let list: React.ReactNode;
  if (showingNotices && noticesQuery.isLoading) {
    list = (
      <div role="status" aria-label="Loading notices" className="divide-y divide-ms-line">
        {[1, 2, 3, 4, 5].map((row) => (
          <div key={row} className="flex animate-pulse gap-3 px-4 py-4 motion-reduce:animate-none">
            <span className="h-10 w-10 rounded-full bg-ms-sunk" />
            <span className="flex-1 space-y-2">
              <span className="block h-4 w-1/2 rounded bg-ms-sunk" />
              <span className="block h-4 w-4/5 rounded bg-ms-sunk" />
            </span>
          </div>
        ))}
      </div>
    );
  } else if (showingNotices && noticesQuery.isError && notices.length === 0) {
    list = notice(
      "Your notices didn't load",
      'Check your connection, then try again.',
      <button type="button" onClick={() => void noticesQuery.refetch()} className={ms.btnPrimary}>
        Try again
      </button>,
      'alert'
    );
  } else if (showingNotices && visibleNotices.length === 0) {
    list = filtered
      ? notice(
          'No notices match',
          'Try a different search.',
          <button type="button" onClick={() => patchUrl({ search: '' })} className={ms.btnSecondary}>
            Clear search
          </button>
        )
      : notice('No school notices', 'Notices from the school office and your class teacher appear here.');
  } else if (showingNotices) {
    list = <NoticeList notices={visibleNotices} openId={noticeId} onOpen={(item) => setNoticeId(item._id)} />;
  } else if (conversationsQuery.isLoading) {
    list = (
      <div role="status" aria-label="Loading conversations" className="divide-y divide-ms-line">
        {[1, 2, 3, 4, 5].map((row) => (
          <div key={row} className="flex animate-pulse gap-3 px-4 py-4 motion-reduce:animate-none">
            <span className="h-10 w-10 rounded-full bg-ms-sunk" />
            <span className="flex-1 space-y-2">
              <span className="block h-4 w-1/2 rounded bg-ms-sunk" />
              <span className="block h-4 w-4/5 rounded bg-ms-sunk" />
            </span>
          </div>
        ))}
      </div>
    );
  } else if (conversationsQuery.isError && conversations.length === 0) {
    list = notice(
      "Your messages didn't load",
      'Check your connection, then try again.',
      <button type="button" onClick={() => void conversationsQuery.refetch()} className={ms.btnPrimary}>
        Try again
      </button>,
      'alert'
    );
  } else if (visible.length === 0) {
    list = filtered
      ? notice(
          'No messages match',
          'Try a different search or course.',
          <button type="button" onClick={() => patchUrl({ search: '', course: 'all' })} className={ms.btnSecondary}>
            Clear search
          </button>
        )
      : notice(EMPTY_FOLDER[folder].title, EMPTY_FOLDER[folder].text);
  } else {
    list = (
      <ConversationList
        key={folder}
        conversations={visible}
        currentUserId={currentUserId}
        openId={conversationId}
        checkedIds={checkedIds}
        busy={busy}
        moveLabel={moveLabel}
        onOpen={(conv) => setConversationId(conv._id)}
        onToggleStar={toggleStar}
        onCheckedChange={setCheckedIds}
        onMove={() => void moveConversations(checkedIds)}
        onDelete={() => setDeleteIds(checkedIds)}
      />
    );
  }

  // With nothing to list and nothing open, one message fills the sheet instead of two half-empty panes.
  const split = showingNotices
    ? noticesQuery.isLoading || visibleNotices.length > 0 || Boolean(noticeId)
    : conversationsQuery.isLoading || visible.length > 0 || Boolean(conversationId);

  let thread: React.ReactNode;
  if (showingNotices && openNotice) {
    thread = <NoticeReader notice={openNotice} onBack={() => setNoticeId(null)} />;
  } else if (showingNotices && noticeId && !noticesQuery.isLoading) {
    thread = notice(
      "This notice isn't here",
      'It may have been removed.',
      <button type="button" onClick={() => setNoticeId(null)} className={ms.btnSecondary}>
        Back to notices
      </button>
    );
  } else if (showingNotices && !noticeId) {
    thread = (
      <p className="flex flex-1 items-center justify-center px-6 text-[16px] text-ms-muted">
        Choose a notice to read it here
      </p>
    );
  } else if (conversation) {
    thread = (
      <MessageThread
        key={conversation._id}
        conversation={conversation}
        messages={messages}
        messagesLoading={messagesQuery.isLoading}
        messagesFailed={messagesQuery.isError && messages.length === 0}
        currentUserId={currentUserId}
        starred={starred}
        busy={busy}
        moveLabel={moveLabel}
        showReplyBox={replyingTo === conversation._id}
        reply={draft.body}
        replyAttachments={draft.files}
        sending={sendingTo === conversation._id}
        sendError={sendError && sendError.id === conversation._id ? sendError.text : null}
        onBack={() => setConversationId(null)}
        onRetry={() => void messagesQuery.refetch()}
        onToggleStar={() => toggleStar(conversation)}
        onMove={() => void moveConversations([conversation._id])}
        onDelete={() => setDeleteIds([conversation._id])}
        onShowReply={() => setReplyingTo(conversation._id)}
        onHideReply={() => setReplyingTo(null)}
        onForward={forward}
        onReplyChange={(body) => updateDraft({ body })}
        onReplyAttachmentsChange={(files) => updateDraft({ files })}
        onSendReply={sendReply}
      />
    );
  } else if (conversationId && !conversationsQuery.isLoading) {
    thread = notice(
      "This conversation isn't here",
      'It may have been removed.',
      <button type="button" onClick={() => setConversationId(null)} className={ms.btnSecondary}>
        Back to inbox
      </button>
    );
  } else if (!conversationId) {
    thread = (
      <p className="flex flex-1 items-center justify-center px-6 text-[16px] text-ms-muted">
        Choose a conversation to read it here
      </p>
    );
  }

  const deleteCount = deleteIds?.length ?? 0;
  const deleteSubject = deleteCount === 1 ? 'this conversation' : `these ${deleteCount} conversations`;

  return (
    <SwipeableContainer
      onSwipeLeft={swipeEnabled ? handleSwipeLeft : undefined}
      onSwipeRight={swipeEnabled ? handleSwipeRight : undefined}
      enabled={swipeEnabled}
      preventScrollInterference
      className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink"
    >
      {!conversationId && !noticeId && (
        <>
          <MobileTopNav
            title="Inbox"
            leftAction="user"
            onLeftActionClick={() => setShowBurgerMenu(true)}
            rightAction="custom"
            customRightAction={
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                aria-label="New message"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md !p-0 text-ms-accent"
              >
                <SquarePen className="h-[22px] w-[22px]" aria-hidden />
              </button>
            }
          />
          <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />
        </>
      )}

      <PullToRefresh
        onRefresh={async () => {
          await Promise.all([conversationsQuery.refetch(), noticesQuery.refetch()]);
        }}
        disabled={Boolean(conversationId || noticeId)}
      >
        <div className="mx-auto flex w-full max-w-[1440px] flex-col px-4 pb-8 pt-[88px] sm:px-6 lg:h-[calc(100dvh-2.5rem)] lg:min-h-[560px] lg:px-10 lg:pb-2 lg:pt-10">
          <header className="mb-6 hidden shrink-0 items-end justify-between gap-5 lg:flex">
            <h1 className="ms-display text-[44px]">Inbox</h1>
            <button type="button" onClick={() => setComposeOpen(true)} className={`${ms.btnPrimary} gap-2`}>
              <SquarePen className="h-[18px] w-[18px]" aria-hidden />
              New message
            </button>
          </header>

          <InboxToolbar
            courseOptions={courseOptions}
            selectedCourse={selectedCourse}
            selectedFolder={showingNotices ? 'notices' : folder}
            search={search}
            unreadCount={unreadCount}
            noticeUnreadCount={noticeUnreadCount}
            onCourseChange={setCourse}
            onFolderChange={(next) => patchUrl({ folder: next, conversationId: null })}
            onSearchChange={setSearch}
          />

          <div className={`${ms.sheet} mt-4 flex min-h-0 flex-1`}>
            <section
              aria-label="Conversation list"
              className={`flex min-h-0 min-w-0 flex-1 flex-col ${split ? 'lg:w-[380px] lg:flex-none lg:border-r lg:border-ms-line xl:w-[420px]' : ''}`}
            >
              {list}
            </section>
            {split && (
              <section aria-label="Messages" className="hidden min-h-0 min-w-0 flex-1 lg:flex">
                {isDesktop && thread}
              </section>
            )}
          </div>
        </div>
      </PullToRefresh>

      {/* Outside the pull-to-refresh wrapper, whose transform would stop `fixed` from covering the screen. */}
      {!isDesktop && (conversationId || noticeId) && (
        <div className="fixed inset-0 z-[140] flex h-dvh flex-col bg-ms-page lg:hidden">{thread}</div>
      )}

      <ComposeModal
        open={composeOpen}
        user={user}
        courses={courses}
        seed={seed}
        onClose={() => setComposeOpen(false)}
        onSent={() => {
          setComposeOpen(false);
          toast.success('Message sent');
          void invalidateConversations();
        }}
      />

      <ConfirmationModal
        isOpen={deleteIds !== null}
        onClose={() => setDeleteIds(null)}
        onConfirm={() => void confirmDelete()}
        title={folder === 'deleted' ? 'Delete for good?' : 'Delete?'}
        message={
          folder === 'deleted'
            ? `This removes ${deleteSubject} for good. You can't undo it.`
            : `This moves ${deleteSubject} to Deleted. You can restore from there.`
        }
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
        isLoading={busy}
      />
    </SwipeableContainer>
  );
};

export default Inbox;
