/**
 * Minimal browser DOM for client-utility unit tests, built on linkedom.
 *
 * linkedom parses HTML and supports selectors and events, but leaves out the focus model and a few
 * element properties that focus logic reads. This helper fills those gaps with browser semantics:
 * default `tabIndex` per element type, `focus()` + `document.activeElement`, `input.checked`/`form`,
 * `details.open` with an `HTMLDetailsElement` brand check, and an inline-style `getComputedStyle`.
 * It does not provide `checkVisibility`, so code under test takes its manual visibility walk.
 */
import { parseHTML } from 'linkedom';

type DomGlobals = Pick<
  typeof globalThis,
  'document' | 'HTMLElement' | 'HTMLInputElement' | 'HTMLDetailsElement' | 'getComputedStyle' | 'Event'
>;

const GLOBAL_KEYS = [
  'document',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLDetailsElement',
  'getComputedStyle',
  'Event',
] as const satisfies ReadonlyArray<keyof DomGlobals>;

const activeByDocument = new WeakMap<object, HTMLElement>();
let patched = false;

/** Elements a browser puts in the tab order without a `tabindex` attribute. */
function defaultTabIndex(el: HTMLElement): number {
  switch (el.tagName) {
    case 'A':
      return el.hasAttribute('href') ? 0 : -1;
    case 'BUTTON':
    case 'INPUT':
    case 'SELECT':
    case 'TEXTAREA':
    case 'SUMMARY':
      return 0;
    case 'AUDIO':
    case 'VIDEO':
      return el.hasAttribute('controls') ? 0 : -1;
    default:
      return -1;
  }
}

function isFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled')) return false;
  return el.hasAttribute('tabindex') || defaultTabIndex(el) === 0;
}

function patchPrototypes(window: ReturnType<typeof parseHTML>): void {
  if (patched) return;
  patched = true;
  const elementProto = window.HTMLElement.prototype;
  const inputProto = window.HTMLInputElement.prototype;

  Object.defineProperty(elementProto, 'tabIndex', {
    configurable: true,
    get(this: HTMLElement) {
      const raw = this.getAttribute('tabindex');
      const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10);
      return Number.isNaN(parsed) ? defaultTabIndex(this) : parsed;
    },
    set(this: HTMLElement, value: number) {
      this.setAttribute('tabindex', String(value));
    },
  });

  Object.defineProperty(elementProto, 'focus', {
    configurable: true,
    writable: true,
    value(this: HTMLElement) {
      if (this.isConnected && isFocusable(this)) activeByDocument.set(this.ownerDocument, this);
    },
  });

  Object.defineProperty(elementProto, 'open', {
    configurable: true,
    get(this: HTMLElement) {
      return this.tagName === 'DETAILS' ? this.hasAttribute('open') : undefined;
    },
  });

  Object.defineProperty(inputProto, 'checked', {
    configurable: true,
    get(this: HTMLInputElement) {
      return this.hasAttribute('checked');
    },
  });

  Object.defineProperty(inputProto, 'form', {
    configurable: true,
    get(this: HTMLInputElement) {
      const formId = this.getAttribute('form');
      if (formId) return this.ownerDocument.getElementById(formId);
      return this.closest('form');
    },
  });
}

/** Brand check for `<details>`, which linkedom parses as a plain HTMLElement. */
class DetailsElementBrand {
  static [Symbol.hasInstance](value: unknown): boolean {
    return (value as { tagName?: unknown } | null)?.tagName === 'DETAILS';
  }
}

function computedStyle(el: Element): Pick<CSSStyleDeclaration, 'display' | 'visibility'> {
  const style = (el as HTMLElement).style;
  return { display: style?.display ?? '', visibility: style?.visibility ?? '' };
}

export type TestDom = {
  document: Document;
  /** Element with the given id; throws when missing so tests fail at the fixture, not later. */
  byId<T extends HTMLElement = HTMLElement>(id: string): T;
  /** Restore the globals this helper replaced. */
  cleanup(): void;
};

/**
 * Parse `bodyHtml` into a fresh document and install it (plus the DOM classes focus code
 * references) on `globalThis`. Call `cleanup()` in a `finally` block.
 */
export function installDom(bodyHtml: string): TestDom {
  const window = parseHTML(`<!doctype html><html><head></head><body>${bodyHtml}</body></html>`);
  patchPrototypes(window);
  const document = window.document as unknown as Document;

  Object.defineProperty(document, 'activeElement', {
    configurable: true,
    get() {
      const active = activeByDocument.get(document);
      return active?.isConnected ? active : document.body;
    },
  });

  const globals = globalThis as unknown as Record<string, unknown>;
  const previous = new Map<string, unknown>(GLOBAL_KEYS.map((key) => [key, globals[key]]));
  globals.document = document;
  globals.HTMLElement = window.HTMLElement;
  globals.HTMLInputElement = window.HTMLInputElement;
  globals.HTMLDetailsElement = DetailsElementBrand;
  globals.getComputedStyle = computedStyle;
  globals.Event = window.Event;

  return {
    document,
    byId<T extends HTMLElement = HTMLElement>(id: string): T {
      const el = document.getElementById(id);
      if (!el) throw new Error(`test fixture has no #${id}`);
      return el as T;
    },
    cleanup() {
      activeByDocument.delete(document);
      for (const [key, value] of previous) {
        if (value === undefined) delete globals[key];
        else globals[key] = value;
      }
    },
  };
}

/** Dispatch a cancelable Tab keydown on `target`; returns whether the handler prevented the default. */
export function pressTab(target: HTMLElement, options: { shiftKey?: boolean } = {}): boolean {
  const EventCtor = (globalThis as unknown as { Event: typeof Event }).Event;
  const event = new EventCtor('keydown', { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    key: { value: 'Tab' },
    shiftKey: { value: options.shiftKey ?? false },
    altKey: { value: false },
    ctrlKey: { value: false },
    metaKey: { value: false },
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}
