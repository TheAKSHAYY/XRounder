import { GUEST_LIMITS } from "./guest";

// Only include note/lesson pairs with verified public content overlap.
// A shared unit_id alone does not establish equivalence (e.g. PDFs and supplementary notes).
const canonicalUnits: Readonly<Partial<Record<string, string>>> = Object.freeze({
  "ebcb63b7-0e30-40e0-9398-460c86382876": "/courses/bca/4/bca-202n-programming-in-python/1",
});

export function getCanonicalUnitForNote(noteId: string): string | undefined {
  return Object.hasOwn(canonicalUnits, noteId) ? canonicalUnits[noteId] : undefined;
}

type PreviewQuestion = { id: string; prompt: string; explanation: string | null; passage?: string };
type PreviewOption = { question_id: string; text: string; order_index: number };

export function getPublicQuizSamples(
  publicQuiz: boolean,
  questions: readonly PreviewQuestion[],
  options: readonly PreviewOption[],
) {
  if (!publicQuiz) return [];
  return questions.slice(0, Math.min(3, GUEST_LIMITS.mcqPerQuiz)).flatMap((question) => {
    const choices = options
      .filter((option) => option.question_id === question.id && option.text.trim())
      .sort((a, b) => a.order_index - b.order_index)
      .map((option) => option.text);
    if (!question.prompt.trim() || choices.length < 2) return [];
    return [
      {
        id: question.id,
        prompt: question.prompt,
        passage: question.passage,
        choices,
        explanation: question.explanation,
      },
    ];
  });
}
