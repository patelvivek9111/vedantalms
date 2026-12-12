import api from './api';

export type StudentViewSessionPayload = {
  id?: string;
  courseId: string;
  active: boolean;
  enteredAt?: string;
  leftAt?: string;
  testStudentUserId?: string;
  instructorUserId?: string;
  bannerText?: string;
  sessionId?: string;
};

export type EnterStudentViewResponse = {
  token: string;
  session: StudentViewSessionPayload;
  testStudent: {
    _id: string;
    firstName: string;
    lastName: string;
    email: string;
    isTestStudent: boolean;
  };
  enrollmentId?: string;
};

export type LeaveStudentViewResponse = {
  token: string;
  session: StudentViewSessionPayload;
  instructor: {
    _id: string;
    firstName: string;
    lastName: string;
    email: string;
    role: string;
  };
};

export async function getStudentViewStatus(courseId: string) {
  const res = await api.get<{ success: boolean; data: StudentViewSessionPayload }>(
    `/courses/${courseId}/student_view`
  );
  return res.data.data;
}

export async function enterStudentView(courseId: string) {
  const res = await api.post<{ success: boolean; data: EnterStudentViewResponse }>(
    `/courses/${courseId}/student_view`
  );
  return res.data.data;
}

export async function leaveStudentView(courseId: string) {
  const res = await api.delete<{ success: boolean; data: LeaveStudentViewResponse }>(
    `/courses/${courseId}/student_view`
  );
  return res.data.data;
}

export type ResetTestStudentResponse = {
  courseId: string;
  testStudentUserId: string | null;
  wiped: Record<string, number>;
  skipped?: { discussions?: boolean; reason?: string };
};

export async function resetTestStudent(courseId: string) {
  const res = await api.post<{ success: boolean; data: ResetTestStudentResponse }>(
    `/courses/${courseId}/test_student/reset`
  );
  return res.data.data;
}
