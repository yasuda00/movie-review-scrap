import assert from "node:assert/strict";
import test from "node:test";
import { pickBestSourceUrl } from "./reviews.ts";

test("pickBestSourceUrl rejects wrong-year Rotten Tomatoes reviews URL in favor of matching movie", () => {
  const picked = pickBestSourceUrl(
    "rotten_tomatoes",
    [
      {
        url: "https://www.rottentomatoes.com/m/parasite_1982/reviews/all-audience",
        title: "Parasite (1982) - Audience Reviews",
      },
      {
        url: "https://www.rottentomatoes.com/m/parasite_2019",
        title: "Parasite (2019) | Rotten Tomatoes",
      },
    ],
    { releaseYear: 2019 }
  );

  assert.equal(
    picked,
    "https://www.rottentomatoes.com/m/parasite_2019"
  );
});

test("pickBestSourceUrl strips Rotten Tomatoes /reviews suffix to canonical movie page", () => {
  const picked = pickBestSourceUrl(
    "rotten_tomatoes",
    ["https://www.rottentomatoes.com/m/parasite_2019/reviews/all-critics"],
    { releaseYear: 2019 }
  );

  assert.equal(picked, "https://www.rottentomatoes.com/m/parasite_2019");
});

test("pickBestSourceUrl prefers canonical Letterboxd film page over user review path", () => {
  const picked = pickBestSourceUrl(
    "letterboxd",
    [
      "https://letterboxd.com/jasongg/film/parasite-2019/reviews/",
      "https://letterboxd.com/film/parasite-2019/",
    ],
    { releaseYear: 2019 }
  );

  assert.equal(picked, "https://letterboxd.com/film/parasite-2019/reviews/");
});
