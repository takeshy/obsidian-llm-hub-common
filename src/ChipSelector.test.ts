import { describe, expect, it } from "vitest";
import { filterChipChoices, type ChipChoice } from "./ChipSelector.js";

const choice = (id: string, name: string, description: unknown, searchText?: string): ChipChoice =>
  ({ id, name, description: description as ChipChoice["description"], chipTitle: name, searchText });

describe("filterChipChoices", () => {
  const choices = [
    choice("a", "user-profile", "ユーザーのプロフィール"),
    choice("b", "weekly-report", "Summarize the week"),
    choice("c", "skill-creator", { node: "not text" }, "authoring"),
  ];

  it("keeps everything for an empty query", () => {
    expect(filterChipChoices(choices, "  ").map(c => c.id)).toEqual(["a", "b", "c"]);
  });

  it("matches name, string description and searchText, ignoring case", () => {
    expect(filterChipChoices(choices, "WEEK").map(c => c.id)).toEqual(["b"]);
    expect(filterChipChoices(choices, "プロフィール").map(c => c.id)).toEqual(["a"]);
    expect(filterChipChoices(choices, "author").map(c => c.id)).toEqual(["c"]);
  });

  it("requires every word to match", () => {
    expect(filterChipChoices(choices, "report summarize").map(c => c.id)).toEqual(["b"]);
    expect(filterChipChoices(choices, "report profile").map(c => c.id)).toEqual([]);
  });
});
