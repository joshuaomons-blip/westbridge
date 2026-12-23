/** Only allows redirects to pages inside the admin area. */
export function safeAdminPath(value: unknown): string {
  return typeof value === "string" && /^\/admin\/[A-Za-z0-9/_-]*$/.test(value) ? value : "/admin/dashboard";
}

/** Authenticator codes: people often type "123 456". Returns null unless it is six digits. */
export function parseCode(value: unknown): string | null {
  const code = String(value ?? "").replace(/[\s-]/g, "");
  return /^[0-9]{6}$/.test(code) ? code : null;
}
