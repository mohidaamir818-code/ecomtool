"use client";

import { useEffect, useState } from "react";
import type { EbayCategorySuggestion, GeneratedListing, ListingPhotoDraft, ListingPlatform } from "@/types/listing-generator";
import type { EbayConditionOption } from "@/lib/listings/item-specifics";
import { AMAZEF_CATEGORIES, AMAZEF_CATEGORY_TREE, splitAmazefCategory } from "@/features/listings/lib/amazef-categories";
import { ListingDescriptionEditor } from "./ListingDescriptionEditor";
import { EbayConditionSelector } from "./EbayConditionSelector";
import { EbayItemSpecificsForm } from "./EbayItemSpecificsForm";

interface ListingPreviewEditorProps {
  userId: string;
  listing: GeneratedListing;
  onChange: (listing: GeneratedListing) => void;
  descriptionPhotos?: ListingPhotoDraft[];
  platform?: ListingPlatform;
}

export function ListingPreviewEditor({
  userId,
  listing,
  onChange,
  descriptionPhotos,
  platform = "ebay",
}: ListingPreviewEditorProps) {
  const [categoryQuery, setCategoryQuery] = useState(listing.categorySuggestion);
  const [categories, setCategories] = useState<EbayCategorySuggestion[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(false);

  useEffect(() => {
    if (platform === "amazef") {
      return;
    }
    if (categoryQuery.trim().length < 2) {
      setCategories([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoadingCategories(true);
      try {
        const params = new URLSearchParams({
          userId,
          query: categoryQuery.trim(),
        });
        const response = await fetch(`/api/ebay/categories?${params.toString()}`);
        const data = await response.json();
        setCategories(response.ok ? (data.categories ?? []) : []);
      } finally {
        setLoadingCategories(false);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [categoryQuery, userId, platform]);

  function handleConditionChange(condition: EbayConditionOption) {
    onChange({ ...listing, condition });
  }

  const titleWordCount = listing.seoTitle.trim().split(/\s+/).filter(Boolean).length;
  const { category: amazefCategory, subcategory: amazefSubcategory } = splitAmazefCategory(
    listing.categorySuggestion,
  );

  return (
    <div className="space-y-6">
      <div>
        <label className="block text-sm font-medium text-[#111827]">
          Title
          <input
            type="text"
            maxLength={platform === "ebay" ? 80 : undefined}
            value={listing.seoTitle}
            onChange={(event) => {
              const value = event.target.value;
              const words = value.trimStart().split(/\s+/).filter(Boolean);
              onChange({
                ...listing,
                seoTitle:
                  platform === "amazef" && words.length > 30
                    ? words.slice(0, 30).join(" ")
                    : value.trimStart(),
              });
            }}
            className="mt-2 w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-brand"
          />
        </label>
        <p className="mt-1 text-xs text-[#9CA3AF]">
          {platform === "amazef" ? `${titleWordCount}/30 words` : `${listing.seoTitle.length}/80 characters`}
        </p>
      </div>

      <div>
        <p className="text-sm font-medium text-[#111827]">Description</p>
        <div className="mt-2">
          <ListingDescriptionEditor
            value={listing.descriptionHtml}
            onChange={(descriptionHtml) => onChange({ ...listing, descriptionHtml })}
            descriptionPhotos={descriptionPhotos}
          />
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-[#111827]">
          Price
          <input
            type="number"
            min="0"
            step="0.01"
            value={listing.suggestedPrice}
            onChange={(event) =>
              onChange({ ...listing, suggestedPrice: Number(event.target.value) || 0 })
            }
            className="mt-2 w-full max-w-xs rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-brand"
          />
        </label>
      </div>

      <div>
        {platform === "amazef" ? (
          <div className="space-y-3">
            <label className="block text-sm font-medium text-[#111827]">
              Amazef category
              <select
                value={amazefCategory}
                onChange={(event) =>
                  onChange({ ...listing, categorySuggestion: event.target.value, categoryId: null })
                }
                className="mt-2 w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-brand"
              >
                {AMAZEF_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium text-[#111827]">
              Amazef subcategory
              <select
                value={amazefSubcategory}
                onChange={(event) =>
                  onChange({
                    ...listing,
                    categorySuggestion: event.target.value
                      ? `${amazefCategory} > ${event.target.value}`
                      : amazefCategory,
                    categoryId: null,
                  })
                }
                className="mt-2 w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-brand"
              >
                <option value="">Select a subcategory</option>
                {AMAZEF_CATEGORY_TREE[amazefCategory].map((subcategory) => (
                  <option key={subcategory} value={subcategory}>{subcategory}</option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <>
            <label className="block text-sm font-medium text-[#111827]">
              Category
              <input
                type="text"
                value={categoryQuery}
                onChange={(event) => {
                  setCategoryQuery(event.target.value);
                  onChange({ ...listing, categorySuggestion: event.target.value, categoryId: null });
                }}
                className="mt-2 w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-brand"
              />
            </label>
              {loadingCategories ? (
                <p className="mt-2 text-xs text-[#9CA3AF]">Loading categories...</p>
              ) : categories.length > 0 ? (
                <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-gray-200 bg-white">
                  {categories.map((category) => (
                    <button
                      key={category.categoryId}
                      type="button"
                      onClick={() => {
                        setCategoryQuery(category.categoryPath);
                        onChange({
                          ...listing,
                          categorySuggestion: category.categoryPath,
                          categoryId: category.categoryId,
                        });
                      }}
                      className="block w-full border-b border-gray-100 px-3 py-2 text-left text-sm text-[#374151] hover:bg-gray-50 last:border-b-0"
                    >
                      {category.categoryPath}
                    </button>
                  ))}
                </div>
              ) : null}
          </>
        )}
      </div>

      {platform === "ebay" ? <EbayItemSpecificsForm
        userId={userId}
        categoryId={listing.categoryId}
        itemSpecifics={listing.itemSpecifics}
        onChange={(itemSpecifics) => onChange({ ...listing, itemSpecifics })}
      /> : null}

      <EbayConditionSelector value={listing.condition} onChange={handleConditionChange} />
    </div>
  );
}
