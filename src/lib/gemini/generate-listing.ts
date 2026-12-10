import "server-only";

import { AiProviderError, generateAiJson, isAiAuthError } from "@/lib/gemini/client";
import { buildListingPrompt } from "@/lib/gemini/prompts";
import {
  DEFAULT_EBAY_CONDITION,
  enforceItemSpecifics,
  syncConditionInSpecifics,
  UNBRANDED,
} from "@/lib/listings/item-specifics";
import { sanitizeListingContent } from "@/lib/listings/listing-sanitize";
import { AMAZEF_CATEGORIES, AMAZEF_CATEGORY_TREE } from "@/features/listings/lib/amazef-categories";
import type { GeneratedListing, ListingPlatform, ListingProductSource } from "@/types/listing-generator";

interface AiListingResponse {
  seoTitle?: string;
  descriptionHtml?: string;
  suggestedPrice?: number;
  currency?: string;
  itemSpecifics?: Array<{ name?: string; value?: string }>;
  categorySuggestion?: string;
  condition?: string;
}

function normalizeSeoTitle(
  title: string,
  productTitle: string,
  platform: ListingPlatform,
): string {
  const clean = title.replace(/\s+/g, " ").trim();
  if (platform === "amazef") {
    if (!clean) throw new AiProviderError("Amazef title is empty after content checks.");
    return clean.split(/\s+/).slice(0, 30).join(" ");
  }
  const fallback = productTitle.replace(/\s+/g, " ").trim();
  const candidate = clean || fallback;
  if (candidate.length <= 80) return candidate;
  const cut = candidate.slice(0, 80);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace >= 48 ? cut.slice(0, lastSpace) : cut).trim();
}

function normalizeAmazefCategory(value: string): string | null {
  const [suggestedRoot, ...subcategory] = value.split(">").map((part) => part.trim());
  const root = AMAZEF_CATEGORIES.find((category) => category.toLowerCase() === suggestedRoot?.toLowerCase());
  if (!root) return null;
  const suggestedSubcategory = subcategory.join(" > ");
  const exactSubcategory = AMAZEF_CATEGORY_TREE[root].find(
    (entry) => entry.toLowerCase() === suggestedSubcategory.toLowerCase(),
  );
  return exactSubcategory ? `${root} > ${exactSubcategory}` : null;
}

function normalizedWords(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, " and ")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(" ") ?? "";
}

function normalizeCondition(raw?: string): string {
  const value = raw?.trim() ?? "";
  if (!value) return DEFAULT_EBAY_CONDITION;
  if (/^new with tags$/i.test(value)) return "New with tags";
  if (/^new without tags$/i.test(value)) return "New without tags";
  if (/^new with defects$/i.test(value)) return "New with defects";
  if (/^used$/i.test(value) || /used/i.test(value)) return "Used";
  if (/^new$/i.test(value)) return DEFAULT_EBAY_CONDITION;
  return DEFAULT_EBAY_CONDITION;
}

export async function generateEbayListing(
  product: ListingProductSource,
  recommendedPrice?: number,
  platform: ListingPlatform = "ebay",
): Promise<GeneratedListing> {
  const fallbackPrice = recommendedPrice ?? Number((product.price * 2.5).toFixed(2));
  const currency = product.currency === "USD" ? "GBP" : product.currency;

  let raw: AiListingResponse | null = null;
  let lastError: Error | null = null;

  // Auth failures must not retry. Other failures get one retry (2 attempts max).
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      raw = await generateAiJson<AiListingResponse>(
        buildListingPrompt(product, recommendedPrice ?? fallbackPrice, platform),
        { maxTokens: 4096 },
      );
      if (platform === "amazef") {
        if (!raw.seoTitle?.trim() || !raw.descriptionHtml?.trim()) {
          raw = null;
          throw new AiProviderError("Amazef title and rewritten description are required.");
        }
        if (
          normalizedWords(raw.seoTitle) === normalizedWords(product.title) ||
          (product.description &&
            normalizedWords(raw.descriptionHtml) === normalizedWords(product.description))
        ) {
          raw = null;
          throw new AiProviderError("Amazef listing copy must be reworded from the supplier text.");
        }
        if (!normalizeAmazefCategory(raw.categorySuggestion?.trim() || "")) {
          raw = null;
          throw new AiProviderError("AI category was not an exact Amazef category and subcategory.");
        }
      }
      break;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("AI request failed.");
      if (isAiAuthError(error)) break;
    }
  }

  if (!raw) {
    throw new AiProviderError(
      lastError?.message?.includes("JSON")
        ? "AI failed to generate valid listing after 2 attempts."
        : lastError?.message ?? "AI failed to generate listing after 2 attempts.",
    );
  }

  const condition = normalizeCondition(raw.condition);
  let itemSpecifics = syncConditionInSpecifics(enforceItemSpecifics(raw.itemSpecifics, product));

  const suggestedPrice =
    typeof raw.suggestedPrice === "number" && Number.isFinite(raw.suggestedPrice) && raw.suggestedPrice > 0
      ? Number(raw.suggestedPrice.toFixed(2))
      : fallbackPrice;

  const sanitized = sanitizeListingContent({
    seoTitle: raw.seoTitle ?? product.title,
    descriptionHtml:
      raw.descriptionHtml?.trim() ||
      (platform === "amazef" ? "" : `<p>${product.description ?? product.title}</p>`),
    itemSpecifics,
  });

  itemSpecifics = sanitized.itemSpecifics;

  return {
    seoTitle: normalizeSeoTitle(sanitized.seoTitle, product.title, platform),
    descriptionHtml: sanitized.descriptionHtml,
    suggestedPrice,
    currency: raw.currency?.trim() || currency,
    itemSpecifics,
    categorySuggestion:
      platform === "amazef"
        ? normalizeAmazefCategory(raw.categorySuggestion?.trim() || "") ?? ""
        : raw.categorySuggestion?.trim() || "General",
    categoryId: null,
    condition,
    brand: UNBRANDED,
  };
}
