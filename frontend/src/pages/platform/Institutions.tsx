import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { helpError } from '../help/helpApi';
import { helpUi } from '../help/helpUi';
import { attention, platformApi, PLATFORM_KEY } from './platformApi';
import { LoadState, PlatformShell } from './PlatformShell';
import { SchoolList } from './SchoolList';

const SHOW = [
  { id: 'all', label: 'All' },
  { id: 'attention', label: 'Needs a look' },
  { id: 'suspended', label: 'Suspended' },
] as const;

export function Institutions() {
  const [q, setQ] = useState('');
  const [show, setShow] = useState<(typeof SHOW)[number]['id']>('all');
  const { data, error, refetch } = useQuery({ queryKey: [...PLATFORM_KEY, 'schools'], queryFn: platformApi.schools, staleTime: 0, retry: false });

  const words = q.trim().toLowerCase();
  const rows = (data ?? []).filter(
    (s) =>
      (!words || s.name.toLowerCase().includes(words) || s.code.toLowerCase().includes(words)) &&
      (show === 'all' || (show === 'suspended' ? s.workflowState === 'suspended' : attention(s)))
  );

  return (
    <PlatformShell title="Institutions">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <h1 className={helpUi.h1}>Institutions</h1>
          <p className={`${ms.body} mt-2`}>Every school and college on MySl8te. Each one sees only its own people and data.</p>
        </div>
        <Link to="/admin/institutions/new" className={ms.btnPrimary}>
          Add a school or college
        </Link>
      </div>
      <div className="mt-8">
        {!data ? (
          <LoadState what="schools and colleges" error={error ? helpError(error, 'We could not load the list.') : ''} retry={() => void refetch()} />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-3">
              <input type="search" aria-label="Search schools and colleges" placeholder="Search by name or code" value={q} onChange={(e) => setQ(e.target.value)} className={`${helpUi.field} !mt-0 min-w-0 !flex-[1_1_16rem]`} />
              <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value as typeof show)} className={`${helpUi.field} !mt-0 !w-auto max-sm:!w-full`}>
                {SHOW.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            {rows.length > 0 ? <SchoolList schools={rows} /> : <p className={`${ms.sheet} px-5 py-6 text-[16px] text-ms-muted`}>{words ? 'No school or college matches. Check the spelling, or search by code.' : 'Nothing to show here.'}</p>}
          </>
        )}
      </div>
    </PlatformShell>
  );
}
