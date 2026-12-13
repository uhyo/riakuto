// Differences that React's own tests found (issues #78 to #89), checked against React and riakuto/compat alike.
import { Component, startTransition, useActionState, useLayoutEffect, useState, type ReactNode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, mount, quiet } from "./util";

let restore: () => void;
beforeEach(() => {
  restore = quiet();
});
afterEach(() => restore());

class Boundary extends Component<
  { children?: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error
      ? `caught ${this.state.error.message}`
      : this.props.children;
  }
}

/** A root that records its uncaught errors. */
const recording = () => {
  const c = document.createElement("div");
  const errors: string[] = [];
  const root = createRoot(c, {
    onUncaughtError: (e) => void errors.push((e as Error).message),
  });
  return { c, root, errors };
};

describe("refs that throw (#78)", () => {
  it("an error thrown by a ref callback goes to the error boundary, and later updates render", async () => {
    const { c, render } = await mount(
      <Boundary>
        <div
          ref={() => {
            throw new Error("boom");
          }}
        />
      </Boundary>,
    );
    expect(c.innerHTML).toBe("caught boom");
    await render(<p>next</p>);
    expect(c.innerHTML).toBe("<p>next</p>");
  });

  it("an error thrown while a ref is detached goes to the error boundary", async () => {
    const { c, render } = await mount(
      <Boundary>
        <div
          ref={(n) => {
            if (!n) throw new Error("detach");
          }}
        />
      </Boundary>,
    );
    await render(<Boundary>gone</Boundary>);
    expect(c.innerHTML).toBe("caught detach");
  });

  it("a ref cleanup that throws goes to the error boundary", async () => {
    const { c, render } = await mount(
      <Boundary>
        <div
          ref={() => () => {
            throw new Error("cleanup");
          }}
        />
      </Boundary>,
    );
    await render(<Boundary>gone</Boundary>);
    expect(c.innerHTML).toBe("caught cleanup");
  });

  it("an error of a ref in one root leaves the other roots working", async () => {
    const a = recording();
    const b = recording();
    // React also throws the error out of `act`.
    try {
      await act(async () =>
        a.root.render(
          <div
            ref={(n) => {
              if (n) throw new Error("boom");
            }}
          />,
        ),
      );
    } catch {}
    await act(async () => b.root.render(<p>b</p>));
    expect(b.c.innerHTML).toBe("<p>b</p>");
    await act(async () => a.root.render(<p>a</p>));
    expect(a.c.innerHTML).toBe("<p>a</p>");
    await act(async () => (a.root.unmount(), b.root.unmount()));
  });

  it("a ref that is neither a function nor an object is an error of the render", async () => {
    for (const ref of [10, true, "name", Symbol("ref")]) {
      const { c } = await mount(
        <Boundary>
          <div ref={ref as any} />
        </Boundary>,
      );
      expect(c.textContent).toMatch(/^caught Expected ref to be a function/);
    }
  });
});

describe("javascript: URLs (#79)", () => {
  const blocked =
    "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')";

  // (An <iframe> is left out: jsdom runs the address that it is given.)
  it("blocks them in the attributes that are addresses", async () => {
    const { c } = await mount(
      <div>
        <a href="javascript:alert(1)">a</a>
        <area href={"  \u0001JaVa\nScRiPt:alert(1)"} />
        <form action="javascript:alert(1)">
          <input formAction="javascript:alert(1)" />
          <button formAction="javascript:alert(1)" />
        </form>
        <svg>
          <a href="javascript:alert(1)" />
          <a {...({ xlinkHref: "javascript:alert(1)" } as {})} />
        </svg>
      </div>,
    );
    const values = [
      c.querySelector("a")!.getAttribute("href"),
      c.querySelector("area")!.getAttribute("href"),
      c.querySelector("form")!.getAttribute("action"),
      c.querySelector("input")!.getAttribute("formaction"),
      c.querySelector("button")!.getAttribute("formaction"),
      c.querySelectorAll("svg a")[0].getAttribute("href"),
      c
        .querySelectorAll("svg a")[1]
        .getAttributeNS("http://www.w3.org/1999/xlink", "href") ??
        c.querySelectorAll("svg a")[1].getAttribute("href"),
    ];
    expect(values).toEqual(Array(7).fill(blocked));
  });

  it("blocks one that an update puts in, and leaves other addresses alone", async () => {
    const { c, render } = await mount(
      <a href="https://example.com/javascript:">a</a>,
    );
    expect(c.querySelector("a")!.getAttribute("href")).toBe(
      "https://example.com/javascript:",
    );
    await render(<a href="javascript:alert(1)">a</a>);
    expect(c.querySelector("a")!.getAttribute("href")).toBe(blocked);
  });

  it("converts what is not a string", async () => {
    const url = { toString: () => "javascript:alert(1)" };
    const { c } = await mount(<a href={url as any}>a</a>);
    expect(c.querySelector("a")!.getAttribute("href")).toBe(blocked);
  });

  it("blocks them on the server", () => {
    const html = renderToString(
      <div>
        <a href="javascript:alert(1)">a</a>
        <form action={"\tjavascript:alert(1)"} />
        <iframe src="javascript:alert(1)" />
      </div>,
    );
    expect(html).not.toContain("alert");
    expect(html.match(/React has blocked a javascript: URL/g)).toHaveLength(3);
  });
});

describe("infinite update loops (#80)", () => {
  it("a loop of updates in componentDidUpdate throws instead of hanging, and the root recovers", async () => {
    class Loop extends Component<{}, { n: number }> {
      state = { n: 0 };
      componentDidMount() {
        this.setState({ n: 1 });
      }
      componentDidUpdate() {
        this.setState({ n: this.state.n + 1 });
      }
      render() {
        return this.state.n;
      }
    }
    const { c, render } = await mount(
      <Boundary>
        <Loop />
      </Boundary>,
    );
    expect(c.textContent).toMatch(/^caught Maximum update depth exceeded/);
    await render(<p>ok</p>);
    expect(c.innerHTML).toBe("<p>ok</p>");
  });

  it("so does a layout effect that always sets state, which an error boundary catches", async () => {
    function Loop() {
      const [n, set] = useState(0);
      useLayoutEffect(() => set((x) => x + 1));
      return n;
    }
    const { c } = await mount(
      <Boundary>
        <Loop />
      </Boundary>,
    );
    expect(c.textContent).toMatch(/^caught Maximum update depth exceeded/);
  });

  it("many updates in one commit, or a chain of fewer than 50, are fine", async () => {
    const children: Child[] = [];
    class Child extends Component<{}, { v: number }> {
      state = { v: 0 };
      componentDidMount() {
        children.push(this);
        this.setState({ v: 1 });
      }
      render() {
        return this.state.v;
      }
    }
    function Chain() {
      const [n, set] = useState(0);
      useLayoutEffect(() => {
        if (n < 45) set(n + 1);
      });
      return n;
    }
    const { c } = await mount(
      <>
        {Array.from({ length: 200 }, (_, i) => (
          <Child key={i} />
        ))}
        <b>
          <Chain />
        </b>
      </>,
    );
    expect(children).toHaveLength(200);
    expect(c.querySelector("b")!.textContent).toBe("45");
  });
});

describe("symbols as values (#81)", () => {
  it("leaves out an attribute that is a symbol and takes a symbol value of a control as empty", async () => {
    const { c, render } = await mount(
      <div title={Symbol("x") as any}>
        <input value={Symbol("a") as any} onChange={() => {}} />
        <textarea defaultValue={Symbol("b") as any} />
      </div>,
    );
    expect(c.querySelector("div")!.hasAttribute("title")).toBe(false);
    expect(c.querySelector("input")!.value).toBe("");
    expect(c.querySelector("textarea")!.value).toBe("");
    await render(
      <div title="t">
        <input value="v" onChange={() => {}} />
      </div>,
    );
    await render(
      <div title={Symbol("x") as any}>
        <input value={Symbol("a") as any} onChange={() => {}} />
      </div>,
    );
    expect(c.querySelector("div")!.hasAttribute("title")).toBe(false);
    expect(c.querySelector("input")!.value).toBe("");
  });

  it("a select whose value is a symbol has its first option selected", async () => {
    const { c } = await mount(
      <select value={Symbol("x") as any} onChange={() => {}}>
        <option value={Symbol("x") as any}>A</option>
        <option value="b">B</option>
      </select>,
    );
    expect(c.querySelector("select")!.value).toBe("A");
  });

  it("renders on the server", () => {
    expect(renderToString(<div title={Symbol("x") as any} />)).toBe(
      "<div></div>",
    );
  });
});

describe("events that do not bubble (#82)", () => {
  const fire = (n: Element, type: string) =>
    act(
      async () => void n.dispatchEvent(new Event(type, { cancelable: true })),
    );

  it("React passes them on to the handlers of the parents", async () => {
    const log: string[] = [];
    const { c } = await mount(
      <form
        onInvalid={() => log.push("form invalid")}
        onToggle={() => log.push("form toggle")}
        onPlay={() => log.push("form play")}
      >
        <input required onInvalid={() => log.push("input invalid")} />
        <details onToggle={() => log.push("details toggle")} />
        <video />
      </form>,
    );
    await fire(c.querySelector("input")!, "invalid");
    await fire(c.querySelector("details")!, "toggle");
    await fire(c.querySelector("video")!, "play");
    expect(log).toEqual([
      "input invalid",
      "form invalid",
      "details toggle",
      "form toggle",
      "form play",
    ]);
  });

  it("in the order of the tree, after the capture handlers, and not past stopPropagation", async () => {
    const log: string[] = [];
    const { c } = await mount(
      // onClose is typed only for <dialog>.
      <div
        {...({
          onClose: () => log.push("outer"),
          onCloseCapture: () => log.push("outer capture"),
        } as {})}
      >
        <section
          {...({
            onClose: (e: Event) => (log.push("inner"), e.stopPropagation()),
          } as {})}
        >
          <dialog onClose={() => log.push("dialog")} />
        </section>
      </div>,
    );
    await fire(c.querySelector("dialog")!, "close");
    expect(log).toEqual(["outer capture", "dialog", "inner"]);
  });

  it("but not scroll", async () => {
    const log: string[] = [];
    const { c } = await mount(
      <div
        onLoadStart={() => log.push("loadstart")}
        onScroll={() => log.push("scroll")}
      >
        <audio />
        <p />
      </div>,
    );
    await fire(c.querySelector("audio")!, "loadstart");
    await fire(c.querySelector("p")!, "scroll");
    expect(log).toEqual(["loadstart"]);
  });

  it("an update in the handlers of both is rendered once, with both", async () => {
    let renders = 0;
    function App() {
      const [n, set] = useState(0);
      renders++;
      return (
        <div onInvalid={() => set((x) => x + 10)}>
          <input onInvalid={() => set((x) => x + 1)} />
          {n}
        </div>
      );
    }
    const { c } = await mount(<App />);
    renders = 0;
    await fire(c.querySelector("input")!, "invalid");
    expect(c.textContent).toBe("11");
    expect(renders).toBe(1);
  });

  it("through a portal, to the parents of the portal", async () => {
    const log: string[] = [];
    const target = document.createElement("div");
    document.body.append(target);
    const { c } = await mount(
      <div onInvalid={() => log.push("parent")}>
        {createPortal(<input />, target)}
      </div>,
    );
    await fire(target.querySelector("input")!, "invalid");
    expect(log).toEqual(["parent"]);
    expect(c.innerHTML).toBe("<div></div>");
    target.remove();
  });
});

describe("select list boxes (#84)", () => {
  it("a select with multiple or a size above 1 selects nothing by default", async () => {
    const { c } = await mount(
      <>
        <select multiple>
          <option>a</option>
          <option>b</option>
        </select>
        <select size={2}>
          <option>a</option>
          <option>b</option>
        </select>
        <select>
          <option>a</option>
          <option>b</option>
        </select>
      </>,
    );
    const [m, s, one] = c.querySelectorAll("select");
    expect([...m.options].map((o) => o.selected)).toEqual([false, false]);
    expect([...s.options].map((o) => o.selected)).toEqual([false, false]);
    expect(one.options[0].selected).toBe(true);
  });

  it("a value or default value still selects its options", async () => {
    const { c } = await mount(
      <select multiple defaultValue={["b"]}>
        <option>a</option>
        <option>b</option>
      </select>,
    );
    expect([...c.querySelector("select")!.options].map((o) => o.selected)).toEqual([false, true]);
  });
});

describe("empty addresses (#85)", () => {
  it("leaves out an empty src or href, but not the href of a link", async () => {
    const { c, render } = await mount(
      <>
        <img src="" />
        <link href="" />
        <a href="">x</a>
        <object data="" />
        <iframe src="x" />
      </>,
    );
    expect(c.innerHTML).toBe('<img><link><a href="">x</a><object></object><iframe src="x"></iframe>');
    await render(
      <>
        <img src="y" />
        <link href="" />
        <a href="">x</a>
        <object data="" />
        <iframe src="" />
      </>,
    );
    expect(c.innerHTML).toBe('<img src="y"><link><a href="">x</a><object></object><iframe></iframe>');
  });

  it("on the server too", () => {
    expect(renderToString(<div><img src="" /><a href="">x</a><script src="" /></div>)).toBe('<div><img/><a href="">x</a><script></script></div>');
  });
});

describe("useActionState outside of a transition (#86)", () => {
  it("does not set isPending, and the new state is an urgent update", async () => {
    let dispatch!: () => void;
    let resolve!: () => void;
    function App() {
      const [s, d, pending] = useActionState(async (n: number) => {
        await new Promise<void>((r) => (resolve = r));
        return n + 1;
      }, 0);
      dispatch = d;
      return <span>{pending ? "pending" : "count " + s}</span>;
    }
    const { c } = await mount(<App />);
    await act(async () => dispatch());
    expect(c.textContent).toBe("count 0");
    await act(async () => resolve());
    expect(c.textContent).toBe("count 1");
  });

  it("inside of a transition, it does", async () => {
    let dispatch!: () => void;
    let resolve!: () => void;
    function App() {
      const [s, d, pending] = useActionState(async (n: number) => {
        await new Promise<void>((r) => (resolve = r));
        return n + 1;
      }, 0);
      dispatch = d;
      return <span>{pending ? "pending" : "count " + s}</span>;
    }
    const { c } = await mount(<App />);
    await act(async () => startTransition(() => dispatch()));
    expect(c.textContent).toBe("pending");
    await act(async () => resolve());
    expect(c.textContent).toBe("count 1");
  });

  it("an error of the action goes to the error boundary", async () => {
    let dispatch!: () => void;
    function App() {
      const [s, d] = useActionState((n: number): number => {
        throw new Error("nope");
      }, 0);
      dispatch = d;
      return <span>{"count " + s}</span>;
    }
    const { c } = await mount(
      <Boundary>
        <App />
      </Boundary>,
    );
    await act(async () => dispatch());
    expect(c.textContent).toBe("caught nope");
  });
});

describe("noscript (#88)", () => {
  it("its children are not created on the client", async () => {
    const { c, render } = await mount(
      <noscript>
        <img src="a.png" />
      </noscript>,
    );
    expect(c.innerHTML).toBe("<noscript></noscript>");
    await render(
      <noscript>
        <div>b</div>
      </noscript>,
    );
    expect(c.innerHTML).toBe("<noscript></noscript>");
  });

  it("the server writes them, and hydration keeps them", async () => {
    const el = (
      <div>
        <noscript>
          <div>Enable JavaScript</div>
        </noscript>
        <p>after</p>
      </div>
    );
    const html = renderToString(el);
    expect(html).toBe("<div><noscript><div>Enable JavaScript</div></noscript><p>after</p></div>");
    const c = document.createElement("div");
    c.innerHTML = html;
    document.body.append(c);
    const errors: unknown[] = [];
    const root = await act(async () => hydrateRoot(c, el, { onRecoverableError: (e) => void errors.push(e) }));
    expect(errors).toEqual([]);
    expect(c.querySelector("noscript")!.childNodes.length).toBe(1);
    expect(c.querySelector("p")!.textContent).toBe("after");
    await act(async () => root.unmount());
    c.remove();
  });
});

describe("smaller differences (#89)", () => {
  it("a function as the value of a control is an empty string", async () => {
    const { c } = await mount(
      <>
        <input value={(() => {}) as any} onChange={() => {}} />
        <input defaultValue={(() => {}) as any} />
        <textarea value={(() => {}) as any} onChange={() => {}} />
      </>,
    );
    const [a, b] = c.querySelectorAll("input");
    expect([a.value, b.value, c.querySelector("textarea")!.value]).toEqual(["", "", ""]);
  });

  it("creates a customized built-in element with its is", async () => {
    class Custom extends HTMLDivElement {}
    if (!customElements.get("fixes-custom-div")) customElements.define("fixes-custom-div", Custom, { extends: "div" });
    const { c } = await mount(<div is="fixes-custom-div" />);
    expect(c.firstChild).toBeInstanceOf(Custom);
  });
});
