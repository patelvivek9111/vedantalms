import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTab } from './useTab';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { downloadCsv } from './registrarApi';
import { APAAR_LABEL, APAAR_STATUSES, Apaar, ApaarRow, ApaarStatus, Cbse, ExportRow, SchoolProfile, Udise, apaarRowsFromCsv, govtApi, toCsv } from './govtApi';

type Tab = 'udise' | 'cbse' | 'apaar' | 'profile';

/** Government returns: UDISE+, CBSE registration and LOC, APAAR, and the school's own profile. */
export function RegistrarGovt() {
  const [tab, setTab] = useTab<Tab>(['udise', 'cbse', 'apaar', 'profile'], 'udise');
  return (
    <div className={ru.page}>
      <div>
        <h2 className={ru.title}>Government returns</h2>
        <p className={ru.subtitle}>Check what is missing, then download files ready for the UDISE+ and CBSE portals. Track APAAR IDs for every student.</p>
      </div>
      <div role="tablist" className="flex flex-wrap gap-1">
        {(
          [
            ['udise', 'UDISE+'],
            ['cbse', 'CBSE registration and LOC'],
            ['apaar', 'APAAR'],
            ['profile', 'School profile'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'udise' && <UdiseTab />}
      {tab === 'cbse' && <CbseTab />}
      {tab === 'apaar' && <ApaarTab />}
      {tab === 'profile' && <ProfileTab />}
    </div>
  );
}

/** Students with gaps first, each gap named, with a link to fix it. */
function GapList({ rows }: { rows: ExportRow[] }) {
  const gaps = rows.filter((r) => r.missing.length || r.warnings?.length);
  if (!gaps.length) return <p className={ru.alertOk}>Every student has what the portal needs.</p>;
  return (
    <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800" aria-label="Students with gaps">
      {gaps.map((r) => (
        <li key={r.studentId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
          <span>
            <strong>{r.name}</strong> <span className="text-gray-500">({r.classLevel}{r.section ? `-${r.section}` : ''})</span>
            {r.missing.length > 0 && <span className="text-red-700"> · missing {r.missing.join(', ')}</span>}
            {r.warnings?.length ? <span className="text-amber-700"> · {r.warnings.join(', ')}</span> : null}
          </span>
          <Link className={ru.cardAction} to={`/registrar/records/${r.studentId}?tab=details`}>
            Fix
          </Link>
        </li>
      ))}
    </ul>
  );
}

function UdiseTab() {
  const [data, setData] = useState<Udise | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    govtApi
      .udise()
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load UDISE+ data')));
  }, []);
  if (error) return <p className={ru.alertError}>{error}</p>;
  if (!data) return <p className="text-sm text-gray-500">Loading…</p>;
  const download = () => downloadCsv(`udise-students-${data.school.udiseCode || 'school'}.csv`, toCsv(data.columns, data.rows.map((r) => r.values)));
  const enrolCsv = () =>
    downloadCsv(
      'udise-enrolment.csv',
      toCsv(
        ['Class', 'Total', 'Boys', 'Girls', 'Transgender', 'General', 'OBC', 'SC', 'ST', 'EWS', 'CWSN', 'Minority'],
        data.enrolment.map((e) => [e.classLevel, e.total, e.gender.male, e.gender.female, e.gender.other, e.category.general, e.category.obc, e.category.sc, e.category.st, e.category.ews, e.cwsn, e.minority])
      )
    );
  return (
    <div className="space-y-4">
      {data.profileMissing.length > 0 && <p className={ru.alertError}>Add the school’s {data.profileMissing.join(', ')} in School profile.</p>}
      <section className={ru.card}>
        <div className={ru.cardHead}>
          <div>
            <h3 className={ru.cardTitle}>Student data (SDMS)</h3>
            <p className="text-xs text-gray-500">
              {data.complete} of {data.rows.length} students complete
            </p>
          </div>
          <button type="button" className={ru.btnPrimary} onClick={download} disabled={!data.rows.length}>
            Download student file
          </button>
        </div>
        <p className="mb-2 text-xs text-gray-500">
          Only the last four Aadhaar digits are kept here. The portal verifies the full number with the family’s consent.
        </p>
        <GapList rows={data.rows} />
      </section>
      <section className={ru.card}>
        <div className={ru.cardHead}>
          <h3 className={ru.cardTitle}>Enrolment by class</h3>
          <button type="button" className={ru.btnSecondary} onClick={enrolCsv} disabled={!data.enrolment.length}>
            Download table
          </button>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-gray-500">
              <th className="py-2">Class</th>
              <th>Total</th>
              <th>Boys</th>
              <th>Girls</th>
              <th>SC</th>
              <th>ST</th>
              <th>OBC</th>
              <th>CWSN</th>
            </tr>
          </thead>
          <tbody>
            {data.enrolment.map((e) => (
              <tr key={e.classLevel} className="border-t border-gray-100 dark:border-gray-800">
                <td className="py-1.5">{e.classLevel}</td>
                <td>{e.total}</td>
                <td>{e.gender.male}</td>
                <td>{e.gender.female}</td>
                <td>{e.category.sc}</td>
                <td>{e.category.st}</td>
                <td>{e.category.obc}</td>
                <td>{e.cwsn}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function CbseTab() {
  const [type, setType] = useState<'registration' | 'loc'>('registration');
  const [data, setData] = useState<Cbse | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setData(null);
    govtApi
      .cbse(type)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the list')));
  }, [type]);
  return (
    <section className={`${ru.card} space-y-3`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className={ru.label}>
          List
          <select className={ru.select} value={type} onChange={(e) => setType(e.target.value as 'registration' | 'loc')}>
            <option value="registration">Registration (classes 9 and 11)</option>
            <option value="loc">List of candidates (classes 10 and 12)</option>
          </select>
        </label>
        {data && (
          <button
            type="button"
            className={ru.btnPrimary}
            disabled={!data.rows.length}
            onClick={() => downloadCsv(`cbse-${type}-${data.school.schoolCode || 'school'}.csv`, toCsv(data.columns, data.rows.map((r) => r.values)))}
          >
            Download {type === 'loc' ? 'LOC' : 'registration'} file
          </button>
        )}
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {data && (
        <>
          {data.profileMissing.length > 0 && <p className={ru.alertError}>Add the school’s {data.profileMissing.join(' and ')} in School profile.</p>}
          <p className="text-sm text-gray-600">
            {data.complete} of {data.rows.length} candidates ready. Subjects come from each student’s record (board subject codes).
          </p>
          <GapList rows={data.rows} />
        </>
      )}
    </section>
  );
}

function ApaarTab() {
  const [data, setData] = useState<Apaar | null>(null);
  const [filter, setFilter] = useState('');
  const [edit, setEdit] = useState<{ row: ApaarRow; status: ApaarStatus; apaarId: string; note: string } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    govtApi
      .apaar({ status: filter || undefined })
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load APAAR status')));
  }, [filter]);
  useEffect(load, [load]);

  const save = async () => {
    if (!edit) return;
    setError('');
    try {
      await govtApi.setApaar(edit.row.studentId, { status: edit.status, apaarId: edit.apaarId, note: edit.note });
      setNotice(`${edit.row.name}: ${APAAR_LABEL[edit.status]}.`);
      setEdit(null);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };

  const onFile = async (file: File) => {
    setError('');
    const text = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(r.error);
      r.readAsText(file);
    });
    const rows = apaarRowsFromCsv(text);
    if (!rows.length) {
      setError('No rows found. The file needs an admission number or PEN column, and an APAAR ID or status column.');
      return;
    }
    try {
      const r = await govtApi.importApaar(rows);
      setNotice(`Updated ${r.data.updated} student${r.data.updated === 1 ? '' : 's'}.${r.data.errors.length ? ` ${r.data.errors.length} row(s) skipped: ${r.data.errors.slice(0, 3).map((e) => `row ${e.row}: ${e.message}`).join('; ')}` : ''}`);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not import'));
    }
  };

  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-gray-500">Loading…</p>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {APAAR_STATUSES.map((s) => (
          <button key={s} type="button" className={`${ru.kpi} text-left ${filter === s ? 'ring-2 ring-ms-accent' : ''}`} onClick={() => setFilter(filter === s ? '' : s)} aria-pressed={filter === s}>
            <div className={ru.kpiLabel}>{APAAR_LABEL[s]}</div>
            <div className={ru.kpiValue}>{data.counts[s]}</div>
          </button>
        ))}
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <section className={ru.card}>
        <div className={ru.cardHead}>
          <h3 className={ru.cardTitle}>{filter ? APAAR_LABEL[filter as ApaarStatus] : 'All students'}</h3>
          <label className={ru.btnSecondary}>
            Import status sheet
            <input type="file" accept=".csv,text/csv" className="sr-only" aria-label="APAAR status sheet" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </label>
        </div>
        {edit && (
          <div className={`${ru.cardMuted} mb-3 space-y-2`} aria-label="Update APAAR">
            <p className="font-medium">
              {edit.row.name}
              {edit.row.consent !== 'granted' && <span className="ml-2 text-xs text-amber-700">No APAAR consent recorded yet</span>}
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className={ru.label}>
                Status
                <select className={ru.select} value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value as ApaarStatus })}>
                  {APAAR_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {APAAR_LABEL[s]}
                    </option>
                  ))}
                </select>
              </label>
              {edit.status === 'linked' && (
                <label className={ru.label}>
                  APAAR ID
                  <input className={ru.input} inputMode="numeric" value={edit.apaarId} onChange={(e) => setEdit({ ...edit, apaarId: e.target.value })} />
                </label>
              )}
              <label className={ru.label}>
                {edit.status === 'refused' ? 'Why the family refused' : edit.status === 'nogen' ? 'Reason from the portal' : 'Note'}
                <input className={ru.input} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
              </label>
            </div>
            <div className="flex gap-2">
              <button type="button" className={ru.btnPrimary} onClick={save}>
                Save
              </button>
              <button type="button" className={ru.btnGhost} onClick={() => setEdit(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-gray-500">
              <th className="py-2">Student</th>
              <th>Class</th>
              <th>Consent</th>
              <th>Status</th>
              <th>APAAR ID</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.studentId} className="border-t border-gray-100 dark:border-gray-800">
                <td className="py-1.5 font-medium">{r.name}</td>
                <td>
                  {r.classLevel}
                  {r.section ? `-${r.section}` : ''}
                </td>
                <td>{r.consent ? r.consent[0].toUpperCase() + r.consent.slice(1) : '–'}</td>
                <td title={r.note}>
                  {APAAR_LABEL[r.status]}
                  {r.note ? <span className="block text-xs text-gray-500">{r.note}</span> : null}
                </td>
                <td className="font-mono text-xs">{r.apaarId || '–'}</td>
                <td className="text-right">
                  <button type="button" className={ru.cardAction} onClick={() => setEdit({ row: r, status: r.status, apaarId: r.apaarId, note: r.note })}>
                    Update {r.name}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

const PROFILE_FIELDS: [keyof SchoolProfile, string][] = [
  ['name', 'School name'],
  ['nameRegional', 'Name in regional script'],
  ['address', 'Address'],
  ['block', 'Block'],
  ['district', 'District'],
  ['state', 'State'],
  ['pincode', 'PIN code'],
  ['phone', 'Phone'],
  ['email', 'Email'],
  ['website', 'Website'],
  ['udiseCode', 'UDISE+ code (11 digits)'],
  ['affiliationNumber', 'Board affiliation number'],
  ['schoolCode', 'Board school code'],
  ['recognitionNumber', 'Recognition number'],
  ['management', 'Management'],
  ['principalName', 'Principal’s name'],
];

function ProfileTab() {
  const [p, setP] = useState<SchoolProfile | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    govtApi
      .profile()
      .then((r) => setP(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the school profile')));
  }, []);
  if (!p) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-gray-500">Loading…</p>;
  const onLogo = (file: File) => {
    if (file.size > 200 * 1024) {
      setError('Use a logo under 200 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setP({ ...p, logo: String(reader.result) });
    reader.readAsDataURL(file);
  };
  const save = async () => {
    setError('');
    setNotice('');
    try {
      const r = await govtApi.saveProfile(p);
      setP(r.data);
      setNotice('School profile saved.');
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`} aria-label="School profile">
      <p className="text-sm text-gray-600">Used on government files and printed on certificates.</p>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        {PROFILE_FIELDS.map(([k, label]) => (
          <label key={k} className={ru.label}>
            {label}
            <input className={ru.input} value={String(p[k] ?? '')} onChange={(e) => setP({ ...p, [k]: e.target.value })} />
          </label>
        ))}
        <label className={ru.label}>
          Board
          <select className={ru.select} value={p.board} onChange={(e) => setP({ ...p, board: e.target.value as SchoolProfile['board'] })}>
            <option value="cbse">CBSE</option>
            <option value="icse">CISCE (ICSE/ISC)</option>
            <option value="state">State board</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label className={ru.label}>
          Logo (PNG or JPEG, under 200 KB)
          <input type="file" accept="image/png,image/jpeg,image/webp" className={ru.input} onChange={(e) => e.target.files?.[0] && onLogo(e.target.files[0])} />
        </label>
        {p.logo && <img src={p.logo} alt="School logo" className="h-16 w-16 object-contain" />}
      </div>
      <button type="button" className={ru.btnPrimary} onClick={save}>
        Save school profile
      </button>
    </section>
  );
}

export default RegistrarGovt;
