// Radix UI: portals with events that reach the React parent, focus management in effects,
// refs composed through `asChild`, controllable state, presence, and collections built in layout effects.
import { useState } from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Accordion, Checkbox, Dialog, DropdownMenu, Popover, RadioGroup, Slot, Tabs, Tooltip } from 'radix-ui'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

beforeAll(() => {
  // What jsdom lacks and Radix calls: layout observers, pointer capture, scrolling.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const proto = Element.prototype as any
  proto.hasPointerCapture ??= () => false
  proto.setPointerCapture ??= () => {}
  proto.releasePointerCapture ??= () => {}
  proto.scrollIntoView ??= () => {}
})

afterEach(cleanup)

describe('Radix UI', () => {
  it('Dialog: opens in a portal, traps and restores focus, closes on Escape and outside clicks', async () => {
    const user = userEvent.setup()
    const onParentClick = vi.fn()
    const onOpenChange = vi.fn()
    render(
      <div onClick={onParentClick}>
        <Dialog.Root onOpenChange={onOpenChange}>
          <Dialog.Trigger>open</Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay data-testid="overlay" />
            <Dialog.Content>
              <Dialog.Title>Settings</Dialog.Title>
              <Dialog.Description>Change things</Dialog.Description>
              <input aria-label="name" />
              <Dialog.Close>done</Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>,
    )
    const trigger = screen.getByRole('button', { name: 'open' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('dialog')).toBeNull()

    await user.click(trigger)
    const dialog = screen.getByRole('dialog')
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(trigger.getAttribute('aria-controls')).toBe(dialog.id)
    // In a portal, labelled by ids from useId.
    expect(dialog.parentElement).toBe(document.body)
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent).toBe('Settings')
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)!.textContent).toBe('Change things')
    expect(dialog.getAttribute('data-state')).toBe('open')
    // Focus moved inside, and Tab cycles within the dialog.
    const input = within(dialog).getByLabelText('name')
    const done = within(dialog).getByRole('button', { name: 'done' })
    expect(document.activeElement).toBe(input)
    await user.tab()
    expect(document.activeElement).toBe(done)
    await user.tab()
    expect(document.activeElement).toBe(input)
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(done)

    // A click inside the portal reaches the React parent of the dialog.
    onParentClick.mockClear()
    await user.click(input)
    expect(onParentClick).toHaveBeenCalledTimes(1)

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    await user.click(trigger)
    await user.click(screen.getByTestId('overlay'))
    expect(screen.queryByRole('dialog')).toBeNull()

    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: 'done' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onOpenChange.mock.calls.map((c) => c[0])).toEqual([true, false, true, false, true, false])
  })

  it('Dialog: controlled, with forceMount keeping the content mounted while closed', async () => {
    const user = userEvent.setup()
    function App() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <p>{open ? 'is open' : 'is closed'}</p>
          <Dialog.Root open={open} onOpenChange={setOpen} modal={false}>
            <Dialog.Trigger>toggle</Dialog.Trigger>
            <Dialog.Content forceMount aria-describedby={undefined} data-testid="content">
              <Dialog.Title>T</Dialog.Title>
              <Dialog.Close>close</Dialog.Close>
            </Dialog.Content>
          </Dialog.Root>
        </>
      )
    }
    render(<App />)
    expect(screen.getByTestId('content').getAttribute('data-state')).toBe('closed')
    await user.click(screen.getByText('toggle'))
    expect(screen.getByTestId('content').getAttribute('data-state')).toBe('open')
    expect(screen.getByText('is open')).not.toBeNull()
    await user.click(screen.getByText('close'))
    expect(screen.getByTestId('content').getAttribute('data-state')).toBe('closed')
    expect(screen.getByText('is closed')).not.toBeNull()
  })

  it('Tabs: roving focus with arrow keys, Home and End', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <Tabs.Root defaultValue="a" onValueChange={onValueChange}>
        <Tabs.List aria-label="sections">
          <Tabs.Trigger value="a">A</Tabs.Trigger>
          <Tabs.Trigger value="b" disabled>
            B
          </Tabs.Trigger>
          <Tabs.Trigger value="c">C</Tabs.Trigger>
          <Tabs.Trigger value="d">D</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="a">panel a</Tabs.Content>
        <Tabs.Content value="b">panel b</Tabs.Content>
        <Tabs.Content value="c">panel c</Tabs.Content>
        <Tabs.Content value="d">panel d</Tabs.Content>
      </Tabs.Root>,
    )
    const tabs = screen.getAllByRole('tab')
    const selected = () => tabs.map((t) => t.getAttribute('aria-selected')).join()
    expect(selected()).toBe('true,false,false,false')
    expect(screen.getByRole('tabpanel').textContent).toBe('panel a')
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(tabs[0].id)

    await user.tab()
    expect(document.activeElement).toBe(tabs[0])
    // The disabled tab is skipped.
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tabs[2])
    expect(selected()).toBe('false,false,true,false')
    expect(screen.getByRole('tabpanel').textContent).toBe('panel c')
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(tabs[3])
    // Wraps around.
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tabs[0])
    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(tabs[3])
    await user.keyboard('{Home}')
    expect(screen.getByRole('tabpanel').textContent).toBe('panel a')
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1, -1])
    await user.click(tabs[2])
    expect(screen.getByRole('tabpanel').textContent).toBe('panel c')
    expect(onValueChange.mock.calls.map((c) => c[0])).toEqual(['c', 'd', 'a', 'd', 'a', 'c'])
  })

  it('Accordion: single and multiple, with content mounted only while open', async () => {
    const user = userEvent.setup()
    const items = (
      <>
        {['one', 'two', 'three'].map((v) => (
          <Accordion.Item value={v} key={v}>
            <Accordion.Header>
              <Accordion.Trigger>{v}</Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Content>body {v}</Accordion.Content>
          </Accordion.Item>
        ))}
      </>
    )
    const { unmount } = render(
      <Accordion.Root type="single" collapsible defaultValue="one">
        {items}
      </Accordion.Root>,
    )
    const open = () =>
      screen
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-expanded') === 'true')
        .map((b) => b.textContent)
    const regions = () => screen.queryAllByRole('region').map((r) => r.textContent)
    expect(open()).toEqual(['one'])
    expect(regions()).toEqual(['body one'])
    await user.click(screen.getByText('two'))
    expect(open()).toEqual(['two'])
    expect(regions()).toEqual(['body two'])
    await user.click(screen.getByText('two'))
    expect(open()).toEqual([])
    expect(regions()).toEqual([])
    // Arrow keys move between the triggers.
    screen.getByText('one').focus()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByText('three'))
    await user.keyboard('{Enter}')
    expect(open()).toEqual(['three'])

    unmount()
    render(
      <Accordion.Root type="multiple" defaultValue={['one']}>
        {items}
      </Accordion.Root>,
    )
    await user.click(screen.getByText('three'))
    expect(open()).toEqual(['one', 'three'])
    expect(regions()).toEqual(['body one', 'body three'])
    await user.click(screen.getByText('one'))
    expect(open()).toEqual(['three'])
  })

  it('Checkbox and RadioGroup: hidden form inputs follow the state and take part in the form', async () => {
    const user = userEvent.setup()
    const changes: string[] = []
    render(
      <form data-testid="form" onChange={(e) => changes.push((e.target as EventTarget as HTMLInputElement).name)}>
        <Checkbox.Root name="agree" aria-label="agree">
          <Checkbox.Indicator>✓</Checkbox.Indicator>
        </Checkbox.Root>
        <RadioGroup.Root name="size" defaultValue="s" aria-label="size">
          <RadioGroup.Item value="s" aria-label="small">
            <RadioGroup.Indicator />
          </RadioGroup.Item>
          <RadioGroup.Item value="m" aria-label="medium">
            <RadioGroup.Indicator />
          </RadioGroup.Item>
          <RadioGroup.Item value="l" aria-label="large">
            <RadioGroup.Indicator />
          </RadioGroup.Item>
        </RadioGroup.Root>
        <button type="reset">reset</button>
      </form>,
    )
    const form = screen.getByTestId<HTMLFormElement>('form')
    const data = () => Object.fromEntries(new FormData(form))
    const checkbox = screen.getByRole('checkbox')
    expect(data()).toEqual({ size: 's' })
    expect(checkbox.textContent).toBe('')

    await user.click(checkbox)
    expect(checkbox.getAttribute('aria-checked')).toBe('true')
    expect(checkbox.textContent).toBe('✓')
    expect(data()).toEqual({ agree: 'on', size: 's' })

    await user.click(screen.getByRole('radio', { name: 'medium' }))
    expect(data()).toEqual({ agree: 'on', size: 'm' })
    // Radix checks the radio that an arrow key focuses, while the key is still down.
    await user.keyboard('{ArrowDown>}')
    await user.keyboard('{/ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'large' }))
    expect(screen.getByRole('radio', { name: 'large' }).getAttribute('aria-checked')).toBe('true')
    expect(data()).toEqual({ agree: 'on', size: 'l' })
    // Radix dispatches a native event on each hidden input whose state changed, so that the form
    // hears a change: one for the checkbox, two (unchecked and checked) for each radio selection.
    expect(changes).toEqual(['agree', 'size', 'size', 'size', 'size'])

    await user.click(screen.getByText('reset'))
    expect(checkbox.getAttribute('aria-checked')).toBe('false')
    expect(data()).toEqual({ size: 's' })
  })

  it('DropdownMenu: opens from the keyboard, moves through items, typeahead, checkbox items and a submenu', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    function App() {
      const [bold, setBold] = useState(false)
      return (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>menu</DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content>
              <DropdownMenu.Label>Actions</DropdownMenu.Label>
              <DropdownMenu.Item onSelect={() => onSelect('copy')}>Copy</DropdownMenu.Item>
              <DropdownMenu.Item disabled onSelect={() => onSelect('cut')}>
                Cut
              </DropdownMenu.Item>
              <DropdownMenu.Item onSelect={() => onSelect('paste')}>Paste</DropdownMenu.Item>
              <DropdownMenu.Separator />
              <DropdownMenu.CheckboxItem checked={bold} onCheckedChange={setBold} onSelect={(e) => e.preventDefault()}>
                <DropdownMenu.ItemIndicator>*</DropdownMenu.ItemIndicator>
                Bold
              </DropdownMenu.CheckboxItem>
              <DropdownMenu.Sub>
                <DropdownMenu.SubTrigger>More</DropdownMenu.SubTrigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.SubContent>
                    <DropdownMenu.Item onSelect={() => onSelect('share')}>Share</DropdownMenu.Item>
                  </DropdownMenu.SubContent>
                </DropdownMenu.Portal>
              </DropdownMenu.Sub>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )
    }
    render(<App />)
    const trigger = screen.getByRole('button', { name: 'menu' })
    trigger.focus()
    await user.keyboard('{Enter}')
    const menu = screen.getByRole('menu')
    expect(menu.getAttribute('aria-labelledby')).toBe(trigger.id)
    const item = (name: string) => within(menu).getByText(name)
    expect(document.activeElement).toBe(item('Copy'))
    // The disabled item is skipped.
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(item('Paste'))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('menuitemcheckbox'))
    await user.keyboard('{Enter}')
    expect(screen.getByRole('menuitemcheckbox').getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('menuitemcheckbox').textContent).toBe('*Bold')
    // Typeahead.
    await user.keyboard('c')
    expect(document.activeElement).toBe(item('Copy'))
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(item('More'))
    await user.keyboard('{ArrowRight}')
    const share = await screen.findByText('Share')
    expect(screen.getAllByRole('menu')).toHaveLength(2)
    expect(document.activeElement).toBe(share)
    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(item('More'))
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    await user.keyboard('{Home}{Enter}')
    expect(onSelect.mock.calls).toEqual([['copy']])
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    // With the pointer, and closed with Escape.
    await user.click(trigger)
    await user.click(screen.getByText('Paste'))
    expect(onSelect.mock.calls).toEqual([['copy'], ['paste']])
    await user.click(trigger)
    expect(screen.getByRole('menuitemcheckbox').getAttribute('aria-checked')).toBe('true')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('Popover: positioned content, dismissed by an outside press but not by one inside', async () => {
    const user = userEvent.setup()
    render(
      <>
        <Popover.Root>
          <Popover.Trigger>info</Popover.Trigger>
          <Popover.Portal>
            <Popover.Content side="top">
              <button>inside</button>
              <Popover.Arrow />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <button>outside</button>
      </>,
    )
    await user.click(screen.getByText('info'))
    const content = screen.getByRole('dialog')
    expect(content.parentElement!.hasAttribute('data-radix-popper-content-wrapper')).toBe(true)
    expect(content.getAttribute('data-state')).toBe('open')
    await user.click(screen.getByText('inside'))
    expect(screen.queryByRole('dialog')).not.toBeNull()
    await user.click(screen.getByText('outside'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Tooltip: shown on focus and on hover, hidden on Escape and when the pointer leaves', async () => {
    const user = userEvent.setup()
    render(
      <Tooltip.Provider delayDuration={0} disableHoverableContent>
        <Tooltip.Root>
          <Tooltip.Trigger>save</Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content>Save the file</Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
        <button>other</button>
      </Tooltip.Provider>,
    )
    const trigger = screen.getByText('save')
    await user.tab()
    expect(document.activeElement).toBe(trigger)
    const tip = await screen.findByRole('tooltip')
    expect(tip.textContent).toBe('Save the file')
    expect(trigger.getAttribute('aria-describedby')).toBe(tip.id)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).toBeNull()
    await user.tab()
    await user.hover(trigger)
    expect((await screen.findByRole('tooltip')).textContent).toBe('Save the file')
    await user.unhover(trigger)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('Slot: merges props, handlers, class names and refs into its child', async () => {
    const user = userEvent.setup()
    const calls: string[] = []
    let slotRef: Element | null = null
    let childRef: Element | null = null
    render(
      <Slot.Root className="a" style={{ color: 'red' }} data-x="1" onClick={() => calls.push('slot')} ref={(el: Element | null) => void (slotRef = el)}>
        <a href="#x" className="b" style={{ margin: 1 }} onClick={() => calls.push('child')} ref={(el) => void (childRef = el)}>
          link
        </a>
      </Slot.Root>,
    )
    const a = screen.getByRole('link')
    expect(a.className).toBe('a b')
    expect(a.getAttribute('style')).toBe('color: red; margin: 1px;')
    expect(a.getAttribute('data-x')).toBe('1')
    expect(slotRef).toBe(a)
    expect(childRef).toBe(a)
    await user.click(a)
    expect(calls).toEqual(['child', 'slot'])
  })

  it('asChild: a trigger renders as the given element', async () => {
    const user = userEvent.setup()
    render(
      <Dialog.Root>
        <Dialog.Trigger asChild>
          <a href="#open" data-testid="link">
            open
          </a>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Content aria-describedby={undefined}>
            <Dialog.Title>T</Dialog.Title>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>,
    )
    const link = screen.getByTestId('link')
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('aria-haspopup')).toBe('dialog')
    await user.click(link)
    expect(screen.getByRole('dialog').getAttribute('data-state')).toBe('open')
  })
})
