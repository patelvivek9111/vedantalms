import React, { useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { welfareApi } from '../registrar/welfareApi';
import { HostelDesk } from './HostelDesk';
import { LibraryDesk } from './LibraryDesk';
import { PurchaseRequests, StoresDesk } from './StoresDesk';

type Tab = 'library' | 'hostel' | 'requests';

/** A teacher's campus page: library desk for librarians, hostel desk for wardens, and purchase requests for everyone. */
export function Campus() {
  const [access, setAccess] = useState<{ librarian?: boolean; warden?: boolean } | null>(null);
  const [tab, setTab] = useState<Tab>('requests');
  useEffect(() => {
    welfareApi
      .me()
      .then((r) => {
        const a = r.data as { librarian?: boolean; warden?: boolean };
        setAccess(a);
        setTab(a.librarian ? 'library' : a.warden ? 'hostel' : 'requests');
      })
      .catch(() => setAccess({}));
  }, []);
  const tabs: [Tab, string][] = [];
  if (access?.librarian) tabs.push(['library', 'Library']);
  if (access?.warden) tabs.push(['hostel', 'Hostel']);
  tabs.push(['requests', 'Purchase requests']);
  return (
    <div className={ru.shell}>
      <div className={ru.container}>
        <h1 className={ru.title}>Campus</h1>
        {tabs.length > 1 && (
          <div role="tablist" className="flex flex-wrap gap-1">
            {tabs.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
        {access && tab === 'library' && <LibraryDesk />}
        {access && tab === 'hostel' && <HostelDesk />}
        {access && tab === 'requests' && <PurchaseRequests />}
      </div>
    </div>
  );
}

/** Office pages: one desk each, inside the registrar layout. */
const Page = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="space-y-3">
    <h1 className={ru.title}>{title}</h1>
    {children}
  </div>
);
export const RegistrarHostel = () => (
  <Page title="Hostel">
    <HostelDesk />
  </Page>
);
export const RegistrarLibrary = () => (
  <Page title="Library">
    <LibraryDesk />
  </Page>
);
export const RegistrarStores = () => (
  <Page title="Stores and assets">
    <StoresDesk />
  </Page>
);
export default Campus;
