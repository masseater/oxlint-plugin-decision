import { Config, String as Str } from "effect";

interface OptionalSetting<Value> {
  readonly env: string;
  readonly read: (env: string) => Config.Config<Value>;
  readonly fallback: Value;
}

export const optionalSetting = <Value>({
  env,
  read,
  fallback,
}: OptionalSetting<Value>): Config.Config<Value> =>
  Config.String(env).pipe(
    Config.withDefault(""),
    Config.flatMap((text) => {
      if (Str.isEmpty(Str.trim(text))) {
        return Config.succeed(fallback);
      }
      return read(env);
    }),
  );
