const { permissionRole } = require('./roles');

/** Question copy with nothing in it that says which answer is right. */
function hideQuestionAnswers(question) {
  const out = { ...question };
  if (Array.isArray(out.options)) {
    out.options = out.options.map((option) => {
      const { isCorrect, ...rest } = option;
      return rest;
    });
  }
  // A matching pair shares one id, and both lists are saved in the same order.
  if (Array.isArray(out.rightItems)) {
    out.rightItems = out.rightItems
      .map((item) => ({ text: item.text }))
      .sort((a, b) => String(a.text).localeCompare(String(b.text)));
  }
  return out;
}

function hideAnswerKeys(value, allowed) {
  if (Array.isArray(value)) return value.map((item) => hideAnswerKeys(item, allowed));
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    out[key] =
      key === 'questions' && Array.isArray(child) && !allowed.has(String(value._id))
        ? child.map((q) => (q && typeof q === 'object' ? hideQuestionAnswers(q) : q))
        : hideAnswerKeys(child, allowed);
  }
  return out;
}

/** Let this response carry the answers of one assignment (the student has handed it in). */
function allowAnswerKey(res, assignmentId) {
  if (!res.locals) return;
  res.locals.answerKeyFor = res.locals.answerKeyFor || new Set();
  res.locals.answerKeyFor.add(String(assignmentId));
}

/**
 * Students never receive quiz answers unless a handler allows it for that assignment.
 * Done on the response so a list, planner or grades route can't leak them by accident.
 * QuizWave games have their own shape and rules.
 */
function guardAnswerKeys(req, res) {
  if (!res || typeof res.json !== 'function' || !res.locals || res.locals.answerKeyGuarded) return;
  if (!req.isStudentView && permissionRole(req.user) !== 'student') return;
  if (String(req.originalUrl || '').startsWith('/api/quizwave')) return;
  res.locals.answerKeyGuarded = true;
  const json = res.json.bind(res);
  res.json = (body) => {
    if (!body || typeof body !== 'object') return json(body);
    const text = JSON.stringify(body);
    if (!text || !(text.includes('"isCorrect"') || text.includes('"rightItems"'))) return json(body);
    return json(hideAnswerKeys(JSON.parse(text), res.locals.answerKeyFor || new Set()));
  };
}

module.exports = { hideAnswerKeys, allowAnswerKey, guardAnswerKeys };
