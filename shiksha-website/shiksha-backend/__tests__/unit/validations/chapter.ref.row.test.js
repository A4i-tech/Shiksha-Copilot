const { chapterRefRow } = require("../../../validations/bulk.validation.helpers");

describe("chapterRefRow", () => {
  it.each([
    ["a chapter id", { chapterId: "507f1f77bcf86cd799439011" }],
    ["a new chapter name", { chapterName: "Algebra" }],
  ])("accepts a row with %s", (_label, row) => {
    expect(chapterRefRow.validate(row).error).toBeUndefined();
  });

  it.each([
    ["neither", { name: "Plan" }],
    ["a blank name", { name: "Plan", chapterName: "   " }],
  ])("rejects a row with %s", (_label, row) => {
    expect(chapterRefRow.validate(row).error).toBeDefined();
  });
});
