import React from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { ms } from '../../styles/ms';
import { getVisibleInAppToggles, isToggleEnabled } from '../notifications/notificationPreferenceConfig';
import { useNotificationPreferences } from '../notifications/useNotificationPreferences';
import { ErrorNote, LoadingRows, LoadProblem, SectionHeading, SettingRow } from './accountUi';

export function NotificationsSection() {
  const { user } = useAuth();
  const { preferences, loading, saving, error, success, reload, toggle } = useNotificationPreferences();

  return (
    <section>
      <SectionHeading title="Notifications">Choose what appears under the bell. Changes save as you make them.</SectionHeading>

      {loading ? (
        <LoadingRows label="Loading notification settings" />
      ) : !preferences ? (
        <LoadProblem title="Your notification settings didn't load" onRetry={() => void reload()} />
      ) : (
        <>
          <div className={`${ms.sheet} divide-y divide-ms-line`}>
            {getVisibleInAppToggles(user?.role).map((option) => {
              const on = isToggleEnabled(preferences.inApp, option.keys);
              return (
                <div key={option.id} className="[&>div]:flex-nowrap [&>div>div]:min-w-0">
                  <SettingRow title={option.label} detail={option.description}>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={option.label}
                      disabled={saving}
                      onClick={() => void toggle(option.keys, !on)}
                      className={`relative h-7 w-12 shrink-0 rounded-full !p-0 transition-colors disabled:cursor-wait ${
                        on ? 'bg-ms-accent' : 'bg-ms-muted/50'
                      }`}
                    >
                      <span
                        className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-ms-page transition-transform motion-reduce:transition-none ${
                          on ? 'translate-x-5' : ''
                        }`}
                      />
                    </button>
                  </SettingRow>
                </div>
              );
            })}
          </div>
          <div className="mt-3 min-h-[24px]" aria-live="polite">
            {error ? (
              <ErrorNote>That change wasn't saved. Check your connection, then try again.</ErrorNote>
            ) : (
              success && <p className="text-[16px] text-ms-muted">Preferences saved.</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
