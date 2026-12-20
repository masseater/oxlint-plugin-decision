import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual, throws } from "@effect/vitest/utils";
import { Effect, Layer, Array as Arr, pipe } from "effect";

import { REPORT_LOC, snippetNodeFor, resolveOptions } from "#/decision/index.ts";
import type { AstNode, DecisionModel, DecisionRule } from "#/decision/index.ts";

import { cloudflare } from "./providers/cloudflare/provider.ts";
import { openrouter } from "./providers/openrouter/provider.ts";
import { typesafe } from "./providers/typesafe/provider.ts";

/** @hime5 oxlint-plugin-decision.test.options.signature-line */
const SIGNATURE_LINE = 10;

/** @hime5 oxlint-plugin-decision.test.options.signature-column */
const SIGNATURE_COLUMN = 7;

/** @hime5 oxlint-plugin-decision.test.options.end-line */
const END_LINE = 16;

/** @hime5 oxlint-plugin-decision.test.options.call-line */
const CALL_LINE = 3;

/** @hime5 oxlint-plugin-decision.test.options.call-start */
const CALL_START = 2;

/** @hime5 oxlint-plugin-decision.test.options.call-end */
const CALL_END = 9;

/** @hime5 oxlint-plugin-decision.test.options.first-line */
const FIRST_LINE = 1;

/** @hime5 oxlint-plugin-decision.test.options.start */
const START = 0;

/** @hime5 oxlint-plugin-decision.test.options.timeout-ms */
const TIMEOUT_MS = 5;

/** @hime5 oxlint-plugin-decision.test.options.rule */
const rule: DecisionRule = { id: "a", target: "call", question: "Is it bad?", cutoff: 0.8 };

/** @hime5 oxlint-plugin-decision.test.options.providers */
const providers = { cloudflare, openrouter, typesafe };

/** @hime5 oxlint-plugin-decision.test.options.no-settings */
const noSettings = { options: {} };

/** @hime5 oxlint-plugin-decision.test.options.chat-model */
const CHAT_MODEL: object = { model: "cloudflare/@cf/qwen/qwen3.8-27b" };

/** @hime5 oxlint-plugin-decision.test.options.resolves-defaults */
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

/** @hime5 oxlint-plugin-decision.test.options.settings-override-code */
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

/** @hime5 oxlint-plugin-decision.test.options.refuses-empty */
const refusesEmpty = Effect.sync(() => {
  throws(() => {
    resolveOptions(noSettings, [], providers);
  });
});

/** @hime5 oxlint-plugin-decision.test.options.refuses-chat-models */
const refusesChatModels = Effect.sync(() => {
  throws(() => {
    resolveOptions({ options: { ...CHAT_MODEL } }, [rule], providers);
  });
});

/** @hime5 oxlint-plugin-decision.test.options.openrouter-models */
const OPENROUTER_MODELS: readonly DecisionModel[] = [
  "openrouter/typesafe/jev-1.16",
  "openrouter/~google/gemini-decision-latest",
  "openrouter/perplexity/pplx-decider-v1.3:free",
];

/** @hime5 oxlint-plugin-decision.test.options.not-openrouter-models */
const NOT_OPENROUTER_MODELS: readonly object[] = [
  { model: "openrouter/gpt-4o" },
  { model: "openrouter/" },
  { model: "openrouter//jev" },
  { model: "openrouter/openai/" },
];

/** @hime5 oxlint-plugin-decision.test.options.accepts-openrouter-models */
const acceptsOpenrouterModels = Effect.sync(() => {
  const resolved = resolveOptions(
    { options: { model: [...OPENROUTER_MODELS] } },
    [rule],
    providers,
  );
  deepStrictEqual(
    pipe(
      resolved.rules,
      Arr.flatMap(({ models }) =>
        pipe(
          models,
          Arr.map(({ id }) => id),
        ),
      ),
    ),
    [...OPENROUTER_MODELS],
  );
});

/** @hime5 oxlint-plugin-decision.test.options.refuses-openrouter-models */
const refusesOpenrouterModels = Effect.sync(() => {
  for (const refused of NOT_OPENROUTER_MODELS) {
    throws(() => {
      resolveOptions({ options: { ...refused } }, [rule], providers);
    });
  }
});

/** @hime5 oxlint-plugin-decision.test.options.dedupes-models */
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

/** @hime5 oxlint-plugin-decision.test.options.names-anonymous-functions */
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

/** @hime5 oxlint-plugin-decision.test.options.report-locations */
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
    "accepts any OpenRouter model written as vendor and name",
    () => acceptsOpenrouterModels,
  );

  it.effect("refuses an OpenRouter model with no vendor or no name", () => refusesOpenrouterModels);

  it.effect(
    "sends the binding for an anonymous function stored under a name",
    () => namesAnonymousFunctions,
  );

  it.effect(
    "reports functions on their signature, files on line 1, JSX on its opening tag",
    () => reportLocations,
  );
});
