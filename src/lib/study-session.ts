// The public session ID identifies the page that initiated a write.
// Only the server's HttpOnly cookie can authenticate it.
export function studySession() {
  return typeof document === "undefined" ? undefined : document.documentElement.dataset.studySession;
}
export function sessionArgs(): [] | [string] {
  const id = studySession();
  return id ? [id] : [];
}

export function storageScope() {
  return typeof document === "undefined" ? "" : document.documentElement.dataset.studySpace || "";
}
