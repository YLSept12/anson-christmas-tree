import {
  MAX_PER_DEVICE,
  type PublicQuizQuestion,
  type QuizSubmitResponse,
} from '@anson-tree/shared';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { fetchQuiz, submitQuiz } from '../core/api.js';
import {
  activeSheet,
  closeSheet,
  getMusic,
  getScene,
  openSheet,
  refreshVisitorMe,
  uiTick,
  visitorMe,
} from '../core/store.js';
import { Sheet } from '../ui/Sheet.js';

export function QuizSheet() {
  const isOpen = activeSheet.value === 'quiz';
  const [questions, setQuestions] = useState<readonly PublicQuizQuestion[]>([]);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<QuizSubmitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQuiz = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    setResult(null);
    setIdx(0);
    setAnswers({});
    try {
      const data = await fetchQuiz(signal);
      setQuestions(data.questions);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : '题目没加载出来，检查一下网络再试。');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    void loadQuiz(controller.signal);
    return () => controller.abort();
  }, [isOpen, loadQuiz]);

  if (!isOpen) return null;

  const currentQuestion = questions[idx];
  const progressValue = result ? questions.length : idx;

  const handlePickOption = (questionId: string, optionId: string) => {
    if (submitting) return;
    uiTick(76, 0.12);
    const nextAnswers = { ...answers, [questionId]: optionId };
    setAnswers(nextAnswers);

    setTimeout(() => {
      if (activeSheet.value !== 'quiz') return;
      if (idx < questions.length - 1) {
        setIdx(idx + 1);
      } else {
        setSubmitting(true);
        setError(null);
        void submitQuiz(nextAnswers)
          .then(async (res) => {
            setResult(res);
            await refreshVisitorMe();
            if (res.passed) {
              getScene()?.sparkleAt(0, 0.85, 0.6);
              const music = getMusic();
              if (music?.ctx && !music.muted) {
                music.chimeGliss(music.ctx.currentTime);
              }
            }
          })
          .catch((err) => {
            setError(err instanceof Error ? err.message : '网络开小差了，检查一下再试。');
          })
          .finally(() => {
            setSubmitting(false);
          });
      }
    }, 220);
  };

  const hasQuota = (visitorMe.value?.remainingQuota.ornaments ?? 1) > 0;
  const canGoDecorate = Boolean(hasQuota && (result?.passed || visitorMe.value?.canDecorate));

  return (
    <Sheet
      id="quizPanel"
      ariaLabel="答题"
      title="关于树主人的小测验"
      titleIcon="book"
      onClose={closeSheet}
    >
      {!result ? (
        <div id="quizBody">
          <progress
            id="quizProgressBar"
            class="quiz-progress-native"
            max={Math.max(1, questions.length)}
            value={progressValue}
          />
          <p id="quizProgressText" class="quiz-progress-text">
            {loading
              ? '正在出题…'
              : submitting
                ? '正在判卷…'
                : questions.length > 0
                  ? `第 ${idx + 1} / ${questions.length} 题`
                  : ''}
          </p>
          {currentQuestion && !submitting ? (
            <>
              <p id="quizQuestion" class="quiz-question">
                {currentQuestion.text}
              </p>
              <div id="quizOptions" class="quiz-options">
                {currentQuestion.options.map((opt) => {
                  const picked = answers[currentQuestion.id] === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      class={picked ? 'quiz-option picked' : 'quiz-option'}
                      onClick={() => handlePickOption(currentQuestion.id, opt.id)}
                    >
                      {opt.text}
                    </button>
                  );
                })}
              </div>
            </>
          ) : null}
        </div>
      ) : (
        <div id="quizResult">
          <div class="quiz-score" id="quizScore">
            {result.score}
            <small> / {result.total} 题</small>
          </div>
          <p id="quizResultText" class="quiz-result-text">
            {result.passed
              ? hasQuota
                ? `答对 ${result.score} 题，可挂${result.tierLabel ?? '下层'}${result.score >= 10 ? ' · 就在树顶星星旁' : ''}`
                : `答对 ${result.score} 题！每个人最多挂 ${MAX_PER_DEVICE} 个装饰，你的已经挂满啦。`
              : `答对 ${result.score} 题，还差一点。答对 ${result.passScore} 题以上才能挂装饰，再试一次吧。`}
          </p>
          <div class="sheet-actions">
            <button
              id="quizRetryBtn"
              class="btn btn-ghost"
              type="button"
              onClick={() => void loadQuiz()}
            >
              再答一次
            </button>
            {canGoDecorate ? (
              <button
                id="quizGoBtn"
                class="btn btn-primary"
                type="button"
                onClick={() => openSheet('decorate')}
              >
                去装饰圣诞树
              </button>
            ) : null}
          </div>
        </div>
      )}
      {error ? (
        <p id="quizError" class="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </Sheet>
  );
}
