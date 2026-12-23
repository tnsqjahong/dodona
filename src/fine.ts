// How finely things are worked out, all in one place. None of this says how the
// world is or what may matter; finer takes longer. `anew` alone is a choice
// between two costs: learning takes time, and until it is done again a world
// that turned is read as it was before.
export const FINE = {
  /** Numbers that a text, and all words told of posts and people, are written in. */
  text: 128,
  words: 128,
  /** How many texts are kept at hand once they were written so. */
  texts: 50_000,
  /** Reactions looked at over and over to find out how to read the past, and once that is known, to learn from it. */
  search: 1_500,
  learn: 20_000,
  /** How many who did not come are looked at for each who did. */
  others: 8,
  /** People looked at to say how much more than usual a post moves: of those who came, and of those who did not. */
  lift: 30,
  /** Posts looked at to say how far numbers spread, and asked about in each stretch of time when marking. */
  spread: 1_000,
  marks: 300,
  /** Posts about which it is asked who came more often than was to be expected; and people asked about where only the number a post gets is looked at. */
  asked: 300,
  some: 500,
  /** Posts on which formulas compete to say how large numbers get. */
  contest: 3_000,
  /** How many sums are kept at hand while the best are looked for. */
  recent: 64,
  /** Rounds of looking for what else may well be true, and how many of the explanations met are kept. */
  plausible: 100,
  explanations: 20,
  /** Times a thing is played out. */
  draws: 4_000,
  cascades: 400,
  /** Places where a tree may cut a variable, and how much of what it finds it believes at once. */
  cuts: 15,
  /** Pairs of variables weighed at once, those there is most evidence for. */
  pairs: 32,
  step: 0.2,
  /** Evidence so slight that looking further is not worth it. */
  gain: 0.01,
  /** The latest part of what happened on which formulas compete, and one in how many posts tells a formula when to stop. */
  latest: 0.25,
  held: 5,
  /** Cases on which it is found out how fast the past grows old, and into how many stretches the latest part is cut for that: each is foretold from all that came before it. */
  fading: 4_000,
  stretches: 5,
  /** Cases on which it is shown how much each variable matters. */
  shown: 500,
  /** By how much one kind of thing must have grown before all is learned anew. */
  anew: 0.1,
  /** Ages at which the growth of a number may bend. */
  bends: 8,
  /** The map: how many numbers say what someone moves for, rounds in which they get sharp, how many of those most alike pull each other close, how many others each pushes away, and rounds in which all comes to rest. `shift`: how freely those move who have a place already. */
  alike: 16,
  sharpen: 15,
  near: 15,
  pushes: 5,
  shift: 0.01,
  rest: 200,
};
