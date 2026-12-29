import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../contexts/AuthContext';
import { ms } from '../../../styles/ms';
import { helpUi } from '../helpUi';
import { useTitle } from '../HelpLayout';
import { DeskQueue } from './DeskQueue';
import { DeskReports } from './DeskReports';
import { DeskSettings } from './DeskSettings';
import { ContactDetailsForm, GuideFeedback, NoticeEditor } from './DeskTools';
import { SavedReplies } from './SavedReplies';

type Area = 'requests' | 'saved' | 'reports' | 'settings' | 'contact' | 'notices' | 'feedback';

export function SupportDesk() {
  useTitle('Help desk');
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const platform = user?.role === 'platform_admin';
  const areas: { id: Area; label: string }[] = [
    { id: 'requests', label: 'Requests' },
    { id: 'saved', label: 'Saved replies' },
    { id: 'reports', label: 'Reports' },
    { id: 'settings', label: 'Hours and rules' },
    ...(platform
      ? ([
          { id: 'notices', label: 'Status notices' },
          { id: 'feedback', label: 'Guide feedback' },
        ] as const)
      : ([{ id: 'contact', label: 'Contact details' }] as const)),
  ];
  const area = areas.find((a) => a.id === params.get('area'))?.id ?? 'requests';
  const go = (id: Area) => setParams(id === 'requests' ? {} : { area: id });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4 print:hidden">
        <div>
          <h1 className={helpUi.h1}>Help desk</h1>
          <p className={`${ms.body} mt-2`}>{platform ? 'Requests that schools passed on or did not answer in time, and requests from school admins.' : 'Requests from people at your school.'}</p>
        </div>
        <Link to="/help/desk/new" className={helpUi.btn}>
          Write down a request
        </Link>
      </div>
      <div className="mt-6 print:hidden">
        <select aria-label="Part of the help desk" value={area} onChange={(e) => go(e.target.value as Area)} className={`${helpUi.field} !mt-0 sm:hidden`}>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
        <div role="group" aria-label="Parts of the help desk" className={`${helpUi.tabs} max-sm:hidden`}>
          {areas.map((a) => (
            <button key={a.id} type="button" aria-pressed={a.id === area} className={helpUi.tab(a.id === area)} onClick={() => go(a.id)}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-7 print:mt-0 print:pt-8">
        {area === 'requests' && <DeskQueue platform={platform} />}
        {area === 'saved' && <SavedReplies />}
        {area === 'reports' && <DeskReports />}
        {area === 'settings' && <DeskSettings platform={platform} />}
        {area === 'contact' && <ContactDetailsForm canEdit={user?.role === 'admin'} />}
        {area === 'notices' && <NoticeEditor />}
        {area === 'feedback' && <GuideFeedback />}
      </div>
    </>
  );
}
