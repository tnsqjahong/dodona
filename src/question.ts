// The one format a question arrives in: drafts, and what they are for.
// examples/drafts.json shows it.
import { z } from "zod";
import { AccountRef, instant, label, Traits, words } from "./batch.ts";
import { accountId, postId } from "./gather.ts";
import type { Action, Goal } from "./world.ts";

const PostRef = z.strictObject({ author: AccountRef, ref: label });
const Question = z.strictObject({
  goal: z.strictObject({ channel: label, metric: label }),
  hours: z.number().positive(),
  drafts: z.array(z.strictObject({
    name: label,
    actions: z.array(z.strictObject({
      account: AccountRef, at: instant, text: words.nullable(), format: label.nullable(), traits: Traits.optional(),
      replyTo: PostRef.nullable(), quoteOf: PostRef.nullable(),
    })).min(1),
  })).min(1),
});

/** `candidates`: the drafts in the same order, as `compare` takes them. `own`: the accounts they are to be done from. */
export type Question = { goal: Goal; hours: number; names: string[]; candidates: Action[][]; own: AccountRef[] };

export function parseQuestion(file: string): Question {
  const result = Question.safeParse(JSON.parse(file));
  if (!result.success) throw new Error(z.prettifyError(result.error));
  const { goal, hours, drafts } = result.data;
  const post = (ref: z.infer<typeof PostRef> | null) => ref && postId(ref.author, ref.ref);
  return {
    goal, hours, names: drafts.map(({ name }) => name), own: drafts.flatMap(({ actions }) => actions.map(({ account }) => account)),
    candidates: drafts.map(({ actions }) => actions.map(({ account, at, replyTo, quoteOf, ...rest }) => ({ ...rest, account: accountId(account), at: Date.parse(at), replyTo: post(replyTo), quoteOf: post(quoteOf) }))),
  };
}
