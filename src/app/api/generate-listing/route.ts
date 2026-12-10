import { NextRequest, NextResponse } from "next/server";
import { AiProviderError } from "@/lib/gemini/client";
import { generateEbayListing } from "@/lib/gemini/generate-listing";
import { fetchListingProductSource } from "@/lib/listings/product-source";
import { logUserApiRequest } from "@/lib/requests/tracker";
import { requireActiveUser, userBlockErrorResponse } from "@/lib/user/block-api-helpers";
import type { ListingPlatform, ListingProductSource } from "@/types/listing-generator";

export async function POST(request: NextRequest) {
  let userId: string | null = null;

  try {
    const body = (await request.json()) as {
      userId?: string;
      url?: string;
      product?: ListingProductSource;
      recommendedPrice?: number;
      platform?: ListingPlatform;
    };
    userId = body.userId?.trim() ?? null;

    if (!userId) {
      return NextResponse.json({ error: "userId is required." }, { status: 400 });
    }

    const accessDenied = await requireActiveUser(userId);
    if (accessDenied) return accessDenied;

    const product =
      body.product ??
      (body.url?.trim() ? await fetchListingProductSource(body.url.trim()) : null);

    if (!product) {
      return NextResponse.json(
        { error: "AliExpress product URL or product data is required." },
        { status: 400 },
      );
    }

    const listing = await generateEbayListing(
      product,
      body.recommendedPrice,
      body.platform === "amazef" ? "amazef" : "ebay",
    );

    void logUserApiRequest({
      userId,
      endpoint: "/api/generate-listing",
      method: "POST",
      status: "success",
    });

    return NextResponse.json({ success: true, product, listing });
  } catch (error) {
    const blocked = userBlockErrorResponse(error);
    if (blocked) return blocked;

    const message = error instanceof Error ? error.message : "Failed to generate listing.";
    const isAiJsonFailure =
      error instanceof AiProviderError ||
      (error instanceof Error && /json|parse/i.test(error.message));

    if (userId) {
      void logUserApiRequest({
        userId,
        endpoint: "/api/generate-listing",
        method: "POST",
        status: "failed",
      });
    }
    return NextResponse.json(
      {
        error: isAiJsonFailure
          ? "AI generation failed. Please try again."
          : message,
        retryable: isAiJsonFailure,
      },
      { status: 500 },
    );
  }
}
