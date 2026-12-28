/**
 * The account a page was rendered for, sent with every write. Tabs share the session cookie, so a tab left open
 * after someone else signed in would otherwise save the first student's choices to the second student's account.
 */
export const VIEWER_HEADER = "x-hy-viewer";

/** Codes in an error reply that mean the page itself is out of date, whichever request found out. */
export const SESSION_CODES = { notSchool: "NOT_SCHOOL_ACCOUNT", otherViewer: "OTHER_VIEWER" } as const;
