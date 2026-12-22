import React, { useCallback, useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { registrarGet, registrarPost } from '../registrar/registrarApi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { Ledger, MODES, Receipt, dateIn, inr } from '../fees/feesApi';
import { ReceiptView } from '../fees/ReceiptView';

type Order = { provider: string; keyId: string; orderId: string; amount: number; currency: string };
type RazorpayCtor = new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void };

const c = (id: string) => `/api/parent/children/${id}/fees`;

function loadCheckout(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('Payment page did not load')));
    s.onerror = () => reject(new Error('Payment page did not load'));
    document.body.appendChild(s);
  });
}

/** A parent's view of one child's fees: what is due, receipts, and paying online when the school has it. */
export function ParentFees({ id, childName }: { id: string; childName: string }) {
  const [data, setData] = useState<Ledger | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    registrarGet<{ data: Ledger }>(c(id))
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load fees')));
  }, [id]);
  useEffect(load, [load]);

  const due = data ? data.bills.filter((b) => ['open', 'partial'].includes(b.status) && (b.overdue || new Date(b.dueDate) <= new Date(Date.now() + 30 * 86400000))) : [];
  const dueTotal = due.reduce((a, b) => a + b.balance + b.lateFeeDue, 0);

  const pay = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const order = (await registrarPost<{ data: Order }>(`${c(id)}/orders`, { demandIds: due.map((b) => b._id) })).data;
      const Razorpay = await loadCheckout();
      const rzp = new Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: 'School fees',
        description: `Fees for ${childName}`,
        handler: async (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            const done = await registrarPost<{ data: { needsOffice?: boolean; message?: string } }>('/api/parent/fees/verify', {
              orderId: resp.razorpay_order_id,
              paymentId: resp.razorpay_payment_id,
              signature: resp.razorpay_signature,
            });
            setNotice(
              done.data?.needsOffice
                ? done.data.message || 'We have received your payment. The school office will confirm it and the receipt will appear here soon.'
                : 'Payment received. Thank you. Your receipt is below.'
            );
          } catch (err) {
            setNotice('');
            setError(errorMessage(err, 'We received your payment but could not confirm it yet. It will show here shortly; please do not pay again.'));
          }
          load();
        },
      });
      rzp.on('payment.failed', () => setError('The payment did not go through. No money was taken. You can try again.'));
      rzp.open();
    } catch (err) {
      setError(errorMessage(err, (err as Error)?.message || 'Could not start the payment'));
    } finally {
      setBusy(false);
    }
  };

  if (receipt) {
    return (
      <div className="space-y-3">
        <div className="flex gap-2 print:hidden">
          <button className={ru.btnPrimary} onClick={() => window.print()}>
            Print or save
          </button>
          <button className={ru.btnSecondary} onClick={() => setReceipt(null)}>
            Back
          </button>
        </div>
        <ReceiptView r={receipt} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {notice && <div className={ru.alertOk}>{notice}</div>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className={ru.kpi}>
              <div className={ru.kpiLabel}>Due now</div>
              <div className={ru.kpiValue}>{inr(dueTotal)}</div>
            </div>
            <div className={ru.kpi}>
              <div className={ru.kpiLabel}>Paid this year</div>
              <div className={ru.kpiValue}>{inr(data.summary.paid)}</div>
            </div>
          </div>
          {dueTotal > 0 &&
            (data.online ? (
              <button className={`${ru.btnPrimary} w-full`} onClick={pay} disabled={busy}>
                {busy ? 'Opening…' : `Pay ${inr(dueTotal)} online (UPI, card, net banking)`}
              </button>
            ) : (
              <p className={ru.muted}>Please pay at the school office.</p>
            ))}
          <ul className={ru.list}>
            {!data.bills.length && <li className={ru.empty}>No fees billed yet.</li>}
            {data.bills
              .filter((b) => b.status !== 'cancelled')
              .map((b) => (
                <li key={b._id} className={`${ru.listItem} flex justify-between gap-2`}>
                  <span>
                    <span className="font-medium">{b.label}</span>
                    <span className={`${ru.muted} block text-xs`}>
                      Due {dateIn(b.dueDate)}
                      {b.lateFeeDue > 0 ? ` · late fee ${inr(b.lateFeeDue)}` : ''}
                    </span>
                  </span>
                  <span className="text-right">
                    {inr(b.total)}
                    <span className={`block text-xs ${b.status === 'paid' ? 'text-emerald-700' : b.overdue ? 'text-red-700' : 'text-slate-500'}`}>
                      {b.status === 'paid' ? 'Paid' : b.status === 'waived' ? 'Waived' : `${inr(b.balance)} to pay`}
                    </span>
                  </span>
                </li>
              ))}
          </ul>
          {data.payments.length > 0 && (
            <div className={ru.card}>
              <div className={ru.cardTitle}>Receipts</div>
              <ul className="mt-2 space-y-1 text-sm">
                {data.payments
                  .filter((p) => p.status === 'valid')
                  .reverse()
                  .map((p) => (
                    <li key={p._id} className="flex justify-between">
                      <button className={ru.link} onClick={() => registrarGet<{ data: Receipt }>(`${c(id)}/receipts/${p._id}`).then((r) => setReceipt(r.data))}>
                        {p.receiptNumber}
                      </button>
                      <span className={ru.muted}>
                        {dateIn(p.paidOn)} · {MODES[p.mode] || p.mode} · {inr(p.amount)}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default ParentFees;
