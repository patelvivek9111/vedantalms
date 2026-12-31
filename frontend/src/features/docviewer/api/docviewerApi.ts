import api from '../../../services/api';

export type DocViewerSession = {
  id: string;
  fileAssetId: string;
  submissionId: string | null;
  attempt: number;
  enableAnnotations: boolean;
  /** Staff grading: can push annotated PDF into submission feedback files */
  canAttachFeedback?: boolean;
  enrollmentType: string;
  originalName: string;
  mimeType: string;
  sourceMimeType?: string;
  converted?: boolean;
  expiresAt: string;
  documentPath: string;
  downloadPath?: string;
};

export type AttachedFeedbackFile = {
  fileAssetId: string;
  originalName: string;
  mimeType: string;
  size: number;
  category: string;
  url: string;
  path: string;
};

export type AnnotationComment = {
  id: string;
  uuid: string;
  authorId: string | null;
  body: string;
  createdAt?: string;
  /** Written by the student who handed in the work, not by staff */
  fromStudent?: boolean;
};

export type DocumentAnnotation = {
  id: string;
  uuid: string;
  type: 'point' | 'area' | 'highlight' | 'strikeout' | 'freetext' | 'draw' | string;
  page: number;
  color: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  geometry: Record<string, any>;
  text: string;
  comments: AnnotationComment[];
  submissionId: string | null;
  attempt: number;
  fileAssetId: string | null;
  createdBy: string | null;
  /** Made by the student who handed in the work, not by staff */
  fromStudent?: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export async function createDocViewerSession(input: {
  fileAssetId: string;
  submissionId?: string;
  attempt?: number;
}): Promise<DocViewerSession> {
  const res = await api.post<{ success: boolean; data: DocViewerSession }>('/docviewer/sessions', input);
  return res.data.data;
}

export async function ensureStudentAnnotationDraft(
  assignmentId: string,
  options: { newAttempt?: boolean } = {}
): Promise<{
  submissionId: string;
  annotationAttempt: number;
  annotatableAttachmentId: string;
  assignmentId: string;
}> {
  const res = await api.post<{
    success: boolean;
    data: {
      submissionId: string;
      annotationAttempt: number;
      annotatableAttachmentId: string;
      assignmentId: string;
    };
  }>('/submissions/student-annotation/draft', {
    assignmentId,
    ...(options.newAttempt ? { newAttempt: true } : {}),
  });
  return res.data.data;
}

export async function getDocViewerSession(sessionId: string): Promise<DocViewerSession> {
  const res = await api.get<{ success: boolean; data: DocViewerSession }>(`/docviewer/sessions/${sessionId}`);
  return res.data.data;
}

export async function fetchDocViewerDocumentBlob(sessionId: string): Promise<Blob> {
  const res = await api.get(`/docviewer/sessions/${sessionId}/document`, {
    responseType: 'blob',
  });
  return res.data as Blob;
}

export async function downloadAnnotatedPdf(sessionId: string): Promise<Blob> {
  const res = await api.get(`/docviewer/sessions/${sessionId}/download.pdf`, {
    responseType: 'blob',
  });
  return res.data as Blob;
}

export async function attachAnnotatedPdfToFeedback(sessionId: string): Promise<{
  fileAsset: AttachedFeedbackFile;
  submissionId: string;
  teacherFeedbackFileAssetIds: string[];
}> {
  const res = await api.post<{
    success: boolean;
    data: {
      fileAsset: AttachedFeedbackFile;
      submissionId: string;
      teacherFeedbackFileAssetIds: string[];
    };
  }>(`/docviewer/sessions/${sessionId}/attach-feedback`);
  return res.data.data;
}

export async function listAnnotations(sessionId: string): Promise<DocumentAnnotation[]> {
  const res = await api.get<{ success: boolean; data: DocumentAnnotation[] }>(
    `/docviewer/sessions/${sessionId}/annotations`
  );
  return res.data.data;
}

export async function createAnnotation(
  sessionId: string,
  body: {
    type: 'point' | 'area' | 'highlight' | 'strikeout' | 'freetext' | 'draw' | string;
    page: number;
    color: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    geometry: Record<string, any>;
    text?: string;
    uuid?: string;
  }
): Promise<DocumentAnnotation> {
  const res = await api.post<{ success: boolean; data: DocumentAnnotation }>(
    `/docviewer/sessions/${sessionId}/annotations`,
    body
  );
  return res.data.data;
}

export async function updateAnnotation(
  sessionId: string,
  aid: string,
  body: Partial<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    geometry: Record<string, any>;
    color: string;
    text: string;
    page: number;
  }>
): Promise<DocumentAnnotation> {
  const res = await api.patch<{ success: boolean; data: DocumentAnnotation }>(
    `/docviewer/sessions/${sessionId}/annotations/${aid}`,
    body
  );
  return res.data.data;
}

export async function deleteAnnotation(sessionId: string, aid: string): Promise<void> {
  await api.delete(`/docviewer/sessions/${sessionId}/annotations/${aid}`);
}

export async function addAnnotationComment(
  sessionId: string,
  aid: string,
  body: string
): Promise<DocumentAnnotation> {
  const res = await api.post<{ success: boolean; data: DocumentAnnotation }>(
    `/docviewer/sessions/${sessionId}/annotations/${aid}/comments`,
    { body }
  );
  return res.data.data;
}

export async function updateAnnotationComment(
  sessionId: string,
  aid: string,
  cid: string,
  body: string
): Promise<DocumentAnnotation> {
  const res = await api.patch<{ success: boolean; data: DocumentAnnotation }>(
    `/docviewer/sessions/${sessionId}/annotations/${aid}/comments/${cid}`,
    { body }
  );
  return res.data.data;
}
