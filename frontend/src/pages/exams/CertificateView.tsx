import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CERT_LABEL, Certificate } from '../registrar/certificatesApi';

const pronoun = (g?: string) => (g === 'male' ? { sub: 'He', pos: 'his', rel: 'son' } : g === 'female' ? { sub: 'She', pos: 'her', rel: 'daughter' } : { sub: 'They', pos: 'their', rel: 'ward' });

/** Printable certificate on the school letterhead, with a QR code for checking it. */
export function CertificateView({ cert }: { cert: Certificate }) {
  const d = cert.data;
  const s = cert.school;
  const p = pronoun(d.gender as string | undefined);
  const parentLine = [...new Set([d.father, d.mother].filter(Boolean).map(String))].join(' and ');
  const issued = new Date(cert.issuedAt).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const row = (label: string, value: React.ReactNode) => (
    <tr>
      <td className="w-1/2 border border-slate-300 px-2 py-1 align-top">{label}</td>
      <td className="border border-slate-300 px-2 py-1 font-medium">{value === undefined || value === null || value === '' ? '–' : value}</td>
    </tr>
  );

  return (
    <article className="certificate relative mx-auto max-w-3xl space-y-4 border-4 border-double border-slate-700 bg-white p-8 text-sm text-slate-900" aria-label={CERT_LABEL[cert.type]}>
      {cert.status === 'cancelled' && (
        <div className="absolute inset-0 flex items-center justify-center text-6xl font-bold uppercase text-red-600/30" aria-hidden>
          Cancelled
        </div>
      )}
      <header className="flex items-center gap-4 border-b-2 border-slate-700 pb-3">
        {s?.logo && <img src={s.logo} alt="" className="h-16 w-16 object-contain" />}
        <div className="flex-1 text-center">
          <h2 className="text-xl font-bold uppercase">{s?.name}</h2>
          {s?.nameRegional && <p>{s.nameRegional}</p>}
          <p className="text-xs">{[s?.address, s?.district, s?.state, s?.pincode].filter(Boolean).join(', ')}</p>
          <p className="text-xs">
            {[s?.affiliationNumber && `Affiliation no. ${s.affiliationNumber}`, s?.schoolCode && `School code ${s.schoolCode}`, s?.udiseCode && `UDISE+ ${s.udiseCode}`].filter(Boolean).join(' · ')}
          </p>
        </div>
      </header>

      <div className="flex justify-between text-xs">
        <span>No. {cert.number}</span>
        <span>Date: {issued}</span>
      </div>
      <h3 className="text-center text-lg font-semibold uppercase tracking-wide underline">
        {CERT_LABEL[cert.type]}
        {cert.duplicateOf ? ' (Duplicate)' : ''}
      </h3>

      {cert.type === 'bonafide' && (
        <p className="leading-7">
          This is to certify that <strong>{d.name}</strong>, {p.rel} of {parentLine || '–'}, is a bonafide student of this {d.programme ? 'institution' : 'school'}, studying in {d.programme ? <strong>{String(d.programme)}, semester {String(d.semester)}</strong> : <>class <strong>{d.classLevel}{d.section ? `-${d.section}` : ''}</strong></>} in the academic year {d.academicYear}. Admission number {d.admissionNumber}. {p.sub === 'They' ? 'Their' : p.pos[0].toUpperCase() + p.pos.slice(1)} date of birth as per school records is {d.dateOfBirth} ({d.dateOfBirthWords}).
          <br />
          This certificate is issued on request for the purpose of <strong>{String(d.purpose)}</strong>.
        </p>
      )}

      {cert.type === 'character' && (
        <p className="leading-7">
          This is to certify that <strong>{d.name}</strong>, {p.rel} of {parentLine || '–'}, was a student of this school{d.period ? ` from ${d.period}` : ''} (admission number {d.admissionNumber}). To the best of my knowledge {p.pos} conduct and character during this period were <strong>{String(d.conduct)}</strong>.{d.remarks ? ` ${String(d.remarks)}` : ''}
        </p>
      )}

      {cert.type === 'migration' && (
        <p className="leading-7">
          This is to certify that <strong>{d.name}</strong>, {p.rel} of {parentLine || '–'}, passed the {String(d.board || '')} examination held in {String(d.yearOfPassing)} under roll number <strong>{String(d.boardRollNumber)}</strong> with the result “{String(d.result || '–')}”. The school has no objection to {p.pos} joining another board or institution.{d.reason ? ` Reason: ${String(d.reason)}.` : ''}
        </p>
      )}

      {cert.type === 'tc' && (
        <table className="w-full border-collapse text-xs">
          <tbody>
            {row('1. Name of the pupil', d.name)}
            {row('2. Admission number', d.admissionNumber)}
            {row('3. Mother’s name', d.mother)}
            {row('4. Father’s or guardian’s name', d.father)}
            {row('5. Nationality', d.nationality as string)}
            {row('6. Whether SC/ST/OBC', d.category as string)}
            {row('7. Date of birth (in figures and words)', `${d.dateOfBirth} (${d.dateOfBirthWords})`)}
            {row('8. Date of first admission, with class', [d.admissionDate, d.firstAdmissionClass].filter(Boolean).join(', class '))}
            {d.programme ? row('9. Programme and semester last studied', `${d.programme}, semester ${d.semester}`) : row('9. Class last studied (in figures and words)', `${d.classLevel} (${d.classWords})`)}
            {row('10. Last examination taken, with result', [d.lastExam, d.lastResult].filter(Boolean).join(': '))}
            {row('11. Subjects studied', ((d.subjects as string[]) || []).join(', '))}
            {row('12. Whether qualified for promotion', d.qualifiedForPromotion as string)}
            {row('13. Fees paid up to', d.feesPaidUpTo as string)}
            {row('14. All dues cleared', d.duesCleared ? 'Yes' : 'No')}
            {row('15. Fee concession, if any', d.feeConcession as string)}
            {row('16. Working days / days present', d.workingDays !== null && d.workingDays !== undefined ? `${d.workingDays} / ${d.daysPresent}` : '')}
            {row('17. NCC, Scouts or Guides', d.ncc as string)}
            {row('18. Games and activities', d.games as string)}
            {row('19. General conduct', d.conduct as string)}
            {row('20. Date of application for certificate', d.applicationDate as string)}
            {row('21. Date pupil’s name was struck off', d.leavingDate as string)}
            {row('22. Reason for leaving', d.reason as string)}
            {row('23. APAAR ID / PEN', [d.apaarId, d.pen].filter(Boolean).join(' / '))}
            {row('24. Any other remarks', [d.remarks, d.duplicateReason && `Duplicate issued: ${d.duplicateReason}`, d.issuedOriginallyAs && `Original no. ${d.issuedOriginallyAs}`].filter(Boolean).join('. '))}
          </tbody>
        </table>
      )}

      <footer className="flex items-end justify-between pt-8">
        <div className="text-center text-[10px]">
          {cert.verifyUrl && <QRCodeSVG value={cert.verifyUrl} size={84} level="M" aria-label="Verification QR code" />}
          {cert.verifyUrl && <p className="mt-1">Scan to check this certificate</p>}
          <p className="font-mono">{cert.verifyCode}</p>
        </div>
        <div className="grid grid-cols-2 gap-10 text-center text-xs">
          <div className="border-t border-slate-500 pt-1">Prepared by</div>
          <div className="border-t border-slate-500 pt-1">
            Principal
            {s?.principalName ? <span className="block">{s.principalName}</span> : null}
          </div>
        </div>
      </footer>
    </article>
  );
}

export default CertificateView;
