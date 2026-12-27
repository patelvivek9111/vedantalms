import React, { useEffect, useState } from 'react';
import { DEFAULT_GRADING_POLICY, type GradingPolicyConfig } from '../../utils/gradeUtils';
import {
  fetchInstitutionGradingPolicy,
  fetchInstitutionPolicyImpactSummary,
  saveInstitutionGradingPolicy,
  type InstitutionPolicyImpactSummary,
} from '../../services/gradingApi';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import PolicyAuditHistory from '../grades/PolicyAuditHistory';
import { ms } from '../../styles/ms';

const InstitutionGradingPolicyTab: React.FC = () => {
  const [policy, setPolicy] = useState<GradingPolicyConfig>({ ...DEFAULT_GRADING_POLICY });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [dirty, setDirty] = useState(false);
  const [impactSummary, setImpactSummary] = useState<InstitutionPolicyImpactSummary | null>(null);
  useUnsavedChangesGuard(dirty);

  useEffect(() => {
    const load = async () => {
      try {
        const [policyRes, impactRes] = await Promise.all([
          fetchInstitutionGradingPolicy(),
          fetchInstitutionPolicyImpactSummary().catch(() => null),
        ]);
        if (policyRes.success && policyRes.data.policy) {
          setPolicy({ ...DEFAULT_GRADING_POLICY, ...policyRes.data.policy });
          setDirty(false);
        }
        if (impactRes?.success) {
          setImpactSummary(impactRes.data);
        }
      } catch {
        setMessage('Could not load institution grading defaults.');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setMessage('');
    try {
      await saveInstitutionGradingPolicy(policy);
      setMessage('Institution grading defaults saved.');
      setDirty(false);
    } catch {
      setMessage('Save failed.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="p-6 text-[16px] text-ms-muted">Loading…</p>;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h2 className="text-[21px] font-semibold text-ms-ink">Institution grading defaults</h2>
        <p className="mt-1 text-[16px] text-ms-muted">
          Courses inherit these settings unless overridden. Changes apply to new grade calculations immediately.
        </p>
      </div>
      {impactSummary && impactSummary.totalPublishedCourses > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-[16px] text-amber-900">
          Saving institution defaults will recalculate live grades in{' '}
          <strong>{impactSummary.liveRecalcCourseCount}</strong> published course
          {impactSummary.liveRecalcCourseCount === 1 ? '' : 's'}.{' '}
          <strong>{impactSummary.finalizedCourseCount}</strong> finalized course
          {impactSummary.finalizedCourseCount === 1 ? '' : 's'} keep frozen transcript snapshots.
        </div>
      )}
      {dirty && (
        <p className="text-[16px] text-amber-800" role="status">
          Unsaved changes
        </p>
      )}
      {message && (
        <p
          role="status"
          className={`text-[16px] ${
            message.toLowerCase().includes('fail') || message.toLowerCase().includes('could not')
              ? 'text-red-700'
              : 'text-ms-ink'
          }`}
        >
          {message}
        </p>
      )}
      <div>
        <label htmlFor="missingAssignmentMode" className={ms.label}>Missing assignments</label>
        <select
          id="missingAssignmentMode"
          className={`${ms.input} max-w-md`}
          value={policy.missingAssignment?.mode || 'count_as_zero'}
          onChange={(e) => {
            setDirty(true);
            setPolicy((p) => ({
              ...p,
              missingAssignment: {
                mode: e.target.value as 'count_as_zero' | 'exclude_until_graded',
              },
            }));
          }}
        >
          <option value="count_as_zero">Count as zero when past due</option>
          <option value="exclude_until_graded">Exclude until graded</option>
        </select>
      </div>
      <label htmlFor="latePenaltyEnabled" className="flex items-center gap-2 text-[16px] text-ms-ink">
        <input
          id="latePenaltyEnabled"
          type="checkbox"
          checked={!!policy.latePenalty?.enabled}
          onChange={(e) => {
            setDirty(true);
            setPolicy((p) => ({
              ...p,
              latePenalty: { ...p.latePenalty!, enabled: e.target.checked },
            }));
          }}
          className="h-4 w-4 rounded border-ms-line text-ms-accent focus:ring-ms-accent"
        />
        Enable late penalties by default
      </label>
      <div>
        <label htmlFor="mutedAssignmentsInTotals" className={ms.label}>Muted assignments in grade totals</label>
        <select
          id="mutedAssignmentsInTotals"
          className={`${ms.input} max-w-md`}
          value={policy.gradeVisibility?.mutedAssignmentsInTotals || 'exclude'}
          onChange={(e) => {
            setDirty(true);
            setPolicy((p) => ({
              ...p,
              gradeVisibility: {
                mutedAssignmentsInTotals: e.target.value as 'exclude' | 'include',
              },
            }));
          }}
        >
          <option value="exclude">Exclude muted (hidden) grades from totals</option>
          <option value="include">Include muted grades in totals (Canvas institution option)</option>
        </select>
      </div>
      <button
        type="button"
        disabled={saving || !dirty}
        onClick={handleSave}
        className={ms.btnPrimary}
      >
        {saving ? 'Saving…' : 'Save institution defaults'}
      </button>

      <section className="border-t border-ms-line pt-6">
        <h3 className="text-[17px] font-semibold text-ms-ink">Policy change history</h3>
        <p className="mt-1 text-[15px] text-ms-muted">
          Institution changes do not alter frozen transcript snapshots for past terms.
        </p>
        <div className="mt-4">
          <PolicyAuditHistory entityType="institution" entityId="default" />
        </div>
      </section>
    </div>
  );
};

export default InstitutionGradingPolicyTab;
