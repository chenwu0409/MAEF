/**
 * The small writing rules of the panel: how a value is put into HTML and
 * how a moment is written down.
 *
 * They live in one module because the panel writes them in two places:
 * the server side renders a table and the page renders the rest. Before
 * this module existed the two places had two different rules — one of
 * them left the quote character unescaped and used it inside an HTML
 * attribute — so the same value could be safe in one place and unsafe in
 * the other. The rule is now written once, here, and both places use it.
 *
 * The functions are plain and self-contained on purpose: the page gets
 * them by their own source text, so a rule of the panel cannot drift
 * between the server and the page.
 */

/**
 * Escapes the five characters that must not reach a page as markup.
 *
 * The apostrophe counts: a value is put into HTML attributes as well as
 * into the text of the page, and an attribute that is closed by a quote
 * inside a value is a hole.
 */
export function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}

/**
 * Writes a moment as `MM/DD HH:MM:SS` in the time of the machine.
 *
 * The date is part of the moment: a round that ran across midnight, or
 * one that stopped days ago, cannot be read without it.
 */
export function formatStamp(milliseconds) {
  if (typeof milliseconds !== "number" || !Number.isFinite(milliseconds) || milliseconds <= 0) {
    return "--";
  }
  const moment = new Date(milliseconds);
  const pad = (value) => String(value).padStart(2, "0");
  return (
    pad(moment.getMonth() + 1) +
    "/" +
    pad(moment.getDate()) +
    " " +
    pad(moment.getHours()) +
    ":" +
    pad(moment.getMinutes()) +
    ":" +
    pad(moment.getSeconds())
  );
}

/**
 * Writes a duration as `HH:MM:SS`.
 *
 * A duration of zero is a fact — the role has not worked yet — and is
 * written as `00:00:00`, not as a missing value.
 */
export function formatDuration(milliseconds) {
  if (typeof milliseconds !== "number" || !Number.isFinite(milliseconds) || milliseconds < 0) {
    return "--:--:--";
  }
  const seconds = Math.floor(milliseconds / 1000);
  const pad = (value) => String(value).padStart(2, "0");
  return (
    pad(Math.floor(seconds / 3600)) +
    ":" +
    pad(Math.floor((seconds % 3600) / 60)) +
    ":" +
    pad(seconds % 60)
  );
}
