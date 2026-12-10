import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import type { ListingDraft, ListOnEbayResult } from "@/types/listing-generator";
import type { AmazefPromotionPayload } from "@/lib/amazef/listing";
import { getAppOrigin } from "@/lib/env";
import { buildDescriptionHtmlWithImages } from "@/features/listings/lib/draft-utils";
import { normalizeAmazefCategoryPath, splitAmazefCategory } from "@/features/listings/lib/amazef-categories";

type SellerUser = {
  id: string;
  email?: string | null;
  role?: string | null;
  seller_status?: string | null;
};

function amazefSupabase(): SupabaseClient | null {
  const url = serverEnv.amazefSupabaseUrl();
  const key = serverEnv.amazefSupabaseServiceKey();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function getDescriptionImageOrigin(): string {
  try {
    return getAppOrigin();
  } catch {
    return "";
  }
}

export function canUseAmazefDirectIntake(): boolean {
  return Boolean(serverEnv.amazefSupabaseUrl() && serverEnv.amazefSupabaseServiceKey());
}

function resolveGallery(draft: ListingDraft): string[] {
  const selected = (draft.photos ?? [])
    .filter((p) => p?.selected && typeof p.url === "string" && p.url.trim())
    .map((p) => p.url.trim());
  if (selected.length) return selected;
  const images = (draft.product.images ?? []).filter(
    (u): u is string => typeof u === "string" && Boolean(u.trim()),
  );
  if (images.length) return images.map((u) => u.trim());
  if (draft.product.imageUrl?.trim()) return [draft.product.imageUrl.trim()];
  return [];
}

function buildVariantSkus(draft: ListingDraft, suggestedPrice: number) {
  const variants = Array.isArray(draft.variants) ? draft.variants : [];
  if (variants.length <= 1) return [] as Array<Record<string, unknown>>;

  return variants.map((row) => {
    const label = String(row.label || "").trim();
    const options: Record<string, string> = {};
    if (label.includes(" / ")) {
      const parts = label.split(" / ").map((p) => p.trim()).filter(Boolean);
      if (parts[0]) options.Colour = parts[0];
      if (parts[1]) options.Size = parts[1];
      for (let i = 2; i < parts.length; i++) options[`Option${i}`] = parts[i];
    } else if (label) {
      options.Variant = label;
    }

    const stockRaw = row.stock ?? row.quantity;
    const stock =
      stockRaw != null && Number.isFinite(Number(stockRaw))
        ? Math.max(0, Math.trunc(Number(stockRaw)))
        : 0;
    const price =
      row.price != null && Number.isFinite(Number(row.price)) && Number(row.price) > 0
        ? Number(row.price)
        : suggestedPrice;
    const imageUrl =
      typeof row.imageUrl === "string" && row.imageUrl.trim() ? row.imageUrl.trim() : null;

    return {
      id: typeof row.id === "string" && row.id.trim() ? row.id.trim() : crypto.randomUUID(),
      options,
      priceGbp: price,
      inventory: stock,
      sku: typeof row.sku === "string" ? row.sku.trim() : null,
      ean: typeof row.ean === "string" && row.ean.trim() ? row.ean.trim() : null,
      imageUrl,
      imageUrls: imageUrl ? [imageUrl] : null,
      useDefaultPhotos: false,
    };
  });
}

function computeInventory(
  draft: ListingDraft,
  variantSkus: Array<Record<string, unknown>>,
): number {
  if (variantSkus.length > 0) {
    return variantSkus.reduce((sum, row) => sum + (Number(row.inventory) || 0), 0);
  }
  const variants = Array.isArray(draft.variants) ? draft.variants : [];
  if (variants.length === 1) {
    const stockRaw = variants[0]?.stock ?? variants[0]?.quantity ?? draft.product.stock;
    if (stockRaw != null && Number.isFinite(Number(stockRaw))) {
      return Math.max(0, Math.trunc(Number(stockRaw)));
    }
  }
  if (draft.product.stock != null && Number.isFinite(Number(draft.product.stock))) {
    return Math.max(0, Math.trunc(Number(draft.product.stock)));
  }
  return 0;
}

async function resolveSeller(
  supabase: SupabaseClient,
  amazefEmail: string,
): Promise<SellerUser | null> {
  const raw = amazefEmail.trim();
  if (!raw) return null;

  const attempts = [raw, raw.toLowerCase()].filter(
    (value, index, arr) => arr.indexOf(value) === index,
  );

  for (const email of attempts) {
    const { data, error } = await supabase
      .from("users")
      .select("id, email, role, seller_status")
      .eq("email", email)
      .maybeSingle();
    if (error) throw error;
    if (data && data.role === "seller") return data as SellerUser;
  }

  const { data, error } = await supabase
    .from("users")
    .select("id, email, role, seller_status")
    .ilike("email", raw)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.role !== "seller") return null;
  return data as SellerUser;
}

async function findExisting(
  supabase: SupabaseClient,
  sellerId: string,
  draft: ListingDraft,
) {
  const internalSku = draft.product.internalProductSku?.trim() || "";
  if (internalSku) {
    const { data, error } = await supabase
      .from("products")
      .select("id, seller_listing_meta")
      .eq("seller_id", sellerId)
      .eq("supplier_sku", internalSku)
      .eq("is_removed", false)
      .maybeSingle();
    if (error) throw error;
    if (data) return data;
  }

  const importSource = draft.product.source?.trim() || "";
  const externalId = draft.product.externalId?.trim() || "";
  if (importSource && externalId) {
    const { data, error } = await supabase
      .from("products")
      .select("id, seller_listing_meta")
      .eq("seller_id", sellerId)
      .eq("import_source", importSource)
      .eq("supplier_product_id", externalId)
      .eq("is_removed", false)
      .maybeSingle();
    if (error) throw error;
    if (data) return data;
  }

  return null;
}

function buildListingUrl(productId: string): string {
  return `https://amazef.com/products/${productId}`;
}

const OPTIONAL_PRODUCT_COLUMNS = [
  "seller_listing_meta",
  "short_description",
  "import_source",
  "platform_commission_percent",
  "supplier_option_groups",
  "is_flash_deal",
  "flash_deal_discount_percent",
  "handling_time_days",
  "approval_status",
  "supplier_sku",
  "video_url",
  "original_price",
  "main_image_index",
  "supplier_product_id",
  "subcategory",
  "sub_category",
] as const;

async function insertProductWithOptionalColumnFallback(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
): Promise<string> {
  const attempt: Record<string, unknown> = { ...row };
  const stripped: string[] = [];

  for (let pass = 0; pass <= OPTIONAL_PRODUCT_COLUMNS.length; pass++) {
    const { data, error } = await supabase.from("products").insert([attempt]).select("id").single();
    if (!error && data?.id != null) {
      if (stripped.length) {
        const patch: Record<string, unknown> = {};
        for (const col of stripped) {
          if (row[col] !== undefined) patch[col] = row[col];
        }
        if (Object.keys(patch).length) {
          await supabase.from("products").update(patch).eq("id", data.id);
        }
      }
      return String(data.id);
    }

    const message = String(error?.message || "");
    if (!/column|does not exist|schema cache/i.test(message)) {
      throw error ?? new Error("Product insert failed");
    }

    let removed = false;
    for (const col of OPTIONAL_PRODUCT_COLUMNS) {
      if (!(col in attempt)) continue;
      if (new RegExp(col, "i").test(message)) {
        delete attempt[col];
        stripped.push(col);
        removed = true;
        break;
      }
    }
    if (!removed) {
      for (const col of OPTIONAL_PRODUCT_COLUMNS) {
        if (col in attempt) {
          delete attempt[col];
          stripped.push(col);
          removed = true;
          break;
        }
      }
    }
    if (!removed) {
      throw error ?? new Error("Product insert failed after optional column fallbacks");
    }
  }

  throw new Error("Product insert failed after optional column fallbacks");
}

async function updateProductWithOptionalColumnFallback(
  supabase: SupabaseClient,
  productId: string,
  sellerId: string,
  row: Record<string, unknown>,
): Promise<void> {
  const attempt: Record<string, unknown> = { ...row };
  for (let pass = 0; pass <= OPTIONAL_PRODUCT_COLUMNS.length; pass++) {
    const { error } = await supabase
      .from("products")
      .update(attempt)
      .eq("id", productId)
      .eq("seller_id", sellerId);
    if (!error) return;

    const message = String(error.message || "");
    if (!/column|does not exist|schema cache/i.test(message)) throw error;
    const missingColumn = OPTIONAL_PRODUCT_COLUMNS.find(
      (column) => column in attempt && new RegExp(column, "i").test(message),
    );
    const columnToRemove = missingColumn ?? OPTIONAL_PRODUCT_COLUMNS.find((column) => column in attempt);
    if (!columnToRemove) throw error;
    delete attempt[columnToRemove];
  }
  throw new Error("Product update failed after optional column fallbacks.");
}

/**
 * Create/update an Amazef listing by writing to Amazef's Supabase directly
 * (same DB the Railway intake API uses). Used when Railway Bearer auth rejects
 * a shared secret that is out of sync.
 */
export async function listDraftOnAmazefDirect(
  userId: string,
  draft: ListingDraft,
  amazefEmail: string,
  _promotions?: AmazefPromotionPayload,
  shippingDaysLabel?: string | null,
  handlingTimeLabel?: string | null,
): Promise<ListOnEbayResult> {
  const supabase = amazefSupabase();
  if (!supabase) {
    throw new Error("Amazef Supabase credentials are not configured.");
  }

  const seller = await resolveSeller(supabase, amazefEmail);
  if (!seller) {
    throw new Error("Amazef seller not found for the connected email.");
  }

  const title = String(draft.listing.seoTitle || "").trim();
  const titleWordCount = title.split(/\s+/).filter(Boolean).length;
  const singleVariantPrice = draft.variants.length === 1 ? Number(draft.variants[0].price) : null;
  const suggestedPrice =
    singleVariantPrice != null && Number.isFinite(singleVariantPrice) && singleVariantPrice > 0
      ? singleVariantPrice
      : Number(draft.listing.suggestedPrice);
  if (!title) throw new Error("Listing title is required.");
  if (titleWordCount > 30) throw new Error("Amazef titles must be 30 words or fewer.");
  if (!Number.isFinite(suggestedPrice) || suggestedPrice <= 0) throw new Error("Listing price is required.");

  const images = resolveGallery(draft);
  if (!images.length) {
    throw new Error("At least one selected photo is required.");
  }
  const categoryPath = normalizeAmazefCategoryPath(draft.listing.categorySuggestion);
  if (!categoryPath) throw new Error("Choose an exact Amazef category and subcategory before listing.");
  const { category, subcategory } = splitAmazefCategory(categoryPath);

  const variantSkus = buildVariantSkus(draft, suggestedPrice);
  const inventory = computeInventory(draft, variantSkus);
  const internalSku = draft.product.internalProductSku?.trim() || "";
  const importSource = draft.product.source?.trim() || "aliexpress";
  const externalId = draft.product.externalId?.trim() || "";
  const shippingDays =
    (shippingDaysLabel || draft.product.shippingDaysLabel || "5-7 business days").trim();
  const handlingDays = (() => {
    const raw = handlingTimeLabel || draft.product.handlingTimeLabel || "1 day";
    const n = Number.parseInt(String(raw).replace(/\D+/g, ""), 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  })();

  const existing = await findExisting(supabase, seller.id, draft);
  const priorMeta =
    existing?.seller_listing_meta && typeof existing.seller_listing_meta === "object"
      ? (existing.seller_listing_meta as Record<string, unknown>)
      : {};

  const sellerListingMeta = {
    ...priorMeta,
    brand: typeof draft.listing.brand === "string" ? draft.listing.brand.trim() : "",
    productCondition:
      typeof draft.listing.condition === "string" && draft.listing.condition.trim()
        ? draft.listing.condition.trim()
        : "New",
    listingFormat: "Buy It Now",
    currency:
      typeof draft.listing.currency === "string" && draft.listing.currency.trim()
        ? draft.listing.currency.trim()
        : "GBP",
    customVariants: [],
    variantSkus,
    handlingTimeDays: handlingDays,
    deliveryFee: 0,
    deliveryFeesByCountry: { uk: 0 },
    deliveryTimesByCountry: { uk: shippingDays },
    deliveryTime: shippingDays,
    shippingDays,
    freeDelivery: true,
    continueSellingWhenOutOfStock: false,
    formPrice: suggestedPrice,
    listingSource: "arbitrage_intake",
    arbitrage: {
      userId,
      externalUserRef: amazefEmail,
      source: importSource,
      externalId,
      internalProductSku: internalSku,
      productUrl: draft.product.productUrl?.trim() || "",
    },
    seller: {
      id: seller.id,
      email: seller.email || null,
      seller_status: seller.seller_status || null,
    },
    submittedAtUtc: (priorMeta.submittedAtUtc as string) || new Date().toISOString(),
    mainImageIndex: 0,
    category,
    subcategory,
  };

  const row = {
    seller_id: seller.id,
    title,
    description: buildDescriptionHtmlWithImages(
      String(draft.listing.descriptionHtml || draft.product.description || title),
      draft.descriptionPhotos,
      getDescriptionImageOrigin(),
      title,
    ),
    short_description: null,
    price: suggestedPrice,
    images,
    main_image_index: 0,
    category,
    subcategory,
    sub_category: subcategory,
    inventory,
    is_active: true,
    is_removed: false,
    approval_status: "approved",
    supplier_sku: internalSku || null,
    video_url: null,
    original_price: null,
    is_flash_deal: false,
    flash_deal_discount_percent: null,
    import_source: importSource,
    supplier_product_id: externalId || null,
    platform_commission_percent: 10,
    handling_time_days: handlingDays,
    seller_listing_meta: sellerListingMeta,
  };

  let productId: string;
  if (existing?.id) {
    await updateProductWithOptionalColumnFallback(supabase, String(existing.id), seller.id, row);
    productId = String(existing.id);
  } else {
    const inserted = await insertProductWithOptionalColumnFallback(supabase, row);
    productId = inserted;
  }

  return {
    sku: internalSku,
    offerId: productId,
    listingId: productId,
    listingUrl: buildListingUrl(productId),
    variants: draft.variants.map((variant) => {
      const source = draft.product.variants?.find((entry) => entry.id === variant.id);
      return {
        sku: variant.sku,
        offerId: productId,
        label: variant.label,
        price: variant.price > 0 ? variant.price : draft.listing.suggestedPrice,
        quantity:
          variant.stock != null && Number.isFinite(Number(variant.stock))
            ? Math.max(0, Math.trunc(Number(variant.stock)))
            : 0,
        aliVariantId: variant.id,
        aliPrice: variant.aliExpressPrice ?? source?.price ?? draft.product.price,
        aliStock: source?.stock ?? draft.product.stock,
      };
    }),
  };
}
