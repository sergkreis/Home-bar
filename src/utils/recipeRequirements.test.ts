import { describe, expect, it } from "vitest";

import { cocktails, ingredients } from "../data/cocktails";
import { getRequiredIngredientIds, rankCocktails } from "./cocktailMatcher";

describe("recipe-specific requirements", () => {
  it.each([
    ["mint-julep", "mint"],
    ["mojito", "mint"],
    ["caipirinha", "lime"],
    ["pornstar-martini", "lime"],
    ["pina-colada", "pineapple"],
    ["irish-coffee", "whipped-cream"],
  ])("does not mark %s ready without %s", (id, essential) => {
    const recipe = cocktails.find((cocktail) => cocktail.id === id)!;
    const owned = recipe.ingredients.filter((ingredient) => ingredient !== essential);
    const [match] = rankCocktails([recipe], owned, null, ingredients);

    expect(match.missingIngredients).toEqual([essential]);
    expect(match.matchRatio).toBeLessThan(1);
  });
});

it("uses current recipe rows, not a stale id list or the static recipe", () => {
  const julep = cocktails.find(({ id }) => id === "mint-julep")!;
  const edited = {
    ...julep,
    recipeIngredients: [
      { ingredientId: "bourbon", amount: "50 мл" },
      { ingredientId: "new-syrup", amount: "5 мл" },
      { ingredientId: "lime", amount: "для украшения" },
    ],
  };
  const catalog = new Map(ingredients.map((item) => [item.id, item]));
  expect(getRequiredIngredientIds(edited, catalog)).toEqual(["bourbon", "new-syrup"]);
  expect(rankCocktails([edited], ["bourbon"], null, ingredients)[0].missingIngredients)
    .toEqual(["new-syrup"]);
});

it.each(["для украшения", "Garnish"])('respects explicit "%s" on a remote lime row', (amount) => {
  const original = cocktails.find(({ id }) => id === "pornstar-martini")!;
  const recipe = {
    ...original,
    recipeIngredients: [
      { ingredientId: "vodka", amount: "40 мл" },
      { ingredientId: "lime-juice", amount: "10 мл" },
      { ingredientId: "lime", amount },
    ],
  };
  const [match] = rankCocktails([recipe], ["vodka"], null, ingredients);
  expect(match.missingIngredients).toEqual(["lime-juice"]);
});
