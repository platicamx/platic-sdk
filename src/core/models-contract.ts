/*
 * How an agent names its models (`model` and each `fallbackModels` entry): how much a model reasons is a suffix of its
 * name, `gpt-6.1-terra-high`, or `openai/gpt-6.1-terra-high` for a fallback. `model: "auto"` lets Platica pick it. The SDK sends
 * and returns the names as they are. Which efforts each model accepts, and its default, is not here: it changes with
 * every model release, and the API says it when it refuses one (`UNSUPPORTED_REASONING_EFFORT`, whose
 * `details.supportedEfforts` lists them). For the same reason the SDK does not split a name into model and effort: only
 * the API knows whether `-high` at the end of a name is an effort or part of the model's name.
 */

/** Every reasoning effort, from least to most. Each model accepts some of them and has a default. */
export const REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * How much a model reasons: `none`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`. Written as a suffix of the
 * model's name, `${model}-${effort}` (`gpt-6.1-terra-high`); without a suffix the model uses its default effort.
 */
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];
