const { localParts, zonedToUtc, addDays } = require("../../../helper/school.time.helper");

describe("school.time.helper", () => {
  it("zonedToUtc maps local midnight in Asia/Kolkata to the previous UTC day", () => {
    expect(zonedToUtc("2026-12-02", "00:00", "Asia/Kolkata")).toEqual(new Date("2026-12-01T18:30:00Z"));
  });

  it("zonedToUtc uses the summer offset in America/New_York", () => {
    expect(zonedToUtc("2026-07-01", "00:00", "America/New_York")).toEqual(new Date("2026-07-01T04:00:00Z"));
  });

  it("zonedToUtc uses the summer offset after the spring DST change", () => {
    expect(zonedToUtc("2026-03-08", "12:00", "America/New_York")).toEqual(new Date("2026-03-08T16:00:00Z"));
  });

  it("addDays rolls over February in a non-leap year", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("localParts shows the next local day for a UTC instant after 18:30", () => {
    expect(localParts(new Date("2026-12-01T18:30:00Z"), "Asia/Kolkata").date).toBe("2026-12-02");
  });
});
