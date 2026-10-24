// Server-side helpers for the guest pages (/c/<café code>, /t/<old table card>).

/** The API as the web server reaches it (inside Docker this is usually not the browser's URL). */
export const SERVER_API = (process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api").replace(
  /\/+$/,
  "",
);

/** Same shape check as the API's: base64url, sane length. */
export function isWellFormedToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{20,64}$/.test(token);
}
