import { groupsOf } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Boolean as Bool,
  Effect,
  Number as Num,
  Option,
  Record as Rec,
  Ref,
  String as Str,
  pipe,
} from "effect";

import type { fakeProvider } from "./provider.ts";

type Replier = Parameters<typeof fakeProvider>[0];

type Asked = Parameters<Replier>[0]["asked"][number];

/** @hime5 oxlint-trial.replies.run-path */
const RUN_PATH = "/ai/run/";

/** @hime5 oxlint-trial.replies.lines */
const LINES = /^L(?<first>\d+)(?:-L(?<last>\d+))?$/u;

/** @hime5 oxlint-trial.replies.ok */
const OK = 200;

/** @hime5 oxlint-trial.replies.the-taken */
const THE_TAKEN = 1;

/** @hime5 oxlint-trial.replies.noul-reply */
interface NoulReply {
  readonly type: "noul";
  readonly noul: number;
}

/** @hime5 oxlint-trial.replies.choice-reply */
interface ChoiceReply {
  readonly type: "choice";
  readonly choice: string;
  readonly probabilities: Readonly<Record<string, number>>;
}

export const yes = (): NoulReply => ({ type: "noul", noul: 0.95 });

export const no = (): NoulReply => ({ type: "noul", noul: 0.05 });

export const yesIf = (holds: boolean): NoulReply => Bool.match(holds, { onTrue: yes, onFalse: no });

/** @hime5 oxlint-trial.replies.chosen */
interface Chosen {
  readonly choice: string;
  readonly probability: number;
}

export const choose = ({ choice, probability }: Chosen): ChoiceReply => ({
  type: "choice",
  choice,
  probabilities: { [choice]: probability },
});

const covers =
  (line: number) =>
  (choice: string): boolean =>
    groupsOf(LINES)(choice).pipe(
      Option.exists(({ first, last = first }) =>
        Num.between(line, { minimum: Number(first), maximum: Number(last) }),
      ),
    );

export const lineWith = ({ snippet, choices }: Asked, text: string): string =>
  pipe(
    Str.split(snippet, "\n"),
    Arr.findFirstIndex(Str.includes(text)),
    Option.flatMap((index) => Arr.findFirst(Rec.keys(choices), covers(Num.increment(index)))),
    Option.getOrElse(() => "unknown"),
  );

/** @hime5 oxlint-trial.replies.plain-reply */
interface PlainReply {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly json: unknown;
}

export const replying =
  ({ status = OK, headers = {}, json }: PlainReply): Replier =>
  () =>
    Effect.succeed({ kind: "response", status, headers, json });

export const showingPage =
  ({ status }: { readonly status: number }): Replier =>
  () =>
    Effect.succeed({ kind: "page", status, html: "<html></html>" });

export const droppingConnection: Replier = () => Effect.succeed({ kind: "dropped" });

export const breakingOff: Replier = () => Effect.succeed({ kind: "broken-off" });

export const answering =
  (answer: (asked: Asked) => unknown, served?: string): Replier =>
  (received) => {
    const answers = pipe(
      received.asked,
      Arr.flatMap((asked) =>
        pipe(
          Option.fromUndefinedOr(answer(asked)),
          Option.map((value) => [asked.id, value] as const),
          Option.toArray,
        ),
      ),
      Rec.fromEntries,
    );
    const result = { model: served ?? received.model, answers };
    if (Str.includes(RUN_PATH)(received.path)) {
      return replying({ json: { success: true, errors: [], result } })(received);
    }
    return replying({ json: result })(received);
  };

export const inTurn = (repliers: readonly Replier[], afterwards: Replier): Effect.Effect<Replier> =>
  Ref.make(repliers).pipe(
    Effect.map(
      (left): Replier =>
        (received) =>
          Ref.modify(left, (all) => [Arr.head(all), Arr.drop(all, THE_TAKEN)] as const).pipe(
            Effect.map(Option.getOrElse(() => afterwards)),
            Effect.flatMap((reply) => reply(received)),
          ),
    ),
  );
