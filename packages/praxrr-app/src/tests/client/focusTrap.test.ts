import { assert, assertEquals, assertFalse, assertStrictEquals } from '@std/assert';

import { focusTrap, getTabbable } from '../../lib/client/utils/focusTrap.ts';
import { installDom, pressTab, type TestDom } from '../helpers/dom.ts';

/** Run `body` against a fresh DOM, always restoring the globals afterwards. */
async function withDom(html: string, body: (dom: TestDom) => void | Promise<void>): Promise<void> {
  const dom = installDom(html);
  try {
    await body(dom);
  } finally {
    dom.cleanup();
  }
}

/** Let the trap's queued initial-focus microtask run. */
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => queueMicrotask(resolve));
}

function ids(elements: HTMLElement[]): string[] {
  return elements.map((el) => el.id);
}

Deno.test('getTabbable keeps tabbable controls in document order and drops non-tabbable ones', async () => {
  await withDom(
    `<div id="root">
      <a id="link" href="/x">link</a>
      <a id="anchor-no-href">no href</a>
      <button id="button">ok</button>
      <button id="disabled-button" disabled>off</button>
      <button id="aria-disabled" aria-disabled="true">aria off</button>
      <input id="text" type="text" />
      <input id="hidden-input" type="hidden" />
      <select id="select"><option>a</option></select>
      <textarea id="textarea"></textarea>
      <div id="custom" tabindex="0">custom</div>
      <div id="negative" tabindex="-1">skipped</div>
      <button id="hidden-attr" hidden>hidden</button>
      <div style="display: none"><button id="display-none">gone</button></div>
      <div style="visibility: hidden"><button id="invisible">invisible</button></div>
      <video id="video" controls></video>
      <audio id="audio-no-controls"></audio>
    </div>`,
    ({ byId }) => {
      assertEquals(ids(getTabbable(byId('root'))), ['link', 'button', 'text', 'select', 'textarea', 'custom', 'video']);
    }
  );
});

Deno.test('getTabbable collapses a radio group to its checked radio, else its first radio', async () => {
  await withDom(
    `<div id="root">
      <input id="size-s" type="radio" name="size" />
      <input id="size-m" type="radio" name="size" checked />
      <input id="size-l" type="radio" name="size" />
      <input id="color-red" type="radio" name="color" />
      <input id="color-blue" type="radio" name="color" />
      <input id="unnamed-a" type="radio" />
      <input id="unnamed-b" type="radio" />
    </div>`,
    ({ byId }) => {
      assertEquals(ids(getTabbable(byId('root'))), ['size-m', 'color-red', 'unnamed-a', 'unnamed-b']);
    }
  );
});

Deno.test('getTabbable treats same-named radios in different forms as separate groups', async () => {
  await withDom(
    `<div id="root">
      <form id="first"><input id="first-a" type="radio" name="pick" /><input id="first-b" type="radio" name="pick" /></form>
      <form id="second"><input id="second-a" type="radio" name="pick" /><input id="second-b" type="radio" name="pick" checked /></form>
      <input id="loose-a" type="radio" name="pick" />
      <input id="loose-b" type="radio" name="pick" />
    </div>`,
    ({ byId }) => {
      assertEquals(ids(getTabbable(byId('root'))), ['first-a', 'second-b', 'loose-a']);
    }
  );
});

Deno.test('getTabbable skips the contents of a closed <details> but keeps its summary', async () => {
  await withDom(
    `<div id="root">
      <details id="closed">
        <summary id="closed-summary">More</summary>
        <button id="inside-closed">hidden</button>
        <details open>
          <summary id="nested-summary">Nested</summary>
          <button id="inside-nested">hidden too</button>
        </details>
      </details>
      <details open>
        <summary id="open-summary">Open</summary>
        <button id="inside-open">visible</button>
      </details>
    </div>`,
    ({ byId }) => {
      assertEquals(ids(getTabbable(byId('root'))), ['closed-summary', 'open-summary', 'inside-open']);
    }
  );
});

Deno.test('Tab wraps from the last tabbable to the first, Shift+Tab from the first to the last', async () => {
  await withDom(
    `<button id="outside">outside</button>
    <div id="dialog">
      <button id="first">first</button>
      <button id="middle">middle</button>
      <button id="last">last</button>
    </div>`,
    async ({ byId, document }) => {
      const trap = focusTrap(byId('dialog'));
      await flushMicrotasks();
      assertStrictEquals(document.activeElement, byId('first'));

      byId('last').focus();
      assert(pressTab(byId('last')), 'Tab on the last element is handled');
      assertStrictEquals(document.activeElement, byId('first'));

      assert(pressTab(byId('first'), { shiftKey: true }), 'Shift+Tab on the first element is handled');
      assertStrictEquals(document.activeElement, byId('last'));

      byId('middle').focus();
      assertFalse(pressTab(byId('middle')), 'Tab in the middle is left to the browser');
      assertStrictEquals(document.activeElement, byId('middle'));
      trap.destroy();
    }
  );
});

Deno.test('first/last scanning skips hidden edges and uses radio-group representatives', async () => {
  await withDom(
    `<div id="dialog">
      <button id="hidden-first" hidden>hidden</button>
      <input id="opt-a" type="radio" name="opt" />
      <input id="opt-b" type="radio" name="opt" checked />
      <button id="action">action</button>
      <input id="end-a" type="radio" name="end" />
      <input id="end-b" type="radio" name="end" checked />
      <details><summary id="summary">s</summary><button id="hidden-last">hidden</button></details>
    </div>`,
    async ({ byId, document }) => {
      const trap = focusTrap(byId('dialog'));
      await flushMicrotasks();
      // The first tabbable is the checked radio of the leading group, not the hidden button.
      assertStrictEquals(document.activeElement, byId('opt-b'));

      // The last tabbable is the closed details' summary, not the button hidden inside it.
      byId('summary').focus();
      assert(pressTab(byId('summary')));
      assertStrictEquals(document.activeElement, byId('opt-b'));

      assert(pressTab(byId('opt-b'), { shiftKey: true }));
      assertStrictEquals(document.activeElement, byId('summary'));
      trap.destroy();
    }
  );
});

Deno.test('Tab from a non-representative radio or from outside the trap moves to an edge', async () => {
  await withDom(
    `<button id="outside">outside</button>
    <div id="dialog">
      <input id="pick-a" type="radio" name="pick" />
      <input id="pick-b" type="radio" name="pick" checked />
      <button id="last">last</button>
    </div>`,
    async ({ byId, document }) => {
      const trap = focusTrap(byId('dialog'));
      await flushMicrotasks();

      byId('pick-a').focus();
      assert(pressTab(byId('pick-a')), 'an unchecked radio is not a tab stop, so focus is redirected');
      assertStrictEquals(document.activeElement, byId('pick-b'));

      byId('outside').focus();
      assert(pressTab(byId('dialog'), { shiftKey: true }));
      assertStrictEquals(document.activeElement, byId('last'));
      trap.destroy();
    }
  );
});

Deno.test('Tab in a trap with no tabbable content keeps focus on the container', async () => {
  await withDom(`<div id="dialog"><p>Nothing to focus</p></div>`, async ({ byId, document }) => {
    const dialog = byId('dialog');
    const trap = focusTrap(dialog);
    await flushMicrotasks();
    assertEquals(dialog.getAttribute('tabindex'), '-1');
    assertStrictEquals(document.activeElement, dialog);

    assert(pressTab(dialog));
    assertStrictEquals(document.activeElement, dialog);

    trap.destroy();
    assertFalse(dialog.hasAttribute('tabindex'), 'the temporary tabindex is removed on deactivate');
  });
});

Deno.test('initial focus honours an element, a selector, and prefers controls over scroll regions', async () => {
  await withDom(
    `<div id="dialog">
      <div id="region" tabindex="0" data-focus-trap-region>scroll</div>
      <button id="first">first</button>
      <button id="chosen">chosen</button>
    </div>`,
    async ({ byId, document }) => {
      let trap = focusTrap(byId('dialog'));
      await flushMicrotasks();
      assertStrictEquals(document.activeElement, byId('first'));
      trap.destroy();

      trap = focusTrap(byId('dialog'), { initialFocus: '#chosen' });
      await flushMicrotasks();
      assertStrictEquals(document.activeElement, byId('chosen'));
      trap.destroy();

      trap = focusTrap(byId('dialog'), { initialFocus: byId('region') });
      await flushMicrotasks();
      assertStrictEquals(document.activeElement, byId('region'));
      trap.destroy();
    }
  );
});

Deno.test('destroy restores focus to the previously focused element', async () => {
  await withDom(
    `<button id="opener">open</button><div id="dialog"><button id="inside">inside</button></div>`,
    async ({ byId, document }) => {
      byId('opener').focus();
      const trap = focusTrap(byId('dialog'));
      await flushMicrotasks();
      assertStrictEquals(document.activeElement, byId('inside'));

      trap.destroy();
      assertStrictEquals(document.activeElement, byId('opener'));
    }
  );
});

Deno.test('focus is not restored when restoreFocus is false or the opener was detached', async () => {
  await withDom(
    `<button id="opener">open</button><div id="dialog"><button id="inside">inside</button></div>`,
    async ({ byId, document }) => {
      byId('opener').focus();
      let trap = focusTrap(byId('dialog'), { restoreFocus: false });
      await flushMicrotasks();
      trap.destroy();
      assertStrictEquals(document.activeElement, byId('inside'));

      const opener = byId('opener');
      opener.focus();
      trap = focusTrap(byId('dialog'));
      await flushMicrotasks();
      opener.remove();
      // focus() on a detached node is a no-op anyway, so spy on the call itself.
      let openerFocusCalls = 0;
      opener.focus = () => {
        openerFocusCalls += 1;
      };
      trap.destroy();
      assertEquals(openerFocusCalls, 0, 'a detached opener is not refocused');
      assertStrictEquals(document.activeElement, byId('inside'));
    }
  );
});

Deno.test('update toggles the trap: disabling restores focus, re-enabling refocuses inside', async () => {
  await withDom(
    `<button id="opener">open</button><div id="dialog"><button id="inside">inside</button></div>`,
    async ({ byId, document }) => {
      byId('opener').focus();
      const trap = focusTrap(byId('dialog'), { enabled: false });
      await flushMicrotasks();
      assertStrictEquals(document.activeElement, byId('opener'), 'a disabled trap does not move focus');
      assertFalse(pressTab(byId('inside')), 'a disabled trap ignores Tab');

      trap.update({ enabled: true });
      await flushMicrotasks();
      assertStrictEquals(document.activeElement, byId('inside'));

      trap.update({ enabled: false });
      assertStrictEquals(document.activeElement, byId('opener'));
      trap.destroy();
    }
  );
});
