import { Config, ConfigProvider, Effect, String as Str } from "effect";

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
    Config.map(Str.trim),
    Config.mapEffect((text) => {
      if (Str.isEmpty(text)) {
        return Effect.succeed(fallback);
      }
      return read(env).parse(ConfigProvider.fromUnknown({ [env]: text }));
    }),
  );
