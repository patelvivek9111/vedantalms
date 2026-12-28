import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from '../registrar/registrarUi';
import { FeesDesk } from '../fees/FeesDesk';
import { PayrollDesk } from './PayrollDesk';
import { BooksDesk } from './BooksDesk';
import { StaffDesk } from './StaffDesk';
import { MyStaff } from './MyStaff';

type Area = 'fees' | 'payroll' | 'books' | 'staff' | 'me';
const AREAS: [Area, string][] = [
  ['fees', 'Fees'],
  ['payroll', 'Payroll'],
  ['books', 'Accounts'],
  ['staff', 'Staff'],
  ['me', 'My work'],
];

/** The accountant's own app: fees, payroll, the books, the staff list (bank details) and their own leave and payslips. */
export function AccountantHome() {
  const { logout } = useAuth();
  const [area, setArea] = useState<Area>('fees');
  return (
    <div className="ms-theme ms-app mx-auto w-full max-w-6xl space-y-4 px-4 py-6 text-ms-ink">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <nav className={ru.nav} aria-label="Accountant">
          {AREAS.map(([id, label]) => (
            <button key={id} className={area === id ? ru.navLinkActive : ru.navLink} aria-current={area === id ? 'page' : undefined} onClick={() => setArea(id)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="flex gap-1">
          <Link to="/help" className={ru.btnGhost}>
            Help
          </Link>
          <button className={ru.btnGhost} onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </div>
      {area === 'fees' && <FeesDesk />}
      {area === 'payroll' && <PayrollDesk />}
      {area === 'books' && <BooksDesk />}
      {area === 'staff' && <StaffDesk />}
      {area === 'me' && <MyStaff />}
    </div>
  );
}
