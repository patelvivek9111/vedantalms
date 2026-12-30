import { describe, expect, it } from 'vitest';
import { isoToLocalInput, localDay, localInputToIso } from '../../../src/utils/localDateTime';
import { questionProblem } from '../../../src/utils/assignmentQuestions';

describe('dates typed by a teacher', () => {
  it('sends the time with its zone, and shows the same time again', () => {
    const typed = '2027-01-02T21:00';
    const sent = localInputToIso(typed);
    expect(sent).toBe(new Date(2027, 0, 2, 21, 0).toISOString());
    expect(sent.endsWith('Z')).toBe(true);
    expect(isoToLocalInput(sent)).toBe(typed);
  });

  it('leaves an empty box empty', () => {
    expect(localInputToIso('')).toBe('');
    expect(isoToLocalInput(null)).toBe('');
  });

  it('keeps the calendar day the teacher clicked', () => {
    expect(localDay(new Date(2026, 11, 15))).toBe('2026-12-15');
  });
});

describe('questionProblem', () => {
  const quiz = { isGradedQuiz: true, quizSubmissionMode: 'online', isOfflineAssignment: false };
  it('names what is missing', () => {
    expect(questionProblem([], quiz)).toMatch(/at least one question/);
    expect(questionProblem([], { ...quiz, quizSubmissionMode: 'paper_upload' })).toBeNull();
    expect(
      questionProblem(
        [{ type: 'multiple-choice', text: 'Half of 10?', options: [{ text: '5', isCorrect: false }, { text: '2', isCorrect: false }] }],
        quiz
      )
    ).toBe('Question 1 has no correct answer marked');
  });
});
