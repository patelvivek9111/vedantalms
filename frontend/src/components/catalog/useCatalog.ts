import { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';
import { fetchCatalogOptions } from '../../services/catalogOptions';
import type { CatalogCourse } from './catalogCourse';

/** The courses this person may see in the catalog, and whether the institution is a school or a college. */
export function useCatalog() {
  const [courses, setCourses] = useState<CatalogCourse[] | null>(null);
  const [mode, setMode] = useState<string>();
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      // Without the options the page still works, in the general wording.
      const [{ data }, options] = await Promise.all([
        api.get('/courses/available/browse'),
        fetchCatalogOptions().catch(() => null),
      ]);
      setMode(options?.mode);
      setCourses(Array.isArray(data?.data) ? data.data : []);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { courses, mode, failed, load };
}
