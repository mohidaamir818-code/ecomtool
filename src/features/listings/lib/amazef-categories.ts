/** Current top-level categories displayed by the Amazef storefront. */
export const AMAZEF_CATEGORIES = [
  "Tech Accessories",
  "Clothing",
  "Shoes",
  "Bags & Accessories",
  "Beauty & Personal Care",
  "Home & Living",
  "Kitchen & Dining",
  "Pets & Pet Supplies",
  "Automotives",
  "Sports & Outdoors",
  "Toys & Games",
  "Baby & Kids",
  "Jewellery & Watches",
  "Furniture",
  "Tools & Home Improvement",
  "Gaming",
  "Office & Stationery",
  "Gifts & Special Occasions",
] as const;

export function normalizeAmazefCategoryPath(value: string): string {
  const [rawCategory = "", ...rest] = value.split(">").map((part) => part.trim());
  const category = AMAZEF_CATEGORIES.find((entry) => entry.toLowerCase() === rawCategory.toLowerCase());
  return category ? [category, ...rest.filter(Boolean)].join(" > ") : "Home & Living";
}

export function splitAmazefCategory(value: string): { category: string; subcategory: string } {
  const [category, ...rest] = normalizeAmazefCategoryPath(value).split(" > ");
  return { category, subcategory: rest.join(" > ") };
}
