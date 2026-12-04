/** Largest combined diff a show_changes card carries. The model-facing result is unaffected. */
export const REVIEW_CARD_MAX_CHARS = 256 * 1024;

export interface ReviewCardPatch {
  patch: string;
  /** Set when whole files were left out of the card to stay within the budget. */
  truncated?: true;
  omitted_files?: number;
}

/**
 * Keep the card's copy of a review within budget by dropping whole files.
 *
 * Hosts keep every tool result for the whole conversation, so a huge diff
 * (a lockfile, generated code) would otherwise travel with every later turn.
 * Files are kept or dropped whole, so the card still parses a valid patch, and
 * a large file does not hide the smaller ones after it.
 */
export function capReviewCardPatch(patch: string, maxChars = REVIEW_CARD_MAX_CHARS): ReviewCardPatch {
  if (patch.length <= maxChars) return { patch };

  const sections = patch.split(/(?=^diff --git )/m);
  let remaining = maxChars;
  let omitted = 0;
  const kept: string[] = [];

  for (const section of sections) {
    if (section.length <= remaining) {
      kept.push(section);
      remaining -= section.length;
    } else {
      omitted++;
    }
  }

  return { patch: kept.join(""), truncated: true, omitted_files: omitted };
}
