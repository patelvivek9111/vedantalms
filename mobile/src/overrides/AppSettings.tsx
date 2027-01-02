import React, { useCallback, useEffect, useState } from 'react';
import { SettingRow } from '@web/components/account/accountUi';
import { ms } from '@web/styles/ms';
import { blockedPeople, unblock, type Person } from '../safetyApi';
import { pushIsAllowed } from '../push';

/** The rows the app adds to Account, Settings. */
export function AppSettings() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [push, setPush] = useState<boolean | null>(null);
  const [problem, setProblem] = useState(false);

  const load = useCallback(() => {
    setProblem(false);
    blockedPeople().then(setPeople, () => setProblem(true));
  }, []);

  useEffect(() => {
    load();
    pushIsAllowed().then(setPush, () => setPush(null));
  }, [load]);

  const allow = (id: string) => {
    unblock(id).then(load, () => setProblem(true));
  };

  return (
    <>
      <SettingRow
        title="Notifications on this iPhone"
        detail={
          push
            ? 'On. Choose which ones you get under Notifications.'
            : "Off. To turn them on, open your iPhone's Settings, then MySl8te, then Notifications."
        }
      />
      <div>
        <SettingRow
          title="Blocked people"
          detail={
            problem
              ? "This didn't load. Check your connection, then try again."
              : people?.length
                ? "They can't message you."
                : 'You have not blocked anyone.'
          }
        >
          {problem && (
            <button type="button" onClick={load} className={ms.btnSecondary}>
              Try again
            </button>
          )}
        </SettingRow>
        {!!people?.length && (
          <ul className="divide-y divide-ms-line px-5 pb-3 sm:px-6">
            {people.map((person) => {
              const name = [person.firstName, person.lastName].filter(Boolean).join(' ');
              return (
                <li key={person._id} className="flex items-center justify-between gap-4 py-3 text-[17px]">
                  {name}
                  <button type="button" onClick={() => allow(person._id)} aria-label={`Unblock ${name}`} className={ms.btnSecondary}>
                    Unblock
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
