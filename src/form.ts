// useFormStatus. The actions of a <form> and of a <button formAction> are run by the reconciler
// (`submit` in core.ts), which tells them to this module once `useFormStatus` is used.
import { formOf, startTransition, useLayoutEffect, useOptimistic } from './core.js'
import { S } from './dom.js'

export interface FormStatus {
  pending: boolean
  data: FormData | null
  method: string | null
  action: string | ((formData: FormData) => void | Promise<void>) | null
}

const IDLE: FormStatus = { pending: false, data: null, method: null, action: null }

/**
 * `S.fs` in dom.ts: `form` runs `action` with `data`, and that returned `r`. Called in the
 * transition of that action. The form keeps the status of its last action (`_m`) while any of them
 * runs (`_j` counts them), and each `useFormStatus` inside of it (`_u`) is told, as an optimistic
 * update: that lasts as long as the transition does.
 */
const tell = (form: any, data: FormData, action: any, r: any) => {
  const status = (form._m = { pending: true, data, method: form.method, action })
  form._j = (form._j || 0) + 1
  if (form._u) form._u.forEach((set: any) => set(status))
  const end = () => {
    if (!--form._j) form._m = 0
  }
  Promise.resolve(r).then(end, end)
}

export const useFormStatus = (): FormStatus => {
  S.fs = tell
  const [status, set] = useOptimistic<FormStatus | 0>(0)
  // The closest form above. There is none on the server, where no action runs.
  const form = formOf()
  useLayoutEffect(() => {
    if (form) {
      ;(form._u ||= new Set()).add(set)
      // An action that runs already (this is mounted, or shown again, in the middle of it): the
      // status is rendered below, and this has it rendered again when the action is over.
      if (form._m) startTransition(() => set(form._m))
      return () => form._u.delete(set)
    }
  }, [form])
  return status || (form && form._m) || IDLE
}
