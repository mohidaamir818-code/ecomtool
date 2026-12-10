/** Category and subcategory labels currently published on Amazef. */
export const AMAZEF_CATEGORY_TREE = {
  "Tech Accessories": ["Phone Accessories", "Chargers", "Power Banks", "Cables & Adapters", "Computer Accessories", "Headphones", "Earbuds", "Speakers", "Gaming Accessories", "Smart Home Devices"],
  Clothing: ["Men's Clothing", "Women's Clothing", "Kids' Clothing", "Baby Clothing", "Sportswear & Activewear", "Jackets & Coats", "Tops & T-Shirts", "Dresses", "Jeans & Trousers", "Shorts", "Underwear & Sleepwear"],
  Shoes: ["Men's Shoes", "Women's Shoes", "Kids' Shoes", "Trainers", "Boots", "Sandals", "Slippers", "Sports Shoes"],
  "Bags & Accessories": ["Handbags", "Backpacks", "Travel Bags", "Laptop Bags", "Wallets & Purses", "Luggage", "Belts", "Sunglasses", "Hats & Caps", "Scarves"],
  "Beauty & Personal Care": ["Skincare", "Makeup", "Hair Care", "Hair Styling Tools", "Perfume & Fragrances", "Men's Grooming", "Beauty Tools", "Nail Care", "Personal Care"],
  "Home & Living": ["Home Decor", "Lighting", "Bedding", "Cushions", "Curtains", "Rugs", "Storage & Organisation", "Cleaning & Laundry", "Bathroom Accessories", "Garden & Outdoor"],
  "Kitchen & Dining": ["Kitchen Appliances", "Cookware", "Kitchen Tools & Gadgets", "Kitchen Storage", "Tableware & Dinnerware", "Drinkware", "Bakeware", "Coffee & Tea Accessories"],
  "Pets & Pet Supplies": ["Dog Supplies", "Cat Supplies", "Bird Supplies", "Fish & Aquarium", "Small Pet Supplies", "Pet Toys", "Pet Beds", "Pet Accessories", "Pet Grooming"],
  Automotives: ["Car Accessories", "Car Electronics", "Car Care & Cleaning", "Car Interior Accessories", "Car Exterior Accessories", "Motorcycle Accessories", "Motorcycle Parts", "Vehicle Tools", "Automotive Safety"],
  "Sports & Outdoors": ["Gym & Fitness", "Exercise Accessories", "Cycling", "Camping", "Hiking", "Football", "Cricket", "Swimming", "Sports Accessories"],
  "Toys & Games": ["Educational Toys", "Action Figures", "Dolls", "Toy Vehicles", "Building Toys", "Baby Toys", "Outdoor Toys", "Board Games", "Puzzles", "Collectibles"],
  "Baby & Kids": ["Baby Feeding", "Baby Care", "Nursery", "Pushchairs & Strollers", "Car Seats", "Kids Accessories"],
  "Jewellery & Watches": ["Necklaces", "Earrings", "Rings", "Bracelets", "Watches", "Jewellery Accessories"],
  Furniture: ["Living Room Furniture", "Bedroom Furniture", "Office Furniture", "Storage Furniture", "Dining Room Furniture", "Garden Furniture"],
  "Tools & Home Improvement": ["Hand Tools", "Power Tools", "Tool Accessories", "Hardware", "Electrical Supplies", "Plumbing Supplies", "Home Security", "Building Supplies"],
  Gaming: ["Gaming Consoles", "Video Games", "Gaming Controllers", "PC Gaming Accessories", "Gaming Headsets"],
  "Office & Stationery": ["Office Supplies", "Stationery", "School Supplies", "Printers & Ink", "Paper Products", "Desk Accessories"],
  "Gifts & Special Occasions": ["Gifts for Him", "Gifts for Her", "Birthday Gifts", "Christmas Gifts", "Valentine's Gifts", "Mother's Day Gifts", "Father's Day Gifts", "Personalised Gifts", "Gift Sets", "Anniversary Gifts"],
} as const;

export type AmazefCategory = keyof typeof AMAZEF_CATEGORY_TREE;

export const AMAZEF_CATEGORIES = Object.keys(AMAZEF_CATEGORY_TREE) as AmazefCategory[];

export function splitAmazefCategory(value: string): { category: AmazefCategory; subcategory: string } {
  const [rawCategory = "", rawSubcategory = ""] = value.split(">").map((part) => part.trim());
  const category = AMAZEF_CATEGORIES.find((entry) => entry.toLowerCase() === rawCategory.toLowerCase()) ?? "Home & Living";
  const subcategory = AMAZEF_CATEGORY_TREE[category].find(
    (entry) => entry.toLowerCase() === rawSubcategory.toLowerCase(),
  ) ?? "";
  return { category, subcategory };
}

export function normalizeAmazefCategoryPath(value: string): string {
  const [rawCategory = "", rawSubcategory = "", ...extra] = value.split(">").map((part) => part.trim());
  const category = AMAZEF_CATEGORIES.find((entry) => entry.toLowerCase() === rawCategory.toLowerCase());
  if (!category || extra.length > 0) return "";
  const subcategory = AMAZEF_CATEGORY_TREE[category].find(
    (entry) => entry.toLowerCase() === rawSubcategory.toLowerCase(),
  );
  return subcategory ? `${category} > ${subcategory}` : "";
}
