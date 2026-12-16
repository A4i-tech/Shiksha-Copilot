const { newShareToken, hashShareToken, isShareTokenShape, looksLikeLoginToken } = require("../../../helper/share.token");

describe("share token", () => {
  it("is 128 random bits as 22 url-safe characters, different every time", () => {
    const a = newShareToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(isShareTokenShape(a)).toBe(true);
    expect(newShareToken()).not.toBe(a);
  });
  it("is stored only as a sha-256 hex digest", () => {
    const t = newShareToken();
    expect(hashShareToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashShareToken(t)).not.toContain(t);
    expect(hashShareToken(t)).toBe(hashShareToken(t));
  });
  it.each([[""], ["short"], ["7KQ2"], ["a".repeat(23)], [null], ["bad token with space...."]])("rejects a bad shape without a lookup: %j", (v) => {
    expect(isShareTokenShape(v)).toBe(false);
  });
  it("can tell a login token from a share token", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJfaWQiOiIxMjMifQ.abcdefghijk";
    expect(looksLikeLoginToken(`https://h/api/public/s/${jwt}`)).toBe(true);
    expect(looksLikeLoginToken(`https://h/api/public/s/${newShareToken()}`)).toBe(false);
  });
});
