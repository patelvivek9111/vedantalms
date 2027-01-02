import axios, { type AxiosRequestConfig } from 'axios';
import { API_URL } from '../config';
import { withAuthCredentials } from './authToken';

const idOf = (ref: any): string | null => (ref ? String(ref._id || ref) : null);

/** The course an assignment belongs to. The server sends it along; older answers need one more call. */
export async function courseIdOfAssignment(assignment: any, config: AxiosRequestConfig = withAuthCredentials()): Promise<string | null> {
  const sent = idOf(assignment?.module?.course) || idOf(assignment?.groupSet?.course);
  if (sent) return sent;
  const groupSetId = idOf(assignment?.groupSet);
  if (groupSetId) {
    const { data } = await axios.get(`${API_URL}/api/groups/sets/id/${groupSetId}`, config);
    return idOf(data?.course);
  }
  const moduleId = idOf(assignment?.module);
  if (!moduleId) return null;
  const { data } = await axios.get(`${API_URL}/api/modules/view/${moduleId}`, config);
  return data?.success ? idOf(data.data.course) : null;
}
