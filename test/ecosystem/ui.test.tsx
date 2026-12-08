// Routing and forms: context-heavy trees, refs to DOM nodes, native event handling.
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { Link, MemoryRouter, Outlet, Route, RouterProvider, Routes, createMemoryRouter, useLoaderData, useNavigate, useParams, useRouteError } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, click, mount, quiet, type } from '../conformance/util'

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))))

describe('react-router', () => {
  it('matches nested routes, follows links and navigates imperatively', async () => {
    const Layout = () => (
      <div>
        <nav>
          <Link to="/">home</Link>
          <Link to="/users/7">user</Link>
        </nav>
        <Outlet />
      </div>
    )
    const User = () => {
      const { id } = useParams()
      const navigate = useNavigate()
      return <button onClick={() => navigate('/missing')}>user {id}</button>
    }
    const { c } = await mount(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<h1>home page</h1>} />
            <Route path="users/:id" element={<User />} />
            <Route path="*" element={<h1>not found</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    expect(c.querySelector('h1')!.textContent).toBe('home page')
    await click(c.querySelectorAll('a')[1])
    expect(c.querySelector('button')!.textContent).toBe('user 7')
    await click(c.querySelector('button'))
    expect(c.querySelector('h1')!.textContent).toBe('not found')
    await click(c.querySelectorAll('a')[0])
    expect(c.querySelector('h1')!.textContent).toBe('home page')
  })

  describe('data router', () => {
    let restore: () => void
    beforeEach(() => void (restore = quiet()))
    afterEach(() => restore())

    it('runs loaders and renders the route error boundary', async () => {
      const Item = () => <h1>item {useLoaderData() as string}</h1>
      const Failed = () => <h2>error: {(useRouteError() as Error).message}</h2>
      const Broken = (): never => {
        throw new Error('render failed')
      }
      const router = createMemoryRouter(
        [
          {
            path: '/',
            element: (
              <div>
                <Link to="/items/3">item</Link>
                <Link to="/broken">broken</Link>
                <Outlet />
              </div>
            ),
            children: [
              { index: true, element: <h1>index</h1> },
              { path: 'items/:id', loader: async ({ params }) => params.id!.repeat(2), element: <Item /> },
              { path: 'broken', element: <Broken />, errorElement: <Failed /> },
            ],
          },
        ],
        { initialEntries: ['/'] },
      )
      const { c } = await mount(<RouterProvider router={router} />)
      await settle()
      expect(c.querySelector('h1')!.textContent).toBe('index')
      await click(c.querySelectorAll('a')[0])
      await settle()
      expect(c.querySelector('h1')!.textContent).toBe('item 33')
      await click(c.querySelectorAll('a')[1])
      await settle()
      expect(c.querySelector('h2')!.textContent).toBe('error: render failed')
      await click(c.querySelectorAll('a')[0])
      await settle()
      expect(c.querySelector('h1')!.textContent).toBe('item 33')
    })
  })
})

describe('react-hook-form', () => {
  it('registers uncontrolled inputs, validates and submits', async () => {
    const submitted: unknown[] = []
    function Form() {
      const { register, handleSubmit, formState } = useForm({ defaultValues: { name: '', agree: false } })
      return (
        <form onSubmit={handleSubmit((v) => void submitted.push(v))}>
          <input {...register('name', { required: 'name is required', minLength: { value: 3, message: 'too short' } })} />
          <input type="checkbox" {...register('agree')} />
          <p>{formState.errors.name?.message}</p>
          <button>save</button>
        </form>
      )
    }
    const { c } = await mount(<Form />)
    const [name, agree] = c.querySelectorAll('input')
    await click(c.querySelector('button'))
    await settle()
    expect(c.querySelector('p')!.textContent).toBe('name is required')
    await type(name, 'ab')
    await settle()
    expect(c.querySelector('p')!.textContent).toBe('too short')
    await type(name, 'abc')
    await click(agree)
    await settle()
    expect(c.querySelector('p')!.textContent).toBe('')
    await click(c.querySelector('button'))
    await settle()
    expect(submitted).toEqual([{ name: 'abc', agree: true }])
  })

  it('drives controlled components through Controller, and watches values', async () => {
    function Fancy({ value, onChange }: { value: number; onChange(v: number): void }) {
      return <button onClick={() => onChange(value + 1)}>{value}</button>
    }
    function Form() {
      const { control, watch, reset } = useForm({ defaultValues: { n: 1 } })
      const [resets, setResets] = useState(0)
      return (
        <>
          <Controller control={control} name="n" render={({ field }) => <Fancy value={field.value} onChange={field.onChange} />} />
          <p>
            watched {watch('n')} resets {resets}
          </p>
          <a
            onClick={() => {
              reset()
              setResets(resets + 1)
            }}
          />
        </>
      )
    }
    const { c } = await mount(<Form />)
    await click(c.querySelector('button'))
    await click(c.querySelector('button'))
    expect(c.querySelector('button')!.textContent).toBe('3')
    expect(c.querySelector('p')!.textContent).toBe('watched 3 resets 0')
    await click(c.querySelector('a'))
    expect(c.querySelector('p')!.textContent).toBe('watched 1 resets 1')
  })
})
