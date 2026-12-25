import { trimSlashes } from "@r_masseater/quinvaro";
import { Config, String as Str } from "effect";

const withoutTrailingSlashes = trimSlashes({ trailing: true });

/** @hime5 oxlint-plugin-decision.base-url.setting */
interface BaseUrlSetting {
  readonly env: string;
  readonly fallback: string;
}

export const baseUrlFrom = ({ env, fallback }: BaseUrlSetting): Config.Config<string> =>
  Config.String(env).pipe(
    Config.withDefault(fallback),
    Config.map((url) => withoutTrailingSlashes(Str.trim(url))),
  );
