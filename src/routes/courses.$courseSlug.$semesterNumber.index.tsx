import { useEffect, useMemo } from "react";
import { createFileRoute, Link, notFound, useRouter } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ArrowRight, ArrowLeft, BookOpen, Check, Compass } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorPanel, RouteErrorScreen } from "@/components/ui/error-panel";
import { ProgressBar } from "@/components/ui/progress-bar";
import { StudentHero } from "@/components/student/student-hero";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { formatRelativeDay, formatTitleCase } from "@/lib/format";

type SubjectItem = {
  id: string;
  code: string;
  slug: string;
  title: string;
  credits?: number | null;
};

type SemesterData = {
  course: { id: string; code: string; title: string; slug: string };
  sem: { id: string; number: number; title: string; description: string | null };
  subjects: SubjectItem[];
};

function semesterUnitsOptions(semesterId: string | undefined, subjects: SubjectItem[]) {
  return queryOptions({
    queryKey: ["public", "sem-units", semesterId],
    enabled: !!semesterId && subjects.length > 0,
    queryFn: async () => {
      if (!subjects.length) return [];
      const { data, error } = await supabase
        .from("units")
        .select("id, subject_id, number")
        .in("subject_id", subjects.map((subject) => subject.id))
        .eq("status", "published")
        .is("deleted_at", null)
        .order("number");
      if (error) throw error;
      return data ?? [];
    },
  });
}

async function fetchSemesterDetails(
  queryClient: QueryClient,
  courseSlug: string,
  semesterNumber: string,
): Promise<SemesterData> {
  const queryKey = ["public", "sem", courseSlug, semesterNumber];
  return await queryClient.ensureQueryData({
    queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("courses")
        .select(
          "id, code, title, slug, semesters!inner(id, number, title, description, subjects(id, code, slug, title, credits, sort_order, status, deleted_at))",
        )
        .eq("slug", courseSlug)
        .eq("status", "published")
        .eq("semesters.number", Number(semesterNumber))
        .eq("semesters.status", "published")
        .maybeSingle();

      if (error) throw error;
      if (!data) throw notFound();

      type RawSem = {
        id: string;
        number: number;
        title: string;
        description?: string | null;
        subjects?: Array<
          SubjectItem & { sort_order?: number; deleted_at?: string | null; status?: string }
        >;
      };
      const semRaw = (data.semesters as unknown as RawSem[])?.[0];
      if (!semRaw) throw notFound();

      const course = {
        id: data.id,
        code: data.code,
        title: data.title,
        slug: data.slug,
      };

      const sem = {
        id: semRaw.id,
        number: semRaw.number,
        title: semRaw.title,
        description: semRaw.description,
      };

      const rawSubjects = (semRaw.subjects ?? []) as Array<
        SubjectItem & { sort_order?: number; deleted_at?: string | null; status?: string }
      >;
      const subjects: SubjectItem[] = rawSubjects
        .filter((s) => s.status === "published" && !s.deleted_at)
        .sort(
          (a, b) =>
            (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
            (a.code || "").localeCompare(b.code || ""),
        )
        .map((s) => ({
          id: s.id,
          code: s.code,
          slug: s.slug,
          title: s.title,
          credits: s.credits,
        }));

      return { course, sem, subjects };
    },
  });
}

export const Route = createFileRoute("/courses/$courseSlug/$semesterNumber/")({
  loader: async ({ params, context: { queryClient } }) => {
    const data = await fetchSemesterDetails(queryClient, params.courseSlug, params.semesterNumber);
    const units = await queryClient.ensureQueryData(semesterUnitsOptions(data.sem.id, data.subjects));
    return { ...data, units };
  },
  head: ({ loaderData, params }) => {
    const course = loaderData?.course;
    const sem = loaderData?.sem;
    const semNum = params.semesterNumber;
    const semTitle = sem?.title?.trim() || "";
    const hasDuplicateSem =
      semTitle.toLowerCase().replace(/\s+/g, "").includes(`semester${semNum}`) ||
      semTitle.toLowerCase().replace(/\s+/g, "").includes(`sem${semNum}`);
    const semLabel = semTitle && !hasDuplicateSem ? ` — ${semTitle}` : "";

    const title = course
      ? params.courseSlug === "bca"
        ? `MJPRU BCA Semester ${semNum}: Subjects, Syllabus & Notes · XRounder`
        : `${course.title} Semester ${semNum}${semLabel} Subjects & Notes · XRounder`
      : `Semester ${semNum} · XRounder`;
    const description = sem?.description
      ? sem.description
      : course
        ? `Syllabus, subjects, unit notes, previous year question papers, and practice MCQs for ${course.title} Semester ${semNum} on XRounder.`
        : "Semester-wise university curriculum subjects and notes on XRounder.";
    const url = `https://www.xrounder.in/courses/${params.courseSlug}/${params.semesterNumber}`;

    return {
      meta: [
        { title },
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
                name: "Courses",
                item: "https://www.xrounder.in/courses",
              },
              {
                "@type": "ListItem",
                position: 3,
                name: course?.title ?? "Course",
                item: `https://www.xrounder.in/courses/${params.courseSlug}`,
              },
              {
                "@type": "ListItem",
                position: 4,
                name: sem ? `Semester ${sem.number}` : `Semester ${params.semesterNumber}`,
                item: url,
              },
            ],
          }),
        },
      ],
    };
  },
  component: SemesterDetail,
  errorComponent: ({ error }) => <SemesterRouteError error={error} />,
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center bg-background p-6 text-center">
      <div>
        <h1 className="font-display text-2xl font-bold text-foreground">Semester not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The requested semester does not exist or has not been published yet.
        </p>
        <Link
          to="/courses"
          className="mt-4 inline-block font-semibold text-primary hover:underline"
        >
          Back to all courses
        </Link>
      </div>
    </div>
  ),
});

function SemesterRouteError({ error }: { error: unknown }) {
  const router = useRouter();
  return (
    <RouteErrorScreen
      title="We couldn't load this semester"
      error={error}
      onRetry={() => router.invalidate()}
    />
  );
}

type Subject = SubjectItem;

type UnitRow = { id: string; subject_id: string; number: number };

type ProgressRow = {
  unit_id: string;
  progress_pct: number;
  status: "not_started" | "in_progress" | "completed";
  last_activity_at: string;
};

type SubjectStats = {
  subject: Subject;
  totalUnits: number;
  completedUnits: number;
  pct: number; // 0-100
  lastActivity: string | null;
  resumeUnitNumber: number | null;
  status: "not_started" | "in_progress" | "completed";
};

function SemesterDetail() {
  const { courseSlug, semesterNumber } = Route.useParams();
  const loaderData = Route.useLoaderData();
  const { user } = useAuth();
  const qc = useQueryClient();
  const queryKey = ["public", "sem", courseSlug, semesterNumber];

  const semQuery = useQuery({
    queryKey,
    queryFn: async () => {
      const { data: course, error: ce } = await supabase
        .from("courses")
        .select("id, code, title, slug")
        .eq("slug", courseSlug)
        .eq("status", "published")
        .maybeSingle();
      if (ce) throw ce;
      if (!course) throw notFound();

      const { data: sem, error: se } = await supabase
        .from("semesters")
        .select("id, number, title, description")
        .eq("course_id", course.id)
        .eq("number", Number(semesterNumber))
        .eq("status", "published")
        .maybeSingle();
      if (se) throw se;
      if (!sem) throw notFound();

      const { data: subjects, error: sue } = await supabase
        .from("subjects")
        .select("id, code, slug, title, credits")
        .eq("semester_id", sem.id)
        .eq("status", "published")
        .is("deleted_at", null)
        .order("sort_order")
        .order("code");
      if (sue) throw sue;

      return { course, sem, subjects: (subjects ?? []) as Subject[] };
    },
    initialData: loaderData,
  });

  const semesterId = semQuery.data?.sem.id;
  const courseId = semQuery.data?.course.id;
  const subjects = useMemo(() => semQuery.data?.subjects ?? [], [semQuery.data?.subjects]);

  // Units + progress for aggregation
  // All published semesters of this course, so learners can hop between them
  // without going back to the course page.
  const siblingSemesters = useQuery({
    queryKey: ["public", "course-semesters", courseId],
    enabled: !!courseId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("semesters")
        .select("id, number, title")
        .eq("course_id", courseId!)
        .eq("status", "published")
        .order("number");
      if (error) throw error;
      return (data ?? []) as { id: string; number: number; title: string }[];
    },
  });

  const unitsQuery = useQuery({
    ...semesterUnitsOptions(semesterId, subjects),
    initialData: loaderData.units,
  });

  const units = useMemo(() => unitsQuery.data ?? [], [unitsQuery.data]);

  const progressQuery = useQuery({
    queryKey: ["student", "sem-progress", user?.id, semesterId],
    enabled: !!user?.id && units.length > 0,
    queryFn: async () => {
      const unitIds = units.map((u) => u.id);
      const { data, error } = await supabase
        .from("progress_tracking")
        .select("unit_id, progress_pct, status, last_activity_at")
        .eq("user_id", user!.id)
        .in("unit_id", unitIds);
      if (error) throw error;
      return (data ?? []) as ProgressRow[];
    },
  });

  const progress = useMemo(() => progressQuery.data ?? [], [progressQuery.data]);

  // Live-refresh
  useEffect(() => {
    const channel = supabase
      .channel(`public-sem-${courseSlug}-${semesterNumber}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "subjects",
          ...(semesterId ? { filter: `semester_id=eq.${semesterId}` } : {}),
        },
        () => qc.invalidateQueries({ queryKey }),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "semesters",
          ...(semesterId ? { filter: `id=eq.${semesterId}` } : {}),
        },
        () => qc.invalidateQueries({ queryKey }),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "courses",
          ...(courseId ? { filter: `id=eq.${courseId}` } : {}),
        },
        () => qc.invalidateQueries({ queryKey }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semesterId, courseId, courseSlug, semesterNumber]);

  // ---------- aggregation ----------
  const stats: SubjectStats[] = useMemo(() => {
    const unitBySubject = new Map<string, UnitRow[]>();
    for (const u of units) {
      const arr = unitBySubject.get(u.subject_id) ?? [];
      arr.push(u);
      unitBySubject.set(u.subject_id, arr);
    }
    const progressByUnit = new Map<string, ProgressRow>();
    for (const p of progress) progressByUnit.set(p.unit_id, p);

    return subjects.map((s: SubjectItem) => {
      const unitList = (unitBySubject.get(s.id) ?? []).sort((a, b) => a.number - b.number);
      const total = unitList.length;
      let completed = 0;
      let pctSum = 0;
      let lastActivity: string | null = null;
      let resumeUnit: UnitRow | null = null;

      for (const u of unitList) {
        const p = progressByUnit.get(u.id);
        if (!p) continue;
        pctSum += Number(p.progress_pct ?? 0);
        if (p.status === "completed") completed += 1;
        if (!lastActivity || p.last_activity_at > lastActivity) {
          lastActivity = p.last_activity_at;
          if (p.status !== "completed") resumeUnit = u;
        }
      }
      if (!resumeUnit) {
        resumeUnit =
          unitList.find(
            (u) => (progressByUnit.get(u.id)?.status ?? "not_started") !== "completed",
          ) ??
          unitList[0] ??
          null;
      }

      const pct = total > 0 ? Math.round(pctSum / total) : 0;
      const status: SubjectStats["status"] =
        total > 0 && completed === total
          ? "completed"
          : lastActivity
            ? "in_progress"
            : "not_started";

      return {
        subject: s,
        totalUnits: total,
        completedUnits: completed,
        pct,
        lastActivity,
        resumeUnitNumber: resumeUnit?.number ?? null,
        status,
      };
    });
  }, [subjects, units, progress]);

  const overall = useMemo(() => {
    const inProgressOrDone = stats.filter((s) => s.status !== "not_started").length;
    const completedSubjects = stats.filter((s) => s.status === "completed").length;
    const avgPct = stats.length
      ? Math.round(stats.reduce((a, s) => a + s.pct, 0) / stats.length)
      : 0;
    // pick a subject to continue: most-recent activity, else first
    const withActivity = stats
      .filter((s) => s.lastActivity)
      .sort((a, b) => (b.lastActivity! > a.lastActivity! ? 1 : -1));
    const resume = withActivity[0] ?? stats[0] ?? null;
    return { inProgressOrDone, completedSubjects, avgPct, resume };
  }, [stats]);

  const firstName = useMemo(() => {
    const fullName =
      (user?.user_metadata?.full_name as string | undefined) ?? user?.email?.split("@")[0] ?? null;
    return fullName?.split(" ")[0] ?? null;
  }, [user]);

  const loadingCore = semQuery.isLoading;
  const loadingProgress = unitsQuery.isLoading || (!!user && progressQuery.isLoading);

  const heroCta = useMemo(() => {
    if (stats.length === 0) return null;
    const target = user && overall.resume ? overall.resume : stats[0];
    const label =
      user && overall.resume
        ? overall.resume.status === "not_started"
          ? `Start ${overall.resume.subject.title}`
          : `Continue ${overall.resume.subject.title}`
        : "Start your first subject";
    return { subjectSlug: target.subject.slug, label };
  }, [stats, overall.resume, user]);

  const heroSubtitle = (() => {
    if (stats.length === 0) return "Subjects for this semester haven't been published yet.";
    if (!user) return `${stats.length} subjects in this semester. Sign in to track your progress.`;
    if (overall.completedSubjects === stats.length)
      return `All ${stats.length} subjects completed. Beautifully done.`;
    if (overall.inProgressOrDone === 0) return `${stats.length} subjects ready. Pick one to begin.`;
    return `${overall.inProgressOrDone} of ${stats.length} subjects in progress · ${overall.completedSubjects} completed`;
  })();

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main className="mx-auto w-full sm:max-w-6xl px-5 sm:px-8 pb-24 pt-8 sm:pt-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Breadcrumbs
            items={[
              { label: "Courses", to: "/courses" },
              {
                label: semQuery.data?.course.title ?? "Course",
                to: "/courses/$courseSlug",
                params: { courseSlug },
              },
              { label: `Semester ${semesterNumber}` },
            ]}
          />
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined" && window.history.length > 1) {
                window.history.back();
              } else {
                window.location.href = `/courses/${courseSlug}`;
              }
            }}
            className="btn-squishy inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground shadow-2xs hover:border-primary/50 hover:bg-muted cursor-pointer transition-all"
            title="Return to your previous page"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-primary" />
            <span>Back to where you were</span>
          </button>
        </div>

        {/* ─── Hero ─── */}
        <StudentHero
          className="mt-5"
          loading={loadingCore}
          eyebrow={`${semQuery.data?.course.title ?? ""} · Semester ${semQuery.data?.sem.number ?? semesterNumber}`}
          title={
            firstName ? (
              <>
                Welcome back, <span className="text-primary">{firstName}</span>.
              </>
            ) : semQuery.data ? (
              <>{semQuery.data.course.title} — {semQuery.data.sem.title || `Semester ${semesterNumber}`}</>
            ) : (
              <>Semester {semesterNumber} Curriculum</>
            )
          }
          description={heroSubtitle}
          progress={
            user && stats.length > 0
              ? {
                  value: overall.avgPct,
                  label: "Semester progress",
                  caption: "Overall progress",
                }
              : undefined
          }
          action={
            heroCta ? (
              <Button
                asChild
                size="lg"
                className="h-12 w-full gap-2 rounded-full px-6 text-sm font-semibold shadow-sm sm:w-auto"
              >
                <Link
                  to="/courses/$courseSlug/$semesterNumber/$subjectSlug"
                  params={{
                    courseSlug,
                    semesterNumber,
                    subjectSlug: heroCta.subjectSlug,
                  }}
                >
                  <span className="truncate">{heroCta.label}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              </Button>
            ) : undefined
          }
        />

        {/* ─── Semester switcher ─── */}
        {(siblingSemesters.data?.length ?? 0) > 1 && (
          <nav aria-label="Semesters" className="mt-8 -mx-1 overflow-x-auto pb-1">
            <ul className="flex min-w-max items-center gap-2 px-1">
              {siblingSemesters.data!.map((s) => {
                const active = String(s.number) === String(semesterNumber);
                return (
                  <li key={s.id}>
                    <Link
                      to="/courses/$courseSlug/$semesterNumber"
                      params={{ courseSlug, semesterNumber: String(s.number) }}
                      aria-current={active ? "page" : undefined}
                      className={
                        active
                          ? "inline-flex min-h-10 items-center rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground"
                          : "inline-flex min-h-10 items-center rounded-full border border-border bg-surface px-4 text-sm font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                      }
                    >
                      Semester {s.number}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}

        {/* ─── Subjects ─── */}
        <section className="mt-14">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-h2 text-foreground">Subjects</h2>
            {stats.length > 0 && user && (
              <span className="text-xs font-medium tabular-nums text-muted-foreground">
                {overall.completedSubjects}/{stats.length} completed
              </span>
            )}
          </div>

          {semQuery.isError || unitsQuery.isError ? (
            <ErrorPanel
              className="mt-6"
              title="We couldn't load the subjects"
              error={semQuery.error ?? unitsQuery.error}
              onRetry={() => {
                if (semQuery.isError) semQuery.refetch();
                if (unitsQuery.isError) unitsQuery.refetch();
              }}
              retrying={semQuery.isFetching || unitsQuery.isFetching}
            >
              <Link
                to="/courses/$courseSlug"
                params={{ courseSlug }}
                className="inline-flex min-h-10 items-center rounded-full border border-border bg-surface px-4 text-sm font-semibold text-foreground"
              >
                Back to semesters
              </Link>
            </ErrorPanel>
          ) : loadingCore ? (
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Skeleton className="h-48 rounded-lg" />
              <Skeleton className="h-48 rounded-lg" />
              <Skeleton className="h-48 rounded-lg" />
            </div>
          ) : stats.length === 0 ? (
            <EmptyState
              className="mt-6"
              icon={BookOpen}
              title="Subjects are on their way"
              description="Nothing has been published for this semester yet. Explore other semesters in this course while you wait."
              primaryAction={{
                label: "Browse semesters",
                to: "/courses/$courseSlug",
                params: { courseSlug },
                icon: Compass,
              }}
            />
          ) : (
            <ul className="mt-6 grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
              {stats.map((s) => (
                <li key={s.subject.id} className="flex min-w-0">
                  <SubjectCard
                    stats={s}
                    loading={loadingProgress}
                    href={{
                      to: "/courses/$courseSlug/$semesterNumber/$subjectSlug",
                      params: {
                        courseSlug,
                        semesterNumber,
                        subjectSlug: s.subject.slug,
                      },
                    }}
                    showProgress={!!user}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function SubjectCard({
  stats,
  loading,
  href,
  showProgress,
}: {
  stats: SubjectStats;
  loading: boolean;
  href: {
    to: "/courses/$courseSlug/$semesterNumber/$subjectSlug";
    params: { courseSlug: string; semesterNumber: string; subjectSlug: string };
  };
  showProgress: boolean;
}) {
  const { subject, totalUnits, completedUnits, pct, lastActivity, status } = stats;
  const rel = formatRelativeDay(lastActivity);
  const isDone = status === "completed";

  const ctaLabel = !showProgress
    ? "Open Subject"
    : isDone
      ? "Review Subject"
      : status === "in_progress"
        ? "Continue"
        : "Start Subject";

  return (
    <Link
      {...href}
      aria-label={`${subject.title} — ${ctaLabel}`}
      className="interactive-card group relative flex h-full min-h-[14rem] w-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card p-5 sm:p-6 shadow-2xs hover:border-accent/70 transition-all duration-200"
    >
      {/* Header: code chip + status badge */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="font-mono text-xs font-semibold uppercase tracking-wider text-accent bg-accent/10 border border-accent/25 px-2 py-0.5 rounded-md">
          {subject.code}
        </span>
        <div className="flex items-center gap-1.5">
          {subject.credits != null ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 border border-accent/20 px-2 py-0.5 text-[10px] font-semibold text-accent">
              {subject.credits} Credits
            </span>
          ) : totalUnits > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 border border-accent/20 px-2 py-0.5 text-[10px] font-semibold text-accent">
              {totalUnits} Units
            </span>
          ) : null}
          {showProgress && (
            <span
              className={
                isDone
                  ? "inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent"
                  : status === "in_progress"
                    ? "inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent"
                    : "inline-flex shrink-0 items-center rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
              }
            >
              {isDone ? (
                <>
                  <Check className="h-3 w-3" aria-hidden />
                  Done
                </>
              ) : status === "in_progress" ? (
                `${pct}%`
              ) : (
                "New"
              )}
            </span>
          )}
        </div>
      </div>

      {/* Title */}
      <h3 className="mt-3.5 text-h3 text-foreground font-display font-normal group-hover:text-accent transition-colors line-clamp-2 [overflow-wrap:anywhere]">
        {formatTitleCase(subject.title)}
      </h3>

      {/* Progress — scannable */}
      {showProgress && !isDone && (
        <div className="mt-4">
          {loading ? (
            <Skeleton className="h-1.5 w-full rounded-full" />
          ) : (
            <ProgressBar value={pct} label={`${subject.title} progress`} />
          )}
        </div>
      )}

      {/* Spacer pushes footer to bottom */}
      <div className="flex-1" />

      {/* Footer: meta + CTA */}
      <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/60 pt-4">
        <div className="min-w-0 text-[11px] font-medium text-muted-foreground">
          <div className="tabular-nums font-semibold">
            {totalUnits === 0
              ? "Units coming soon"
              : showProgress
                ? `${completedUnits} of ${totalUnits} units`
                : `${totalUnits} unit${totalUnits === 1 ? "" : "s"}`}
          </div>
          {showProgress && rel && (
            <div className="mt-0.5 truncate text-[10px]">Last studied {rel}</div>
          )}
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs sm:text-sm font-semibold text-foreground group-hover:text-accent">
          {ctaLabel}
          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-180 group-hover:translate-x-1 text-accent" />
        </span>
      </div>
    </Link>
  );
}
