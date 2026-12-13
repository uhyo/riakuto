// Differences that React's own tests found (issues #97 to #102), checked against React and riakuto/compat alike.
import { Component, startTransition, use, useState, type ReactNode } from "react";
import { preload, preinit, requestFormReset } from "react-dom";
import { renderToReadableStream, renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, click, deferred, mount, quiet } from "./util";

let restore: () => void;
beforeEach(() => {
  restore = quiet();
});
afterEach(() => restore());

class Boundary extends Component<
  { children?: ReactNode; fb: string },
  { e: unknown }
> {
  state = { e: null as unknown };
  static getDerivedStateFromError(e: unknown) {
    return { e };
  }
  render() {
    return this.state.e ? this.props.fb : this.props.children;
  }
}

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

describe("an implicit head (#97)", () => {
  it("adds a head to hold a hoisted title", () => {
    const html = renderToString(
      <html>
        <body>
          <title>t</title>hi
        </body>
      </html>,
    );
    expect(html).toBe("<html><head><title>t</title></head><body>hi</body></html>");
  });

  it("adds a head to hold resources in a stream", async () => {
    function App() {
      preload("/a.png", { as: "image" });
      return (
        <html>
          <body>hi</body>
        </html>
      );
    }
    const html = await readStream(await renderToReadableStream(<App />));
    expect(html).toBe(
      '<!DOCTYPE html><html><head><link rel="preload" href="/a.png" as="image"/></head><body>hi</body></html>',
    );
  });

  it("puts hoisted elements into the head when one is rendered", () => {
    const html = renderToString(
      <html>
        <head />
        <body>
          <title>t</title>hi
        </body>
      </html>,
    );
    expect(html).toBe("<html><head><title>t</title></head><body>hi</body></html>");
  });

  it("waits for a head that renders later, and adds none of its own", async () => {
    const d = deferred<void>();
    function Head() {
      use(d.promise);
      return (
        <head>
          <title>t</title>
        </head>
      );
    }
    function App() {
      preload("/a.png", { as: "image" });
      return (
        <html>
          <Head />
          <body>hi</body>
        </html>
      );
    }
    const stream = renderToReadableStream(<App />);
    d.resolve();
    const html = await readStream(await stream);
    expect(html).toBe(
      '<!DOCTYPE html><html><head><link rel="preload" href="/a.png" as="image"/><title>t</title></head><body>hi</body></html>',
    );
  });

  it("adds no head when there is no html", () => {
    expect(renderToString(<div><title>t</title>hi</div>)).toBe("<title>t</title><div>hi</div>");
  });

  it("adds an empty head when nothing is hoisted", () => {
    expect(
      renderToString(
        <html>
          <body>hi</body>
        </html>,
      ),
    ).toBe("<html><head></head><body>hi</body></html>");
  });

  it("adds a head for a stylesheet resource", async () => {
    function App() {
      preinit("/s.css", { as: "style" });
      return (
        <html>
          <body>hi</body>
        </html>
      );
    }
    const html = await readStream(await renderToReadableStream(<App />));
    expect(html).toMatch(/^<!DOCTYPE html><html><head><link rel="stylesheet" href="\/s\.css" data-precedence="default"\/><\/head><body>hi<\/body><\/html>$/);
  });
});

describe("javascript: URLs in <object data> (#98)", () => {
  it("blocks one on the client", async () => {
    const { c } = await mount(<object data={"javascript:alert(1)"} />);
    expect(c.querySelector("object")!.getAttribute("data")).not.toBe("javascript:alert(1)");
  });

  it("blocks one in server rendering", () => {
    expect(renderToString(<object data={"javascript:alert(1)"} />)).not.toContain("javascript:alert(1)");
  });

  it("leaves data on other elements alone", async () => {
    const { c } = await mount(<div {...({ data: "javascript:alert(1)" } as any)} />);
    expect(c.firstElementChild!.getAttribute("data")).toBe("javascript:alert(1)");
  });
});

describe("lowercase on* props (#99)", () => {
  it("does not write one on the client", async () => {
    const { c } = await mount(<div {...({ onunknownevent: "alert(1)", onclick: "alert(2)" } as any)} />);
    expect(c.firstElementChild!.getAttribute("onunknownevent")).toBe(null);
    expect(c.firstElementChild!.getAttribute("onclick")).toBe(null);
  });

  it("does not write one in server rendering", () => {
    expect(renderToString(<div {...({ onclick: "alert(1)" } as any)} />)).toBe("<div></div>");
  });

  it("removes nothing when the prop changes", async () => {
    const { c, render } = await mount(<div {...({ onclick: "a" } as any)} />);
    await render(<div {...({ onclick: "b" } as any)} />);
    expect(c.firstElementChild!.getAttribute("onclick")).toBe(null);
  });
});

describe("errors when a boundary is removed too (#100)", () => {
  class Broken extends Component {
    componentWillUnmount() {
      throw Error("boom");
    }
    render() {
      return "broken";
    }
  }

  it("gives an unmount error to the boundary that stays", async () => {
    const { c, render } = await mount(
      <Boundary fb="outer fallback">
        sibling
        <Boundary fb="inner">
          <Broken />
        </Boundary>
      </Boundary>,
    );
    await render(<Boundary fb="outer fallback">sibling</Boundary>);
    expect(c.textContent).toBe("outer fallback");
  });

  it("gives a ref detach error to the boundary that stays", async () => {
    const ref = (el: unknown) => {
      if (el === null) throw Error("boom");
    };
    const { c, render } = await mount(
      <Boundary fb="outer fallback">
        sibling
        <Boundary fb="inner">
          <div ref={ref} />
        </Boundary>
      </Boundary>,
    );
    await render(<Boundary fb="outer fallback">sibling</Boundary>);
    expect(c.textContent).toBe("outer fallback");
  });

  it("skips several boundaries that are removed", async () => {
    const { c, render } = await mount(
      <Boundary fb="outer fallback">
        sibling
        <Boundary fb="inner">
          <Boundary fb="innermost">
            <Broken />
          </Boundary>
        </Boundary>
      </Boundary>,
    );
    await render(<Boundary fb="outer fallback">sibling</Boundary>);
    expect(c.textContent).toBe("outer fallback");
  });

  it("still lets a boundary that stays catch it", async () => {
    const { c, render } = await mount(
      <Boundary fb="outer fallback">
        sibling
        <Boundary fb="inner fallback">
          <Broken />
        </Boundary>
      </Boundary>,
    );
    await render(
      <Boundary fb="outer fallback">
        sibling
        <Boundary fb="inner fallback">{null}</Boundary>
      </Boundary>,
    );
    expect(c.textContent).toBe("siblinginner fallback");
  });
});

describe("form reset and form action errors (#101)", () => {
  it("resets after the suspended transition commits", async () => {
    const d = deferred();
    const next = deferred<string>();
    const first = Promise.resolve("old");
    await act(async () => {
      await first;
    });
    let setP: (p: Promise<string>) => void;
    function App() {
      const [p, set] = useState<Promise<string>>(first);
      setP = set;
      const name = use(p);
      return (
        <form
          action={async () => {
            await d.promise;
            startTransition(() => setP(next.promise));
          }}
        >
          <input name="n" defaultValue={name} />
          <button>send</button>
        </form>
      );
    }
    const { c } = await mount(<App />);
    const input = c.querySelector("input")!;
    input.value = "dirty";
    await click(c.querySelector("button"));
    await act(async () => d.resolve());
    expect(input.value).toBe("dirty");
    await act(async () => next.resolve("new"));
    expect(input.value).toBe("new");
  });

  it("resets to the default that the action's transition sets", async () => {
    let setName: (s: string) => void;
    function App() {
      const [name, set] = useState("old");
      setName = set;
      return (
        <form
          action={async () => {
            await Promise.resolve();
            startTransition(() => setName("new"));
          }}
        >
          <input name="n" defaultValue={name} />
          <button>send</button>
        </form>
      );
    }
    const { c } = await mount(<App />);
    const input = c.querySelector("input")!;
    input.value = "dirty";
    await click(c.querySelector("button"));
    expect(input.value).toBe("new");
  });

  it("requestFormReset waits for the transition", async () => {
    const d = deferred();
    let setName: (s: string) => void;
    function App() {
      const [name, set] = useState("old");
      setName = set;
      return (
        <form>
          <input name="n" defaultValue={name} />
        </form>
      );
    }
    const { c } = await mount(<App />);
    const input = c.querySelector("input")!;
    input.value = "dirty";
    await act(async () => {
      startTransition(async () => {
        requestFormReset(c.querySelector("form")!);
        await d.promise;
        startTransition(() => setName("new"));
      });
    });
    expect(input.value).toBe("dirty");
    await act(async () => d.resolve());
    expect(input.value).toBe("new");
  });

  it("an error in a form action reaches the boundary", async () => {
    const { c } = await mount(
      <Boundary fb="caught">
        <form
          action={() => {
            throw Error("Oh no");
          }}
        >
          <button>send</button>
        </form>
      </Boundary>,
    );
    await click(c.querySelector("button"));
    expect(c.textContent).toBe("caught");
  });

  it("an async error in a form action reaches the boundary", async () => {
    const { c } = await mount(
      <Boundary fb="caught">
        <form
          action={async () => {
            await Promise.resolve();
            throw Error("Oh no");
          }}
        >
          <button>send</button>
        </form>
      </Boundary>,
    );
    await click(c.querySelector("button"));
    expect(c.textContent).toBe("caught");
  });
});

describe("image preloads already in the document (#102)", () => {
  it("does not add one again", async () => {
    const link = document.createElement("link");
    link.setAttribute("rel", "preload");
    link.setAttribute("as", "image");
    link.setAttribute("imagesrcset", "/x");
    link.setAttribute("imagesizes", "100vw");
    document.head.append(link);
    function App() {
      preload("/x", { as: "image", imageSrcSet: "/x", imageSizes: "100vw" });
      return null;
    }
    await mount(<App />);
    expect(document.head.querySelectorAll('link[imagesrcset="/x"]').length).toBe(1);
    link.remove();
  });
});
