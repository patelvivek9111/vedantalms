import { useEffect, useState } from 'react';
import {
  fetchAcademicSettings,
  type InstitutionMode,
} from '../../services/academicApi';
import { getRegistrarModeFlags } from './registrarMode';
import { OFFICE_SETTINGS_CHANGED, resolveOfficeModules, type OfficeModule } from './officeNav';

export function useRegistrarMode() {
  const [mode, setMode] = useState<InstitutionMode>('mixed');
  const [savedModules, setSavedModules] = useState<string[] | undefined>(undefined);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetchAcademicSettings();
        if (!cancelled) {
          setMode((res.data?.institutionMode as InstitutionMode) || 'mixed');
          setSavedModules(res.data?.officeModules);
        }
      } catch {
        if (!cancelled) setMode('mixed');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    // Office settings tells open pages when the school changes its mode or sections.
    const onChange = () => void load();
    window.addEventListener(OFFICE_SETTINGS_CHANGED, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(OFFICE_SETTINGS_CHANGED, onChange);
    };
  }, []);

  const flags = getRegistrarModeFlags(mode);
  const modules: OfficeModule[] = resolveOfficeModules(mode, savedModules);
  return { mode, loading, flags, modules, isSchool: mode === 'school', isCollege: mode === 'college' };
}
