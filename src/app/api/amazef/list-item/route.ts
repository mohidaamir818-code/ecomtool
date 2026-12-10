import { NextRequest, NextResponse } from "next/server";
import { buildAmazefPromotionsFromDraft } from "@/lib/amazef/build-promotions";
import { AmazefListingError, listDraftOnAmazef } from "@/lib/amazef/listing";
import { saveListedProduct } from "@/lib/listings/listed-products-service";
import { assertUniqueVariantSkus, resolveVariantSkuForEbay } from "@/lib/listings/internal-sku";
import { logUserApiRequest } from "@/lib/requests/tracker";
import { requireActiveUser, userBlockErrorResponse } from "@/lib/user/block-api-helpers";
import type { ListingDraft } from "@/types/listing-generator";

/** AI merge can leave backup originals as selected:false; treat any real photo as usable. */
function ensureListingPhotosSelected(draft: ListingDraft): ListingDraft {
  const photos = draft.photos ?? [];
  if (photos.length === 0) return draft;
  if (photos.some((photo) => photo.selected)) return draft;
  return {
    ...draft,
    photos: photos.map((photo) => ({ ...photo, selected: true })),
  };
}

function validateDraft(draft: ListingDraft): string | null {
  if (!draft.listing.seoTitle.trim()) return "Title is required.";
  if (draft.listing.seoTitle.trim().split(/\s+/).filter(Boolean).length > 30) {
    return "Amazef titles must be 30 words or fewer.";
  }
  if (draft.listing.suggestedPrice <= 0) return "Price must be greater than 0.";
  if (!draft.photos.some((photo) => Boolean(photo.url?.trim()))) {
    return "Select at least one photo.";
  }

  if (!draft.product.internalProductSku?.trim()) {
    return "Internal product SKU is missing. Re-open the listing wizard to assign SKUs.";
  }

  for (const variant of draft.variants) {
    if (variant.price <= 0) return "All variant prices must be greater than 0.";
    if (variant.stock < 0) return "Variant stock cannot be negative.";
    try {
      resolveVariantSkuForEbay(variant);
    } catch (error) {
      return error instanceof Error ? error.message : "Variant SKU is invalid.";
    }
  }

  try {
    assertUniqueVariantSkus(draft.variants);
  } catch (error) {
    return error instanceof Error ? error.message : "Variant SKUs must be unique.";
  }

  return null;
}

export async function POST(request: NextRequest) {
  let userId: string | null = null;

  try {
    const body = (await request.json()) as {
      userId?: string;
      draft?: ListingDraft;
    };

    userId = body.userId?.trim() ?? null;

    if (!userId) {
      return NextResponse.json({ error: "userId is required." }, { status: 400 });
    }

    if (!body.draft) {
      return NextResponse.json({ error: "draft is required." }, { status: 400 });
    }

    const draft = ensureListingPhotosSelected(body.draft);

    const validationError = validateDraft(draft);
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }

    const accessDenied = await requireActiveUser(userId);
    if (accessDenied) return accessDenied;

    const result = await listDraftOnAmazef(
      userId,
      draft,
      buildAmazefPromotionsFromDraft(draft, draft.pricingBreakdown?.recommendedPrice),
    );

    try {
      await saveListedProduct(userId, "amazef", draft, result);
    } catch (error) {
      console.error("[Amazef list-item] Failed to save listed product:", error);
    }

    void logUserApiRequest({
      userId,
      endpoint: "/api/amazef/list-item",
      method: "POST",
      status: "success",
    });

    return NextResponse.json({ success: true, result });
  } catch (error: unknown) {
    const blocked = userBlockErrorResponse(error);
    if (blocked) return blocked;

    const message = error instanceof Error ? error.message : "Failed to list item on Amazef.";

    if (error instanceof AmazefListingError) {
      console.error("[Amazef list-item] Amazef upstream error:", {
        status: error.status,
        message: error.message,
        bodyPreview: error.rawBody.replace(/\s+/g, " ").slice(0, 300),
      });
    } else {
      console.error("[Amazef list-item] Unexpected error:", error);
    }

    if (userId) {
      void logUserApiRequest({
        userId,
        endpoint: "/api/amazef/list-item",
        method: "POST",
        status: "failed",
      });
    }

    // Keep 4xx from Amazef (auth/validation). Map other failures to 502/500 with JSON body
    // so the UI never only sees a blank "Internal Server Error".
    let status = 500;
    if (error instanceof AmazefListingError) {
      if (error.status >= 400 && error.status < 500) status = error.status;
      else if (error.status === 502 || error.status === 504) status = error.status;
      else status = 502;
    }

    return NextResponse.json({ success: false, error: message, status }, { status });
  }
}
