import {SAUDI_KEYWORDS} from "@/lib/saudi-keywords";

function normalize(value: string): string {
  return value.toLocaleLowerCase("ar").normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function hasPhrase(normalizedTitle: string, keyword: string): boolean {
  const normalizedKeyword = normalize(keyword);
  return normalizedKeyword.length > 0 &&
    (" " + normalizedTitle + " ").includes(" " + normalizedKeyword + " ");
}

export type SaudiRelevance = {
  status: "include" | "exclude";
  matchedKeywords: string[];
};

// The headline is the sole classification input. Description is intentionally ignored.
export function classifySaudiRelevance(title: string, _description = ""): SaudiRelevance {
  const normalizedTitle = normalize(title || "");
  if (!normalizedTitle) return { status: "exclude", matchedKeywords: [] };

  const matchedKeywords = SAUDI_KEYWORDS.filter(keyword =>
    hasPhrase(normalizedTitle, keyword)
  );

  return matchedKeywords.length
    ? { status: "include", matchedKeywords }
    : { status: "exclude", matchedKeywords: [] };
}

export function isSaudiRelated(title: string, _description = ""): boolean {
  return classifySaudiRelevance(title).status === "include";
}
