import { trimSlashes } from "@r_masseater/quinvaro";
import { Array as Arr, Config, ConfigProvider, Option, Schema, String as Str, pipe } from "effect";

import { optionalSetting } from "./optional-setting.ts";

const withoutTrailingSlashes = trimSlashes({ trailing: true });

/** @hime5 oxlint-plugin-decision.base-url.setting */
interface BaseUrlSetting {
  readonly env: string;
  readonly fallback: string;
}

/** @hime5 oxlint-plugin-decision.base-url.http-schemes */
const HTTP_SCHEMES = ["http:", "https:"];

/** @hime5 oxlint-plugin-decision.base-url.request-url */
interface RequestUrl {
  readonly env: string;
  readonly url: string;
}

const decodeUrl = Schema.decodeOption(Schema.URLFromString);

const isPlainHttp = ({ protocol, username, password, search, hash }: Readonly<URL>): boolean =>
  pipe(HTTP_SCHEMES, Arr.contains(protocol)) &&
  pipe([username, password, search, hash], Arr.every(Str.isEmpty));

export const requestUrl = ({ env, url }: RequestUrl): Config.Config<string> =>
  decodeUrl(url).pipe(
    Option.filter(isPlainHttp),
    Option.match({
      onNone: () => {
        const message = `${env} must be an HTTP URL without a user name, password, query or fragment`;
        return Config.fail(new ConfigProvider.SourceError({ message }));
      },
      onSome: () => Config.succeed(url),
    }),
  );

export const baseUrlFrom = ({ env, fallback }: BaseUrlSetting): Config.Config<string> =>
  optionalSetting({ env, read: Config.String, fallback }).pipe(
    Config.map((url) => withoutTrailingSlashes(Str.trim(url))),
  );
