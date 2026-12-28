import React, { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { AskerReply } from './AskerReply';
import { Conversation } from './Conversation';
import { deskTrail } from './desk/deskTrail';
import { StaffPanel } from './desk/StaffPanel';
import { StaffReply } from './desk/StaffReply';
import { formatDayTime, helpApi, helpError, topicLabel, type RequestDetail } from './helpApi';
import { helpUi } from './helpUi';
import { useTitle } from './HelpLayout';
import { RateAnswer } from './RateAnswer';
import { useLiveRequest } from './useLiveRequest';
import { WAITING_KEY } from './WaitingCount';
import { WhoHasIt } from './WhoHasIt';

/** Steps through the list this request was opened from. */
function Neighbours({ id }: { id: string }) {
  const navigate = useNavigate();
  const { ids } = deskTrail();
  const at = ids.indexOf(id);
  if (at < 0 || ids.length < 2) return null;
  const go = (to: string | undefined, label: string) => (
    <button type="button" disabled={!to} className={`${helpUi.link} min-h-10 disabled:text-ms-muted disabled:no-underline disabled:opacity-60`} onClick={() => navigate(`/help/desk/${to}`)}>
      {label}
    </button>
  );
  return (
    <nav aria-label="Requests in this list" className="flex items-center gap-5">
      {go(ids[at - 1], 'Previous')}
      {go(ids[at + 1], 'Next')}
    </nav>
  );
}

function Colleagues({ others }: { others: { name: string; typing: boolean }[] }) {
  const writing = others.filter((o) => o.typing);
  const group = writing.length > 0 ? writing : others;
  const names = group.map((o) => o.name).join(' and ');
  const verb = group.length === 1 ? 'is' : 'are';
  return (
    <div aria-live="polite">
      {group.length > 0 && (
        <p className="mb-4 rounded-lg border border-amber-600/50 px-5 py-3 text-[16px] font-medium text-ms-ink">
          {writing.length > 0 ? `${names} ${verb} writing here now.` : `${names} ${verb} also looking at this request.`}
        </p>
      )}
    </div>
  );
}

/** One request. The same address serves the person who asked and the people answering. */
export function RequestPage() {
  const { id = '' } = useParams();
  const [request, setRequest] = useState<RequestDetail | null>(null);
  const [error, setError] = useState('');
  const [typing, setTyping] = useState(false);
  const queryClient = useQueryClient();
  const { others, updated } = useLiveRequest(request, setRequest, typing);
  useTitle(request ? `Request ${request.number}` : 'Request');

  const load = useCallback(() => {
    let gone = false;
    setRequest(null);
    setError('');
    helpApi
      .request(id)
      .then((r) => !gone && setRequest(r))
      .catch((err) => !gone && setError(helpError(err, 'We could not load this request.')));
    return () => {
      gone = true;
    };
  }, [id]);
  useEffect(load, [load]);

  // A reply, a new status or a hand-over changes how many are waiting.
  const version = request?.version;
  useEffect(() => {
    if (version !== undefined) void queryClient.invalidateQueries({ queryKey: WAITING_KEY });
  }, [queryClient, version]);

  if (error) {
    return (
      <div className="max-w-[68ch]">
        <h1 className={helpUi.h1}>We could not open this request</h1>
        <p className={`${ms.body} mb-6 mt-3`}>{error} If you have more than one account, check that you are signed in with the one that sent it.</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={helpUi.btn} onClick={load}>
            Try again
          </button>
          <Link to="/help/requests" className={helpUi.btnQuiet}>
            See your requests
          </Link>
        </div>
      </div>
    );
  }
  if (!request) return <p className={ms.body}>Loading the request…</p>;

  const asker = request.viewer === 'requester';
  const { mergedInto } = request;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-1 text-[16px]">
        <Link to={asker ? '/help/requests' : `/help/desk?${deskTrail().search}`} className={helpUi.link}>
          {asker ? 'Your requests' : 'Help desk'}
        </Link>
        {!asker && <Neighbours id={request.id} />}
      </div>
      <h1 className="mt-3 max-w-[24ch] break-words text-[clamp(1.75rem,3.2vw,2.4rem)] font-semibold leading-[1.15] text-ms-ink sm:max-w-[30ch]">{request.subject}</h1>
      <p className={`${ms.small} mt-2 !text-[16px]`}>
        Number {request.number} · {topicLabel(request.topic)} · Sent {formatDayTime(request.createdAt)}
      </p>
      <p role="status" className="sr-only">
        {updated ? 'This request was updated.' : ''}
      </p>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,760px)_minmax(260px,320px)] lg:justify-between">
        <div>
          {!asker && <Colleagues others={others} />}
          <Conversation key={request.id} request={request} openFile={(f) => helpApi.file(request.id, f.id)} />
          {mergedInto ? (
            <p className={`${ms.body} mt-6`}>
              This request was joined with{' '}
              <Link to={`/help/${asker ? 'requests' : 'desk'}/${mergedInto.id}`} className={helpUi.link}>
                request {mergedInto.number}
              </Link>
              . The conversation goes on there.
            </p>
          ) : asker ? (
            <>
              {request.status === 'solved' && <RateAnswer key={request.id} request={request} onRate={async (body) => setRequest(await helpApi.rate(request.id, body))} />}
              <AskerReply request={request} allowFiles onSend={async (body, solved, files) => setRequest(await helpApi.reply(request.id, { body, solved }, files))} />
            </>
          ) : (
            <>
              {request.rating && (
                <p className="mt-6 border-l-2 border-ms-line pl-4 text-[16px]">
                  <span className="font-semibold">{request.rating.good ? 'They said this solved it.' : 'They said this did not solve it.'}</span> {request.rating.comment}
                </p>
              )}
              <StaffReply key={request.id} request={request} onChange={setRequest} onTyping={setTyping} />
            </>
          )}
        </div>
        {asker ? (
          <aside aria-label="Who has this request" className="order-first lg:order-none">
            <WhoHasIt
              level={request.level}
              status={request.status}
              viaSchool={request.level === 'school' || Boolean(request.escalatedAt)}
              schoolName={request.school?.name}
              replyBy={request.replyBy}
            />
          </aside>
        ) : (
          <StaffPanel key={request.id} request={request} onChange={setRequest} />
        )}
      </div>
    </>
  );
}
