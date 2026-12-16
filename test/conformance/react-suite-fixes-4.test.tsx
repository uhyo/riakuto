// Differences that React's own tests found (the larger ones of issues #120 to #141), checked against React and
// riakuto/compat alike.
import { Component, Suspense, startTransition, use, useState, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { hydrateRoot } from "react-dom/client";
import { renderToReadableStream, renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, deferred, mount, quiet } from "./util";

let restore: () => void;
beforeEach(() => {
  restore = quiet();
});
afterEach(() => restore());

describe("useFormStatus with an onSubmit that starts a transition (#126)", () => {
  it("is pending while the transition runs", async () => {
    const wait = deferred();
    function Status() {
      const { pending, action } = useFormStatus();
      return <p>{pending ? `pending ${String(action)}` : "idle"}</p>;
    }
    function App() {
      const [, start] = useTransition();
      const [n, setN] = useState(0);
      return (
        <form
          action="/go"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              await wait.promise;
              startTransition(() => setN(1));
            });
          }}
        >
          <Status />
          <i>{n}</i>
        </form>
      );
    }
    const { c } = await mount(<App />);
    const form = c.querySelector("form")!;
    await act(async () => void form.requestSubmit());
    expect(c.querySelector("p")!.textContent).toMatch(/^pending .*\/go$/);
    await act(async () => wait.resolve());
    expect(c.querySelector("p")!.textContent).toBe("idle");
    expect(c.querySelector("i")!.textContent).toBe("1");
  });

  it("is not pending when no transition is started", async () => {
    function Status() {
      return <p>{useFormStatus().pending ? "pending" : "idle"}</p>;
    }
    const { c } = await mount(
      <form onSubmit={(e) => e.preventDefault()}>
        <Status />
      </form>,
    );
    await act(async () => void c.querySelector("form")!.requestSubmit());
    expect(c.querySelector("p")!.textContent).toBe("idle");
  });
});

describe("onChange and an input event that changes nothing (#129)", () => {
  it("is not called again for an input event that its handler dispatches", async () => {
    const log: string[] = [];
    function App() {
      const [value, setValue] = useState("a");
      return (
        <input
          value={value}
          onChange={(e) => {
            log.push(e.target.value);
            setValue(e.target.value);
            // An input mask that reports its own edit again.
            e.target.dispatchEvent(new Event("input", { bubbles: true }));
          }}
        />
      );
    }
    const { c } = await mount(<App />);
    const input = c.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "ab");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(log).toEqual(["ab"]);
    expect(input.value).toBe("ab");
  });
});

describe("focus and selection after a commit that moves the focused element (#132)", () => {
  it("keeps them on an input of a list that is reordered", async () => {
    function List({ items }: { items: string[] }) {
      return (
        <div>
          {items.map((x) => (
            <input key={x} id={x} defaultValue={"value " + x} />
          ))}
        </div>
      );
    }
    const { c, render } = await mount(<List items={["a", "b", "c"]} />);
    const a = c.querySelector<HTMLInputElement>("#a")!;
    a.focus();
    a.setSelectionRange(2, 5);
    await render(<List items={["c", "b", "a"]} />);
    expect(c.querySelector("input")!.id).toBe("c");
    expect(document.activeElement).toBe(a);
    expect([a.selectionStart, a.selectionEnd]).toEqual([2, 5]);
  });
});

const readStream = async (s: ReadableStream<Uint8Array>) => {
  let out = "";
  const r = s.getReader();
  const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await r.read();
    if (done) return out + dec.decode();
    out += dec.decode(value, { stream: true });
  }
};
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("a fallback that suspends, on the server (#134)", () => {
  it("is given up once the content of its boundary is ready", async () => {
    const hello = tick(20).then(() => "Hello");
    const never = new Promise<string>(() => {});
    const Use = ({ p }: { p: Promise<string> }) => <>{use(p)}</>;
    const stream = await renderToReadableStream(
      <div>
        <Suspense fallback="Loading Outer">
          <Suspense
            fallback={
              <p>
                <Use p={never} />
                Inner
              </p>
            }
          >
            <b>
              <Use p={hello} />
            </b>
          </Suspense>
        </Suspense>
      </div>,
    );
    const html = await Promise.race([readStream(stream), tick(1000).then(() => "timed out")]);
    // React and riakuto stream the content in different forms, so only check that the stream ends.
    expect(html).not.toBe("timed out");
    expect(html).toContain("Hello");
  });

  it("does not hold back the shell, and allReady resolves", async () => {
    const content = tick(20).then(() => "hello");
    const never = new Promise<string>(() => {});
    const Use = ({ p }: { p: Promise<string> }) => <>{use(p)}</>;
    const stream = await Promise.race([
      renderToReadableStream(
        <Suspense fallback={<Use p={never} />}>
          <Use p={content} />
        </Suspense>,
      ),
      tick(1000).then(() => null),
    ]);
    expect(stream).not.toBeNull();
    await stream!.allReady;
    expect(await readStream(stream!)).toContain("hello");
  });
});

describe("new props for a boundary that is not hydrated yet (#135)", () => {
  const setup = () => {
    const gate = deferred<string>();
    let server = true;
    const Content = ({ n }: { n: number }) => <b className={"n" + n}>{server ? "data" : use(gate.promise)}</b>;
    const App = ({ n }: { n: number }) => (
      <div>
        <Suspense fallback={<i>wait</i>}>
          <Content n={n} />
        </Suspense>
      </div>
    );
    const c = document.createElement("div");
    c.innerHTML = renderToString(<App n={1} />);
    document.body.append(c);
    server = false;
    const errors: unknown[] = [];
    let root!: ReturnType<typeof hydrateRoot>;
    const start = () =>
      act(() => {
        root = hydrateRoot(c, <App n={1} />, { onRecoverableError: (e) => errors.push(e) });
      });
    return { gate, App, c, errors, start, root: () => root };
  };

  it("hydrates it with its old props first, then renders the new ones", async () => {
    const { gate, App, c, errors, start, root } = setup();
    const b = c.querySelector("b");
    await start();
    await act(async () => {
      root().render(<App n={2} />);
      gate.resolve("data");
    });
    expect(c.querySelector("b")).toBe(b);
    expect(b!.className).toBe("n2");
    expect(c.textContent).toBe("data");
    expect(errors).toEqual([]);
    c.remove();
  });

  it("shows the fallback when it still suspends", async () => {
    const { gate, App, c, errors, start, root } = setup();
    await start();
    await act(() => root().render(<App n={2} />));
    expect(c.querySelector("b")).toBe(null);
    expect(c.textContent).toBe("wait");
    await act(() => gate.resolve("data"));
    expect(c.querySelector("b")!.className).toBe("n2");
    expect(errors).toEqual([]);
    c.remove();
  });
});

describe("an error boundary at the top that catches while the root is hydrated (#136)", () => {
  it("leaves nothing of the server's markup", async () => {
    class Catch extends Component<{ children: ReactNode }, { error: Error | null }> {
      state = { error: null as Error | null };
      static getDerivedStateFromError(error: Error) {
        return { error };
      }
      render() {
        return this.state.error ? <p>{this.state.error.message}</p> : this.props.children;
      }
    }
    let client = false;
    const Child = () => {
      if (client) throw new Error("Oops");
      return <>Yay</>;
    };
    const app = (
      <Catch>
        <header />
        <Suspense fallback="Loading">
          <main>
            <Child />
          </main>
        </Suspense>
        <footer />
      </Catch>
    );
    const c = document.createElement("div");
    c.innerHTML = renderToString(app);
    document.body.append(c);
    client = true;
    const errors: unknown[] = [];
    await act(() => {
      hydrateRoot(c, app, { onRecoverableError: (e) => errors.push(e) });
    });
    expect(c.innerHTML).toBe("<p>Oops</p>");
    expect(errors).toEqual([]);
    c.remove();
  });
});

describe("a tree deeper than the stack, on the server (#139)", () => {
  it("is streamed whole", async () => {
    function Deep({ n }: { n: number }): ReactNode {
      return n === 0 ? <b>bottom</b> : <Deep n={n - 1} />;
    }
    // Deep enough to overflow the stack when rendered in one go, as in React's own test.
    const stream = await renderToReadableStream(
      <div>
        <Deep n={20000} />
      </div>,
    );
    const html = await readStream(stream);
    expect(html).toContain("<b>bottom</b>");
  });
});
