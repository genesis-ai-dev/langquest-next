// Whether the film runs as a phone (e2e/asPhone.ts), not as the web app on a computer: read once, before the page draws.
export const AS_PHONE = (globalThis as { __langquestAsPhone?: boolean }).__langquestAsPhone === true;
