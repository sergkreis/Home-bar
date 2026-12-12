import { createElement, Fragment } from "react";
import { expect, it, vi } from "vitest";

import { cocktails, ingredients } from "../data/cocktails";
import { rankCocktails } from "../utils/cocktailMatcher";
import { CocktailDetailScreen } from "./CocktailDetailScreen";

const { renderToStaticMarkup } = require("react-dom/server");

vi.mock("react-native", () => ({
  Pressable: Fragment,
  ScrollView: Fragment,
  Text: Fragment,
  View: Fragment,
  StyleSheet: { create: (styles: unknown) => styles },
  useWindowDimensions: () => ({ width: 400 }),
}));
vi.mock("../components/DrinkArt", () => ({ DrinkArt: () => null }));
vi.mock("../components/FavoriteButton", () => ({ FavoriteButton: () => null }));

it("labels only water as optional in a Mint Julep, not mint", () => {
  const julep = cocktails.find(({ id }) => id === "mint-julep")!;
  const [cocktail] = rankCocktails([julep], [], null, ingredients);
  const html = renderToStaticMarkup(createElement(CocktailDetailScreen, {
    cocktail,
    ingredients,
    ownedIngredientIds: [],
    isFavorite: false,
    onAddIngredientToBar: vi.fn(),
    onBack: vi.fn(),
    onToggleFavorite: vi.fn(),
  }));
  expect(html).toContain("Водапо желанию");
  expect(html).not.toContain("Мятапо желанию");
  expect(html).not.toContain("Укрась: Мята.");
});
