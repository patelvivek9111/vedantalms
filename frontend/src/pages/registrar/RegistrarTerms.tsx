import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { AcademicTerm, registrarGet, registrarPatch, registrarPost } from './registrarApi';
import { ru } from './registrarUi';
import { currentAcademicYear } from './timetableApi';
import { dayText, words } from '../../utils/plainText';

const SEASONS = ['Fall', 'Spring', 'Summer', 'Winter'] as const;

function toDateInput(value?: string | null) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

function yearsAround(y: string) {
  const a = Number(y.slice(0, 4));
  return [a - 1, a, a + 1, a + 2].map((n) => `${n}-${String((n + 1) % 100).padStart(2, '0')}`);
}

function calendarYearFromAcademic(academicYear: string, season: string) {
  const start = Number(academicYear.slice(0, 4));
  if (!Number.isFinite(start)) return new Date().getFullYear();
  // Spring often sits in the second calendar year of an Indian Apr–Mar school year.
  if (season === 'Spring' || season === 'Summer') return start + 1;
  return start;
}

function suggestCode(season: string, academicYear: string) {
  const y = calendarYearFromAcademic(academicYear, season);
  return `${season.toUpperCase()}${y}`.replace(/\s+/g, '');
}

function suggestName(season: string, academicYear: string) {
  return `${season} ${calendarYearFromAcademic(academicYear, season)}`;
}

function blankForm() {
  const academicYear = currentAcademicYear();
  const season = 'Fall';
  return {
    name: suggestName(season, academicYear),
    code: suggestCode(season, academicYear),
    termType: 'semester',
    status: 'upcoming',
    season,
    academicYear,
    startDate: '',
    endDate: '',
    enrollmentOpenDate: '',
    enrollmentCloseDate: '',
    gradingPeriodCloseDate: '',
    finalizeDeadline: '',
  };
}

export function RegistrarTerms() {
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [form, setForm] = useState(blankForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);

  const yearOptions = useMemo(() => {
    const set = new Set(yearsAround(currentAcademicYear()));
    if (form.academicYear) set.add(form.academicYear);
    return [...set].sort();
  }, [form.academicYear]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await registrarGet<{ data: AcademicTerm[] }>('/api/academic-structure/terms');
      setTerms(res.data || []);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Failed to load terms'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const startEdit = (t: AcademicTerm) => {
    const season =
      SEASONS.find((s) => (t.legacyTermLabel || t.name || '').toLowerCase().includes(s.toLowerCase())) || 'Fall';
    setEditingId(t._id);
    setShowMore(false);
    setForm({
      name: t.name || '',
      code: t.code || '',
      termType: t.termType || 'semester',
      status: t.status || 'upcoming',
      season,
      academicYear: t.academicYearLabel || currentAcademicYear(),
      startDate: toDateInput(t.startDate),
      endDate: toDateInput(t.endDate),
      enrollmentOpenDate: toDateInput(t.enrollmentOpenDate),
      enrollmentCloseDate: toDateInput(t.enrollmentCloseDate),
      gradingPeriodCloseDate: toDateInput(t.gradingPeriodCloseDate),
      finalizeDeadline: toDateInput(t.finalizeDeadline),
    });
    setMessage('');
  };

  const resetForm = () => {
    setEditingId(null);
    setShowMore(false);
    setForm(blankForm());
  };

  const applySeasonYearDefaults = (next: Partial<ReturnType<typeof blankForm>>, prev = form) => {
    const season = next.season ?? prev.season;
    const academicYear = next.academicYear ?? prev.academicYear;
    const patch: Partial<ReturnType<typeof blankForm>> = { ...next };
    if (!editingId) {
      if (!prev.name.trim() || prev.name === suggestName(prev.season, prev.academicYear)) {
        patch.name = suggestName(season, academicYear);
      }
      if (!prev.code.trim() || prev.code === suggestCode(prev.season, prev.academicYear)) {
        patch.code = suggestCode(season, academicYear);
      }
    }
    return patch;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    const season = form.season;
    const academicYear = form.academicYear.trim() || currentAcademicYear();
    const legacyYear = calendarYearFromAcademic(academicYear, season);
    const name = form.name.trim() || suggestName(season, academicYear);
    const code = (form.code.trim() || suggestCode(season, academicYear)).toUpperCase();
    const startDate = form.startDate || null;
    const endDate = form.endDate || null;
    const payload = {
      name,
      code,
      termType: form.termType,
      status: form.status,
      academicYearLabel: academicYear,
      legacyTermLabel: season,
      legacyYear,
      startDate,
      endDate,
      enrollmentOpenDate: form.enrollmentOpenDate || startDate,
      enrollmentCloseDate: form.enrollmentCloseDate || endDate,
      gradingPeriodCloseDate: form.gradingPeriodCloseDate || endDate,
      finalizeDeadline: form.finalizeDeadline || endDate,
    };
    try {
      if (editingId) {
        const { code: _ignoredCode, ...patch } = payload;
        void _ignoredCode;
        await registrarPatch(`/api/academic-structure/terms/${editingId}`, patch);
        setMessage('Term updated');
      } else {
        await registrarPost('/api/academic-structure/terms', payload);
        setMessage('Term created');
      }
      resetForm();
      await load();
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Save failed'
      );
    }
  };

  return (
    <div className={ru.page}>
      {error && <div className={ru.alertError}>{error}</div>}
      {message && <div className={ru.alertOk}>{message}</div>}

      <form onSubmit={submit} className={`${ru.card} grid gap-3 sm:grid-cols-2`}>
        <h2 className={`${ru.sectionTitle} sm:col-span-2 text-lg`}>{editingId ? 'Edit term' : 'Create term'}</h2>
        <p className={`${ru.muted} sm:col-span-2`}>
          Pick the season and school year. Name and code fill in automatically; start and end dates are enough for most schools.
        </p>

        <label className={ru.label}>
          Season
          <select
            className={ru.select}
            value={form.season}
            onChange={(e) => setForm((f) => ({ ...f, ...applySeasonYearDefaults({ season: e.target.value }, f) }))}
          >
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className={ru.label}>
          Academic year
          <select
            className={ru.select}
            value={form.academicYear}
            onChange={(e) => setForm((f) => ({ ...f, ...applySeasonYearDefaults({ academicYear: e.target.value }, f) }))}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>

        <label className={ru.label}>
          Name
          <input
            className={ru.input}
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder={suggestName(form.season, form.academicYear)}
            required
          />
        </label>
        <label className={ru.label}>
          Code
          <input
            className={ru.input}
            value={form.code}
            onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
            placeholder={suggestCode(form.season, form.academicYear)}
            required={!editingId}
            disabled={Boolean(editingId)}
          />
        </label>

        <label className={ru.label}>
          Type
          <select className={ru.select} value={form.termType} onChange={(e) => setForm((f) => ({ ...f, termType: e.target.value }))}>
            {['semester', 'trimester', 'quarter', 'annual', 'summer'].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className={ru.label}>
          Status
          <select className={ru.select} value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
            {['upcoming', 'active', 'grading', 'closed', 'archived'].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>

        <label className={ru.label}>
          Starts
          <input
            type="date"
            className={ru.input}
            value={form.startDate}
            onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
          />
        </label>
        <label className={ru.label}>
          Ends
          <input type="date" className={ru.input} value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} />
        </label>

        <div className="sm:col-span-2">
          <button type="button" className={ru.btnGhost} onClick={() => setShowMore((v) => !v)}>
            {showMore ? 'Hide enrollment & grading dates' : 'Enrollment & grading dates (optional)'}
          </button>
        </div>

        {showMore && (
          <>
            <label className={ru.label}>
              Enrollment opens
              <input
                type="date"
                className={ru.input}
                value={form.enrollmentOpenDate}
                onChange={(e) => setForm((f) => ({ ...f, enrollmentOpenDate: e.target.value }))}
              />
            </label>
            <label className={ru.label}>
              Enrollment closes
              <input
                type="date"
                className={ru.input}
                value={form.enrollmentCloseDate}
                onChange={(e) => setForm((f) => ({ ...f, enrollmentCloseDate: e.target.value }))}
              />
            </label>
            <label className={ru.label}>
              Grading closes
              <input
                type="date"
                className={ru.input}
                value={form.gradingPeriodCloseDate}
                onChange={(e) => setForm((f) => ({ ...f, gradingPeriodCloseDate: e.target.value }))}
              />
            </label>
            <label className={ru.label}>
              Finalize deadline
              <input
                type="date"
                className={ru.input}
                value={form.finalizeDeadline}
                onChange={(e) => setForm((f) => ({ ...f, finalizeDeadline: e.target.value }))}
              />
            </label>
            <p className={`${ru.muted} sm:col-span-2`}>If you leave these blank, they use the term start/end dates.</p>
          </>
        )}

        <div className="sm:col-span-2 flex gap-2">
          <button type="submit" className={ru.btnPrimary}>
            {editingId ? 'Save changes' : 'Create term'}
          </button>
          {editingId && (
            <button type="button" onClick={resetForm} className={ru.btnSecondary}>
              Cancel
            </button>
          )}
        </div>
      </form>

      <section>
        <h2 className={`${ru.sectionTitle} mb-2 text-lg`}>Terms</h2>
        {loading ? (
          <p className={ru.muted}>Loading…</p>
        ) : (
          <ul className={ru.list}>
            {terms.map((t) => (
              <li key={t._id} className={`${ru.listItem} flex flex-wrap justify-between gap-2`}>
                <div>
                  <div className="font-medium">
                    {t.name} <span className="font-normal text-gray-500">({t.code})</span>
                  </div>
                  <div className={`${ru.muted} mt-0.5`}>
                    {words(t.status)} · {words(t.termType)}
                    {t.academicYearLabel ? ` · ${t.academicYearLabel}` : ''}
                    {t.startDate || t.endDate
                      ? ` · ${dayText(t.startDate) || '—'} to ${dayText(t.endDate) || '—'}`
                      : ''}
                  </div>
                </div>
                <button type="button" className={ru.link} onClick={() => startEdit(t)}>
                  Edit
                </button>
              </li>
            ))}
            {!terms.length && <li className={ru.empty}>No terms yet.</li>}
          </ul>
        )}
      </section>
    </div>
  );
}

export default RegistrarTerms;
