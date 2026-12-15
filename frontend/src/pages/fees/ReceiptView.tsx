import React from 'react';
import { MODES, Receipt, classOf, dateIn, inr, nameOf } from './feesApi';

/** A printable fee receipt, with the GST breakup when any head carries GST. */
export function ReceiptView({ r }: { r: Receipt }) {
  const late = r.allocations.reduce((a, x) => a + (x.lateFee || 0), 0);
  const hasGst = r.gst.gstTotal > 0;
  return (
    <div className="receipt mx-auto max-w-2xl rounded-xl border border-slate-300 bg-white p-6 text-sm text-slate-900 print:border-0 print:p-0">
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
        <div>
          <div className="text-lg font-semibold">{r.school.name}</div>
          {r.school.address && <div className="whitespace-pre-line text-xs text-slate-600">{r.school.address}</div>}
          {r.school.gstin && <div className="text-xs text-slate-600">GSTIN {r.school.gstin}</div>}
        </div>
        <div className="text-right">
          <div className="text-base font-semibold">{hasGst ? 'Fee receipt / Tax invoice' : 'Fee receipt'}</div>
          <div>No. {r.receiptNumber}</div>
          <div>{dateIn(r.paidOn)}</div>
          {r.status !== 'valid' && <div className="mt-1 font-semibold uppercase text-red-600">{r.status}</div>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 py-3">
        <div>
          <div className="text-xs text-slate-500">Student</div>
          <div className="font-medium">{nameOf(r.student)}</div>
          <div className="text-xs">
            Adm. {r.student?.admissionNumber} · Class {classOf(r.student)}
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-slate-500">Paid by</div>
          <div>{r.payerName || '—'}</div>
          <div className="text-xs">
            {MODES[r.mode] || r.mode}
            {r.reference ? ` · ${r.reference}` : ''}
            {r.bank ? ` · ${r.bank}` : ''}
          </div>
        </div>
      </div>
      <table className="w-full border-t border-slate-200 text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="py-1">For</th>
            <th className="py-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {r.allocations.map((a) => (
            <tr key={a.demandId} className="border-t border-slate-100">
              <td className="py-1">{a.label}</td>
              <td className="py-1 text-right">{inr(a.amount)}</td>
            </tr>
          ))}
          {late > 0 && (
            <tr className="border-t border-slate-100">
              <td className="py-1">Late fee</td>
              <td className="py-1 text-right">{inr(late)}</td>
            </tr>
          )}
          <tr className="border-t-2 border-slate-300 font-semibold">
            <td className="py-1">Total received</td>
            <td className="py-1 text-right">{inr(r.amount)}</td>
          </tr>
        </tbody>
      </table>
      {hasGst && (
        <table className="mt-3 w-full text-xs">
          <thead>
            <tr className="text-left text-slate-500">
              <th>Head</th>
              <th className="text-right">Taxable</th>
              <th className="text-right">GST %</th>
              <th className="text-right">CGST</th>
              <th className="text-right">SGST</th>
            </tr>
          </thead>
          <tbody>
            {r.gst.lines.map((l) => (
              <tr key={`${l.name}${l.gstRate}`}>
                <td>{l.name}</td>
                <td className="text-right">{inr(l.taxable)}</td>
                <td className="text-right">{l.gstRate}</td>
                <td className="text-right">{inr(l.cgst)}</td>
                <td className="text-right">{inr(l.sgst)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {r.school.footer && <p className="mt-4 text-xs text-slate-500">{r.school.footer}</p>}
      <p className="mt-4 text-xs text-slate-400">This is a computer-generated receipt.</p>
    </div>
  );
}

export default ReceiptView;
