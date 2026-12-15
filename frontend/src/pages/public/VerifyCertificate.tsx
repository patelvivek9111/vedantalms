import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { API_URL } from '../../config';
import { CERT_LABEL, Verification } from '../registrar/certificatesApi';

/** Public page behind a certificate's QR code. No sign-in. */
export function VerifyCertificate() {
  const { code = '' } = useParams();
  const [data, setData] = useState<Verification | null>(null);
  const [state, setState] = useState<'loading' | 'found' | 'missing' | 'error'>('loading');

  useEffect(() => {
    axios
      .get(`${API_URL}/api/public/certificates/verify/${encodeURIComponent(code)}`)
      .then((r) => {
        setData(r.data.data);
        setState('found');
      })
      .catch((err) => setState(err?.response?.status === 404 ? 'missing' : 'error'));
  }, [code]);

  return (
    <main className="mx-auto max-w-lg px-4 py-10 text-slate-900">
      <h1 className="text-xl font-semibold">Certificate check</h1>
      {state === 'loading' && <p className="mt-4 text-sm text-slate-500">Checking…</p>}
      {state === 'missing' && <p className="mt-4 rounded-lg bg-red-50 p-4 text-red-800">No certificate matches this code. It may not be genuine.</p>}
      {state === 'error' && <p className="mt-4 rounded-lg bg-amber-50 p-4 text-amber-900">We could not check this right now. Please try again later.</p>}
      {state === 'found' && data && (
        <div className="mt-4 space-y-3">
          <p className={`rounded-lg p-4 font-semibold ${data.valid ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
            {data.valid ? 'This certificate is genuine and valid.' : `This certificate was cancelled${data.cancelledAt ? ` on ${new Date(data.cancelledAt).toLocaleDateString('en-IN')}` : ''}.`}
          </p>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-slate-500">Certificate</dt>
            <dd>
              {CERT_LABEL[data.type]}
              {data.duplicate ? ' (duplicate)' : ''}
            </dd>
            <dt className="text-slate-500">Number</dt>
            <dd>{data.number}</dd>
            <dt className="text-slate-500">Issued on</dt>
            <dd>{new Date(data.issuedAt).toLocaleDateString('en-IN')}</dd>
            <dt className="text-slate-500">Student</dt>
            <dd>{data.student.name}</dd>
            <dt className="text-slate-500">Admission no.</dt>
            <dd>{data.student.admissionNumber}</dd>
            <dt className="text-slate-500">Class</dt>
            <dd>{data.student.classLevel}</dd>
            {data.student.dateOfBirth && (
              <>
                <dt className="text-slate-500">Date of birth</dt>
                <dd>{data.student.dateOfBirth}</dd>
              </>
            )}
            <dt className="text-slate-500">School</dt>
            <dd>
              {data.school.name}
              {data.school.udiseCode ? <span className="block text-xs text-slate-500">UDISE+ {data.school.udiseCode}</span> : null}
            </dd>
          </dl>
          <p className="text-xs text-slate-500">Check that these details match the paper certificate exactly.</p>
        </div>
      )}
    </main>
  );
}

export default VerifyCertificate;
