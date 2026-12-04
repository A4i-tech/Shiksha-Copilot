const { userSchema } = require("../../../validations/user.validation");

const validClass = (overrides = {}) => ({
  class: 8,
  board: "CBSE",
  medium: "English",
  subject: "Maths",
  sem: 1,
  name: "Class 8",
  ...overrides,
});

const userWithClass = (classItem) => ({
  identity: { name: "Asha", phone: "9876543210" },
  roles: [{ roleId: "64b7f0c2a1b2c3d4e5f60718" }],
  profiles: { teacher: { classes: [classItem] } },
});

const sectionPath = "profiles.teacher.classes.0.section";

describe("User Validations - teacher class section and room", () => {
  it("accepts section 8a and uppercases it", () => {
    const { error, value } = userSchema.validate(userWithClass(validClass({ section: "8a" })));

    expect(error).toBeUndefined();
    expect(value.profiles.teacher.classes[0].section).toBe("8A");
  });

  it("rejects section longer than 3 characters", () => {
    const { error } = userSchema.validate(userWithClass(validClass({ section: "ABCD" })));

    expect(error.details.map((d) => d.path.join("."))).toContain(sectionPath);
  });

  it("rejects section with a hyphen", () => {
    const { error } = userSchema.validate(userWithClass(validClass({ section: "8-A" })));

    expect(error.details.map((d) => d.path.join("."))).toContain(sectionPath);
  });

  it("rejects empty section", () => {
    const { error } = userSchema.validate(userWithClass(validClass({ section: "" })));

    expect(error.details.map((d) => d.path.join("."))).toContain(sectionPath);
  });

  it("accepts room null", () => {
    const { error } = userSchema.validate(userWithClass(validClass({ room: null })));

    expect(error).toBeUndefined();
  });

  it("rejects room power outside the allowed list", () => {
    const { error } = userSchema.validate(userWithClass(validClass({ room: { power: "bogus" } })));

    expect(error.details.map((d) => d.path.join("."))).toContain("profiles.teacher.classes.0.room.power");
  });

  it("accepts a class with no section and no room, and applies no default section", () => {
    const { error, value } = userSchema.validate(userWithClass(validClass()));

    expect(error).toBeUndefined();
    expect(value.profiles.teacher.classes[0]).not.toHaveProperty("section");
  });
});
