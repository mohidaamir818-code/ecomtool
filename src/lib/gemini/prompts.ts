import "server-only";

import type { ListingProductSource, ListingPlatform } from "@/types/listing-generator";
import { AMAZEF_CATEGORY_TREE } from "@/features/listings/lib/amazef-categories";
import {
  CANONICAL_ITEM_SPECIFIC_NAMES,
  DEFAULT_EBAY_CONDITION,
  extractVariantAttributes,
  MPN_DOES_NOT_APPLY,
  SEE_DESCRIPTION,
  UNBRANDED,
} from "@/lib/listings/item-specifics";

export function buildListingPrompt(
  product: ListingProductSource,
  recommendedPrice?: number,
  platform: ListingPlatform = "ebay",
): string {
  const price =
    recommendedPrice ?? Number((product.price * 2.5).toFixed(2));
  const currency = product.currency === "USD" ? "GBP" : product.currency;
  const { colors, sizes } = extractVariantAttributes(product.variants);
  const variantLabels = product.variants?.map((variant) => variant.label).join(", ") ?? "None";

  const fieldList = CANONICAL_ITEM_SPECIFIC_NAMES.join(", ");

  const platformName = platform === "amazef" ? "Amazef UK" : "eBay UK";
  const titleLengthRule =
    platform === "amazef"
      ? "- MUST contain no more than 30 words; use fewer when that gives a clearer, natural title"
      : "- MUST be 80 characters or fewer";
  const amazefCategoryTree = Object.entries(AMAZEF_CATEGORY_TREE)
    .map(([category, subcategories]) => `${category}: ${subcategories.join(", ")}`)
    .join("\n");

  return `You are an expert ${platformName} listing copywriter for online sellers.

Create a complete, search-optimized marketplace listing from this product data.

PRODUCT DATA:
- Title: ${product.title}
- Price: ${product.price} ${product.currency}
- Description: ${product.description ?? product.title}
- Images available: ${product.images.length}
- Variant labels: ${variantLabels}
- Detected colors: ${colors.length > 0 ? colors.join(", ") : "none"}
- Detected sizes: ${sizes.length > 0 ? sizes.join(", ") : "none"}

RULES FOR seoTitle:
- Write a fresh, original SEO title from the product facts. Do not copy the supplier title or preserve its phrase order; reword it naturally while keeping the product identity accurate
${titleLengthRule}
- Start with the most searchable main keyword first
- Include key feature and condition (New)
- No brand names — never use Nike, Apple, Samsung, etc.
- No ALL CAPS spam, no emojis
- NEVER mention suppliers, marketplaces, China, dropshipping, wholesale, warehouses, or processing times

RULES FOR descriptionHtml:
- Valid, clean HTML: h2, p, ul, li, strong
- Write a fresh description in your own words. Paraphrase the supplier description sentence by sentence; keep the same supported product facts, but change the wording and sentence structure. Do not copy supplier sentences or phrases
- Start with an H2 using the rewritten product name; do not copy the supplier title into the heading
- Lead with the main product keyword naturally in the opening paragraph; use related terms only when they accurately describe this item
- Key features as bullet points with bold labels (e.g. <strong>Material:</strong> ...)
- Include Compatibility section if relevant
- Include package contents only when supported by the supplied product data; do not invent features, materials, compatibility, certifications, or guarantees
- Include a concise, factual closing sentence; never invent a warranty or guarantee
- Concise HTML, max ~400 words, professional English, no grammar errors
- NEVER mention: AliExpress, Alibaba, China, dropshipping, supplier, wholesale, DHgate, Temu, Made in China, Ships from China, processing time, warehouse

RULES FOR itemSpecifics:
- Return ALL of these exact field names: ${fieldList}
- Brand: always "${UNBRANDED}"
- MPN: always "${MPN_DOES_NOT_APPLY}"
- Unit: default "Unit"
- Number of Items: default "1"
- Color: use variant colors when available (${colors.join(", ") || "infer from product"})
- For UK listings, Color values must be real color names (Black, White, etc.); use Multicolor if unknown
- Size: use variant sizes when available (${sizes.join(", ") || "infer from product"})
- Department: detect from title, description, and variants — use Men's, Women's, Unisex, Boys, or Girls
- Size Type: Regular unless Plus or Petite is clearly indicated
- Age Group: Adult unless Kids, Children, Boys, or Girls is indicated
- For any field you cannot determine confidently, use "${SEE_DESCRIPTION}" — NEVER use "Unknown"
- NEVER include Country/Region of Manufacture
- Do NOT include Condition in itemSpecifics (condition is a separate field)

OTHER RULES:
- suggestedPrice: use ${price} ${currency}
- categorySuggestion: choose the most specific accurate category and subcategory path for ${platformName}
${platform === "amazef" ? `- Select only an exact Amazef category and subcategory from this current taxonomy. Return the exact labels joined as "Category > Subcategory"; do not invent, rename, or substitute taxonomy labels:\n${amazefCategoryTree}` : "- Use the best eBay UK category path as text."}
- condition: "${DEFAULT_EBAY_CONDITION}" unless clearly used product
- brand: ALWAYS "${UNBRANDED}"

IMPORTANT VERo SAFETY:
- If this product appears to be a counterfeit or replica of a branded product, or if it shows any brand logos in images, you MUST flag it as a VeRO violation.
- Never generate a listing for branded products (Nike, Adidas, Apple, Samsung, Louis Vuitton, etc.).
- If branded content is detected, do not produce listing copy — the listing must be blocked.

CRITICAL JSON RULES:
- Response must be valid JSON only — no markdown, no code fences, no extra text
- Must start with { and end with }
- No trailing commas, no comments inside JSON
- Escape quotes and newlines inside string values
- Keep the description concise and useful; prioritize accurate paraphrasing over matching the supplier's wording

Return ONLY valid JSON with this exact shape:
{
  "seoTitle": string,
  "descriptionHtml": string,
  "suggestedPrice": number,
  "currency": string,
  "itemSpecifics": [{ "name": string, "value": string }],
  "categorySuggestion": string,
  "condition": string,
  "brand": string
}`;
}

export function buildVeroCheckPrompt(product: ListingProductSource, title?: string): string {
  const variantLabels = product.variants?.map((variant) => variant.label).join(", ") ?? "none";

  return `You are an eBay VeRO and policy compliance expert for UK sellers.

Analyze this product for listing safety on eBay UK.

PRODUCT:
- Title: ${title ?? product.title}
- Source title: ${product.title}
- Description: ${product.description ?? "n/a"}
- Variant labels: ${variantLabels}
- Price: ${product.price} ${product.currency}

Check for:
1. Counterfeit or high-risk branded goods (Nike, Adidas, Apple, Samsung, Disney, Louis Vuitton, Gucci, Puma, Sony, PlayStation, Xbox, etc.)
2. Brand names in title, description, or variant labels
3. eBay banned or restricted categories (weapons, drugs, replicas, etc.)
4. Restricted words (Replica, 1:1, OEM fake, knockoff, etc.)

Return ONLY valid JSON:
{
  "safe": boolean,
  "isCounterfeitOrBranded": boolean,
  "isBannedCategory": boolean,
  "hasRestrictedWords": boolean,
  "warnings": string[],
  "summary": string
}

If ANY brand or high risk is detected, set safe to false and isCounterfeitOrBranded to true.`;
}
