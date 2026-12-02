/** Only local return paths may be used after sign-in. */
export function getSafeCallbackUrl(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\u0000-\u0020\u007f]/.test(value)
  )
    return "/";
  try {
    const parsed = new URL(value, "https://callback.invalid");
    if (
      parsed.origin !== "https://callback.invalid" ||
      parsed.pathname.startsWith("//") ||
      /%5c/i.test(parsed.pathname)
    )
      return "/";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}
