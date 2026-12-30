import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import api from '../services/api';

interface Course {
  _id: string;
  title: string;
  description: string;
  instructor: {
    _id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  students: Array<{
    _id: string;
    firstName: string;
    lastName: string;
    email: string;
  }>;
  createdAt: string;
  updatedAt: string;
  published?: boolean;
  defaultColor?: string;
  catalog?: {
    subject: string;
    description: string;
    prerequisites: string[];
    levels?: string[];
    maxStudents: number;
    creditHours?: number;
    courseCode?: string;
    enrollmentDeadline: Date;
    startDate: Date;
    endDate: Date;
    tags: string[];
    thumbnail: string;
    syllabus: string;
    allowTeacherEnrollment: boolean;
    isPublic: boolean;
  };
  semester?: {
    term: string;
    year: number;
  };
  scheduleType?: 'single_term' | 'full_year' | 'custom';
  academicYearLabel?: string | null;
  academicTermId?: string | null;
  enrollmentRequests?: any[];
  waitlist?: any[];
}

type CourseExtra = {
  academicYearLabel?: string | null;
  academicTermId?: string | null;
};

interface CourseContextType {
  courses: Course[];
  loading: boolean;
  error: string | null;
  createCourse: (
    title: string,
    description: string,
    catalogData?: any,
    semesterData?: any,
    scheduleType?: 'single_term' | 'full_year' | 'custom',
    extra?: CourseExtra
  ) => Promise<Course | null>;
  updateCourse: (
    id: string,
    title?: string,
    description?: string,
    catalogData?: any,
    semesterData?: any,
    defaultColor?: string,
    scheduleType?: 'single_term' | 'full_year' | 'custom',
    extra?: CourseExtra
  ) => Promise<void>;
  updateCourseDefaultColor: (id: string, defaultColor: string) => Promise<void>;
  deleteCourse: (id: string) => Promise<void>;
  enrollStudent: (courseId: string, studentId: string) => Promise<void>;
  unenrollStudent: (courseId: string, studentId: string) => Promise<void>;
  getCourses: () => Promise<void>;
  getCourse: (id: string) => Promise<Course>;
}

const CourseContext = createContext<CourseContextType | undefined>(undefined);

export const CourseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();

  const getCourses = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.get('/courses');
      if (response.data.success) {
        setCourses(response.data.data);
      } else {
        setError(response.data.message || 'Failed to fetch courses');
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error fetching courses');
    } finally {
      setLoading(false);
    }
  };

  const getCourse = async (id: string): Promise<Course> => {
    if (!id || id === 'undefined' || id === 'null') {
      throw new Error('Invalid course ID');
    }
    
    try {
      setLoading(true);
      setError(null);
      const response = await api.get(`/courses/${id}`);
      if (response.data.success) {
        return response.data.data;
      } else {
        throw new Error(response.data.message || 'Failed to fetch course');
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error fetching course');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const createCourse = async (
    title: string,
    description: string,
    catalogData?: any,
    semesterData?: any,
    scheduleType?: 'single_term' | 'full_year' | 'custom',
    extra?: CourseExtra
  ) => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.post('/courses', {
        title,
        description,
        catalog: catalogData,
        semester: semesterData,
        scheduleType: scheduleType || 'single_term',
        academicYearLabel: extra?.academicYearLabel ?? undefined,
        academicTermId: extra?.academicTermId || undefined,
      });
      if (response.data.success) {
        setCourses([...courses, response.data.data]);
        return response.data.data as Course;
      }
      setError(response.data.message || 'Failed to create course');
      return null;
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error creating course');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const updateCourse = async (
    id: string,
    title?: string,
    description?: string,
    catalogData?: any,
    semesterData?: any,
    defaultColor?: string,
    scheduleType?: 'single_term' | 'full_year' | 'custom',
    extra?: CourseExtra
  ) => {
    try {
      setLoading(true);
      setError(null);
      const updateData: any = {};
      if (title !== undefined) updateData.title = title;
      if (description !== undefined) updateData.description = description;
      if (catalogData !== undefined) updateData.catalog = catalogData;
      if (semesterData !== undefined) updateData.semester = semesterData;
      if (defaultColor !== undefined) updateData.defaultColor = defaultColor;
      if (scheduleType !== undefined) updateData.scheduleType = scheduleType;
      if (extra?.academicYearLabel !== undefined) {
        updateData.academicYearLabel = extra.academicYearLabel;
      }
      if (extra?.academicTermId !== undefined) {
        updateData.academicTermId = extra.academicTermId || null;
      }
      
      const response = await api.put(`/courses/${id}`, updateData);
      if (response.data.success) {
        setCourses(courses.map(course => 
          course._id === id ? response.data.data : course
        ));
      } else {
        setError(response.data.message || 'Failed to update course');
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error updating course');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const updateCourseDefaultColor = async (id: string, defaultColor: string) => {
    try {
      setError(null);
      const response = await api.put(`/courses/${id}`, { defaultColor });
      if (response.data.success) {
        setCourses((prev) =>
          prev.map((course) => (course._id === id ? response.data.data : course))
        );
      } else {
        setError(response.data.message || 'Failed to update course color');
        throw new Error(response.data.message || 'Failed to update course color');
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error updating course color');
      throw err;
    }
  };

  const deleteCourse = async (id: string) => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.delete(`/courses/${id}`);
      if (response.data.success) {
        setCourses((prev) => prev.filter((course) => course._id !== id));
      } else {
        setError(response.data.message || 'Failed to delete course');
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error deleting course');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const enrollStudent = async (courseId: string, studentId: string) => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.post(`/courses/${courseId}/enroll-teacher`, { studentId });
      if (response.data.success) {
        setCourses(courses.map(course => 
          course._id === courseId ? response.data.data : course
        ));
      } else {
        setError(response.data.message || 'Failed to enroll student');
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error enrolling student');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const unenrollStudent = async (courseId: string, studentId: string) => {
    try {
      const response = await api.post(`/courses/${courseId}/unenroll`, { studentId });
      if (response.data.success && response.data.data) {
        setCourses((prev) =>
          prev.some((c) => String(c._id) === String(courseId))
            ? prev.map((c) => (String(c._id) === String(courseId) ? response.data.data : c))
            : prev
        );
      } else if (response.data.success) {
        const refreshed = await getCourse(courseId);
        setCourses((prev) =>
          prev.some((c) => String(c._id) === String(courseId))
            ? prev.map((c) => (String(c._id) === String(courseId) ? refreshed : c))
            : prev
        );
      }
    } catch (err) {
      throw err;
    }
  };

  useEffect(() => {
    if (user?._id && user.role !== 'accountant') {
      // Fetch courses when user is authenticated (cookie or bearer)
      getCourses().catch(() => {});
    } else {
      setCourses([]);
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?._id]);

  // Ensure context value is always defined - use object literal to always return the same structure
  const contextValue: CourseContextType = {
        courses,
        loading,
        error,
        createCourse,
        updateCourse,
        updateCourseDefaultColor,
        deleteCourse,
        enrollStudent,
        unenrollStudent,
        getCourses,
        getCourse,
  };

  return (
    <CourseContext.Provider value={contextValue}>
      {children}
    </CourseContext.Provider>
  );
};

export const useCourse = () => {
  const context = useContext(CourseContext);
  if (!context) {
    // Return a default value instead of throwing to prevent crashes during transitions
    return {
      courses: [],
      loading: false,
      error: null,
      createCourse: async () => null,
      updateCourse: async () => {},
      updateCourseDefaultColor: async () => {},
      deleteCourse: async () => {},
      enrollStudent: async () => {},
      unenrollStudent: async () => {},
      getCourses: async () => {},
      getCourse: async () => { throw new Error('CourseProvider not available'); },
    } as CourseContextType;
  }
  return context;
}; 