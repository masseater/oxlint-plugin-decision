import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { diagnosticsIn } from "@r_masseater/oxlint-trial/findings";
import { lintOnce } from "@r_masseater/oxlint-trial/project";
import { fakeProvider } from "@r_masseater/oxlint-trial/provider";
import { answering, yes } from "@r_masseater/oxlint-trial/replies";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { LOG_RULE } from "./log-rule.test.fixture.ts";

/** @hime5 oxlint-plugin-decision.test.report-places.targets */
const TARGETS = [
  {
    name: "the head of a function",
    target: "function",
    text: "ok;\nexport function save(\n  user,\n) {\n  return user;\n}\n",
    marked: "function save(",
  },
  {
    name: "the head of a function below the comment that is sent with it",
    target: "function",
    context: { scope: "comment" },
    text: "ok;\n// Saves.\nfunction save() {\n}\n",
    marked: "function save() {",
  },
  {
    name: "the whole call",
    target: "call",
    text: "const sent = send(\n  user,\n);\n",
    marked: "send(\n  user,\n)",
  },
  {
    name: "the opening tag of an element",
    target: "jsx",
    text: 'const view = <Card\n  title="Hi"\n>\n  Hello\n</Card>;\n',
    marked: '<Card\n  title="Hi"\n>',
  },
  {
    name: "the first line of a statement",
    target: "statement",
    text: 'import "ok";\nexport const names = [\n  "Hi",\n];\n',
    marked: "export const names = [",
  },
  {
    name: "the decorator before an exported class",
    target: "statement",
    text: 'import "ok";\n@Sale()\nexport class Shop {}\n',
    marked: "@Sale()",
  },
  {
    name: "the decorator before a default export on its line",
    target: "statement",
    text: "@Sale() export default class Shop {\n}\n",
    marked: "@Sale() export default class Shop {",
  },
  {
    name: "an export before its decorator",
    target: "statement",
    text: "export @Sale() class Shop {}\n",
    marked: "export @Sale() class Shop {}",
  },
  {
    name: "the start of a file with an empty first line",
    target: "file",
    text: "\nconst one = 1;\n",
    marked: "",
  },
  {
    name: "the first line of a file",
    target: "file",
    text: "const one = 1;\nconst two = 2;\n",
    marked: "const one = 1;",
  },
] as const;

const marksItsPlace = Effect.fn(function* test({
  name: _name,
  text,
  marked,
  ...rule
}: (typeof TARGETS)[number]) {
  const { env } = yield* fakeProvider(answering(yes));
  const run = yield* lintOnce({
    files: { "a.jsx": text },
    setup: { rules: [{ ...LOG_RULE, letTheModelReadTheWholeFile: true, ...rule }] },
    env,
    format: "json",
  });
  const findings = yield* diagnosticsIn(run);
  deepStrictEqual(
    pipe(
      findings,
      Arr.map(({ span }) => Str.slice(span.offset, span.offset + span.length)(text)),
    ),
    [marked],
  );
});

layer(nodeServices, { excludeTestServices: true })("a finding", (it) => {
  it.effect.each(TARGETS)("marks $name", marksItsPlace);
});
