import { expect, it } from "vitest";

import { cocktails, ingredients } from "../data/cocktails";
import { rankCocktails } from "./cocktailMatcher";
import { buildShoppingSuggestions } from "./shoppingAdvisor";

it("counts both singles and the exact pair, but not ready or unrelated drinks", () => {
  const drinks = [
    ["gin"],
    ["tonic"],
    ["tonic", "gin"],
    ["gin", "tonic"],
    ["vodka"],
    ["vodka", "gin"],
    ["gin", "tonic", "vodka"],
  ].map((ids, index) => ({
    ...cocktails[index],
    ingredients: ids,
    recipeIngredients: ids.map((ingredientId) => ({ ingredientId, amount: "30 мл" })),
  }));
  const ranked = rankCocktails([...drinks, cocktails.find(({ id }) => id === "b-52")!],
    ["irish-cream", "grand-marnier", "coffee-liqueur"], null, ingredients);
  const suggestions = buildShoppingSuggestions(ranked, ingredients);

  expect(suggestions[0].ids).toEqual(["gin", "tonic"]);
  expect(suggestions[0].cocktailCount).toBe(4);
  expect(suggestions[0].unlockedCocktails.slice().sort()).toEqual(
    drinks.slice(0, 4).map(({ name }) => name).sort(),
  );
  expect(suggestions.find(({ ids }) => ids.length === 1 && ids[0] === "gin")?.cocktailCount).toBe(1);
});
