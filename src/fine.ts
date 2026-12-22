// How finely things are worked out, all in one place. None of this says how the
// world is or what may matter: twice as fine takes longer and gives the same
// answers, only a little sharper (test/fine.test.ts).
export const FINE = {
  /** Numbers that a text, and all words told of posts and people, are written in. */
  text: 128,
  words: 128,
  /** Reactions looked at over and over to find out how to read the past, and once that is known, to learn from it. */
  search: 1_500,
  learn: 20_000,
  /** People looked at to say how much more than usual a post moves: of those who came, and of those who did not. */
  lift: 50,
  /** Posts looked at to say how far numbers spread, and asked about in each stretch of time when marking. */
  spread: 1_000,
  marks: 300,
  /** Spreads that may well be true, taken along instead of the likeliest alone. */
  plausible: 100,
  /** Times a thing is played out. */
  draws: 4_000,
  cascades: 400,
  /** Places where a tree may cut a variable, and how much of what it finds it believes at once. */
  cuts: 15,
  step: 0.2,
  /** The latest part of what happened on which formulas compete, and one in how many posts tells a formula when to stop. */
  latest: 0.25,
  held: 5,
  /** Cases on which it is shown how much each variable matters. */
  shown: 500,
  /** Rounds in which the map comes to rest. */
  rest: 200,
};
