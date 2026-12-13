import { useEffect } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { motion } from "motion/react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  FlaskConical,
  SkipForward,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { QuizHeader } from "@/components/quiz/quiz-header";
import { QuestionCard } from "@/components/quiz/question-card";
import { ResultsView } from "@/components/quiz/results-view";
import { useQuizAttempt } from "@/components/quiz/use-quiz-attempt";
import { GuestQuizPreview } from "@/components/quiz/guest-preview";
import { useGuest } from "@/hooks/use-guest";
import { getPublicQuizSamples } from "@/lib/discovery-seo";
import { GUEST_LIMITS } from "@/lib/guest";
import { recordGuestTopicSession } from "@/lib/guest-activity";
import { supabase } from "@/integrations/supabase/client";
import type { Option, Question } from "@/components/quiz/types";

export const Route = createFileRoute("/quizzes/$quizId")({
  loader: async ({ params, context: { queryClient } }) => {
    // Concurrently fetch quiz, questions, and options on link hover/intent for instant transitions
    const [quiz, questions, options] = await Promise.all([
      queryClient.ensureQueryData({
        queryKey: ["public-quiz", params.quizId],
        queryFn: async () => {
          const { data, error } = await supabase
            .from("quizzes")
            .select("*")
            .eq("id", params.quizId)
            .is("deleted_at", null)
            .maybeSingle();
          if (error) throw error;
          if (!data || data.status !== "published") throw notFound();
          return data;
        },
      }),
      queryClient.ensureQueryData({
        queryKey: ["public-quiz-questions", params.quizId],
        queryFn: async () => {
          const { data, error } = await supabase
            .from("quiz_questions")
            .select("*")
            .eq("quiz_id", params.quizId)
            .order("order_index");
          if (error) throw error;
          return (data ?? []) as Question[];
        },
      }),
      queryClient.ensureQueryData({
        queryKey: ["public-quiz-options", params.quizId],
        queryFn: async () => {
          const { data, error } = await supabase.rpc("get_quiz_options", { _quiz_id: params.quizId });
          if (error) throw error;
          return (data ?? []) as Option[];
        },
      }).catch((): Option[] => []),
    ]);
    return {
      quiz,
      hasQuestions: questions.length > 0,
      samples: getPublicQuizSamples(quiz.is_public === true, questions, options),
    };
  },
  head: ({ loaderData, params }) => {
    const quiz = loaderData?.quiz;
    const isIndexable = quiz?.is_public === true && loaderData?.hasQuestions === true;
    const url = `https://www.xrounder.in/quizzes/${params.quizId}`;
    const rawQuizTitle = quiz?.title?.trim() || "";
    const hasQuizWord = /quiz|mcq|practice\s+test|mock/i.test(rawQuizTitle);
    const quizSuffix = hasQuizWord ? "" : " — Online MCQ Practice Quiz";
    const title = quiz
      ? `${rawQuizTitle}${quizSuffix} · XRounder`
      : "MCQ Practice Quiz · XRounder";
    const description = quiz?.description
      ? quiz.description
      : quiz
        ? `Practice ${rawQuizTitle} online on XRounder. Timed multiple-choice questions with instant evaluation, score breakdowns, and topic explanations.`
        : "Take an interactive semester MCQ practice quiz with instant feedback, explanations, and performance analytics.";

    return {
      meta: [
        { title },
        ...(!isIndexable ? [{ name: "robots", content: "noindex, follow" }] : []),
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: url },
        { property: "og:type", content: "website" },
        { property: "og:image", content: "https://www.xrounder.in/xrounder-share.jpg" },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: "https://www.xrounder.in/xrounder-share.jpg" },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "BreadcrumbList",
                itemListElement: [
                  {
                    "@type": "ListItem",
                    position: 1,
                    name: "Home",
                    item: "https://www.xrounder.in/",
                  },
                  {
                    "@type": "ListItem",
                    position: 2,
                    name: "Mock Tests & Quizzes",
                    item: "https://www.xrounder.in/mock-test",
                  },
                  {
                    "@type": "ListItem",
                    position: 3,
                    name: quiz?.title ?? "Practice Quiz",
                    item: url,
                  },
                ],
              },
              ...(quiz && isIndexable
                ? [
                    {
                      "@type": "Quiz",
                      name: quiz.title,
                      description: description,
                      url: url,
                      educationalLevel: "Higher Education",
                      provider: {
                        "@type": "EducationalOrganization",
                        name: "XRounder",
                        url: "https://www.xrounder.in/",
                      },
                    },
                  ]
                : []),
            ],
          }),
        },
      ],
    };
  },
  component: QuizPage,
});

function QuizPage() {
  const { quizId } = Route.useParams();
  const { samples } = Route.useLoaderData();
  const { isGuest, startGuestMode } = useGuest();
  const {
    user,
    quizQ,
    contextQ,
    myAttemptsQ,
    questions,
    total,
    current,
    optionsByQ,
    stats,
    activeAttempt,
    answers,
    selection,
    feedback,
    grading,
    currentIdx,
    result,
    instantFeedback,
    elapsed,
    remainingSec,
    progressPct,
    answeredCurrent,
    combo,
    openAttempt,
    startMutation,
    submitMutation,
    selectOption,
    skipQuestion,
    goNext,
    goPrev,
    finish,
    gradeNow,
  } = useQuizAttempt(quizId);

  // One practice session per visit — a second session on the same quiz is a retest.
  useEffect(() => {
    if (!quizQ.data?.id) return;
    recordGuestTopicSession({
      quizId: quizQ.data.id,
      quizTitle: quizQ.data.title,
      subjectTitle: contextQ.data?.subject ?? null,
      unitTitle: contextQ.data?.unitTitle ?? null,
    });
  }, [quizQ.data?.id, quizQ.data?.title, contextQ.data?.subject, contextQ.data?.unitTitle]);

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />

      {activeAttempt && quizQ.data && (
        <QuizHeader
          subject={contextQ.data?.subject}
          unitLabel={contextQ.data?.unitLabel}
          quizTitle={quizQ.data.title}
          currentIdx={currentIdx}
          total={total}
          correct={stats.correct}
          wrong={stats.wrong}
          remainingSec={remainingSec}
          elapsed={elapsed}
          progressPct={progressPct}
          combo={combo}
        />
      )}

      <main className="mx-auto max-w-3xl px-4 py-8 pb-36 sm:px-6 sm:py-10">
        {!activeAttempt && !result && (
          <Link
            to="/courses"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> All courses
          </Link>
        )}

        {!activeAttempt && !result && quizQ.data && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
          >
            <header className="relative overflow-hidden mt-6 rounded-xl border border-border bg-card p-6 shadow-2xs sm:p-8">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-accent">
                <FlaskConical className="h-4 w-4 text-accent" />
                {[contextQ.data?.subject, contextQ.data?.unitLabel].filter(Boolean).join(" · ") ||
                  "Practice quiz"}
              </div>
              <h1 className="mt-3 font-display text-3xl font-normal tracking-tight text-foreground">
                {quizQ.data.title}
              </h1>
              {quizQ.data.description && (
                <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                  {quizQ.data.description}
                </p>
              )}
              <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="outline" className="rounded-full font-mono">
                  {total} questions
                </Badge>
                <Badge variant="outline" className="rounded-full font-mono">
                  Pass {quizQ.data.passing_pct}%
                </Badge>
                {quizQ.data.time_limit_minutes && (
                  <Badge variant="outline" className="rounded-full font-mono">
                    <Clock className="mr-1 h-3 w-3" />
                    {quizQ.data.time_limit_minutes} min
                  </Badge>
                )}
              </div>

              {!user ? (
                <div className="mt-6 rounded-xl border border-border bg-surface p-5 text-center">
                  <p className="text-muted-foreground text-sm">
                    {isGuest
                      ? `You can preview ${GUEST_LIMITS.mcqPerQuiz} questions as a guest. Sign in to take the full quiz and track results.`
                      : "Sign in to take this quiz and track your results."}
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <Button
                      asChild
                      className="btn-cta rounded-full px-6 font-medium shadow-soft-xs"
                    >
                      <Link to="/auth">Sign in</Link>
                    </Button>
                    {!isGuest && (
                      <Button
                        variant="outline"
                        className="rounded-full px-5 font-medium"
                        onClick={() => startGuestMode()}
                      >
                        Preview as guest
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {quizQ.data.instructions && (
                    <div className="mt-6 whitespace-pre-wrap rounded-xl border border-border bg-surface p-5 text-sm text-muted-foreground">
                      {quizQ.data.instructions}
                    </div>
                  )}
                  <Button
                    size="lg"
                    className="btn-cta mt-6 rounded-full px-8 font-medium shadow-soft-xs"
                    onClick={() => startMutation.mutate()}
                    disabled={startMutation.isPending || total === 0}
                  >
                    {startMutation.isPending
                      ? openAttempt
                        ? "Resuming…"
                        : "Starting…"
                      : openAttempt
                        ? "Resume quiz"
                        : "Start quiz"}
                  </Button>
                </>
              )}
            </header>

            {samples.length > 0 && (
              <section className="mt-6 space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6">
                <h2 className="font-display text-xl text-foreground">Sample practice questions</h2>
                <ol className="list-decimal space-y-5 pl-5 text-foreground">
                  {samples.map((sample) => (
                    <li key={sample.id} className="pl-1">
                      {sample.passage && (
                        <p className="mb-2 whitespace-pre-wrap text-sm text-muted-foreground">{sample.passage}</p>
                      )}
                      <p className="whitespace-pre-wrap font-medium">{sample.prompt}</p>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                        {sample.choices.map((choice, index) => <li key={index}>{choice}</li>)}
                      </ul>
                      {sample.explanation && (
                        <details className="mt-2 text-sm">
                          <summary className="cursor-pointer font-medium">Show explanation</summary>
                          <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{sample.explanation}</p>
                        </details>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {(myAttemptsQ.data ?? []).filter((a) => a.submitted_at).length > 0 && (
              <section className="mt-8">
                <h2 className="font-display text-lg font-normal text-foreground">
                  Your previous attempts
                </h2>
                <ul className="mt-3 space-y-2">
                  {(myAttemptsQ.data ?? [])
                    .filter((a) => a.submitted_at)
                    .map((a, i, arr) => (
                      <li
                        key={a.id}
                        className="flex items-center justify-between rounded-xl border border-border bg-surface px-4 py-3 text-sm"
                      >
                        <span className="text-muted-foreground">Attempt {arr.length - i}</span>
                        <span className="flex items-center gap-3">
                          <span className="font-semibold tabular-nums text-foreground">
                            {a.pct}%
                          </span>
                          <Badge
                            variant={a.passed ? "default" : "secondary"}
                            className="rounded-full"
                          >
                            {a.passed ? "Passed" : "Did not pass"}
                          </Badge>
                        </span>
                      </li>
                    ))}
                </ul>
              </section>
            )}
          </motion.div>
        )}

        {!user && isGuest && quizQ.data && (
          <GuestQuizPreview
            quizId={quizId}
            questions={questions}
            optionsByQ={optionsByQ}
            quizTitle={quizQ.data.title}
          />
        )}

        {user && activeAttempt && current && (
          <QuestionCard
            current={current}
            options={optionsByQ[current.id] ?? []}
            selection={selection}
            feedback={feedback}
            grading={grading}
            instantFeedback={instantFeedback}
            onSelectOption={selectOption}
            onGradeNow={(sel) => void gradeNow(sel)}
            onGoNext={goNext}
            stats={stats}
          />
        )}

        {result && quizQ.data && (
          <ResultsView
            quizTitle={quizQ.data.title}
            passingPct={quizQ.data.passing_pct}
            result={result}
            questions={questions}
            optionsByQ={optionsByQ}
            answers={answers}
            elapsed={result.time_spent_seconds ?? elapsed}
            attemptNumber={(myAttemptsQ.data ?? []).filter((a) => a.submitted_at).length}
            onRetry={() => startMutation.mutate()}
            retryPending={startMutation.isPending}
            context={contextQ.data}
          />
        )}
      </main>
      <SiteFooter />

      {activeAttempt && current && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <Button
              variant="outline"
              className="gap-1 rounded-full"
              onClick={goPrev}
              disabled={currentIdx === 0}
            >
              <ChevronLeft className="h-4 w-4" /> Previous
            </Button>
            <Button variant="ghost" className="gap-1 rounded-full" onClick={skipQuestion}>
              <SkipForward className="h-4 w-4" /> Skip
            </Button>
            {currentIdx < total - 1 ? (
              <Button
                className="gap-1 rounded-full"
                onClick={goNext}
                disabled={!answeredCurrent && !feedback}
              >
                Next <ChevronRight className="h-4 w-4" />
              </Button>
            ) : (
              <div className="flex flex-col items-end gap-1">
                {total - Object.keys(answers).length > 0 && (
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {total - Object.keys(answers).length} unanswered
                  </span>
                )}
                <Button
                  className="rounded-full"
                  onClick={() => finish(answers)}
                  disabled={submitMutation.isPending}
                >
                  {submitMutation.isPending ? "Submitting…" : "Submit Answers"}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
