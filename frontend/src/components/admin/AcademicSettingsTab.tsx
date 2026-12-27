import React, { useEffect, useMemo, useState } from 'react';
import {
  fetchAcademicSettings,
  updateAcademicSettings,
  applyInstitutionCalendarToCourses,
  type AcademicSettings,
} from '../../services/academicApi';
import { FormCheckboxOption } from '../common/FormControls';
import { ConfirmDialog } from '../../design-system';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { ms } from '../../styles/ms';

function academicSnapshot(settings: AcademicSettings) {
  return JSON.stringify({
    institutionMode: settings.institutionMode,
    defaultScheduleType: settings.defaultScheduleType,
    calendarStyle: settings.calendarStyle,
    calendarPreset: settings.calendarPreset,
    academicYearStart: settings.academicYearStart,
    useInstitutionCalendar: settings.useInstitutionCalendar,
  });
}

const inputClass = ms.input;
const labelClass = `block ${ms.label}`;

export default function AcademicSettingsTab() {
  const [settings, setSettings] = useState<AcademicSettings | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [presets, setPresets] = useState<Array<{ key: string; calendarType: string; periodCount: number }>>(
    []
  );
  const [saving, setSaving] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmApply, setConfirmApply] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loadError, setLoadError] = useState('');

  const dirty = useMemo(
    () => Boolean(settings && savedSnapshot && academicSnapshot(settings) !== savedSnapshot),
    [settings, savedSnapshot]
  );
  useUnsavedChangesGuard(dirty);

  const load = async () => {
    setLoadError('');
    try {
      const res = await fetchAcademicSettings();
      if (res.success) {
        setSettings(res.data);
        setSavedSnapshot(academicSnapshot(res.data));
        setPresets(res.data.calendarPresets || []);
      } else {
        setLoadError('Could not load academic settings.');
      }
    } catch {
      setLoadError('Could not load academic settings.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    if (!settings || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await updateAcademicSettings(settings);
      const next = { ...settings, ...(res.data || {}) };
      setSettings(next);
      setSavedSnapshot(academicSnapshot(next));
      setMessage({ type: 'success', text: 'Academic settings saved.' });
    } catch {
      setMessage({ type: 'error', text: 'Could not save academic settings.' });
    } finally {
      setSaving(false);
    }
  };

  const applyCalendar = async () => {
    setApplying(true);
    setMessage(null);
    try {
      const res = await applyInstitutionCalendarToCourses();
      if (res.success) {
        setMessage({
          type: 'success',
          text: `Calendar applied to ${res.data?.coursesUpdated ?? 0} full-year course(s).`,
        });
      } else {
        setMessage({ type: 'error', text: 'Could not apply calendar to courses.' });
      }
    } catch {
      setMessage({ type: 'error', text: 'Could not apply calendar to courses.' });
    } finally {
      setApplying(false);
      setConfirmApply(false);
    }
  };

  if (loadError) {
    return (
      <div className="p-4 sm:p-6">
        <p className="text-[16px] text-red-700" role="alert">{loadError}</p>
      </div>
    );
  }

  if (!settings) {
    return <p className="p-4 sm:p-6 text-[16px] text-ms-muted">Loading academic settings…</p>;
  }

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div>
        <h3 className="text-[21px] font-semibold text-ms-ink">Academic settings</h3>
        <p className="mt-1 text-[16px] text-ms-muted">
          Defaults for new courses, calendar region, and grading periods.
        </p>
      </div>

      {dirty && (
        <p className="text-[16px] text-amber-800" role="status">
          Unsaved changes
        </p>
      )}

      {message && (
        <p
          role="status"
          className={`rounded-lg border px-3 py-2 text-[16px] ${
            message.type === 'success'
              ? 'border-green-200 bg-green-50 text-green-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {message.text}
        </p>
      )}

      <div>
        <label htmlFor="institutionMode" className={labelClass}>
          Institution mode
        </label>
        <select
          id="institutionMode"
          value={settings.institutionMode}
          onChange={(e) =>
            setSettings((s) => ({
              ...s!,
              institutionMode: e.target.value as AcademicSettings['institutionMode'],
            }))
          }
          className={`${inputClass} max-w-md`}
        >
          <option value="mixed">Mixed (school + college)</option>
          <option value="school">School (K-12)</option>
          <option value="college">College / university</option>
        </select>
        <p className="mt-1.5 text-[15px] text-ms-muted">
          Sets defaults for new courses and which reporting terms appear on forms.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="defaultScheduleType" className={labelClass}>
            Default schedule for new courses
          </label>
          <select
            id="defaultScheduleType"
            value={settings.defaultScheduleType}
            onChange={(e) =>
              setSettings((s) => ({
                ...s!,
                defaultScheduleType: e.target.value as AcademicSettings['defaultScheduleType'],
              }))
            }
            className={inputClass}
          >
            <option value="single_term">Single term</option>
            <option value="full_year">Full year</option>
            <option value="custom">Custom</option>
          </select>
        </div>
        <div>
          <label htmlFor="calendarStyle" className={labelClass}>
            Calendar region
          </label>
          <select
            id="calendarStyle"
            value={settings.calendarStyle}
            onChange={(e) =>
              setSettings((s) => ({
                ...s!,
                calendarStyle: e.target.value as AcademicSettings['calendarStyle'],
              }))
            }
            className={inputClass}
          >
            <option value="us">US (Aug–Jun)</option>
            <option value="india">India (Apr–Mar)</option>
          </select>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="calendarPreset" className={labelClass}>
            Grading period template
          </label>
          <select
            id="calendarPreset"
            value={settings.calendarPreset}
            onChange={(e) =>
              setSettings((s) => ({ ...s!, calendarPreset: e.target.value as AcademicSettings['calendarPreset'] }))
            }
            className={inputClass}
          >
            {presets.map((p) => (
              <option key={p.key} value={p.key}>
                {p.key.replace(/_/g, ' ')} ({p.periodCount} periods)
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="academicYearStart" className={labelClass}>
            Academic year starts
          </label>
          <input
            id="academicYearStart"
            type="number"
            min={2020}
            max={2100}
            value={settings.academicYearStart ?? ''}
            onChange={(e) =>
              setSettings((s) => ({
                ...s!,
                academicYearStart: e.target.value ? Number(e.target.value) : null,
              }))
            }
            className={inputClass}
            placeholder="e.g. 2025"
          />
        </div>
      </div>

      <FormCheckboxOption
        id="useInstitutionCalendar"
        checked={settings.useInstitutionCalendar}
        onChange={(e) =>
          setSettings((s) => ({ ...s!, useInstitutionCalendar: e.target.checked }))
        }
        title="Auto-apply institution calendar"
        description="New full-year courses get grading periods from the template above. Existing courses are unchanged unless you apply below."
      />

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={saving || !dirty}
          onClick={() => void save()}
          className={ms.btnPrimary}
        >
          {saving ? 'Saving…' : 'Save academic settings'}
        </button>
        <button
          type="button"
          disabled={applying}
          onClick={() => setConfirmApply(true)}
          className={ms.btnSecondary}
        >
          {applying ? 'Applying…' : 'Apply calendar to all full-year courses'}
        </button>
      </div>

      <ConfirmDialog
        open={confirmApply}
        title="Apply calendar to existing courses?"
        message="This updates grading periods on full-year courses. Existing course calendars can change."
        confirmLabel="Apply calendar"
        cancelLabel="Cancel"
        loading={applying}
        onCancel={() => {
          if (!applying) setConfirmApply(false);
        }}
        onConfirm={() => void applyCalendar()}
      />
    </div>
  );
}
