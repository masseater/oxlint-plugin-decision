import { extensionOf } from "@r_masseater/quinvaro";
import { Option } from "effect";

export const workerFile = (): string => {
  const { dirname, filename } = import.meta;
  return `${dirname}/worker${Option.getOrThrow(extensionOf(filename))}`;
};
