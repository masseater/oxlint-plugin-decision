import { Config, ConfigProvider, Redacted, String as Str } from "effect";

/** @hime5 oxlint-plugin-decision.credential.printable-ascii */
const PRINTABLE_ASCII = /^[ -~]+$/u;

export const credentialFrom = (env: string): Config.Config<Redacted.Redacted> =>
  Config.NonEmptyString(env).pipe(
    Config.map(Str.trim),
    Config.flatMap((credential) => {
      if (PRINTABLE_ASCII.test(credential)) {
        return Config.succeed(Redacted.make(credential));
      }
      const message = `${env} holds a character that is not printable ASCII`;
      return Config.fail(new ConfigProvider.SourceError({ message }));
    }),
  );
