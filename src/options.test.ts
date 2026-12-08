import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual, throws } from "@effect/vitest/utils";
import { Effect, Layer, Array as Arr, pipe } from "effect";

import { REPORT_LOC, snippetNodeFor, resolveOptions } from "#/decision/index.ts";
import type { AstNode, DecisionRule } from "#/decision/index.ts";

import { cloudflare } from "./cloudflare.ts";
import { typesafe } from "./typesafe.ts";

/** @hime5 oxlint-plugin-decision.test.options.signature-line Line where the fake function declaration starts, on which its report must stay. */
const SIGNATURE_LINE = 10;

/** @hime5 oxlint-plugin-decision.test.options.signature-column Column where the fake function declaration starts. */
const SIGNATURE_COLUMN = 7;

/** @hime5 oxlint-plugin-decision.test.options.end-line Line where the fake function body ends, which the report must not reach. */
const END_LINE = 16;

/** @hime5 oxlint-plugin-decision.test.options.call-line Line of the fake JSX opening tag that a JSX report must point at. */
const CALL_LINE = 3;

/** @hime5 oxlint-plugin-decision.test.options.call-start Start column of the fake JSX opening tag. */
const CALL_START = 2;

/** @hime5 oxlint-plugin-decision.test.options.call-end End column of the fake JSX opening tag. */
const CALL_END = 9;

/** @hime5 oxlint-plugin-decision.test.options.first-line First source line, where fake nodes sit and file reports start. */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.test.options.start Zero offset and column used for fake nodes that cover no text. */
const START = 0;

/** @hime5 oxlint-plugin-decision.test.options.timeout-ms Request timeout given in the plugin's options, expected to survive resolution. */
const TIMEOUT_MS = 5;

/** @hime5 oxlint-plugin-decision.test.options.rule Minimal valid call rule that option resolution is run with. */
const rule: DecisionRule = { id: "a", target: "call", question: "Is it bad?", cutoff: 0.8 };

/** @hime5 oxlint-plugin-decision.test.options.providers Real decision providers that option resolution picks models from. */
const providers = { cloudflare, typesafe };

/** @hime5 oxlint-plugin-decision.test.options.no-settings Resolution input with empty options and no oxlint settings, so every default applies. */
const noSettings = { options: {} };

/** @hime5 oxlint-plugin-decision.test.options.chat-model Workers AI chat model that resolution must refuse as not a decision model. */
const CHAT_MODEL: object = { model: "cloudflare/@cf/qwen/qwen3.8-27b" };

/** @hime5 oxlint-plugin-decision.test.options.resolves-defaults Checks that a rule without settings gets the default Workers AI decision model and a boolean answer. */
const resolvesDefaults = Effect.sync(() => {
  const { rules } = resolveOptions(noSettings, [rule], providers);
  deepStrictEqual(
    pipe(
      rules,
      Arr.map(({ models, answer }) => ({
        models: pipe(
          models,
          Arr.map(({ id, model }) => ({ id, model })),
        ),
        answer,
      })),
    ),
    [
      {
        models: [
          { id: "cloudflare/@cf/cloudflare/clef-flash", model: "@cf/cloudflare/clef-flash" },
        ],
        answer: { kind: "boolean" },
      },
    ],
  );
});

/** @hime5 oxlint-plugin-decision.test.options.settings-override-code Checks that the model in oxlint settings wins over the one the plugin code passes, while other options stay. */
const settingsOverrideCode = Effect.sync(() => {
  const resolved = resolveOptions(
    {
      options: { model: "typesafe/jev-1.2", timeoutMs: 5 },
      settings: { model: "typesafe/jev-latest" },
    },
    [rule],
    providers,
  );
  deepStrictEqual(
    [
      resolved.timeoutMs,
      pipe(
        resolved.rules,
        Arr.flatMap(({ models }) =>
          pipe(
            models,
            Arr.map(({ model }) => model),
          ),
        ),
      ),
    ],
    [TIMEOUT_MS, ["jev-latest"]],
  );
});

/** @hime5 oxlint-plugin-decision.test.options.refuses-empty Checks that resolving a plugin with no rules throws. */
const refusesEmpty = Effect.sync(() => {
  throws(() => {
    resolveOptions(noSettings, [], providers);
  });
});

/** @hime5 oxlint-plugin-decision.test.options.refuses-chat-models Checks that resolving with a chat model instead of a decision model throws. */
const refusesChatModels = Effect.sync(() => {
  throws(() => {
    resolveOptions({ options: { ...CHAT_MODEL } }, [rule], providers);
  });
});

/** @hime5 oxlint-plugin-decision.test.options.dedupes-models Checks that a model listed twice is asked only once. */
const dedupesModels = Effect.sync(() => {
  const resolved = resolveOptions(
    { options: { model: ["typesafe/jev-latest", "typesafe/jev-latest", "typesafe/jev-1.3"] } },
    [rule],
    providers,
  );
  deepStrictEqual(
    pipe(
      resolved.rules,
      Arr.flatMap(({ models }) =>
        pipe(
          models,
          Arr.map(({ model }) => model),
        ),
      ),
    ),
    ["jev-latest", "jev-1.3"],
  );
});

const node = (type: string): AstNode => ({
  type,
  range: [START, START],
  loc: { start: { line: FIRST_LINE, column: START }, end: { line: FIRST_LINE, column: START } },
});

/** @hime5 oxlint-plugin-decision.test.options.names-anonymous-functions Checks that an anonymous function stored under a name sends the naming parent as its snippet, and a lone one sends itself. */
const namesAnonymousFunctions = Effect.sync(() => {
  const namedParents = [
    ["VariableDeclarator", "init"],
    ["Property", "value"],
    ["MethodDefinition", "value"],
    ["PropertyDefinition", "value"],
  ] as const;
  const results = pipe(
    namedParents,
    Arr.map(([parentType, field]) => {
      const parent: { -readonly [Key in keyof AstNode]: AstNode[Key] } = node(parentType);
      const child: AstNode = { ...node("ArrowFunctionExpression"), parent };
      parent[field] = child;
      return snippetNodeFor(child) === parent;
    }),
  );
  deepStrictEqual(results, [true, true, true, true]);
  const lone: AstNode = { ...node("ArrowFunctionExpression"), parent: node("CallExpression") };
  strictEqual(snippetNodeFor(lone), lone);
});

/** @hime5 oxlint-plugin-decision.test.options.report-locations Checks that functions are reported on their signature, files on their first line and JSX on its opening tag. */
const reportLocations = Effect.sync(() => {
  const fn: AstNode = {
    ...node("FunctionDeclaration"),
    loc: {
      start: { line: SIGNATURE_LINE, column: SIGNATURE_COLUMN },
      end: { line: END_LINE, column: FIRST_LINE },
    },
  };
  const signature = "function readConfig(path) {";
  deepStrictEqual(REPORT_LOC.function(fn, `${signature}\n  return 1;\n}`), {
    start: { line: SIGNATURE_LINE, column: SIGNATURE_COLUMN },
    end: { line: SIGNATURE_LINE, column: SIGNATURE_COLUMN + signature.length },
  });
  deepStrictEqual(REPORT_LOC.file(fn, 'import x from "y";\n\nx();').end, {
    line: FIRST_LINE,
    column: 'import x from "y";'.length,
  });
  const loc = {
    start: { line: CALL_LINE, column: CALL_START },
    end: { line: CALL_LINE, column: CALL_END },
  };
  strictEqual(REPORT_LOC.jsx({ ...node("JSXElement"), openingElement: { loc } }), loc);
});

layer(Layer.empty)("resolving options", (it) => {
  it.effect("fills the default model and a boolean answer", () => resolvesDefaults);

  it.effect("lets oxlint settings override the plugin's own options", () => settingsOverrideCode);

  it.effect("refuses a plugin with no rules", () => refusesEmpty);

  it.effect("asks each listed model once", () => dedupesModels);

  it.effect("refuses a Workers AI model that is not a decision model", () => refusesChatModels);

  it.effect(
    "sends the binding for an anonymous function stored under a name",
    () => namesAnonymousFunctions,
  );

  it.effect(
    "reports functions on their signature, files on line 1, JSX on its opening tag",
    () => reportLocations,
  );
});
