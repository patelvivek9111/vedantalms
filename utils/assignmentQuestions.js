/**
 * Checks a teacher's questions before an assignment or quiz is saved.
 * Returns the first problem as a sentence for the teacher, or null.
 */
function questionProblem(questions, { isGradedQuiz = false, quizSubmissionMode = 'online', isOfflineAssignment = false } = {}) {
  // These two are marked by the teacher from paper, so they have no questions.
  if (isOfflineAssignment || quizSubmissionMode === 'paper_upload') return null;
  const list = Array.isArray(questions) ? questions : [];
  if (isGradedQuiz && list.length === 0) return 'Add at least one question to the quiz';

  for (let i = 0; i < list.length; i++) {
    const q = list[i] || {};
    const name = `Question ${i + 1}`;
    if (!String(q.text || '').trim()) return `${name} has no question text`;
    if (q.type === 'multiple-choice') {
      const options = (q.options || []).filter((o) => String(o?.text || '').trim());
      if (options.length < 2) return `${name} needs at least two options`;
      if (!options.some((o) => o.isCorrect)) return `${name} has no correct answer marked`;
    }
    if (q.type === 'matching') {
      const filled = (items) => (items || []).filter((x) => String(x?.text || '').trim()).length;
      if (!filled(q.leftItems) || !filled(q.rightItems)) return `${name} needs items on both sides to match`;
    }
  }
  return null;
}

/** Paper-based work has nothing to hand in online, so the online-only choices are switched off. */
function clearOnlineOnlyOptions(target) {
  if (!target.isOfflineAssignment) return target;
  target.allowStudentUploads = false;
  target.isTimedQuiz = false;
  target.quizTimeLimit = null;
  target.peerReviews = false;
  target.automaticPeerReviews = false;
  return target;
}

module.exports = { questionProblem, clearOnlineOnlyOptions };
