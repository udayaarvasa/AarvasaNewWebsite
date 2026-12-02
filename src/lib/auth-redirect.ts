export function getAuthRedirect(callbackUrl: string | string[] | undefined): string {
  if (typeof callbackUrl !== "string" || !callbackUrl.startsWith("/")) return "/dashboard";

  const origin = "https://aarvasa.com";
  try {
    const url = new URL(callbackUrl, origin);
    if (url.origin === origin && !url.pathname.startsWith("//") && !["/login", "/signup"].includes(url.pathname.replace(/\/+$/, ""))) {
      return url.href.slice(origin.length);
    }
  } catch {
    // Use the dashboard when the requested destination cannot be parsed.
  }
  return "/dashboard";
}

/**
 * Plain-language text for the `error` code Auth.js appends when it sends a
 * failed sign-in back to /login. Unknown codes get a generic message; no
 * caller-supplied text is ever echoed.
 */
export function getAuthErrorMessage(error: string | string[] | undefined): string | null {
  if (typeof error !== "string" || !error) return null;
  switch (error) {
    case "AccessDenied":
      return "Google sign-in was refused for this account. If you created your Aarvasa account with an email and password, sign in with them below. Google sign-in works for Gmail and Google Workspace addresses only.";
    case "OAuthAccountNotLinked":
      return "This email is already linked to a different sign-in method. Use the method you signed up with.";
    case "CredentialsSignin":
      return "Incorrect email or password.";
    // Auth.js reports most callback failures as "Configuration" — usually a
    // Google return page that was reloaded, reached via Back, or raced by a
    // second sign-in tab. A fresh attempt normally succeeds.
    case "Configuration":
      return "Sign-in didn't complete. Please close any other Aarvasa sign-in tabs and try again.";
    default:
      return "Sign-in did not complete. Please try again.";
  }
}
