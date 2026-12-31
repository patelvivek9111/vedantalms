import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import MobileTopNav from '../../components/common/MobileTopNav';
import { Link } from 'react-router-dom';
import { FORM_ERROR } from '../../components/common/formStyles';
import { ms } from '../../styles/ms';
import '../../styles/msTheme.css';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { Book, LibraryRules, Loan, campusApi, day, rupees, who } from '../registrar/campusApi';
import { words } from '../../utils/plainText';

type Tab = 'desk' | 'catalogue' | 'overdue' | 'fines' | 'rules';

/** The library counter: issue and return by accession number, catalogue, overdue books and fines. */
export function LibraryDesk() {
  const { user } = useAuth();
  const admin = String(user?.role) === 'admin';
  const [tab, setTab] = useState<Tab>('desk');
  const tabs: [Tab, string][] = [
    ['desk', 'Issue and return'],
    ['catalogue', 'Catalogue'],
    ['overdue', 'Overdue'],
    ['fines', 'Fines'],
  ];
  if (admin) tabs.push(['rules', 'Rules']);
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-1">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'desk' && <Counter />}
      {tab === 'catalogue' && <Catalogue />}
      {tab === 'overdue' && <LoanList view="overdue" admin={admin} />}
      {tab === 'fines' && <LoanList view="fines" admin={admin} />}
      {tab === 'rules' && <Rules />}
    </div>
  );
}

function Counter() {
  const [acc, setAcc] = useState('');
  const [adm, setAdm] = useState('');
  const [back, setBack] = useState('');
  const [lost, setLost] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [out, setOut] = useState<Loan[]>([]);
  const load = useCallback(() => {
    campusApi
      .loans('out')
      .then((r) => setOut(r.data))
      .catch(() => setOut([]));
  }, []);
  useEffect(load, [load]);
  const issue = async () => {
    setError('');
    setNotice('');
    try {
      const r = await campusApi.issue({ accession: acc.trim(), admissionNumber: adm.trim() });
      setNotice(`${r.data.title} (${r.data.accession}) lent to ${r.data.borrower}, due ${day(r.data.dueAt)}.`);
      setAcc('');
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not issue'));
    }
  };
  const giveBack = async () => {
    setError('');
    setNotice('');
    try {
      const r = await campusApi.returnBook(back.trim(), lost);
      setNotice(`${r.data.title} returned${r.data.fine ? `. Fine ${rupees(r.data.fine)}` : ''}.`);
      setBack('');
      setLost(false);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not return'));
    }
  };
  return (
    <section className={`${ru.card} space-y-4`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset className={`${ru.cardMuted} space-y-2`}>
          <legend className="text-sm font-semibold">Issue</legend>
          <label className={ru.label}>
            Accession number
            <input className={ru.input} value={acc} onChange={(e) => setAcc(e.target.value.toUpperCase())} placeholder="ACC00001" />
          </label>
          <label className={ru.label}>
            Admission number
            <input className={ru.input} value={adm} onChange={(e) => setAdm(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && issue()} />
          </label>
          <button type="button" className={ru.btnPrimary} disabled={!acc.trim() || !adm.trim()} onClick={issue}>
            Issue book
          </button>
        </fieldset>
        <fieldset className={`${ru.cardMuted} space-y-2`}>
          <legend className="text-sm font-semibold">Return</legend>
          <label className={ru.label}>
            Accession number to return
            <input className={ru.input} value={back} onChange={(e) => setBack(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && giveBack()} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={lost} onChange={(e) => setLost(e.target.checked)} /> The book is lost (charge its price)
          </label>
          <button type="button" className={ru.btnPrimary} disabled={!back.trim()} onClick={giveBack}>
            Return book
          </button>
        </fieldset>
      </div>
      <h3 className={ru.sectionTitle}>Lent out ({out.length})</h3>
      <LoanTable rows={out} />
    </section>
  );
}

function LoanTable({ rows, actions }: { rows: Loan[]; actions?: (l: Loan) => React.ReactNode }) {
  if (!rows.length) return <p className="text-sm text-gray-500">None.</p>;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs uppercase text-gray-500">
          <th className="py-1">Book</th>
          <th>Borrower</th>
          <th>Due</th>
          <th>Fine</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => {
          const late = !l.returnedAt && new Date(l.dueAt) < new Date();
          return (
            <tr key={l._id} className="border-t border-gray-100 dark:border-gray-800">
              <td className="py-1">
                {l.title} <span className="text-xs text-gray-500">{l.accession}</span>
              </td>
              <td>{l.student ? `${who(l.student)} · ${l.student.admissionNumber}` : l.staffName}</td>
              <td className={late ? 'font-semibold text-red-700' : ''}>{day(l.dueAt)}</td>
              <td>{l.fineSoFar ? rupees(l.fineSoFar) : ''}</td>
              <td className="text-right">{actions?.(l)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function LoanList({ view, admin }: { view: 'overdue' | 'fines'; admin: boolean }) {
  const [rows, setRows] = useState<Loan[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    campusApi
      .loans(view)
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load')));
  }, [view]);
  useEffect(load, [load]);
  const settle = async (l: Loan, body: { paid?: boolean; waiveReason?: string }) => {
    setError('');
    try {
      await campusApi.fine(l._id, body);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not update the fine'));
    }
  };
  return (
    <section className={ru.card}>
      {error && <p className={ru.alertError}>{error}</p>}
      <LoanTable
        rows={rows}
        actions={
          view === 'fines'
            ? (l) => (
                <span className="space-x-2">
                  <button type="button" className={ru.cardAction} onClick={() => settle(l, { paid: true })}>
                    Paid {l.accession}
                  </button>
                  {admin && (
                    <button
                      type="button"
                      className={ru.cardAction}
                      onClick={() => {
                        const reason = window.prompt('Why waive this fine?');
                        if (reason) settle(l, { waiveReason: reason });
                      }}
                    >
                      Waive
                    </button>
                  )}
                </span>
              )
            : undefined
        }
      />
    </section>
  );
}

const blankBook = () => ({ title: '', authors: '', isbn: '', publisher: '', year: '', subject: '', price: '', addCopies: '1', shelf: '' });

function Catalogue() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Book[]>([]);
  const [form, setForm] = useState<ReturnType<typeof blankBook> | null>(null);
  const [error, setError] = useState('');
  const search = useCallback(async (text: string) => {
    try {
      setRows((await campusApi.books(text)).data);
    } catch (err) {
      setError(errorMessage(err, 'Could not search'));
    }
  }, []);
  useEffect(() => {
    search('');
  }, [search]);
  const save = async () => {
    if (!form) return;
    setError('');
    try {
      await campusApi.saveBook(undefined, { ...form, year: form.year ? Number(form.year) : '', price: Math.round(Number(form.price || 0) * 100), addCopies: Number(form.addCopies) || 0 });
      setForm(null);
      search(q);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the book'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {form ? (
        <div className="space-y-2" aria-label="Book form">
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                ['title', 'Title *'],
                ['authors', 'Authors'],
                ['isbn', 'ISBN'],
                ['publisher', 'Publisher'],
                ['year', 'Year'],
                ['subject', 'Subject'],
                ['price', 'Price (₹)'],
                ['addCopies', 'Copies to add'],
                ['shelf', 'Shelf'],
              ] as [keyof ReturnType<typeof blankBook>, string][]
            ).map(([k, label]) => (
              <label key={k} className={ru.label}>
                {label}
                <input className={ru.input} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" className={ru.btnPrimary} disabled={!form.title.trim()} onClick={save}>
              Save book
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className={`${ru.label} flex-1`}>
              Search the catalogue
              <input className={ru.input} value={q} placeholder="Title, author, ISBN or accession" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search(q)} />
            </label>
            <button type="button" className={ru.btnSecondary} onClick={() => search(q)}>
              Search
            </button>
            <button type="button" className={ru.btnPrimary} onClick={() => setForm(blankBook())}>
              New book
            </button>
          </div>
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {rows.map((b) => (
              <li key={b._id} className="py-2 text-sm">
                <p className="font-medium">
                  {b.title} <span className="font-normal text-gray-500">{b.authors}</span>
                </p>
                <p className="text-xs text-gray-500">
                  {b.available} of {b.total} on the shelf
                  {b.isbn ? ` · ISBN ${b.isbn}` : ''}
                  {b.copies ? ` · ${b.copies.map((c) => `${c.accession}${c.status !== 'available' ? ` (${words(c.status).toLowerCase()})` : ''}`).join(', ')}` : ''}
                </p>
                <button
                  type="button"
                  className={ru.cardAction}
                  onClick={async () => {
                    await campusApi.addCopies(b._id, 1);
                    search(q);
                  }}
                >
                  Add a copy of {b.title}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Rules() {
  const [r, setR] = useState<LibraryRules | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    campusApi.libraryRules().then((x) => setR(x.data)).catch(() => setR(null));
  }, []);
  if (!r) return <p className="text-sm text-gray-500">Loading…</p>;
  const save = async () => {
    setError('');
    try {
      setR((await campusApi.saveLibraryRules(r)).data);
      setNotice('Saved.');
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <div className="grid gap-2 sm:grid-cols-5">
        {(
          [
            ['loanDays', 'Days a student keeps a book'],
            ['maxLoans', 'Books a student can hold'],
            ['staffMaxLoans', 'Books staff can hold'],
            ['maxRenewals', 'Renewals allowed'],
          ] as [keyof LibraryRules, string][]
        ).map(([k, label]) => (
          <label key={k} className={ru.label}>
            {label}
            <input className={ru.input} inputMode="numeric" value={r[k]} onChange={(e) => setR({ ...r, [k]: Number(e.target.value) || 0 })} />
          </label>
        ))}
        <label className={ru.label}>
          Fine a late day (₹)
          <input className={ru.input} inputMode="decimal" value={r.finePerDay / 100} onChange={(e) => setR({ ...r, finePerDay: Math.round(Number(e.target.value) * 100) || 0 })} />
        </label>
      </div>
      <button type="button" className={ru.btnPrimary} onClick={save}>
        Save rules
      </button>
    </section>
  );
}

function studentLibraryError(err: unknown, fallback: string) {
  const message = errorMessage(err, fallback);
  if (/not authorized/i.test(message)) return fallback;
  return message;
}

/** A student's library: search the catalogue, see loans and renew. */
export function MyLibrary() {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [rules, setRules] = useState<LibraryRules | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [books, setBooks] = useState<Book[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setLoading(true);
    campusApi
      .myLibrary()
      .then((r) => {
        setLoans(r.data.loans);
        setRules(r.data.rules);
        setError('');
      })
      .catch((err) => setError(studentLibraryError(err, 'Could not load your library.')))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);
  const open = loans.filter((l) => !l.returnedAt);
  const search = async () => {
    setSearching(true);
    setError('');
    try {
      setBooks((await campusApi.books(q.trim())).data);
    } catch (err) {
      setError(studentLibraryError(err, 'Could not search the catalogue.'));
    } finally {
      setSearching(false);
    }
  };
  const renew = async (loan: Loan) => {
    setError('');
    try {
      await campusApi.renew(loan._id);
      load();
    } catch (err) {
      setError(studentLibraryError(err, 'Could not renew this book.'));
    }
  };

  return (
    <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink">
      <MobileTopNav title="Library" backButtonPath="/account" />

      <div className="mx-auto w-full max-w-[1440px] px-4 pb-10 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
        <header className="max-w-[68ch]">
          <Link to="/account" className="mb-3 hidden text-[15px] text-ms-muted hover:text-ms-ink lg:inline-block">Account</Link>
          <h1 className="ms-display hidden text-[44px] leading-none text-ms-ink lg:block">Library</h1>
          <p className="text-[17px] leading-normal text-ms-muted lg:mt-3">
            Borrowed books and the catalogue.
          </p>
          {rules && Number.isFinite(rules.maxLoans) && Number.isFinite(rules.loanDays) && Number.isFinite(rules.finePerDay) && (
            <p className="mt-2 text-[16px] text-ms-ink">
              You can hold {rules.maxLoans} {rules.maxLoans === 1 ? 'book' : 'books'} for {rules.loanDays} days.
              A late book is charged {rupees(rules.finePerDay)} a day.
            </p>
          )}
        </header>

        {error && (
          <div className={`${FORM_ERROR} mt-5`} role="alert">
            <p>{error}</p>
          </div>
        )}

        <section className={`${ms.sheet} mt-8`} aria-labelledby="library-loans">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ms-line px-5 py-4 sm:px-6">
            <h2 id="library-loans" className="text-[21px] font-semibold text-ms-ink">
              Books on loan
            </h2>
            {!loading && (
              <p className="text-[15px] text-ms-muted">
                {open.length} {open.length === 1 ? 'book' : 'books'}
              </p>
            )}
          </div>
          {loading ? (
            <p role="status" className="px-5 py-6 text-[16px] text-ms-muted sm:px-6">
              Loading your books…
            </p>
          ) : open.length === 0 ? (
            <div className="px-5 py-6 sm:px-6">
              <p className="text-[17px] text-ms-ink">You have no books on loan.</p>
              <p className="mt-1 text-[16px] text-ms-muted">Ask at the library desk to borrow a book. It will appear here with the due date.</p>
            </div>
          ) : (
            <ul className="divide-y divide-ms-line">
              {open.map((loan) => {
                const late = new Date(loan.dueAt) < new Date();
                return (
                  <li key={loan._id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <div className="min-w-0">
                      <p className="text-[17px] font-medium text-ms-ink">{loan.title || 'Untitled book'}</p>
                      <p className={`mt-1 text-[15px] ${late ? 'text-red-700' : 'text-ms-muted'}`}>
                        Due {day(loan.dueAt)}
                        {loan.accession ? ` · ${loan.accession}` : ''}
                        {loan.fineSoFar ? ` · Fine ${rupees(loan.fineSoFar)}` : ''}
                      </p>
                    </div>
                    {!loan.fineSoFar && (
                      <button type="button" className={ms.btnSecondary} onClick={() => renew(loan)}>
                        Renew {loan.title}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={`${ms.sheet} mt-6`} aria-labelledby="library-search">
          <div className="border-b border-ms-line px-5 py-4 sm:px-6">
            <h2 id="library-search" className="text-[21px] font-semibold text-ms-ink">
              Find a book
            </h2>
            <p className="mt-1 text-[16px] text-ms-muted">Search by title, author, ISBN, or accession number.</p>
          </div>
          <form
            className="flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-end sm:px-6"
            onSubmit={(event) => {
              event.preventDefault();
              void search();
            }}
          >
            <div className="min-w-0 flex-1">
              <label htmlFor="library-search-query" className={ms.label}>
                Title, author, or number
              </label>
              <input
                id="library-search-query"
                className={ms.input}
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder="For example, Wings of Fire"
              />
            </div>
            <button type="submit" className={ms.btnPrimary} disabled={searching}>
              {searching ? 'Searching…' : 'Search'}
            </button>
          </form>
          {books && (
            <div className="border-t border-ms-line">
              {books.length === 0 ? (
                <p className="px-5 py-6 text-[16px] text-ms-muted sm:px-6">No books match that search.</p>
              ) : (
                <ul className="divide-y divide-ms-line">
                  {books.map((book) => (
                    <li key={book._id} className="px-5 py-4 sm:px-6">
                      <p className="text-[17px] font-medium text-ms-ink">{book.title}</p>
                      <p className="mt-1 text-[15px] text-ms-muted">
                        {[book.authors, book.available ? `${book.available} of ${book.total} on the shelf` : 'All copies lent out']
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default LibraryDesk;
