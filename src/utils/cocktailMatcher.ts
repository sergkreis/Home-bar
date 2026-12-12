import { Cocktail, Ingredient, TasteTag } from "../data/types";

export type RankedCocktail = Cocktail & {
  missingIngredients: string[];
  availableCount: number;
  matchRatio: number;
};

// These ingredients are usually garnishes, but part of the drink in these recipes.
const essentialByRecipe = new Map<string, string>([
  ["mint-julep", "mint"],
  ["mojito", "mint"],
  ["caipirinha", "lime"],
  ["pornstar-martini", "lime"],
  ["pina-colada", "pineapple"],
  ["irish-coffee", "whipped-cream"],
]);

export function getRequiredIngredientIds(
  cocktail: Pick<Cocktail, "id" | "recipeIngredients">,
  ingredientById: ReadonlyMap<string, Ingredient>,
): string[] {
  const essential = essentialByRecipe.get(cocktail.id);
  const required = cocktail.recipeIngredients.filter(({ ingredientId, amount }) => {
    if (/^(для украшения|garnish)$/i.test(amount.trim())) return false;
    const ingredient = ingredientById.get(ingredientId);
    return ingredientId === essential || (!ingredient?.isGarnish && !ingredient?.isOptionalDefault);
  });
  const rows = required.length ? required : cocktail.recipeIngredients;
  return rows.map(({ ingredientId }) => ingredientId);
}

export function rankCocktails(
  cocktailList: Cocktail[],
  selectedIngredients: string[],
  activeTaste: TasteTag | null,
  ingredientCatalog: Ingredient[] = [],
): RankedCocktail[] {
  const owned = new Set(selectedIngredients);
  const ingredientById = new Map(ingredientCatalog.map((ingredient) => [ingredient.id, ingredient]));

  return cocktailList
    .filter((cocktail) => (activeTaste ? cocktail.taste.includes(activeTaste) : true))
    .map((cocktail) => {
      const matchingIngredientIds = getRequiredIngredientIds(cocktail, ingredientById);
      const missingIngredients = matchingIngredientIds.filter((ingredient) => !owned.has(ingredient));
      const availableCount = matchingIngredientIds.length - missingIngredients.length;

      return {
        ...cocktail,
        missingIngredients,
        availableCount,
        matchRatio: availableCount / matchingIngredientIds.length,
      };
    })
    .sort((left, right) => {
      if (right.matchRatio !== left.matchRatio) {
        return right.matchRatio - left.matchRatio;
      }

      if (left.missingIngredients.length !== right.missingIngredients.length) {
        return left.missingIngredients.length - right.missingIngredients.length;
      }

      return left.name.localeCompare(right.name);
    });
}
