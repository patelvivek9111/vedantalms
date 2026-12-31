import { useEffect } from 'react';
import { fetchAcademicSettings } from '../../services/academicApi';

/** Fills the term and year this school's courses run in, so a school is not offered "Fall". */
export function useReportingTerm(apply: (term: string, year: string) => void) {
  useEffect(() => {
    let current = true;
    fetchAcademicSettings()
      .then(({ data }) => {
        const school = data.institutionMode === 'school' || data.defaultScheduleType === 'full_year';
        const term = school ? data.reportingTermSchool : data.reportingTermCollege;
        if (current && term) apply(term, String(data.academicYearStart || new Date().getFullYear()));
      })
      .catch(() => {
        // The person can still type a term.
      });
    return () => {
      current = false;
    };
    // Only when the page opens; after that the fields belong to the person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
