import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { OneRosterExport, Webhooks } from './Webhooks';
import { Link } from 'react-router-dom';
import axios from 'axios';
import InstitutionGradingPolicyTab from '../../components/admin/InstitutionGradingPolicyTab';
import {
  fetchAcademicSettings,
  updateAcademicSettings,
  type AcademicSettingsResponse,
} from '../../services/academicApi';
import { registrarGet, registrarPatch, registrarAuthHeaders, registrarUrl } from './registrarApi';
import { ru } from './registrarUi';
import { OFFICE_MODULES, OFFICE_SETTINGS_CHANGED, resolveOfficeModules } from './officeNav';

type Panel = 'sections' | 'grading' | 'calendar' | 'transcripts' | 'sis' | 'holds' | 'integrations' | 'webhooks' | 'links';

type TranscriptTemplate = {
  _id: string;
  name: string;
  isDefault?: boolean;
  locale?: string;
  gpaScale?: string;
};

type SisConfig = {
  provider?: string;
  schedule?: string;
  syncDirection?: string;
  isSourceOfTruth?: boolean;
};

const PANELS: { id: Panel; label: string }[] = [
  { id: 'sections', label: 'Office sections' },
  { id: 'grading', label: 'Grading defaults' },
  { id: 'calendar', label: 'Calendar & enrollment' },
  { id: 'transcripts', label: 'Transcript templates' },
  { id: 'sis', label: 'SIS schedule' },
  { id: 'holds', label: 'Hold defaults' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'webhooks', label: 'Connect other tools' },
  { id: 'links', label: 'Related tools' },
];

async function putSisConfig(body: Partial<SisConfig>) {
  const res = await axios.put(registrarUrl('/api/registrar/sis/config'), body, {
    headers: registrarAuthHeaders(),
  });
  return res.data as { success: boolean; data: SisConfig };
}

export function RegistrarSettings() {
  const { user } = useAuth();
  const isAdmin = String(user?.role) === 'admin';
  const [panel, setPanel] = useState<Panel>('sections');
  const [academic, setAcademic] = useState<AcademicSettingsResponse | null>(null);
  const [templates, setTemplates] = useState<TranscriptTemplate[]>([]);
  const [sis, setSis] = useState<SisConfig | null>(null);
  const [integrations, setIntegrations] = useState<{
    ltiAgs?: { enabled?: boolean; ready?: boolean; note?: string; missing?: string[] };
    erpHolds?: { configured?: boolean; deadLetterCount?: number; auth?: string };
    boardSubmit?: { mode?: string; canSubmit?: boolean; note?: string };
  } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setError('');
    try {
      const [acad, tpl, cfg, integ] = await Promise.all([
        fetchAcademicSettings(),
        registrarGet<{ data: TranscriptTemplate[] }>('/api/registrar/transcripts/templates'),
        registrarGet<{ data: SisConfig }>('/api/registrar/sis/config').catch(() => ({ data: null })),
        registrarGet<{ data: typeof integrations }>('/api/registrar/integrations/status').catch(
          () => ({ data: null })
        ),
      ]);
      setAcademic(acad.data);
      setTemplates(tpl.data || []);
      setSis(cfg.data || null);
      setIntegrations(integ.data || null);
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Failed to load settings'
      );
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const saveAcademic = async (patch: Record<string, unknown>) => {
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const res = await updateAcademicSettings(patch as Parameters<typeof updateAcademicSettings>[0]);
      setAcademic((a) => ({ ...(a || {}), ...(res.data as AcademicSettingsResponse) }));
      setMessage('Saved');
      window.dispatchEvent(new Event(OFFICE_SETTINGS_CHANGED));
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Save failed'
      );
    } finally {
      setSaving(false);
    }
  };

  const setDefaultTemplate = async (id: string) => {
    setSaving(true);
    setError('');
    try {
      await registrarPatch(`/api/registrar/transcripts/templates/${id}`, { isDefault: true });
      setMessage('Default transcript template updated');
      await load();
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'Could not set default template'
      );
    } finally {
      setSaving(false);
    }
  };

  const saveSisSchedule = async (schedule: string) => {
    setSaving(true);
    setError('');
    try {
      const res = await putSisConfig({ schedule });
      setSis(res.data);
      setMessage(
        schedule === 'manual'
          ? 'SIS schedule set to manual'
          : 'SIS schedule saved — ensure worker:sis-sync runs on cron'
      );
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : 'SIS config save failed'
      );
    } finally {
      setSaving(false);
    }
  };

  const holdDefaults = academic?.holdDefaults || {
    holdType: 'registration',
    blocksRegistration: true,
    blocksTranscript: false,
    blocksGrades: false,
  };

  return (
    <div className={`${ru.page} max-w-4xl`}>
      <div>
        <h2 className={ru.sectionTitle}>Office settings</h2>
        <p className={`${ru.muted} mt-1`}>
          Choose which sections your Office shows, and set defaults for grading, the calendar, transcripts and imports.
        </p>
      </div>

      <div className={ru.tabRow}>
        {PANELS.filter((p) => p.id !== 'webhooks' || isAdmin).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPanel(p.id)}
            className={panel === p.id ? ru.tabActive : ru.tab}
          >
            {p.label}
          </button>
        ))}
      </div>

      {error && (
        <div className={ru.alertError}>{error}</div>
      )}
      {message && (
        <div className={ru.alertOk}>
          {message}
        </div>
      )}

      {panel === 'sections' && academic && (
        <div className={`${ru.card} space-y-4 text-sm`}>
          <label className={`${ru.label} max-w-sm`}>
            This institution is a
            <select
              className={ru.select}
              value={academic.institutionMode || 'mixed'}
              disabled={saving}
              onChange={(e) => void saveAcademic({ institutionMode: e.target.value as AcademicSettingsResponse['institutionMode'] })}
            >
              <option value="school">School</option>
              <option value="college">College</option>
              <option value="mixed">School and college</option>
            </select>
          </label>
          <fieldset>
            <legend className="font-medium text-slate-800 dark:text-slate-100">Optional sections</legend>
            <p className={`${ru.muted} mt-1`}>
              Switch on only what your school uses. Switching a section off hides it from the Office menu; nothing
              stored in it is deleted, and it comes back as it was when you switch it on again.
            </p>
            <ul className="mt-3 space-y-2">
              {OFFICE_MODULES.map((m) => {
                const current = resolveOfficeModules(academic.institutionMode, academic.officeModules);
                const checked = current.includes(m.id);
                return (
                  <li key={m.id}>
                    <label className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={checked}
                        onChange={() => {
                          const next = checked ? current.filter((x) => x !== m.id) : [...current, m.id];
                          // Show the tick straight away so a quick second click builds on this one.
                          setAcademic((a) => (a ? { ...a, officeModules: next } : a));
                          void saveAcademic({ officeModules: next });
                        }}
                      />
                      <span>
                        <span className="block font-medium text-slate-800 dark:text-slate-100">{m.label}</span>
                        <span className={ru.muted}>{m.hint}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </div>
      )}

      {panel === 'grading' && (
        <div className={`${ru.card} overflow-hidden [&_.p-6]:p-4`}>
          <InstitutionGradingPolicyTab />
        </div>
      )}

      {panel === 'calendar' && academic && (
        <div className={`${ru.card} space-y-4 text-sm`}>
          <label className={`${ru.label} max-w-xs`}>
            Calendar style
            <select
              className={ru.select}
              value={academic.calendarStyle || 'us'}
              disabled={saving}
              onChange={(e) =>
                void saveAcademic({
                  calendarStyle: e.target.value as 'us' | 'india',
                  calendarPreset: e.target.value === 'india' ? 'india_terms' : 'us_quarters',
                })
              }
            >
              <option value="us">US</option>
              <option value="india">India</option>
            </select>
          </label>
          <label className={`${ru.label} max-w-xs`}>
            Institution mode
            <select
              className={ru.select}
              value={academic.institutionMode || 'mixed'}
              disabled={saving}
              onChange={(e) => void saveAcademic({ institutionMode: e.target.value as AcademicSettingsResponse['institutionMode'] })}
            >
              <option value="mixed">Mixed (show all tools)</option>
              <option value="college">College (full registrar + offerings/cross-lists)</option>
              <option value="school">School (lean office — hide college-only tools)</option>
            </select>
          </label>
          <p className={ru.muted}>
            Controls which Office sections and sub-tools appear for this institution. Same value as
            Platform → Institutions mode (kept in sync).
          </p>
          <label className={`${ru.label} max-w-xs`}>
            Default enrollment method (new sections)
            <select
              className={ru.select}
              value={(academic as AcademicSettingsResponse & { defaultEnrollmentMethod?: string }).defaultEnrollmentMethod || 'open'}
              disabled={saving}
              onChange={(e) => void saveAcademic({ defaultEnrollmentMethod: e.target.value } as never)}
            >
              <option value="open">Open</option>
              <option value="approval">Approval</option>
              <option value="registrar_only">Office staff only</option>
              <option value="sis_only">SIS only</option>
            </select>
          </label>
          <p className={ru.muted}>
            Full calendar presets and apply-to-courses live in{' '}
            <Link className={ru.link} to="/admin/settings">
              Admin system settings
            </Link>
            .
          </p>
        </div>
      )}

      {panel === 'transcripts' && (
        <div className={`${ru.card} space-y-3 text-sm`}>
          <p className={ru.muted}>
            Set the default template used for official issue and bulk ZIP jobs. Edit layouts under Transcripts.
          </p>
          <ul className={ru.list}>
            {templates.map((t) => (
              <li key={t._id} className="px-3 py-2 flex justify-between gap-2 items-center">
                <div>
                  <div className="font-medium">
                    {t.name}
                    {t.isDefault ? <span className="text-emerald-600 font-normal"> · default</span> : ''}
                  </div>
                  <div className="text-xs text-gray-500">
                    {t.locale || 'en'} · {t.gpaScale || 'gpa'}
                  </div>
                </div>
                {!t.isDefault && (
                  <button
                    type="button"
                    className={ru.link}
                    disabled={saving}
                    onClick={() => void setDefaultTemplate(t._id)}
                  >
                    Make default
                  </button>
                )}
              </li>
            ))}
            {!templates.length && <li className={ru.empty}>No templates yet.</li>}
          </ul>
          <Link className={ru.link} to="/registrar/transcripts?tab=templates">
            Manage templates →
          </Link>
        </div>
      )}

      {panel === 'sis' && (
        <div className={`${ru.card} space-y-3 text-sm max-w-lg`}>
          <p className={ru.muted}>
            Provider: <strong>{sis?.provider || 'csv'}</strong>
            {sis?.syncDirection ? ` · direction ${sis.syncDirection}` : ''}
          </p>
          <label className={ru.label}>
            Sync schedule
            <select
              className={ru.select}
              value={sis?.schedule || 'manual'}
              disabled={saving}
              onChange={(e) => void saveSisSchedule(e.target.value)}
            >
              <option value="manual">Manual only</option>
              <option value="hourly">Hourly (npm run worker:sis-sync -- --apply)</option>
              <option value="nightly">Nightly (npm run worker:sis-sync -- --apply)</option>
            </select>
          </label>
          <Link className={ru.link} to="/registrar/sis?tab=config">
            Open full SIS config →
          </Link>
        </div>
      )}

      {panel === 'holds' && academic && (
        <div className={`${ru.card} space-y-3 text-sm max-w-lg`}>
          <p className={ru.muted}>
            Defaults used when placing holds from Operations (UI presets). Place/release still happens on the
            Operations or Student page.
          </p>
          <label className={ru.label}>
            Default hold type
            <select
              className={ru.select}
              value={holdDefaults.holdType || 'registration'}
              disabled={saving}
              onChange={(e) =>
                void saveAcademic({
                  holdDefaults: { ...holdDefaults, holdType: e.target.value },
                } as never)
              }
            >
              <option value="registration">registration</option>
              <option value="transcript">transcript</option>
              <option value="grade">grade</option>
              <option value="financial">financial</option>
              <option value="disciplinary">disciplinary</option>
              <option value="other">other</option>
            </select>
          </label>
          {(
            [
              ['blocksRegistration', 'Blocks registration'],
              ['blocksTranscript', 'Blocks transcript'],
              ['blocksGrades', 'Blocks grades'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(holdDefaults[key])}
                disabled={saving}
                onChange={(e) =>
                  void saveAcademic({
                    holdDefaults: { ...holdDefaults, [key]: e.target.checked },
                  } as never)
                }
              />
              {label}
            </label>
          ))}
          <Link
            className={`${ru.link} inline-block`}
            to={`/registrar/operations?holdType=${encodeURIComponent(holdDefaults.holdType || 'registration')}`}
          >
            Place a hold in Operations →
          </Link>
        </div>
      )}

      {panel === 'integrations' && (
        <div className={`${ru.card} space-y-3 text-sm max-w-xl`}>
          <p className={ru.muted}>
            Live readiness for LTI AGS, ERP hold webhooks, and India board partner submit. Configure via
            environment (see .env.example).
          </p>
          {integrations ? (
            <dl className="space-y-3">
              <div>
                <dt className="text-xs uppercase text-gray-500">LTI AGS</dt>
                <dd>
                  {integrations.ltiAgs?.ready
                    ? 'Ready for line-item score passback'
                    : integrations.ltiAgs?.enabled
                      ? `Enabled — missing ${(integrations.ltiAgs.missing || []).join(', ') || 'config'}`
                      : 'Off (set LTI_AGS_ENABLED=true)'}
                  {integrations.ltiAgs?.note ? (
                    <div className="text-xs text-gray-500 mt-1">{integrations.ltiAgs.note}</div>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-gray-500">ERP holds webhook</dt>
                <dd>
                  {integrations.erpHolds?.configured
                    ? 'Secret configured (HMAC or shared secret)'
                    : 'ERP_HOLDS_WEBHOOK_SECRET not set'}
                  {(integrations.erpHolds?.deadLetterCount || 0) > 0
                    ? ` · ${integrations.erpHolds?.deadLetterCount} dead-letter events`
                    : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-gray-500">Board / UDISE submit</dt>
                <dd>
                  {integrations.boardSubmit?.canSubmit
                    ? 'Partner webhook enabled'
                    : 'Export-only CSV (default)'}
                  {integrations.boardSubmit?.note ? (
                    <div className="text-xs text-gray-500 mt-1">{integrations.boardSubmit.note}</div>
                  ) : null}
                </dd>
              </div>
            </dl>
          ) : (
            <p className={ru.muted}>Could not load integration status.</p>
          )}
          <div className="flex flex-wrap gap-3">
            <Link className={ru.link} to="/registrar/sis">
              SIS office →
            </Link>
            <Link className={ru.link} to="/registrar/reports">
              India reports →
            </Link>
            <span className="text-xs text-gray-500">
              Presets: docs/registrar/PARTNER_FIELD_MAPPING_PRESETS.md
            </span>
          </div>
        </div>
      )}

      {panel === 'webhooks' && isAdmin && (
        <div className="space-y-4">
          <Webhooks />
          <OneRosterExport />
        </div>
      )}
      {panel === 'links' && (
        <ul className="list-disc pl-5 space-y-2 text-sm text-gray-700 dark:text-gray-300">
          <li>
            <Link className={ru.link} to="/registrar/programs">
              Programs
            </Link>{' '}
            — degree / stream catalog
          </li>
          <li>
            <Link className={ru.link} to="/admin/settings">
              Admin system settings
            </Link>{' '}
            — full academic calendar & institution tools
          </li>
          <li>
            <Link className={ru.link} to="/admin/accounts">
              Sub-accounts
            </Link>{' '}
            — department tree
          </li>
          <li>
            <Link className={ru.link} to="/registrar/operations">
              Operations
            </Link>{' '}
            — holds & enrollment tools
          </li>
          <li>
            <Link className={ru.link} to="/registrar/sis">
              SIS office
            </Link>{' '}
            — import inbox & grade export
          </li>
        </ul>
      )}
    </div>
  );
}

export default RegistrarSettings;
