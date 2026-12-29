import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from './registrarUi';
import { errorMessage, sisPeople, StudentRecord } from './sisPeopleApi';
import { CERT_LABEL, CERT_TYPES, CertType, Certificate, certificatesApi } from './certificatesApi';
import { CertificateView } from '../exams/CertificateView';

const name = (s: Pick<StudentRecord, 'firstName' | 'middleName' | 'lastName'>) => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');

type Field = { key: string; label: string; type?: string; required?: boolean; placeholder?: string };
const FIELDS: Record<CertType, Field[]> = {
  bonafide: [{ key: 'purpose', label: 'Purpose', required: true, placeholder: 'Bank account, passport, scholarship…' }],
  character: [
    { key: 'period', label: 'Studied here (period)', placeholder: 'April 2018 to March 2027' },
    { key: 'conduct', label: 'Conduct', placeholder: 'Good' },
    { key: 'remarks', label: 'Remarks' },
  ],
  migration: [
    { key: 'board', label: 'Board', placeholder: 'CBSE' },
    { key: 'boardRollNumber', label: 'Board roll number' },
    { key: 'yearOfPassing', label: 'Year of passing', required: true },
    { key: 'result', label: 'Result' },
    { key: 'reason', label: 'Reason' },
  ],
  tc: [
    { key: 'reason', label: 'Reason for leaving', required: true },
    { key: 'leavingDate', label: 'Leaving date', type: 'date' },
    { key: 'applicationDate', label: 'Application date', type: 'date' },
    { key: 'firstAdmissionClass', label: 'Class at first admission' },
    { key: 'conduct', label: 'Conduct', placeholder: 'Good' },
    { key: 'feesPaidUpTo', label: 'Fees paid up to', placeholder: 'March 2027' },
    { key: 'feeConcession', label: 'Fee concession' },
    { key: 'games', label: 'Games and activities' },
    { key: 'ncc', label: 'NCC, Scouts or Guides' },
    { key: 'remarks', label: 'Remarks' },
  ],
};

/** Issue and print certificates; keep the register of everything issued. */
export function RegistrarCertificates() {
  const { user } = useAuth();
  const isAdmin = String(user?.role) === 'admin';
  const [params] = useSearchParams();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<StudentRecord[]>([]);
  const [student, setStudent] = useState<StudentRecord | null>(null);
  const [type, setType] = useState<CertType>('bonafide');
  const [form, setForm] = useState<Record<string, string>>({});
  const [needsOverride, setNeedsOverride] = useState(false);
  const [register, setRegister] = useState<Certificate[]>([]);
  const [showing, setShowing] = useState<Certificate | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadRegister = useCallback(() => {
    certificatesApi
      .list()
      .then((r) => setRegister(r.data))
      .catch(() => setRegister([]));
  }, []);
  useEffect(loadRegister, [loadRegister]);

  useEffect(() => {
    const id = params.get('student');
    if (!id) return;
    sisPeople
      .get(id)
      .then((r) => setStudent(r.data.student as StudentRecord))
      .catch(() => undefined);
  }, [params]);

  const search = async () => {
    if (!query.trim()) return;
    try {
      const r = await sisPeople.list({ search: query.trim(), limit: 10 });
      setFound(r.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not search'));
    }
  };

  const issue = async (extra: Record<string, unknown> = {}) => {
    if (!student) return;
    setError('');
    setNotice('');
    try {
      const r = await certificatesApi.issue(student._id, { type, ...form, ...extra });
      setShowing(r.data);
      setNeedsOverride(false);
      setForm({});
      setNotice(`${CERT_LABEL[type]} ${r.data.number} issued.`);
      loadRegister();
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code;
      if (code === 'DUES_PENDING' && isAdmin) setNeedsOverride(true);
      setError(errorMessage(err, 'Could not issue the certificate'));
    }
  };

  const cancel = async (c: Certificate) => {
    const reason = form.cancelReason?.trim();
    if (!reason) {
      setError('Type a reason for cancelling first.');
      return;
    }
    try {
      await certificatesApi.cancel(c._id, reason);
      setNotice(`${c.number} cancelled.`);
      setShowing(null);
      setForm({});
      loadRegister();
    } catch (err) {
      setError(errorMessage(err, 'Could not cancel'));
    }
  };

  if (showing)
    return (
      <div className={ru.page}>
        <div className="flex flex-wrap justify-between gap-2 print:hidden">
          <button type="button" className={ru.btnGhost} onClick={() => setShowing(null)}>
            ← Certificates
          </button>
          <div className="flex flex-wrap gap-2">
            {isAdmin && showing.status === 'issued' && (
              <>
                <input aria-label="Reason for cancelling" className={`${ru.field} min-w-[14rem]`} placeholder="Reason for cancelling" value={form.cancelReason || ''} onChange={(e) => setForm({ ...form, cancelReason: e.target.value })} />
                <button type="button" className={ru.btnDanger} onClick={() => cancel(showing)}>
                  Cancel certificate
                </button>
              </>
            )}
            <button type="button" className={ru.btnPrimary} onClick={() => window.print()}>
              Print
            </button>
          </div>
        </div>
        {error && <p className={ru.alertError}>{error}</p>}
        {notice && <p className={`${ru.alertOk} print:hidden`}>{notice}</p>}
        <CertificateView cert={showing} />
      </div>
    );

  return (
    <div className={ru.page}>
      <div>
        <h2 className={ru.title}>Certificates</h2>
        <p className={ru.subtitle}>Bonafide, transfer, character and migration certificates. Each carries a QR code anyone can scan to check it.</p>
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}

      <section className={`${ru.card} space-y-3`} aria-label="Issue a certificate">
        <h3 className={ru.cardTitle}>Issue a certificate</h3>
        {student ? (
          <p className="text-sm">
            For <strong>{name(student)}</strong> (adm. {student.admissionNumber}
            {student.classLevel ? `, class ${student.classLevel}${student.section ? `-${student.section}` : ''}` : ''}){' '}
            <button type="button" className={ru.cardAction} onClick={() => setStudent(null)}>
              change
            </button>
          </p>
        ) : (
          <div className="space-y-2">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void search();
              }}
            >
              <input aria-label="Find a student" className={ru.input} placeholder="Name or admission number" value={query} onChange={(e) => setQuery(e.target.value)} />
              <button type="submit" className={ru.btnSecondary}>
                Find
              </button>
            </form>
            <ul className="text-sm">
              {found.map((s) => (
                <li key={s._id}>
                  <button type="button" className={ru.cardAction} onClick={() => { setStudent(s); setFound([]); }}>
                    {name(s)} · {s.admissionNumber} · {s.classLevel}
                    {s.section ? `-${s.section}` : ''}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {student && (
          <>
            <label className={`${ru.label} max-w-xs`}>
              Certificate
              <select className={ru.select} value={type} onChange={(e) => { setType(e.target.value as CertType); setNeedsOverride(false); setError(''); }}>
                {CERT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CERT_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              {FIELDS[type].map((f) => (
                <label key={f.key} className={ru.label}>
                  {f.label}
                  {f.required ? ' *' : ''}
                  <input className={ru.input} type={f.type || 'text'} placeholder={f.placeholder} value={form[f.key] || ''} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                </label>
              ))}
              {type === 'tc' && student.status !== 'alumni' && (
                <label className={ru.label}>
                  Student will be marked as
                  <select className={ru.select} value={form.studentStatus || 'transferred'} onChange={(e) => setForm({ ...form, studentStatus: e.target.value })}>
                    <option value="transferred">Transferred</option>
                    <option value="alumni">Passed out</option>
                  </select>
                </label>
              )}
            </div>
            {type === 'tc' && <p className="text-xs text-gray-500">{student.status === 'alumni' ? 'This student has passed out and stays marked that way.' : 'Issuing a TC takes the student off the roll.'} Subjects, attendance and promotion are filled in from the records.</p>}
            {needsOverride && (
              <label className={ru.label}>
                Reason to issue the TC with fees still due
                <input className={ru.input} value={form.overrideReason || ''} onChange={(e) => setForm({ ...form, overrideReason: e.target.value })} />
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={ru.btnPrimary} onClick={() => issue()}>
                Issue {CERT_LABEL[type].toLowerCase()}
              </button>
              {type === 'tc' && isAdmin && (
                <button type="button" className={ru.btnSecondary} onClick={() => issue({ duplicate: true })}>
                  Issue duplicate TC
                </button>
              )}
            </div>
          </>
        )}
      </section>

      <section className={ru.card}>
        <h3 className={ru.cardTitle}>Register</h3>
        {register.length === 0 ? (
          <p className="text-sm text-gray-500">No certificates issued yet.</p>
        ) : (
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-gray-500">
                <th className="py-2">Number</th>
                <th>Certificate</th>
                <th>Student</th>
                <th>Date</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {register.map((c) => (
                <tr key={c._id} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="py-1.5 font-mono text-xs">{c.number}</td>
                  <td>
                    {CERT_LABEL[c.type]}
                    {c.duplicateOf ? ' (duplicate)' : ''}
                  </td>
                  <td>{c.data?.name}</td>
                  <td>{new Date(c.issuedAt).toLocaleDateString('en-IN')}</td>
                  <td className={c.status === 'cancelled' ? 'text-red-700' : ''}>{c.status === 'cancelled' ? 'Cancelled' : 'Issued'}</td>
                  <td className="text-right">
                    <button
                      type="button"
                      className={ru.cardAction}
                      onClick={async () => {
                        try {
                          setShowing((await certificatesApi.get(c._id)).data);
                        } catch (err) {
                          setError(errorMessage(err, 'Could not open'));
                        }
                      }}
                    >
                      Open {c.number}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

export default RegistrarCertificates;
