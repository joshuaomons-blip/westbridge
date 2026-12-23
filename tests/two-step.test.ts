import { describe, expect, it } from "vitest";
import { parseCode, safeAdminPath } from "../src/lib/two-step";

describe("two-step helpers", () => {
  it("accepts six digits, with or without a space", () => {
    expect(parseCode("123456")).toBe("123456");
    expect(parseCode("123 456")).toBe("123456");
    for (const bad of ["12345", "1234567", "abcdef", "", null]) expect(parseCode(bad)).toBeNull();
  });
  it("never redirects outside the admin area", () => {
    expect(safeAdminPath("/admin/shipments")).toBe("/admin/shipments");
    for (const bad of ["//evil.com", "https://evil.com", "/admin/../en", "/admin/\\evil", undefined])
      expect(safeAdminPath(bad)).toBe("/admin/dashboard");
  });
});
