import { Config, ConfigProvider, Redacted, String as Str } from "effect";

import { PRINTABLE_ASCII } from "./printable-ascii.ts";

export const headerValueFrom = (env: string): Config.Config<string> =>
  Config.NonEmptyString(env).pipe(
    Config.map(Str.trim),
    Config.flatMap((value) => {
      if (PRINTABLE_ASCII.test(value)) {
        return Config.succeed(value);
      }
      const message = `${env} holds a character that is not printable ASCII`;
      return Config.fail(new ConfigProvider.SourceError({ message }));
    }),
  );

export const credentialFrom = (env: string): Config.Config<Redacted.Redacted> =>
  headerValueFrom(env).pipe(Config.map((credential) => Redacted.make(credential)));
