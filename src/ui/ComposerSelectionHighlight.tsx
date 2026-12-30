import { ATTACHMENT_TOKEN } from "../chat/useAttachmentDraft.js";
import { useLayoutEffect, useRef } from "preact/compat";

export const SELECTION_TOKEN = "{selection}";

interface Props {
  classPrefix: string;
  value: string;
  expanded: boolean;
  references: string[];
  onHover?: () => (() => void) | void;
}

/** Highlight the token without intercepting clicks, caret placement or text selection. */
export function ComposerSelectionHighlight({ classPrefix, value, expanded, onHover, references }: Props) {
  const layerRef = useRef<HTMLDivElement>(null);
  const hoverCallback = useRef(onHover);
  useLayoutEffect(() => { hoverCallback.current = onHover; }, [onHover]);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    const input = layer?.previousElementSibling as HTMLTextAreaElement | null;
    const win = input?.ownerDocument.defaultView;
    if (!layer || !input || !win) return;

    let hovered: Element | undefined;
    let timer: number | undefined;
    let dismiss: (() => void) | void;
    const clearHover = () => {
      win.clearTimeout(timer);
      dismiss?.();
      dismiss = undefined;
      hovered = undefined;
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.buttons) { clearHover(); return; }
      const target = Array.from(layer.querySelectorAll("[data-selection]")).find(mark => Array.from(mark.getClientRects()).some(rect =>
        event.clientX >= rect.left && event.clientX < rect.right && event.clientY >= rect.top && event.clientY < rect.bottom));
      if (target === hovered) return;
      clearHover();
      hovered = target;
      if (target) timer = win.setTimeout(() => { dismiss = hoverCallback.current?.(); }, 300);
    };

    // Match the textarea's content box, including space taken by its scrollbar.
    const syncScroll = () => {
      layer.scrollTop = input.scrollTop;
      layer.scrollLeft = input.scrollLeft;
      clearHover();
    };
    const syncLayout = () => {
      const style = win.getComputedStyle(input);
      for (const prop of [
        "font-family", "font-size", "font-weight", "font-style", "font-variant", "line-height",
        "letter-spacing", "word-spacing", "white-space", "overflow-wrap", "word-break", "tab-size",
        "text-indent", "text-transform", "text-align", "direction",
        "padding-top", "padding-right", "padding-bottom", "padding-left",
      ]) layer.style.setProperty(prop, style.getPropertyValue(prop));
      layer.style.left = `${input.offsetLeft + input.clientLeft}px`;
      layer.style.top = `${input.offsetTop + input.clientTop}px`;
      layer.style.width = `${input.clientWidth}px`;
      layer.style.height = `${input.clientHeight}px`;
      syncScroll();
    };
    syncLayout();
    const observer = new ResizeObserver(syncLayout);
    observer.observe(input);
    if (input.offsetParent) observer.observe(input.offsetParent);
    input.addEventListener("scroll", syncScroll);
    input.addEventListener("pointermove", onPointerMove);
    input.addEventListener("pointerleave", clearHover);
    input.addEventListener("pointerdown", clearHover);
    return () => {
      observer.disconnect();
      input.removeEventListener("scroll", syncScroll);
      input.removeEventListener("pointermove", onPointerMove);
      input.removeEventListener("pointerleave", clearHover);
      input.removeEventListener("pointerdown", clearHover);
      clearHover();
    };
  }, [value, expanded]);

  return <div ref={layerRef} className={`${classPrefix}-selection-layer`} aria-hidden="true">
    {value.split(new RegExp(`(\\{selection\\}|${ATTACHMENT_TOKEN.source})`, "g")).map((part, index) =>
      (part === SELECTION_TOKEN && onHover) || references.includes(part)
        ? <span key={index} data-selection={part === SELECTION_TOKEN ? "true" : undefined}
            className={`${classPrefix}-selection-token`}>{part}</span> : part)}
    {"\u200b"}
  </div>;
}
