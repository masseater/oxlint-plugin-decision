import { trimSlashes } from "@r_masseater/quinvaro";
import { Array as Arr, Config, ConfigProvider, Option, Schema, String as Str, pipe } from "effect";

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

const isPlainHttp = ({ protocol, username, password }: Readonly<URL>): boolean =>
  pipe(HTTP_SCHEMES, Arr.contains(protocol)) && Str.isEmpty(username) && Str.isEmpty(password);

export const requestUrl = ({ env, url }: RequestUrl): Config.Config<string> =>
  decodeUrl(url).pipe(
    Option.filter(isPlainHttp),
    Option.match({
      onNone: () => {
        const message = `${env} must be an HTTP URL without a user name or password`;
        return Config.fail(new ConfigProvider.SourceError({ message }));
      },
      onSome: () => Config.succeed(url),
    }),
  );

export const baseUrlFrom = ({ env, fallback }: BaseUrlSetting): Config.Config<string> =>
  Config.String(env).pipe(
    Config.withDefault(fallback),
    Config.map((url) => withoutTrailingSlashes(Str.trim(url))),
  );
