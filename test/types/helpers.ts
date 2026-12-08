// Compile-time assertions. Files in test/types are only type-checked (`npm run typecheck`), never run.
export type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
export type Expect<T extends true> = T
/** `is<T>()(value)` fails to compile unless the type of `value` is exactly `T`. */
export const is =
  <T>() =>
  <U>(_value: U, ..._: Equal<T, U> extends true ? [] : ['types differ']) => {}
/** `accepts<T>()(value)` fails to compile unless `value` is assignable to `T`. */
export const accepts =
  <T>() =>
  (_value: T) => {}
