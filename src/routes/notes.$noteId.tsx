import { useEffect, useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Download,
  FileText,
  FlaskConical,
  Lock,
  RefreshCw,
  Sparkles,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PdfViewer } from "@/components/pdf-viewer";
import { EmptyState } from "@/components/ui/empty-state";
import { Breadcrumbs, type Crumb } from "@/components/ui/breadcrumbs";
import { useAuth } from "@/hooks/use-auth";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { EducationalContentRenderer } from "@/components/content/educational-content-renderer";
import { NoteReadingProgress } from "@/components/notes/note-reading-progress";
import { getCanonicalUnitForNote } from "@/lib/discovery-seo";
import { recordGuestNoteVisit } from "@/lib/guest-activity";

type NoteHierarchy = {
  unitId: string | null;
  unitNumber: number | null;
  unitTitle: string | null;
  subjectTitle: string | null;
  subjectSlug: string | null;
  semesterNumber: number | null;
  courseTitle: string | null;
  courseSlug: string | null;
  quizId: string | null;
};

type NoteData = {
  id: string;
  title: string;
  summary: string | null;
  body: string | null;
  file_path: string | null;
  file_bucket: string | null;
  file_mime: string | null;
  file_url: string | null;
  hierarchy: NoteHierarchy | null;
};

type UnitHierarchyQuery = {
  id: string;
  number: number;
  title: string;
  subjects: {
    title: string;
    slug: string;
    semesters: {
      number: number;
      courses: {
        title: string;
        slug: string;
      } | null;
    } | null;
  } | null;
};

type SubjectHierarchyQuery = {
  title: string;
  slug: string;
  semesters: {
    number: number;
    courses: {
      title: string;
      slug: string;
    } | null;
  } | null;
};

async function resolveHierarchy(
  unitId: string | null,
  subjectId: string | null,
): Promise<NoteHierarchy | null> {
  try {
    if (unitId) {
      const [{ data: uData }, { data: qData }] = await Promise.all([
        supabase
          .from("units")
          .select(
            `
            id,
            number,
            title,
            subjects (
              title,
              slug,
              semesters (
                number,
                courses (
                  title,
                  slug
                )
              )
            )
          `,
          )
          .eq("id", unitId)
          .maybeSingle(),
        supabase
          .from("quizzes")
          .select("id")
          .eq("unit_id", unitId)
          .eq("status", "published")
          .is("deleted_at", null)
          .order("order_index")
          .limit(1)
          .maybeSingle(),
      ]);

      if (uData) {
        const u = uData as unknown as UnitHierarchyQuery;
        const subj = u.subjects;
        const sem = subj?.semesters;
        const crs = sem?.courses;
        return {
          unitId: u.id,
          unitNumber: u.number,
          unitTitle: u.title,
          subjectTitle: subj?.title ?? null,
          subjectSlug: subj?.slug ?? null,
          semesterNumber: sem?.number ?? null,
          courseTitle: crs?.title ?? null,
          courseSlug: crs?.slug ?? null,
          quizId: qData?.id ?? null,
        };
      }
    }

    if (subjectId) {
      const { data: sData } = await supabase
        .from("subjects")
        .select(
          `
          title,
          slug,
          semesters (
            number,
            courses (
              title,
              slug
            )
          )
        `,
        )
        .eq("id", subjectId)
        .maybeSingle();

      if (sData) {
        const s = sData as unknown as SubjectHierarchyQuery;
        const sem = s.semesters;
        const crs = sem?.courses;
        return {
          unitId: null,
          unitNumber: null,
          unitTitle: null,
          subjectTitle: s.title,
          subjectSlug: s.slug,
          semesterNumber: sem?.number ?? null,
          courseTitle: crs?.title ?? null,
          courseSlug: crs?.slug ?? null,
          quizId: null,
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

async function fetchNote(queryClient: QueryClient, noteId: string): Promise<NoteData | null> {
  return await queryClient.ensureQueryData({
    queryKey: ["public", "note", noteId],
    queryFn: async (): Promise<NoteData | null> => {
      // 1. Try content_items table
      const { data: item } = await supabase
        .from("content_items")
        .select(
          "id, title, description, file_path, file_bucket, file_mime, file_url, unit_id, subject_id",
        )
        .eq("id", noteId)
        .eq("status", "published")
        .is("deleted_at", null)
        .maybeSingle();

      if (item) {
        const hierarchy = await resolveHierarchy(item.unit_id, item.subject_id);
        return {
          id: item.id,
          title: item.title,
          summary: item.description,
          body: item.description,
          file_path: item.file_path,
          file_bucket: item.file_bucket,
          file_mime: item.file_mime,
          file_url: item.file_url,
          hierarchy,
        };
      }

      // 2. Fallback to legacy notes table
      const { data: note, error: ne } = await supabase
        .from("notes")
        .select("id, title, summary, body, file_path, file_bucket, file_mime, unit_id")
        .eq("id", noteId)
        .eq("status", "published")
        .is("deleted_at", null)
        .maybeSingle();

      if (ne) throw ne;
      if (!note) return null;

      const hierarchy = await resolveHierarchy(note.unit_id, null);

      return {
        id: note.id,
        title: note.title,
        summary: note.summary,
        body: note.body || note.summary,
        file_path: note.file_path,
        file_bucket: note.file_bucket,
        file_mime: note.file_mime,
        file_url: null,
        hierarchy,
      };
    },
  });
}

export const Route = createFileRoute("/notes/$noteId")({
  loader: async ({ params, context: { queryClient } }) => {
    const data = await fetchNote(queryClient, params.noteId);
    if (!data) throw notFound();
    return data;
  },
  head: ({ loaderData, params }) => {
    const note = loaderData;
    const hier = note?.hierarchy;
    const url = `https://www.xrounder.in/notes/${params.noteId}`;
    const canonicalUnit = note ? getCanonicalUnitForNote(note.id) : undefined;
    const canonicalUrl = canonicalUnit ? `https://www.xrounder.in${canonicalUnit}` : url;

    const rawNoteTitle = note?.title?.trim() || "";
    const rawSubjTitle = hier?.subjectTitle?.trim() || "";
    const hasSubjInTitle = rawSubjTitle && rawNoteTitle.toLowerCase().includes(rawSubjTitle.toLowerCase());
    const subjectPart = rawSubjTitle && !hasSubjInTitle ? ` — ${rawSubjTitle}` : "";
    const unitPart = hier?.unitNumber && !rawNoteTitle.toLowerCase().includes(`unit ${hier.unitNumber}`) ? ` (Unit ${hier.unitNumber})` : "";

    const title = note
      ? `${rawNoteTitle}${subjectPart}${unitPart} · XRounder`
      : "Study Notes & Reading Material · XRounder";

    const description = note?.summary
      ? note.summary
      : note
        ? `Read syllabus-aligned study notes for ${rawNoteTitle}${subjectPart} on XRounder. Verified university curriculum reading material with diagrams and practice questions.`
        : "Read curriculum study notes, lecture summaries, and unit reference materials on XRounder.";

    const schemas: Array<Record<string, unknown>> = [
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
            name: "Courses",
            item: "https://www.xrounder.in/courses",
          },
          ...(hier?.courseSlug && hier?.courseTitle
            ? [
                {
                  "@type": "ListItem",
                  position: 3,
                  name: hier.courseTitle,
                  item: `https://www.xrounder.in/courses/${hier.courseSlug}`,
                },
              ]
            : []),
          ...(hier?.courseSlug && hier?.semesterNumber
            ? [
                {
                  "@type": "ListItem",
                  position: 4,
                  name: `Semester ${hier.semesterNumber}`,
                  item: `https://www.xrounder.in/courses/${hier.courseSlug}/${hier.semesterNumber}`,
                },
              ]
            : []),
          ...(hier?.courseSlug && hier?.semesterNumber && hier?.subjectSlug && hier?.subjectTitle
            ? [
                {
                  "@type": "ListItem",
                  position: 5,
                  name: hier.subjectTitle,
                  item: `https://www.xrounder.in/courses/${hier.courseSlug}/${hier.semesterNumber}/${hier.subjectSlug}`,
                },
              ]
            : []),
          {
            "@type": "ListItem",
            position: 6,
            name: note?.title ?? "Study Note",
            item: url,
          },
        ],
      },
    ];

    if (note) {
      schemas.push({
        "@type": "LearningResource",
        name: note.title,
        description: description,
        url: url,
        learningResourceType: "Study Guide",
        educationalLevel: "Higher Education",
        provider: {
          "@type": "EducationalOrganization",
          name: "XRounder",
          url: "https://www.xrounder.in/",
        },
      });
    }

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: url },
        { property: "og:type", content: "article" },
        { property: "og:image", content: "https://www.xrounder.in/xrounder-share.jpg" },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: "https://www.xrounder.in/xrounder-share.jpg" },
      ],
      links: [{ rel: "canonical", href: canonicalUrl }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": schemas,
          }),
        },
      ],
    };
  },
  component: NoteViewer,
});

function NoteViewer() {
  const { noteId } = Route.useParams();
  const { user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();

  const noteQuery = useQuery({
    queryKey: ["public", "note", noteId],
    queryFn: () => fetchNote(queryClient, noteId),
  });

  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState<number>(0);

  const loadedNoteId = noteQuery.data?.id;
  const noteTitle = noteQuery.data?.title;
  const noteFilePath = noteQuery.data?.file_path;
  const noteFileBucket = noteQuery.data?.file_bucket;
  const noteFileUrl = noteQuery.data?.file_url;
  const noteSubjectTitle = noteQuery.data?.hierarchy?.subjectTitle ?? null;
  const noteUnitTitle = noteQuery.data?.hierarchy?.unitTitle ?? null;

  useEffect(() => {
    if (noteFileUrl) {
      setPdfUrl(noteFileUrl);
      setPdfError(null);
      setPdfLoading(false);
      return;
    }
    if (!noteFilePath) {
      setPdfUrl(null);
      setPdfError(null);
      setPdfLoading(false);
      return;
    }
    let active = true;
    setPdfLoading(true);
    setPdfError(null);

    (async () => {
      try {
        const bucket = noteFileBucket ?? "notes";
        const filePath = noteFilePath;
        const { data, error } = await supabase.storage
          .from(bucket)
          .createSignedUrl(filePath, 60 * 60);

        if (!active) return;

        if (error) {
          // If signed URL failed, check if bucket is explicitly public (e.g. avatars)
          if (bucket === "avatars") {
            const { data: pubData } = supabase.storage.from(bucket).getPublicUrl(filePath);
            if (pubData?.publicUrl) {
              setPdfUrl(pubData.publicUrl);
              setPdfError(null);
              setPdfLoading(false);
              return;
            }
          }
          setPdfError(error.message || "Failed to generate document access link.");
          setPdfUrl(null);
        } else if (data?.signedUrl) {
          setPdfUrl(data.signedUrl);
          setPdfError(null);
        } else {
          setPdfError("Document link was not returned by storage service.");
          setPdfUrl(null);
        }
      } catch (err: unknown) {
        if (active) {
          const message =
            err instanceof Error ? err.message : "Unexpected network error loading document.";
          setPdfError(message);
          setPdfUrl(null);
        }
      } finally {
        if (active) setPdfLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [noteFilePath, noteFileBucket, noteFileUrl, retryCount]);

  // record view (best-effort, signed-in users only)
  useEffect(() => {
    if (!loadedNoteId) return;
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      await supabase.from("note_views").insert({
        note_id: loadedNoteId,
        user_id: u.user.id,
        kind: "view",
      });
    })();
  }, [loadedNoteId]);

  // Count one *opening* of this note — a second visit is an honest "revising" signal.
  useEffect(() => {
    if (!loadedNoteId || !noteTitle) return;
    recordGuestNoteVisit({
      noteId: loadedNoteId,
      title: noteTitle,
      href: `/notes/${loadedNoteId}`,
      subjectTitle: noteSubjectTitle,
      unitTitle: noteUnitTitle,
    });
  }, [loadedNoteId, noteTitle, noteSubjectTitle, noteUnitTitle]);

  const recordDownload = async () => {
    if (!noteQuery.data?.id) return;
    const { data: u } = await supabase.auth.getUser();
    if (u.user) {
      await supabase.from("note_views").insert({
        note_id: noteQuery.data.id,
        user_id: u.user.id,
        kind: "download",
      });
    }
  };

  const hierarchy = noteQuery.data?.hierarchy;

  // Build breadcrumbs dynamically from resolved academic hierarchy
  const crumbs: Crumb[] = [
    { label: "Courses", to: "/courses" },
    ...(hierarchy?.courseSlug
      ? [
          {
            label: hierarchy.courseTitle || "Course",
            to: "/courses/$courseSlug",
            params: { courseSlug: hierarchy.courseSlug },
          },
        ]
      : []),
    ...(hierarchy?.courseSlug && hierarchy?.semesterNumber
      ? [
          {
            label: `Semester ${hierarchy.semesterNumber}`,
            to: "/courses/$courseSlug/$semesterNumber",
            params: {
              courseSlug: hierarchy.courseSlug,
              semesterNumber: String(hierarchy.semesterNumber),
            },
          },
        ]
      : []),
    ...(hierarchy?.courseSlug && hierarchy?.semesterNumber && hierarchy?.subjectSlug
      ? [
          {
            label: hierarchy.subjectTitle || "Subject",
            to: "/courses/$courseSlug/$semesterNumber/$subjectSlug",
            params: {
              courseSlug: hierarchy.courseSlug,
              semesterNumber: String(hierarchy.semesterNumber),
              subjectSlug: hierarchy.subjectSlug,
            },
          },
        ]
      : []),
    ...(hierarchy?.courseSlug &&
    hierarchy?.semesterNumber &&
    hierarchy?.subjectSlug &&
    hierarchy?.unitNumber
      ? [
          {
            label: `Unit ${hierarchy.unitNumber}`,
            to: "/courses/$courseSlug/$semesterNumber/$subjectSlug/$unitNumber",
            params: {
              courseSlug: hierarchy.courseSlug,
              semesterNumber: String(hierarchy.semesterNumber),
              subjectSlug: hierarchy.subjectSlug,
              unitNumber: String(hierarchy.unitNumber),
            },
          },
        ]
      : []),
    { label: noteQuery.data?.title ?? "Study Material" },
  ];

  return (
    <div className="min-h-screen bg-background pb-16 md:pb-0">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex items-center justify-between gap-4 mb-4">
          <Breadcrumbs items={crumbs} />
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined" && window.history.length > 1) {
                window.history.back();
              } else {
                window.location.href = "/courses";
              }
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
        </div>

        {noteQuery.isLoading && (
          <div className="mt-8 rounded-2xl border border-border bg-surface p-12 text-center text-sm text-muted-foreground">
            Opening study note…
          </div>
        )}

        {!noteQuery.isLoading && !noteQuery.data && (
          <div className="mt-8">
            <EmptyState
              icon={Lock}
              tone="accent"
              title={user || authLoading ? "This note is unavailable" : "Sign in to view this note"}
              description={
                user || authLoading
                  ? "This note may be unpublished, deleted, or restricted by the course admin."
                  : "Some study notes are available only to signed-in students. Sign in once, then this PDF will open here."
              }
              primaryAction={
                user || authLoading
                  ? { label: "Browse courses", to: "/courses", icon: FileText }
                  : { label: "Sign in", to: "/auth", icon: Lock }
              }
              secondaryAction={{ label: "Back to catalog", to: "/courses" }}
            />
          </div>
        )}

        {noteQuery.data && (
          <article className="mt-4">
            {/* Header */}
            <div className="border-b border-border/70 pb-6">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                  <Sparkles className="h-3 w-3" />
                  {hierarchy?.unitNumber
                    ? `Unit ${hierarchy.unitNumber} Syllabus Note`
                    : "Syllabus Note"}
                </span>
                {hierarchy?.subjectTitle && (
                  <span className="text-xs text-muted-foreground font-medium">
                    · {hierarchy.subjectTitle}
                  </span>
                )}
              </div>
              {(() => {
                const cleanTitle = (noteQuery.data.title || "")
                  .replace(/^[A-Z0-9-]{3,10}:\s*/i, "")
                  .replace(/^Unit \d+ Master Exam Revision Notes:\s*/i, "")
                  .replace(/^#+\s*/, "")
                  .trim() || noteQuery.data.title;
                return (
                  <>
                    <h1 className="mt-3 font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground leading-tight">
                      {cleanTitle}
                    </h1>
                    {noteQuery.data.summary && (
                      <p className="mt-3 text-base text-muted-foreground leading-relaxed max-w-2xl">
                        {noteQuery.data.summary}
                      </p>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Educational content renderer */}
            {noteQuery.data.body && (
              <div className="mt-8">
                <EducationalContentRenderer
                  title={(noteQuery.data.title || "")
                    .replace(/^[A-Z0-9-]{3,10}:\s*/i, "")
                    .replace(/^Unit \d+ Master Exam Revision Notes:\s*/i, "")
                    .replace(/^#+\s*/, "")
                    .trim() || noteQuery.data.title}
                  content={noteQuery.data.body}
                />
              </div>
            )}

            <NoteReadingProgress
              noteId={noteQuery.data.id}
              title={noteQuery.data.title}
              href={`/notes/${noteQuery.data.id}`}
              subjectTitle={hierarchy?.subjectTitle ?? null}
              unitTitle={hierarchy?.unitTitle ?? null}
              quizId={hierarchy?.quizId ?? null}
            />

            {/* Embedded PDF Viewer / Loading / Error State */}
            {noteQuery.data.file_path || noteQuery.data.file_url ? (
              <section className="mt-10 pt-8 border-t border-border/70">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-xl font-bold text-foreground">
                      Document Preview
                    </h2>
                    <p className="text-xs text-muted-foreground">Original PDF document</p>
                  </div>
                  {pdfUrl && (
                    <a href={pdfUrl} target="_blank" rel="noreferrer" onClick={recordDownload}>
                      <Button variant="outline" size="sm" className="rounded-lg">
                        <Download className="mr-2 h-4 w-4" /> Download PDF
                      </Button>
                    </a>
                  )}
                </div>

                {pdfLoading && (
                  <div className="rounded-2xl border border-border/70 bg-surface/50 p-8 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary animate-pulse mb-3">
                      <FileText className="h-6 w-6" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">
                      Loading document preview…
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Generating secure document link
                    </p>
                  </div>
                )}

                {pdfError && (
                  <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-destructive/10 text-destructive mb-3">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">
                      Unable to load document preview
                    </p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                      {pdfError}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setRetryCount((c) => c + 1)}
                      className="mt-4 rounded-xl gap-1.5 text-xs font-semibold"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Retry
                    </Button>
                  </div>
                )}

                {pdfUrl && !pdfLoading && !pdfError && (
                  <PdfViewer url={pdfUrl} title={noteQuery.data.title} />
                )}
              </section>
            ) : null}

            {!noteQuery.data.body && !noteQuery.data.file_path && !noteQuery.data.file_url && (
              <p className="mt-8 rounded-xl border border-dashed border-border bg-surface p-8 text-center text-sm text-muted-foreground">
                This note has no written text or PDF attachments yet.
              </p>
            )}

            {/* ─── What Should You Do Next? (Eliminates Dead Ends) ─── */}
            <section className="mt-12 rounded-3xl border border-border/80 bg-card p-6 sm:p-8 shadow-soft">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="space-y-1.5 max-w-xl">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary font-mono">
                    <Sparkles className="h-3.5 w-3.5" /> What Should You Do Next?
                  </div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-foreground">
                    Test Your Understanding
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    Now that you've read through these notes, practice unit MCQs to identify weak
                    points and solidify your learning before exams.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {hierarchy?.quizId ? (
                    <Button
                      asChild
                      variant="cta"
                      className="h-11 px-5 rounded-2xl text-xs font-bold shadow-xs"
                    >
                      <Link to="/quizzes/$quizId" params={{ quizId: hierarchy.quizId }}>
                        <FlaskConical className="h-4 w-4 mr-1.5" /> Practice Unit MCQs
                      </Link>
                    </Button>
                  ) : (
                    <Button
                      asChild
                      variant="cta"
                      className="h-11 px-5 rounded-2xl text-xs font-bold shadow-xs"
                    >
                      <Link to="/mock-test">
                        <FlaskConical className="h-4 w-4 mr-1.5" /> Practice Questions
                      </Link>
                    </Button>
                  )}

                  {hierarchy?.courseSlug &&
                    hierarchy?.semesterNumber &&
                    hierarchy?.subjectSlug &&
                    hierarchy?.unitNumber && (
                      <Button
                        asChild
                        variant="outline"
                        className="h-11 px-4 rounded-2xl text-xs font-semibold"
                      >
                        <Link
                          to="/courses/$courseSlug/$semesterNumber/$subjectSlug/$unitNumber"
                          params={{
                            courseSlug: hierarchy.courseSlug,
                            semesterNumber: String(hierarchy.semesterNumber),
                            subjectSlug: hierarchy.subjectSlug,
                            unitNumber: String(hierarchy.unitNumber),
                          }}
                        >
                          Unit Learning Hub <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                        </Link>
                      </Button>
                    )}
                </div>
              </div>
            </section>
          </article>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
