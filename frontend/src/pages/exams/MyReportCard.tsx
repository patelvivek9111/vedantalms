import React, { useEffect, useState } from 'react';
import MobileTopNav from '../../components/common/MobileTopNav';
import { BurgerMenu } from '../../components/layout/BurgerMenu';
import { ms } from '../../styles/ms';
import '../../styles/msTheme.css';
import { errorMessage } from '../registrar/sisPeopleApi';
import { ReportCard, examsApi } from '../registrar/examsApi';
import { ReportCardView } from './ReportCardView';

/** A student's own report card, for this year and any year already finished. */
export function MyReportCard() {
  const [year, setYear] = useState<string | undefined>(undefined);
  const [years, setYears] = useState<string[]>([]);
  const [card, setCard] = useState<ReportCard | null>(null);
  const [error, setError] = useState('');
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);

  useEffect(() => {
    let current = true;
    setError('');
    setCard(null);
    examsApi
      .mine(year)
      .then((res) => {
        if (!current) return;
        setCard(res.data.card);
        setYears(res.data.years);
      })
      .catch((err) => current && setError(errorMessage(err, 'Check your connection, then try again.')));
    return () => {
      current = false;
    };
  }, [year]);

  let content: React.ReactNode;
  if (error) {
    content = (
      <div className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8" role="alert">
        <h2 className={ms.h3}>Your report card can't be shown</h2>
        <p className={`${ms.body} mt-1`}>{error}</p>
      </div>
    );
  } else if (!card) {
    content = <p className={ms.body} role="status">Loading…</p>;
  } else if (!card.rows.length) {
    content = (
      <div className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8">
        <h2 className={ms.h3}>No results yet</h2>
        <p className={`${ms.body} mt-1`}>Your marks appear here once the school publishes an exam.</p>
      </div>
    );
  } else {
    content = (
      <div className={`${ms.sheet} overflow-x-auto print:border-0`}>
        <ReportCardView card={card} />
      </div>
    );
  }

  return (
    <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink">
      <div className="print:hidden">
        <MobileTopNav title="Report card" leftAction="user" onLeftActionClick={() => setShowBurgerMenu(true)} />
        <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />
      </div>
      <div className="mx-auto w-full max-w-[1100px] px-4 pb-8 pt-[88px] sm:px-6 lg:px-10 lg:pt-10 print:p-0">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4 print:hidden">
          <h1 className="ms-display hidden text-[44px] lg:block">Report card</h1>
          <div className="flex flex-wrap items-end gap-3">
            {years.length > 1 && (
              <label className="text-[15px] text-ms-muted">
                Year
                <select className={`${ms.input} mt-1 block`} value={card?.academicYear ?? year ?? ''} onChange={(e) => setYear(e.target.value)}>
                  {years.map((y) => (
                    <option key={y}>{y}</option>
                  ))}
                </select>
              </label>
            )}
            {card && card.rows.length > 0 && (
              <button type="button" className={ms.btnPrimary} onClick={() => window.print()}>
                Print
              </button>
            )}
          </div>
        </header>
        {content}
      </div>
    </div>
  );
}

export default MyReportCard;
