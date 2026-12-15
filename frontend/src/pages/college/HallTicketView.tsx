import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { HallTicket, shortDate } from '../registrar/collegeApi';

/** Printable hall ticket with each paper's date, session, room and seat. */
export function HallTicketView({ ticket }: { ticket: HallTicket }) {
  const s = ticket.student;
  return (
    <article className="mx-auto max-w-3xl space-y-4 border-2 border-slate-700 bg-white p-6 text-sm text-slate-900" aria-label="Hall ticket">
      <header className="flex items-center gap-4 border-b border-slate-700 pb-3">
        {ticket.school.logo && <img src={ticket.school.logo} alt="" className="h-14 w-14 object-contain" />}
        <div className="flex-1 text-center">
          <h2 className="text-lg font-bold uppercase">{ticket.school.name}</h2>
          <p className="font-semibold">Hall ticket · {ticket.exam.name}</p>
        </div>
        {ticket.verifyCode && <QRCodeSVG value={`${ticket.hallTicketNumber}|${ticket.verifyCode}`} size={64} aria-label="Hall ticket code" />}
      </header>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1">
        <div><dt className="inline font-semibold">Hall ticket no.: </dt><dd className="inline">{ticket.hallTicketNumber}</dd></div>
        <div><dt className="inline font-semibold">Name: </dt><dd className="inline">{s.name}</dd></div>
        <div><dt className="inline font-semibold">Enrolment no.: </dt><dd className="inline">{s.universityEnrollmentNumber || s.admissionNumber}</dd></div>
        <div><dt className="inline font-semibold">Programme: </dt><dd className="inline">{s.program || '–'}</dd></div>
        <div><dt className="inline font-semibold">Semester: </dt><dd className="inline">{s.semester || '–'}</dd></div>
      </dl>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            {['Date', 'Session', 'Course', 'Room', 'Seat', 'Invigilator’s sign'].map((h) => (
              <th key={h} className="border border-slate-400 bg-slate-100 px-2 py-1 text-left">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ticket.papers.map((p) => (
            <tr key={p.courseCode}>
              <td className="border border-slate-400 px-2 py-1">{shortDate(p.date)}</td>
              <td className="border border-slate-400 px-2 py-1">{p.session === 'FN' ? 'Morning' : 'Afternoon'}{p.start ? ` ${[p.start, p.end].filter(Boolean).join('–')}` : ''}</td>
              <td className="border border-slate-400 px-2 py-1">{p.courseCode} {p.title}</td>
              <td className="border border-slate-400 px-2 py-1">{p.room || '–'}</td>
              <td className="border border-slate-400 px-2 py-1">{p.seat ?? '–'}</td>
              <td className="border border-slate-400 px-2 py-1" />
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs">Bring this hall ticket and a photo ID to every paper. Electronic devices are not allowed in the hall.</p>
      <footer className="grid grid-cols-2 gap-10 pt-8 text-center text-xs">
        <div className="border-t border-slate-500 pt-1">Candidate’s signature</div>
        <div className="border-t border-slate-500 pt-1">Controller of examinations</div>
      </footer>
    </article>
  );
}

export default HallTicketView;
