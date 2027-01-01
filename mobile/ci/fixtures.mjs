/** Things the test needs that only the running server can make: new work to hand in, a quiz, messages, a notice. */
import { readFileSync } from 'node:fs';

const API = 'http://localhost:5055/api';
const PASSWORD = 'password123';
const DAY = 86_400_000;
export const STUDENT = 'vikram.desai@student.demo.vidyalms.com';
const CLASSMATE = 'ananya.iyer@student.demo.vidyalms.com';

async function call(token, method, path, body) {
  const form = body instanceof FormData;
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(!form && { 'Content-Type': 'application/json' }) },
    body: form ? body : body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(data).slice(0, 300)}`);
  return data.data ?? data;
}

const signIn = (email) => call(null, 'POST', '/auth/login', { email, password: PASSWORD });

async function assignment(teacher, moduleId, fields, questions) {
  const form = new FormData();
  const all = {
    moduleId,
    description: 'Made for the app test.',
    availableFrom: new Date(Date.now() - DAY).toISOString(),
    dueDate: new Date(Date.now() + 30 * DAY).toISOString(),
    ...fields,
    questions: JSON.stringify(questions),
  };
  for (const [key, value] of Object.entries(all)) form.append(key, String(value));
  const { _id } = await call(teacher, 'POST', '/assignments', form);
  await call(teacher, 'PATCH', `/assignments/${_id}/publish`);
  return _id;
}

export async function makeFixtures() {
  const env = readFileSync(new URL('../../e2e/.env.local', import.meta.url), 'utf8');
  const courseId = env.match(/E2E_MATH_COURSE_ID=(\w+)/)[1];
  const threadId = env.match(/E2E_RATIONAL_THREAD_ID=(\w+)/)[1];
  const teacher = (await signIn('teacher@vidyalms.com')).token;
  const classmate = (await signIn(CLASSMATE)).token;
  const student = await signIn(STUDENT);

  const modules = await call(teacher, 'GET', `/courses/${courseId}/modules`);
  const moduleId = modules[0]._id;
  const view = await call(teacher, 'GET', `/modules/view/${moduleId}`);
  if (!view.published) await call(teacher, 'PATCH', `/modules/${moduleId}/publish`);

  const homeworkId = await assignment(
    teacher,
    moduleId,
    { title: 'Plant cell drawing', totalPoints: 20, allowStudentUploads: true, gradeReleaseMode: 'manual' },
    [{ type: 'text', text: 'Describe what you drew.', points: 20 }]
  );
  const option = (text, isCorrect = false) => ({ text, isCorrect });
  const quizId = await assignment(
    teacher,
    moduleId,
    {
      title: 'Quick sums quiz', totalPoints: 20, isGradedQuiz: true, isTimedQuiz: true, quizTimeLimit: 15, displayMode: 'scrollable',
      showCorrectAnswers: true, gradeReleaseMode: 'immediate', defaultGradeHidden: false,
    },
    [
      { type: 'multiple-choice', text: 'What is 2 + 2?', points: 10, options: [option('3'), option('4', true), option('5')] },
      { type: 'multiple-choice', text: 'What is 3 + 3?', points: 10, options: [option('5'), option('6', true), option('7')] },
    ]
  );

  const conversation = await call(classmate, 'POST', '/inbox/conversations', {
    subject: 'Lab notes',
    participantIds: [student.user._id || student.user.id],
    body: 'Can you share your lab notes?',
    course: courseId,
  });
  const notice = await call(teacher, 'POST', '/sis/circulars', {
    title: 'Parents meeting on Saturday',
    body: 'Please come to room 12 at 10 in the morning.',
    scope: 'classes',
    classGroupIds: (await call(teacher, 'GET', '/sis/attendance/my-classes')).map?.((c) => c._id) ?? [],
  });
  await call(teacher, 'POST', `/sis/circulars/${notice._id}/send`, {});
  return { courseId, threadId, homeworkId, quizId, conversationId: (conversation.conversation ?? conversation)._id };
}
