import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, ArrowUp, ArrowDown, Save } from 'lucide-react';
import { quizwaveService, Quiz, QuizQuestion, CreateQuizData } from '../../services/quizwaveService';
import '../../styles/msTheme.css';

const QUIZ_FIELD =
  'w-full rounded-md border border-ms-line bg-ms-page px-3.5 py-2.5 text-[16px] text-ms-ink outline-none placeholder:text-ms-muted/80 focus:border-ms-accent focus:ring-1 focus:ring-ms-accent';

interface QuizBuilderProps {
  courseId: string;
  quiz?: Quiz | null;
  onClose: () => void;
}

const QuizBuilder: React.FC<QuizBuilderProps> = ({ courseId, quiz, onClose }) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [settings, setSettings] = useState({
    showLeaderboard: true,
    showCorrectAnswer: true,
    maxSessionDuration: 120
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (quiz) {
      setTitle(quiz.title);
      setDescription(quiz.description || '');
      setQuestions(quiz.questions);
      setSettings({ ...settings, ...quiz.settings });
    }
  }, [quiz]);

  const addQuestion = (type: 'multiple-choice' | 'true-false') => {
    const newQuestion: QuizQuestion = {
      questionText: '',
      questionType: type,
      options: type === 'true-false'
        ? [
            { text: 'True', isCorrect: false },
            { text: 'False', isCorrect: false }
          ]
        : [
            { text: '', isCorrect: false },
            { text: '', isCorrect: false },
            { text: '', isCorrect: false },
            { text: '', isCorrect: false }
          ],
      timeLimit: 30,
      order: questions.length
    };
    setQuestions([...questions, newQuestion]);
  };

  const updateQuestion = (index: number, updates: Partial<QuizQuestion>) => {
    const updated = [...questions];
    updated[index] = { ...updated[index], ...updates };
    setQuestions(updated);
  };

  const updateOption = (questionIndex: number, optionIndex: number, text: string) => {
    const updated = [...questions];
    updated[questionIndex].options[optionIndex].text = text;
    setQuestions(updated);
  };

  const setCorrectAnswer = (questionIndex: number, optionIndex: number) => {
    const updated = [...questions];
    const question = updated[questionIndex];
    
    // For multiple-choice, only one correct answer
    if (question.questionType === 'multiple-choice') {
      question.options.forEach((opt, idx) => {
        opt.isCorrect = idx === optionIndex;
      });
    } else {
      // For true/false, toggle
      question.options[optionIndex].isCorrect = !question.options[optionIndex].isCorrect;
      // Ensure only one is correct
      if (question.options[optionIndex].isCorrect) {
        question.options[1 - optionIndex].isCorrect = false;
      }
    }
    
    setQuestions(updated);
  };

  const removeQuestion = (index: number) => {
    setQuestions(questions.filter((_, i) => i !== index));
  };

  const moveQuestion = (index: number, direction: 'up' | 'down') => {
    if (
      (direction === 'up' && index === 0) ||
      (direction === 'down' && index === questions.length - 1)
    ) {
      return;
    }

    const updated = [...questions];
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    [updated[index], updated[newIndex]] = [updated[newIndex], updated[index]];
    setQuestions(updated);
  };

  const handleSave = async () => {
    if (!courseId || courseId.trim() === '') {
      alert('Error: Course ID is missing. Please refresh the page and try again.');
      return;
    }

    if (!title.trim()) {
      alert('Please enter a quiz title');
      return;
    }

    if (questions.length === 0) {
      alert('Please add at least one question');
      return;
    }

    // Validate questions
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.questionText.trim()) {
        alert(`Question ${i + 1} text is required`);
        return;
      }

      const correctCount = q.options.filter(opt => opt.isCorrect).length;
      if (correctCount !== 1) {
        alert(`Question ${i + 1} must have exactly one correct answer`);
        return;
      }

      if (q.questionType === 'multiple-choice') {
        const emptyOptions = q.options.filter(opt => !opt.text.trim());
        if (emptyOptions.length > 0) {
          alert(`Question ${i + 1} has empty options`);
          return;
        }
      }
    }

    try {
      setSaving(true);
      const data: CreateQuizData = {
        title: title.trim(),
        description: description.trim() || undefined,
        questions: questions.map((q, idx) => ({
          ...q,
          order: idx
        })),
        settings
      };

      if (quiz) {
        await quizwaveService.updateQuiz(quiz._id, data);
      } else {
        await quizwaveService.createQuiz(courseId, data);
      }

      onClose();
    } catch (error: any) {
      let errorMessage = 'Error saving quiz';
      
      if (error.response?.data) {
        const data = error.response.data;
        if (data.errors && Array.isArray(data.errors) && data.errors.length > 0) {
          // Handle validation errors array
          errorMessage = data.errors.map((err: any) => err.msg || err.message || err).join('\n');
        } else if (data.message) {
          errorMessage = data.message;
        } else if (data.error) {
          errorMessage = data.error;
        }
      } else if (error.message) {
        errorMessage = error.message;
      }
      
      alert(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ms-theme ms-app min-h-screen overflow-x-hidden bg-ms-page p-2 text-ms-ink sm:p-4 lg:p-6">
      <div className="max-w-4xl mx-auto">
        <div className="overflow-x-hidden rounded-lg border border-ms-line bg-ms-page p-3 sm:p-4 lg:p-6">
          <div className="flex justify-between items-center mb-4 sm:mb-6">
            <h2 className="ms-display text-[28px] sm:text-[32px]">
              {quiz ? 'Edit Quiz' : 'Create New Quiz'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center rounded-md text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink"
              aria-label="Close quiz builder"
            >
              <X className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
          </div>

          {/* Basic Info */}
          <div className="mb-4 sm:mb-6">
            <label className="mb-2 block text-[15px] font-medium text-ms-ink">
              Quiz Title *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={QUIZ_FIELD}
              placeholder="Enter quiz title"
            />
          </div>

          <div className="mb-4 sm:mb-6">
            <label className="mb-2 block text-[15px] font-medium text-ms-ink">
              Description
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={QUIZ_FIELD}
              rows={3}
              placeholder="Enter quiz description (optional)"
            />
          </div>

          {/* Settings */}
          <div className="mb-4 border-t border-ms-line pt-4 sm:mb-6">
            <h3 className="mb-3 text-[18px] font-semibold text-ms-ink">Settings</h3>
            <div className="space-y-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={settings.showLeaderboard}
                  onChange={(e) => setSettings({ ...settings, showLeaderboard: e.target.checked })}
                  className="rounded border-ms-line text-ms-accent"
                />
                <span className="text-[16px] text-ms-ink">Show leaderboard</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={settings.showCorrectAnswer}
                  onChange={(e) => setSettings({ ...settings, showCorrectAnswer: e.target.checked })}
                  className="rounded border-ms-line text-ms-accent"
                />
                <span className="text-[16px] text-ms-ink">Show correct answer after each question</span>
              </label>
            </div>
          </div>

          {/* Questions */}
          <div className="mb-4 sm:mb-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-2 mb-4">
              <h3 className="text-[18px] font-semibold text-ms-ink">
                Questions ({questions.length})
              </h3>
              <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                <button
                  onClick={() => addQuestion('multiple-choice')}
                  className="flex flex-1 items-center justify-center gap-2 rounded-md border border-ms-line px-3 py-2 text-[16px] font-medium text-ms-ink transition-colors hover:bg-ms-sunk sm:flex-none sm:px-4"
                >
                  <Plus className="w-3 h-3 sm:w-4 sm:h-4" />
                  Multiple Choice
                </button>
                <button
                  onClick={() => addQuestion('true-false')}
                  className="flex flex-1 items-center justify-center gap-2 rounded-md border border-ms-line px-3 py-2 text-[16px] font-medium text-ms-ink transition-colors hover:bg-ms-sunk sm:flex-none sm:px-4"
                >
                  <Plus className="w-3 h-3 sm:w-4 sm:h-4" />
                  True/False
                </button>
              </div>
            </div>

            {questions.length === 0 ? (
              <div className="py-8 text-center text-[16px] text-ms-muted">
                No questions yet. Add your first question above.
              </div>
            ) : (
              <div className="space-y-3 sm:space-y-4">
                {questions.map((question, qIndex) => (
                  <div
                    key={qIndex}
                    className="border-t border-ms-line pt-4"
                  >
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-3">
                      <span className="text-[15px] font-medium text-ms-ink">
                        Question {qIndex + 1} ({question.questionType})
                      </span>
                      <div className="flex gap-2">
                        <button
                          onClick={() => moveQuestion(qIndex, 'up')}
                          disabled={qIndex === 0}
                          className="text-ms-muted hover:text-ms-ink disabled:opacity-50"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => moveQuestion(qIndex, 'down')}
                          disabled={qIndex === questions.length - 1}
                          className="text-ms-muted hover:text-ms-ink disabled:opacity-50"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => removeQuestion(qIndex)}
                          className="text-red-700 hover:text-red-800"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={question.questionText}
                      onChange={(e) => updateQuestion(qIndex, { questionText: e.target.value })}
                      className={`${QUIZ_FIELD} mb-3`}
                      placeholder="Enter question text"
                    />

                    <div className="mb-3">
                      <label className="mb-1 block text-[15px] text-ms-muted">
                        Time Limit (seconds)
                      </label>
                      <input
                        type="number"
                        min="5"
                        max="300"
                        value={question.timeLimit}
                        onChange={(e) => updateQuestion(qIndex, { timeLimit: parseInt(e.target.value) || 30 })}
                        className={QUIZ_FIELD}
                      />
                    </div>

                    <div className="space-y-2 overflow-x-hidden">
                      <label className="mb-2 block text-[15px] font-medium text-ms-ink">
                        Options (click to mark correct answer)
                      </label>
                      {question.options.map((option, oIndex) => (
                        <div key={oIndex} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <button
                            onClick={() => setCorrectAnswer(qIndex, oIndex)}
                            className={`flex-1 min-w-0 rounded-md border px-3 py-2 transition-colors ${
                              option.isCorrect
                                ? 'border-ms-accent bg-ms-sunk'
                                : 'border-ms-line bg-ms-page'
                            }`}
                          >
                            <input
                              type="text"
                              value={option.text}
                              onChange={(e) => updateOption(qIndex, oIndex, e.target.value)}
                              className="w-full bg-transparent text-[16px] text-ms-ink outline-none"
                              placeholder={`Option ${oIndex + 1}`}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </button>
                          {option.isCorrect && (
                            <span className="flex-shrink-0 text-center text-[15px] font-medium text-ms-accent sm:text-left">
                              ✓ Correct
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row justify-end gap-2 sm:gap-3">
            <button
              onClick={onClose}
              className="w-full rounded-md border border-ms-line px-4 py-2.5 text-[16px] font-medium text-ms-ink hover:bg-ms-sunk sm:w-auto sm:px-6"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-ms-accent px-4 py-2.5 text-[16px] font-semibold text-ms-on-accent transition-colors hover:bg-ms-accent-hover disabled:opacity-50 sm:w-auto sm:px-6"
            >
              <Save className="w-3 h-3 sm:w-4 sm:h-4" />
              {saving ? 'Saving...' : 'Save Quiz'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default QuizBuilder;









