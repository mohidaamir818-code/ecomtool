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
import { AMAZEF_CATEGORIES } from "@/features/listings/lib/amazef-categories";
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

function normalizeSeoTitle(title: string, productTitle: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  const fallback = productTitle.replace(/\s+/g, " ").trim();
  const candidate = clean || fallback;
  if (candidate.length <= 80) return candidate;
  const cut = candidate.slice(0, 80);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace >= 48 ? cut.slice(0, lastSpace) : cut).trim();
}

function normalizeAmazefCategory(value: string, product: ListingProductSource): string {
  const [suggestedRoot, ...subcategory] = value.split(">").map((part) => part.trim());
  const root = AMAZEF_CATEGORIES.find((category) => category.toLowerCase() === suggestedRoot?.toLowerCase());
  if (root) return [root, ...subcategory.filter(Boolean)].join(" > ");

  const text = `${product.title} ${product.description ?? ""} ${value}`.toLowerCase();
  const rules: Array<[string, RegExp]> = [
    ["Tech Accessories", /phone|charger|cable|adapter|computer|headphone|earbud|speaker|power bank|smart home|tablet|usb|tech/],
    ["Clothing", /shirt|dress|coat|jacket|trouser|sock|vest|clothing|hoodie|sweater|underwear/],
    ["Shoes", /shoe|sneaker|boot|slipper|sandal|footwear/],
    ["Bags & Accessories", /bag|wallet|purse|backpack|luggage|handbag/],
    ["Beauty & Personal Care", /beauty|skin|cosmetic|makeup|hair|tooth|shaver|groom|personal care/],
    ["Kitchen & Dining", /kitchen|cook|utensil|pan |pot |dining|food storage|bottle|mug/],
    ["Pets & Pet Supplies", /pet|dog|cat|puppy|kitten|aquarium/],
    ["Automotives", /car |automotive|vehicle|motorcycle|auto |windshield|steering/],
    ["Sports & Outdoors", /sport|fitness|camping|outdoor|hiking|cycling|exercise|fishing/],
    ["Toys & Games", /toy|game|puzzle|doll|lego|playset/],
    ["Baby & Kids", /baby|infant|toddler|kids|children/],
    ["Jewellery & Watches", /jewel|watch|bracelet|necklace|earring|ring/],
    ["Furniture", /furniture|chair|table|sofa|desk|shelf|cabinet/],
    ["Tools & Home Improvement", /tool|drill|screw|repair|hardware|plumbing|electrical|improvement/],
    ["Gaming", /gaming|console|controller|playstation|xbox/],
    ["Office & Stationery", /office|stationery|pen |notebook|printer|desk organizer/],
    ["Gifts & Special Occasions", /gift|birthday|christmas|party|wedding|holiday/],
  ];
  const match = rules.find(([, pattern]) => pattern.test(text))?.[0];
  return match ?? "Home & Living";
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
    descriptionHtml: raw.descriptionHtml?.trim() || `<p>${product.description ?? product.title}</p>`,
    itemSpecifics,
  });

  itemSpecifics = sanitized.itemSpecifics;

  return {
    seoTitle: normalizeSeoTitle(sanitized.seoTitle, product.title),
    descriptionHtml: sanitized.descriptionHtml,
    suggestedPrice,
    currency: raw.currency?.trim() || currency,
    itemSpecifics,
    categorySuggestion:
      platform === "amazef"
        ? normalizeAmazefCategory(raw.categorySuggestion?.trim() || "", product)
        : raw.categorySuggestion?.trim() || "General",
    categoryId: null,
    condition,
    brand: UNBRANDED,
  };
}
