import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { AskerReply } from './AskerReply';
import { Conversation } from './Conversation';
import { helpApi, helpError, type RequestDetail } from './helpApi';
import { helpUi } from './helpUi';
import { useTitle } from './HelpLayout';
import { RateAnswer } from './RateAnswer';
import { WhoHasIt } from './WhoHasIt';

/**
 * A request opened with the private link sent to someone who is not signed in. The key sits after the
 * `#`, which browsers do not send to servers, so it stays out of logs.
 */
export function HelpTrack() {
  useTitle('Your request');
  const { hash } = useLocation();
  const token = hash.slice(1);
  const [request, setRequest] = useState<RequestDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let gone = false;
    setRequest(null);
    setError('');
    if (!token) return undefined;
    helpApi
      .guestRequest(token)
      .then((r) => !gone && setRequest(r))
      .catch((err) => !gone && setError(helpError(err, 'We could not load this request. Please try again.')));
    return () => {
      gone = true;
    };
  }, [token]);

  if (!token || error) {
    return (
      <div className="max-w-[68ch]">
        <h1 className={helpUi.h1}>Open your request</h1>
        <p className={`${ms.body} mb-6 mt-3`}>
          {error || 'Use the full private link you got when you sent the request. It is also in the email about it.'}
        </p>
        <Link to="/help/contact" className={helpUi.btn}>
          Contact support
        </Link>
      </div>
    );
  }
  if (!request) return <p className={ms.body}>Loading your request…</p>;

  return (
    <div className="max-w-[760px]">
      <h1 className="break-words text-[clamp(1.75rem,3.2vw,2.4rem)] font-semibold leading-[1.15] text-ms-ink">{request.subject}</h1>
      <p className={`${ms.small} mt-2 !text-[16px]`}>Number {request.number}. Anyone with this link can read this page.</p>
      <div className="my-8 max-w-[460px]">
        <WhoHasIt
          level={request.level}
          status={request.status}
          viaSchool={request.level === 'school' || Boolean(request.escalatedAt)}
          schoolName={request.school?.name}
          replyBy={request.replyBy}
        />
      </div>
      <Conversation request={request} />
      {request.mergedInto ? (
        <p className={`${ms.body} mt-6`}>This was joined with your request {request.mergedInto.number}. Open the private link for that one to go on.</p>
      ) : (
        <>
          {request.status === 'solved' && <RateAnswer request={request} onRate={async (body) => setRequest(await helpApi.guestRating(token, body))} />}
          <AskerReply request={request} allowFiles={false} onSend={async (body, solved) => setRequest(await helpApi.guestReply(token, { body, solved }))} />
        </>
      )}
    </div>
  );
}
