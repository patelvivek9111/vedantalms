import axios from 'axios';
import { getMemoryAuthToken } from '../utils/authToken';

const API_URL = import.meta.env.VITE_API_URL || '';

function authHeaders() {
  return { Authorization: `Bearer ${getMemoryAuthToken()}` };
}

export type PeerReviewAllocation = {
  _id: string;
  assignment: string;
  assessor: { _id: string; firstName?: string; lastName?: string; email?: string; anonymous?: boolean } | string;
  user: { _id: string; firstName?: string; lastName?: string; email?: string; anonymous?: boolean } | string;
  submission:
    | {
        _id: string;
        student?: string;
        submittedAt?: string;
        submissionText?: string;
        files?: Array<string | Record<string, unknown>>;
        fileAssets?: Array<string | Record<string, unknown>>;
        clientFiles?: Array<Record<string, unknown>>;
        answers?: Record<string, unknown>;
      }
    | string;
  workflowState: 'assigned' | 'completed';
  completedAt?: string | null;
  comments?: { _id?: string; author: string; body: string; createdAt: string }[];
  rubricAssessment?: Record<string, unknown>;
};

/** A finished review of the student's own work. */
export type ReceivedPeerReview = {
  _id: string;
  reviewer: string;
  completedAt?: string | null;
  comments: { body: string; createdAt: string }[];
  rubricAssessment?: Record<string, unknown> | null;
};

export type ReviewedQuestion = { text: string; type: string; leftItems: string[] };

export async function fetchPeerReviews(assignmentId: string) {
  const res = await axios.get(`${API_URL}/api/assignments/${assignmentId}/peer_reviews`, {
    headers: authHeaders(),
  });
  return res.data.data;
}

export async function createPeerReview(
  assignmentId: string,
  payload: { assessorId: string; userId: string }
) {
  const res = await axios.post(`${API_URL}/api/assignments/${assignmentId}/peer_reviews`, payload, {
    headers: authHeaders(),
  });
  return res.data.data as PeerReviewAllocation;
}

export async function deletePeerReview(assignmentId: string, prid: string) {
  const res = await axios.delete(`${API_URL}/api/assignments/${assignmentId}/peer_reviews/${prid}`, {
    headers: authHeaders(),
  });
  return res.data.data;
}

export async function autoAssignPeerReviews(assignmentId: string, force = false) {
  const res = await axios.post(
    `${API_URL}/api/assignments/${assignmentId}/peer_reviews/auto`,
    { force },
    { headers: authHeaders() }
  );
  return res.data.data;
}

export async function fetchMyPeerReviews(assignmentId: string) {
  const res = await axios.get(`${API_URL}/api/assignments/${assignmentId}/peer_reviews/mine`, {
    headers: authHeaders(),
  });
  return res.data.data;
}

export async function fetchPeerReviewDetail(assignmentId: string, prid: string) {
  const res = await axios.get(`${API_URL}/api/assignments/${assignmentId}/peer_reviews/${prid}`, {
    headers: authHeaders(),
  });
  return res.data.data;
}

export async function addPeerReviewComment(assignmentId: string, prid: string, body: string) {
  const res = await axios.post(
    `${API_URL}/api/assignments/${assignmentId}/peer_reviews/${prid}/comments`,
    { body },
    { headers: authHeaders() }
  );
  return res.data.data as PeerReviewAllocation;
}

export async function savePeerReviewRubric(
  assignmentId: string,
  prid: string,
  rubricAssessment: Record<string, unknown>
) {
  const res = await axios.put(
    `${API_URL}/api/assignments/${assignmentId}/peer_reviews/${prid}/rubric`,
    { rubricAssessment },
    { headers: authHeaders() }
  );
  return res.data.data as PeerReviewAllocation;
}

export function displayName(
  person: PeerReviewAllocation['user'] | PeerReviewAllocation['assessor'] | undefined
): string {
  if (!person) return 'Unknown';
  if (typeof person === 'string') return person;
  if (person.anonymous) return `${person.firstName || 'Anonymous'} ${person.lastName || ''}`.trim();
  return `${person.firstName || ''} ${person.lastName || ''}`.trim() || person.email || 'Student';
}
