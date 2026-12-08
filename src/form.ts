// <form action={fn}> / <button formAction={fn}> and useFormStatus.
// Every <form> is rendered through this component so descendants can read its status.
import { createContext, jsx } from './element'
import { startTransition, useContext, useOptimistic } from './core'

export interface FormStatus {
  pending: boolean
  data: FormData | null
  method: string | null
  action: string | ((formData: FormData) => void | Promise<void>) | null
}

const IDLE: FormStatus = { pending: false, data: null, method: null, action: null }
const FormContext = createContext(IDLE)

export const useFormStatus = (): FormStatus => useContext(FormContext)

export function Form(props: any) {
  const [status, setStatus] = useOptimistic(IDLE)
  const onSubmit = (e: any) => {
    if (props.onSubmit) props.onSubmit(e)
    if (e.defaultPrevented) return
    const submitter = e.submitter
    const own = submitter && submitter._p && submitter._p.formAction
    const action = typeof own === 'function' ? own : props.action
    if (typeof action !== 'function') return
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form, submitter)
    startTransition(async () => {
      setStatus({ pending: true, data, method: form.method, action })
      await action(data)
      form.reset()
    })
  }
  const action = typeof props.action === 'function' ? undefined : props.action
  return jsx(FormContext, { value: status, children: jsx('form', { ...props, action, onSubmit, $f: 1 }) })
}
