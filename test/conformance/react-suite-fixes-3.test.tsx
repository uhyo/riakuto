// Differences that React's own tests found (issues #120 to #138, the small ones), checked against React and
// riakuto/compat alike.
import {
  Component,
  cloneElement,
  forwardRef,
  lazy,
  startTransition,
  use,
  useActionState,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToReadableStream, renderToStaticMarkup, renderToString } from "react-dom/server";
import { jsx } from "react/jsx-runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, click, deferred, mount, quiet } from "./util";

let restore: () => void;
beforeEach(() => {
  restore = quiet();
});
afterEach(() => restore());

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

/** Hydrates `client` over `html`, and returns the container and the errors that the root recovered from. */
async function hydrate(html: string, client: ReactNode) {
  const c = document.createElement("div");
  document.body.append(c);
  c.innerHTML = html;
  const errors: unknown[] = [];
  let root: ReturnType<typeof hydrateRoot>;
  await act(async () => {
    root = hydrateRoot(c, client, { onRecoverableError: (e) => void errors.push(e) });
  });
  return {
    c,
    errors,
    done: async () => {
      await act(async () => root.unmount());
      c.remove();
    },
  };
}

describe("forwardRef (#120)", () => {
  it("passes props without the ref", async () => {
    let seen: object | undefined;
    const Field = forwardRef<HTMLInputElement, { id?: string }>((props, ref) => {
      seen = props;
      return (
        <label {...props}>
          <input ref={ref} />
        </label>
      );
    });
    let r: { current: HTMLElement | null } = { current: null };
    function App() {
      r = useRef<HTMLInputElement>(null);
      return <Field id="f" ref={r as never} />;
    }
    await mount(<App />);
    expect(seen).toEqual({ id: "f" });
    expect(r.current?.tagName).toBe("INPUT");
  });
});

describe("a key in the props of jsx() (#121)", () => {
  it("is the element's key, and not a prop", () => {
    const el = jsx("div", { key: "k", foo: 1 });
    expect(el.key).toBe("k");
    expect(el.props).toEqual({ foo: 1 });
  });

  it("keeps the identity of a list spread from objects", async () => {
    const Row = ({ name }: { name: string }) => <input defaultValue={name} />;
    const rows = (items: { key: string; name: string }[]) => <div>{items.map((item) => jsx(Row, { ...item }))}</div>;
    const { c, render } = await mount(
      rows([
        { key: "a", name: "a" },
        { key: "b", name: "b" },
      ]),
    );
    const [a, b] = c.querySelectorAll("input");
    await render(
      rows([
        { key: "b", name: "b" },
        { key: "a", name: "a" },
      ]),
    );
    const [b2, a2] = c.querySelectorAll("input");
    expect(a2).toBe(a);
    expect(b2).toBe(b);
  });
});

describe("cloneElement (#122)", () => {
  it("keeps the key and the ref when they are given as undefined", () => {
    const ref = { current: null };
    const clone = cloneElement(<div key="k" ref={ref} />, { key: undefined, ref: undefined });
    expect(clone.key).toBe("k");
    expect((clone.props as { ref: unknown }).ref).toBe(ref);
  });

  it("takes a null key as a string", () => {
    expect(cloneElement(<div key="k" />, { key: null } as never).key).toBe("null");
  });
});

describe("this.context of a class without a context (#123)", () => {
  it("is an empty object", async () => {
    let seen: unknown;
    class A extends Component {
      render() {
        seen = this.context;
        return null;
      }
    }
    class B extends Component {
      static contextType = null as never;
      render() {
        seen = [seen, this.context];
        return null;
      }
    }
    await mount(
      <>
        <A />
        <B />
      </>,
    );
    expect(seen).toEqual([{}, {}]);
  });
});

describe("a formAction that is an address (#124)", () => {
  it("is where the form goes, and the form's function is not called", async () => {
    let called = false;
    let prevented: boolean | undefined;
    const onSubmit = (e: Event) => {
      prevented = e.defaultPrevented;
      e.preventDefault();
    };
    window.addEventListener("submit", onSubmit);
    try {
      const { c } = await mount(
        <form action={() => void (called = true)}>
          <button formAction="/draft">draft</button>
        </form>,
      );
      await click(c.querySelector("button"));
    } finally {
      window.removeEventListener("submit", onSubmit);
    }
    expect(prevented).toBe(false);
    expect(called).toBe(false);
  });
});

describe("a queued action of useActionState (#125)", () => {
  it("runs the action of the render it was dispatched after", async () => {
    const d = deferred();
    let dispatch!: () => void;
    function App({ action }: { action: (s: string) => string | Promise<string> }) {
      const [state, run] = useActionState(action, "");
      dispatch = run;
      return <p>{state}</p>;
    }
    const first = async (s: string) => {
      await d.promise;
      return s + "a";
    };
    const { c, render } = await mount(<App action={first} />);
    await act(async () => startTransition(() => dispatch()));
    await act(async () => startTransition(() => dispatch()));
    await render(<App action={(s) => s + "b"} />);
    await act(async () => startTransition(() => dispatch()));
    await act(async () => d.resolve());
    expect(c.textContent).toBe("aab");
  });
});

describe("an attribute name that the DOM does not take (#127)", () => {
  it("is left out, on mount and on update", async () => {
    const bad = { 'blah" onclick="beevil" noise="hi': "x", title: "t" };
    const { c, render } = await mount(<div {...bad} />);
    expect(c.innerHTML).toBe('<div title="t"></div>');
    await render(<div {...bad} title="u" />);
    expect(c.innerHTML).toBe('<div title="u"></div>');
  });

  it("is left out of the server's markup", () => {
    const bad = { 'blah" onclick="beevil" noise="hi': "x", title: "t" };
    expect(renderToString(<div {...bad} />)).toBe('<div title="t"></div>');
  });
});

describe("the handlers of an unmounted tree (#128)", () => {
  it("are not called", async () => {
    let clicks = 0;
    const { c, render } = await mount(<button onClick={() => clicks++}>b</button>);
    const button = c.querySelector("button")!;
    await render(null);
    c.append(button);
    await click(button);
    expect(clicks).toBe(0);
  });
});

describe("text that the parser changes (#130)", () => {
  it("hydrates without a mismatch", async () => {
    const text = "a\r\nb\rc\0d";
    const app = <div>{text}</div>;
    const h = await hydrate(renderToString(app), app);
    expect(h.errors).toEqual([]);
    await h.done();
  });

  it("in an attribute hydrates without a mismatch", async () => {
    const app = <div title={"a\r\nb\0c"} />;
    const h = await hydrate(renderToString(app), app);
    expect(h.errors).toEqual([]);
    await h.done();
  });
});

describe("a lazy component whose thenable resolves at once (#131)", () => {
  it("renders", () => {
    const Text = () => <span>hi</span>;
    const Lazy = lazy(
      () =>
        ({
          then(resolve: (m: { default: typeof Text }) => void) {
            resolve({ default: Text });
          },
        }) as Promise<{ default: typeof Text }>,
    );
    expect(renderToStaticMarkup(<Lazy />)).toBe("<span>hi</span>");
  });
});

describe("use() in a lazy component on the server (#133)", () => {
  it("reads its own promise", async () => {
    const p1 = Promise.resolve("one");
    const p2 = new Promise<string>((r) => setTimeout(() => r("two"), 5));
    function Two() {
      return <b>{use(p2)}</b>;
    }
    const TwoLazy = lazy(async () => {
      await new Promise((r) => setTimeout(r, 1));
      return { default: Two };
    });
    function One() {
      return (
        <i>
          {use(p1)}
          <TwoLazy />
        </i>
      );
    }
    const html = await readStream(await renderToReadableStream(<One />));
    expect(html).toBe("<i>one<b>two</b></i>");
  });
});

describe("what is inside <noscript> on the server (#137)", () => {
  it("is not hoisted", () => {
    const html = renderToString(
      <html>
        <head />
        <body>
          <noscript>
            <link rel="stylesheet" href="nojs.css" precedence="default" />
            <title>t</title>
          </noscript>
        </body>
      </html>,
    );
    expect(html.indexOf("nojs.css")).toBeGreaterThan(html.indexOf("<noscript>"));
    expect(html.indexOf("<title>")).toBeGreaterThan(html.indexOf("<noscript>"));
  });
});

describe("suppressHydrationWarning (#138)", () => {
  it("covers a text that the server did not render, which stays out", async () => {
    const h = await hydrate("<div></div>", <div suppressHydrationWarning>{"client"}</div>);
    expect(h.errors).toEqual([]);
    expect(h.c.innerHTML).toBe("<div></div>");
    await h.done();
  });

  it("the text is put in when it changes", async () => {
    let set!: (s: string) => void;
    function App() {
      const [s, setS] = useState("client");
      set = setS;
      return <div suppressHydrationWarning>{s}</div>;
    }
    const h = await hydrate("<div></div>", <App />);
    await act(async () => set("later"));
    expect(h.c.innerHTML).toBe("<div>later</div>");
    await h.done();
  });
});
