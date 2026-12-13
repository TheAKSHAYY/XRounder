import { describe, expect, it } from "vitest";
import { getCanonicalUnitForNote, getPublicQuizSamples } from "./discovery-seo";

describe("public discovery", () => {
  it("consolidates only the audited duplicate, leaving other note URLs independent", () => {
    expect(getCanonicalUnitForNote("ebcb63b7-0e30-40e0-9398-460c86382876")).toBe(
      "/courses/bca/4/bca-202n-programming-in-python/1",
    );
    expect(getCanonicalUnitForNote("unique-note")).toBeUndefined();
    expect(getCanonicalUnitForNote("constructor")).toBeUndefined();
  });

  it("exposes up to three public samples, using only their own options in order", () => {
    const questions = ["a", "b", "c", "d"].map((id) => ({
      id,
      prompt: `Question ${id}`,
      explanation: `Explanation ${id}`,
    }));
    const options = questions.flatMap(({ id }) => [
      { question_id: id, order_index: 2, text: `Second ${id}` },
      { question_id: id, order_index: 1, text: `First ${id}` },
    ]);
    expect(getPublicQuizSamples(false, questions, options)).toEqual([]);
    expect(getPublicQuizSamples(true, questions, []).length).toBe(0);
    const samples = getPublicQuizSamples(true, questions, options);
    expect(samples.map(({ id }) => id)).toEqual(["a", "b", "c"]);
    expect(samples[0]).toMatchObject({
      prompt: "Question a",
      choices: ["First a", "Second a"],
      explanation: "Explanation a",
    });
  });
});
