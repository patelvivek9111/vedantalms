import React, { useState, useEffect, useMemo } from 'react';
import { getAuthHeaders } from '../utils/authToken';
import { useAuth } from '../contexts/AuthContext';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { API_URL } from '../config';
import MobileTopNav from '../components/common/MobileTopNav';
import { FORM_ERROR } from '../components/common/formStyles';
import { downloadReportCard } from '../services/academicApi';
import {
  calculateSGPA,
  calculateCGPA,
  calculateSemesterGPA,
  calculateOverallGPA,
  getIndianGradePoints,
} from '../utils/transcriptGpa';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

interface GradingPeriodBreakdownRow {
  periodId: string;
  periodName: string;
  weight: number;
  currentPercent: number | null;
  letterGrade: string | null;
}

interface CourseGrade {
  courseId: string;
  courseTitle: string;
  courseCode?: string;
  creditHours?: number;
  finalGrade: number;
  letterGrade: string;
  semester: {
    term: string;
    year: number;
  };
  academicYearLabel?: string | null;
  scheduleType?: string;
  periodLabel?: string;
  gradingPeriodBreakdown?: GradingPeriodBreakdownRow[];
}

interface TranscriptData {
  courses: CourseGrade[];
  gpa?: number;
  totalCredits?: number;
}

interface AllCoursesData {
  courses: CourseGrade[];
  totalCredits: number;
}

const periodValue = (term: string, year: number) => `${term}-${year}`;

function Figure({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="min-w-0 px-5 py-4 sm:px-6">
      <p className="text-[15px] text-ms-muted">{label}</p>
      <p className="ms-display mt-1 text-[32px] tabular-nums leading-none text-ms-ink">{value}</p>
      {hint && <p className="mt-2 text-[15px] text-ms-muted">{hint}</p>}
    </div>
  );
}

const Transcript: React.FC = () => {
  const { user } = useAuth();
  const [selectedSemester, setSelectedSemester] = useState<{ term: string; year: number } | null>(null);
  const [transcriptData, setTranscriptData] = useState<TranscriptData | null>(null);
  const [allCoursesData, setAllCoursesData] = useState<AllCoursesData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingAllCourses, setLoadingAllCourses] = useState(false);
  const [error, setError] = useState('');
  const [availableSemesters, setAvailableSemesters] = useState<
    Array<{ term: string; year: number; label?: string }>
  >([]);
  const [reportCardLoading, setReportCardLoading] = useState(false);

  const selectedSemesterLabel = useMemo(() => {
    if (!selectedSemester) return '';
    const match = availableSemesters.find(
      (s) => s.term === selectedSemester.term && s.year === selectedSemester.year
    );
    return (match?.label || `${selectedSemester.term} ${selectedSemester.year}`).trim();
  }, [selectedSemester, availableSemesters]);

  const hasCreditBearingCourses = (courses: CourseGrade[]) =>
    courses.some((c) => (c.creditHours ?? 0) > 0);

  useEffect(() => {
    const fetchSemesters = async () => {
      try {
        const response = await axios.get(`${API_URL}/api/reports/semesters`, {
          headers: getAuthHeaders(),
          withCredentials: true,
        });

        if (response.data.success) {
          setAvailableSemesters(response.data.data);
        }
      } catch (err: any) {
        setError(err.response?.data?.message || 'Failed to load semesters');
      }
    };

    fetchSemesters();
  }, []);

  useEffect(() => {
    if (selectedSemester || availableSemesters.length === 0) return;
    const latest = availableSemesters[0];
    setSelectedSemester({ term: latest.term, year: latest.year });
  }, [availableSemesters, selectedSemester]);

  const fetchTranscript = async (semester: { term: string; year: number }) => {
    setLoading(true);
    setError('');
    try {
      const response = await axios.get(`${API_URL}/api/reports/transcript`, {
        headers: getAuthHeaders(),
        withCredentials: true,
        params: {
          term: semester.term,
          year: semester.year,
        },
      });

      if (response.data.success) {
        setTranscriptData(response.data.data);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to load transcript');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedSemester) return;
    setTranscriptData(null);
    setLoading(true);
    fetchTranscript(selectedSemester);
  }, [selectedSemester]);

  const fetchAllCourses = async () => {
    if (availableSemesters.length === 0) return;

    setLoadingAllCourses(true);
    try {
      const perSemester = await Promise.all(
        availableSemesters.map(async (semester): Promise<CourseGrade[]> => {
          try {
            const response = await axios.get(`${API_URL}/api/reports/transcript`, {
              headers: getAuthHeaders(),
              withCredentials: true,
              params: {
                term: semester.term,
                year: semester.year,
              },
            });
            return (response.data.success && response.data.data.courses) || [];
          } catch (err) {
            // One period failing should not hide the others.
            return [];
          }
        })
      );
      const allCourses = perSemester.flat();

      setAllCoursesData({
        courses: allCourses,
        totalCredits: allCourses.reduce((sum, course) => sum + (course.creditHours || 0), 0),
      });
    } catch (err: any) {
      // Overall figures stay hidden if the combined load fails.
    } finally {
      setLoadingAllCourses(false);
    }
  };

  useEffect(() => {
    if (availableSemesters.length > 0) {
      fetchAllCourses();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableSemesters.length]);

  const formatGPA = (gpa?: number, courses?: CourseGrade[]) => {
    if (courses && !hasCreditBearingCourses(courses)) return 'N/A';
    if (gpa === undefined || gpa === null) return 'N/A';
    return gpa.toFixed(2);
  };

  const semesterCredits = transcriptData
    ? transcriptData.courses.reduce((sum, course) => sum + (course.creditHours || 0), 0)
    : 0;

  return (
    <div className="ms-theme ms-app ms-app-page flex min-h-full flex-1 flex-col bg-ms-page text-ms-ink">
      <MobileTopNav title="Transcript" backButtonPath="/account" />

      <div className="mx-auto w-full max-w-[1440px] px-4 pb-10 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
        <header className="max-w-[68ch]">
          <Link to="/account" className="mb-3 hidden text-[15px] text-ms-muted hover:text-ms-ink lg:inline-block">Account</Link>
          <h1 className="ms-display text-[36px] leading-none text-ms-ink lg:text-[44px]">Unofficial Transcript</h1>
          {user && (
            <p className="mt-3 text-[17px] text-ms-ink">
              {user.firstName} {user.lastName}
              <span className="text-ms-muted"> · {user.email}</span>
            </p>
          )}
          <p className={`${ms.body} mt-2`}>
            Unofficial copy for your records. Official grades appear after your institution posts and finalizes the term.
          </p>
        </header>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 sm:max-w-md">
            <label htmlFor="transcript-semester-select" className={ms.label}>
              Reporting period
            </label>
            <select
              id="transcript-semester-select"
              value={selectedSemester ? periodValue(selectedSemester.term, selectedSemester.year) : ''}
              onChange={(e) => {
                const [term, year] = e.target.value.split('-');
                if (term && year) setSelectedSemester({ term, year: parseInt(year, 10) });
                else setSelectedSemester(null);
              }}
              className={ms.input}
            >
              <option value="">Select reporting period</option>
              {availableSemesters.map((semester) => (
                <option key={periodValue(semester.term, semester.year)} value={periodValue(semester.term, semester.year)}>
                  {semester.label || `${semester.term} ${semester.year}`}
                </option>
              ))}
            </select>
          </div>
          {selectedSemester && (
            <button
              type="button"
              disabled={reportCardLoading}
              onClick={async () => {
                setReportCardLoading(true);
                try {
                  await downloadReportCard(selectedSemester.term, selectedSemester.year);
                } catch {
                  setError('Could not download report card.');
                } finally {
                  setReportCardLoading(false);
                }
              }}
              className={ms.btnSecondary}
            >
              {reportCardLoading ? 'Preparing…' : 'Download report card'}
            </button>
          )}
        </div>

        {error && (
          <div className={`${FORM_ERROR} mt-5`} role="alert">
            <p>{error}</p>
          </div>
        )}

        {loadingAllCourses && !allCoursesData && (
          <p role="status" className="mt-8 text-[16px] text-ms-muted">
            Loading overall grades…
          </p>
        )}

        {allCoursesData && allCoursesData.courses.length > 0 && (
          <section className={`${ms.sheet} mt-8`} aria-labelledby="transcript-overall">
            <h2 id="transcript-overall" className="border-b border-ms-line px-5 py-4 text-[21px] font-semibold sm:px-6">
              Overall academic performance
            </h2>
            <div className="grid grid-cols-1 divide-y divide-ms-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <Figure
                label="CGPA"
                value={formatGPA(calculateCGPA(allCoursesData.courses), allCoursesData.courses)}
                hint="10-point scale"
              />
              <Figure
                label="Overall GPA"
                value={formatGPA(calculateOverallGPA(allCoursesData.courses), allCoursesData.courses)}
                hint="4-point scale"
              />
              <Figure label="Total credits" value={allCoursesData.totalCredits} />
            </div>
          </section>
        )}

        {!selectedSemester && availableSemesters.length === 0 && !error && (
          <p className={`${ms.body} mt-8`}>No reporting periods yet. Courses show here after you are enrolled.</p>
        )}

        {loading && (
          <p role="status" className="mt-8 text-[16px] text-ms-muted">
            Loading transcript…
          </p>
        )}

        {!loading && transcriptData && selectedSemester && (
          <section className={`${ms.sheet} mt-6`} aria-labelledby="transcript-period">
            <div className="border-b border-ms-line px-5 py-4 sm:px-6">
              <h2 id="transcript-period" className="text-[21px] font-semibold">
                {selectedSemesterLabel}
              </h2>
            </div>
            <div className="grid grid-cols-1 divide-y divide-ms-line border-b border-ms-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <Figure
                label="SGPA"
                value={formatGPA(calculateSGPA(transcriptData.courses), transcriptData.courses)}
                hint="10-point scale"
              />
              <Figure
                label="Semester GPA"
                value={formatGPA(calculateSemesterGPA(transcriptData.courses), transcriptData.courses)}
                hint="4-point scale"
              />
              <Figure label="Semester credits" value={semesterCredits} />
            </div>

            {transcriptData.courses.length === 0 ? (
              <p className="px-5 py-8 text-[16px] text-ms-muted sm:px-6">No courses found for {selectedSemesterLabel}.</p>
            ) : (
              <>
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-ms-line text-[15px] text-ms-muted">
                        <th className="px-5 py-3 font-medium sm:px-6">Course</th>
                        <th className="px-4 py-3 font-medium">Credits</th>
                        <th className="px-4 py-3 font-medium">Grade</th>
                        <th className="px-4 py-3 font-medium">Letter</th>
                        <th className="px-5 py-3 font-medium sm:px-6">Grade points</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transcriptData.courses.map((course) => (
                        <tr key={course.courseId} className="border-b border-ms-line last:border-b-0">
                          <td className="px-5 py-4 align-top sm:px-6">
                            <p className="text-[16px] font-medium text-ms-ink">{course.courseTitle}</p>
                            {(course.courseCode && course.courseCode !== course.courseTitle) || course.academicYearLabel ? (
                              <p className="mt-0.5 text-[15px] text-ms-muted">
                                {[course.courseCode !== course.courseTitle ? course.courseCode : null, course.academicYearLabel]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            ) : null}
                            {(course.gradingPeriodBreakdown || []).map((row) => (
                              <p key={row.periodId} className="mt-1 text-[15px] text-ms-muted">
                                {row.periodName}: {row.currentPercent != null ? `${row.currentPercent.toFixed(1)}%` : '—'}
                                {row.letterGrade ? ` (${row.letterGrade})` : ''}
                              </p>
                            ))}
                          </td>
                          <td className="px-4 py-4 align-top text-[16px] tabular-nums">{course.creditHours || 0}</td>
                          <td className="px-4 py-4 align-top text-[16px] tabular-nums">{course.finalGrade.toFixed(2)}%</td>
                          <td className="px-4 py-4 align-top text-[16px] font-medium">{course.letterGrade}</td>
                          <td className="px-5 py-4 align-top text-[16px] tabular-nums sm:px-6">
                            {getIndianGradePoints(course.letterGrade).toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="divide-y divide-ms-line lg:hidden">
                  {transcriptData.courses.map((course) => (
                    <li key={course.courseId} className="px-5 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[16px] font-medium text-ms-ink">{course.courseTitle}</p>
                          {course.courseCode && course.courseCode !== course.courseTitle && (
                            <p className="mt-0.5 text-[15px] text-ms-muted">{course.courseCode}</p>
                          )}
                        </div>
                        <p className="shrink-0 text-[16px] font-semibold tabular-nums">{course.letterGrade}</p>
                      </div>
                      <p className="mt-2 text-[15px] text-ms-muted">
                        {course.creditHours || 0} credits · {course.finalGrade.toFixed(2)}% ·{' '}
                        {getIndianGradePoints(course.letterGrade).toFixed(1)} grade points
                      </p>
                      {(course.gradingPeriodBreakdown || []).map((row) => (
                        <p key={row.periodId} className="mt-1 text-[15px] text-ms-muted">
                          {row.periodName}: {row.currentPercent != null ? `${row.currentPercent.toFixed(1)}%` : '—'}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
};

export default Transcript;
