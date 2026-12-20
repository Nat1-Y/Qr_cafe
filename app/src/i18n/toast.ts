// react-hot-toast with the message put in the chosen language. Import toast
// from here, not from "react-hot-toast".
import hot, { type Renderable, type ToastOptions, type ValueOrFunction, type Toast } from "react-hot-toast";
import { trAny } from "./index";

type Msg = ValueOrFunction<Renderable, Toast>;
const m = (msg: Msg) => trAny(msg) as Msg;

type Fn = (msg: Msg, opts?: ToastOptions) => string;
const base: Fn = (msg, opts) => hot(m(msg), opts);

export const toast = Object.assign(base, hot, {
  success: ((msg, opts) => hot.success(m(msg), opts)) as Fn,
  error: ((msg, opts) => hot.error(m(msg), opts)) as Fn,
  loading: ((msg, opts) => hot.loading(m(msg), opts)) as Fn,
  custom: ((msg, opts) => hot.custom(m(msg), opts)) as Fn,
  promise: (<T,>(
    p: Promise<T> | (() => Promise<T>),
    msgs: { loading: Renderable; success?: ValueOrFunction<Renderable, T>; error?: ValueOrFunction<Renderable, unknown> },
    opts?: Parameters<typeof hot.promise>[2],
  ) =>
    hot.promise(p, {
      loading: trAny(msgs.loading),
      success: typeof msgs.success === "function" ? (v: T) => trAny((msgs.success as (v: T) => Renderable)(v)) : trAny(msgs.success),
      error: typeof msgs.error === "function" ? (e: unknown) => trAny((msgs.error as (e: unknown) => Renderable)(e)) : trAny(msgs.error),
    } as Parameters<typeof hot.promise<T>>[1], opts)) as typeof hot.promise,
});

export default toast;
