import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { AskerReply } from './AskerReply';
import { Conversation } from './Conversation';
import { formatDayTime, helpApi, helpError, topicLabel, type RequestDetail } from './helpApi';
import { helpUi } from './helpUi';
import { useTitle } from './HelpLayout';
import { StaffPanel } from './StaffPanel';
import { StaffReply } from './StaffReply';
import { WhoHasIt } from './WhoHasIt';

/** One request. The same address serves the person who asked and the people answering. */
export function RequestPage() {
  const { id = '' } = useParams();
  const [request, setRequest] = useState<RequestDetail | null>(null);
  const [error, setError] = useState('');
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
  return (
    <>
      <Link to={asker ? '/help/requests' : '/help/desk'} className={`${helpUi.link} text-[16px]`}>
        {asker ? 'Your requests' : 'Help desk'}
      </Link>
      <h1 className="mt-3 max-w-[24ch] break-words text-[clamp(1.75rem,3.2vw,2.4rem)] font-semibold leading-[1.15] text-ms-ink sm:max-w-[30ch]">{request.subject}</h1>
      <p className={`${ms.small} mt-2 !text-[16px]`}>
        Number {request.number} · {topicLabel(request.topic)} · Sent {formatDayTime(request.createdAt)}
      </p>
      <div className="mt-8 grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,760px)_minmax(260px,320px)] lg:justify-between">
        <div>
          <Conversation request={request} openFile={(f) => helpApi.file(request.id, f.id)} />
          {asker ? (
            <AskerReply request={request} allowFiles onSend={async (body, solved, files) => setRequest(await helpApi.reply(request.id, { body, solved }, files))} />
          ) : (
            <StaffReply request={request} onChange={setRequest} />
          )}
        </div>
        {asker ? (
          <aside aria-label="Who has this request" className="order-first lg:order-none">
            <WhoHasIt
              level={request.level}
              status={request.status}
              viaSchool={request.level === 'school' || Boolean(request.escalatedAt)}
              schoolName={request.school?.name}
            />
          </aside>
        ) : (
          <StaffPanel request={request} onChange={setRequest} />
        )}
      </div>
    </>
  );
}
