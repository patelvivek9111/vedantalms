/** Same checks as utils/assignmentQuestions.js on the server. Returns the first problem, or null. */
export function questionProblem(
  questions: Array<{
    type: string;
    text: string;
    options?: Array<{ text: string; isCorrect: boolean }>;
    leftItems?: Array<{ text: string }>;
    rightItems?: Array<{ text: string }>;
  }>,
  form: { isGradedQuiz: boolean; quizSubmissionMode: string; isOfflineAssignment: boolean }
): string | null {
  if (form.isOfflineAssignment || (form.isGradedQuiz && form.quizSubmissionMode === 'paper_upload')) return null;
  if (form.isGradedQuiz && questions.length === 0) return 'Add at least one question to the quiz';
  const filled = (items?: Array<{ text: string }>) => (items || []).filter((x) => x.text?.trim());
  for (const [i, q] of questions.entries()) {
    const name = `Question ${i + 1}`;
    if (!q.text?.trim()) return `${name} has no question text`;
    if (q.type === 'multiple-choice') {
      const options = (q.options || []).filter((o) => o.text?.trim());
      if (options.length < 2) return `${name} needs at least two options`;
      if (!options.some((o) => o.isCorrect)) return `${name} has no correct answer marked`;
    }
    if (q.type === 'matching' && (!filled(q.leftItems).length || !filled(q.rightItems).length)) {
      return `${name} needs items on both sides to match`;
    }
  }
  return null;
}
