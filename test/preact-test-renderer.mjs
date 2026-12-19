// A small stand-in for react-test-renderer on top of Preact.
// Components render into a happy-dom document; the returned tree exposes the
// same find/props/toJSON surface the tests used with React, built from Preact's
// rendered virtual DOM. Props are the ones the component passed, before
// preact/compat renamed DOM props (onChange -> oninput, className -> class).
import { Fragment, options, render } from "preact";
import "preact/compat";
import { act as preactAct } from "preact/test-utils";
import { Window } from "happy-dom";

if (!globalThis.document) {
  const window = new Window();
  globalThis.document = window.document;
  for (const name of ["Node", "Element", "HTMLElement", "Event", "KeyboardEvent", "MouseEvent", "navigator"]) {
    if (!(name in globalThis)) globalThis[name] = window[name];
  }
  if (!globalThis.requestAnimationFrame) globalThis.requestAnimationFrame = callback => setTimeout(callback, 0);
  if (!globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame = id => clearTimeout(id);
}

const ORIGINAL = Symbol("originalProps");
const previousVNode = options.vnode;
options.vnode = vnode => {
  if (typeof vnode.type === "string") vnode[ORIGINAL] = vnode.props;
  if (previousVNode) previousVNode(vnode);
};

// Preact's internal vnode fields, as mangled in its published build.
const CHILDREN = "__k";

// Instances stay live across re-renders, as React's do: Preact creates new
// vnodes on every render, so each access looks up the current vnode of the
// same component instance or DOM node.
const COMPONENT = "__c", DOM = "__e", CURRENT_VNODE = "__v";

class TestInstance {
  constructor(vnode, parent, container) {
    this.initial = vnode;
    this.parent = parent;
    this.container = container;
  }
  get vnode() {
    const { initial, container } = this;
    if (typeof initial.type === "function") return initial[COMPONENT]?.[CURRENT_VNODE] ?? initial;
    const dom = initial[DOM];
    const find = vnode => {
      for (const child of renderedChildren(vnode)) {
        if (child.type === initial.type && child[DOM] === dom) return child;
        const found = child.type != null && find(child);
        if (found) return found;
      }
      return undefined;
    };
    return (dom && find(container[CHILDREN])) || initial;
  }
  get type() { return this.vnode.type; }
  get props() { return this.vnode[ORIGINAL] ?? this.vnode.props; }
  get children() { return childrenOf(this.vnode, this); }
  findAll(predicate) {
    const found = [];
    const walk = instance => {
      if (predicate(instance)) found.push(instance);
      for (const child of instance.children) if (typeof child !== "string") walk(child);
    };
    walk(this);
    return found;
  }
  find(predicate) { return only(this.findAll(predicate), "matching the predicate"); }
  findAllByType(type) { return this.findAll(instance => instance.type === type); }
  findByType(type) { return only(this.findAllByType(type), `of type ${type?.displayName ?? type?.name ?? type}`); }
  findAllByProps(props) {
    return this.findAll(instance => instance.props && Object.keys(props).every(key => Object.is(instance.props[key], props[key])));
  }
  findByProps(props) { return only(this.findAllByProps(props), `with props ${JSON.stringify(props)}`); }
}

function only(list, what) {
  if (list.length !== 1) throw new Error(`Expected 1 instance ${what} but found ${list.length}`);
  return list[0];
}

// Fragments are transparent, as they are in React's test tree.
function renderedChildren(vnode) {
  const out = [];
  for (const child of vnode?.[CHILDREN] ?? []) {
    if (child == null) continue;
    if (child.type === Fragment) out.push(...renderedChildren(child));
    else out.push(child);
  }
  return out;
}

function childrenOf(vnode, parent) {
  return renderedChildren(vnode).map(child => child.type == null ? String(child.props) : new TestInstance(child, parent, parent.container));
}

function toJSON(vnode) {
  if (vnode.type == null) return String(vnode.props);
  const children = renderedChildren(vnode).flatMap(child => {
    const json = toJSON(child);
    return json == null ? [] : Array.isArray(json) ? json : [json];
  });
  if (typeof vnode.type !== "string") return children.length === 0 ? null : children.length === 1 ? children[0] : children;
  const { children: _children, ...props } = vnode[ORIGINAL] ?? vnode.props;
  return { type: vnode.type, props, children: children.length ? children : null };
}

function create(element) {
  const container = document.createElement("div");
  render(element, container);
  return {
    container,
    get root() {
      const top = renderedChildren(container[CHILDREN]);
      if (top.length !== 1 || top[0].type == null) throw new Error("Expected a single rendered root element");
      return new TestInstance(top[0], null, container);
    },
    toJSON() {
      const json = renderedChildren(container[CHILDREN]).map(toJSON).filter(item => item != null).flat();
      return json.length === 0 ? null : json.length === 1 ? json[0] : json;
    },
    update(next) { render(next, container); },
    unmount() { render(null, container); },
  };
}

// React's async act keeps flushing until promises started by effects settle;
// Preact's flushes once, so drain pending microtasks with further rounds.
function act(callback) {
  let async = false;
  const result = preactAct(() => {
    const value = callback();
    if (value && typeof value.then === "function") async = true;
    return value;
  });
  if (!async) return result;
  return (async () => {
    await result;
    for (let round = 0; round < 5; round++) {
      await preactAct(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
    }
  })();
}

export { act, create };
export default { create };
