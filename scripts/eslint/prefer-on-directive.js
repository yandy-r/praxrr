// Local ESLint rule enforcing AGENTS.md ("Svelte 5 without runes … event handlers via on:click directives").
// Flags Svelte 5-style DOM event handler attributes (e.g. onclick={...}, {onclick}) on HTML/SVG and
// svelte:window / svelte:document / svelte:body elements, while leaving child component callback props untouched.

const SPECIAL_DOM_ELEMENTS = new Set(['svelte:window', 'svelte:document', 'svelte:body']);
const NATIVE_CAPTURE_EVENTS = new Set(['gotpointercapture', 'lostpointercapture']);
const DOM_EVENT_ATTR_RE = /^on[a-z]+$/;

/**
 * Returns the target `on:` directive name for a DOM event attribute name, e.g.
 * `onclick` -> `click`, `onclickcapture` -> `click|capture`,
 * `ongotpointercapture` -> `gotpointercapture`.
 * @param {string} attrName
 * @returns {string}
 */
function toDirectiveName(attrName) {
  const eventPart = attrName.slice(2);
  if (!NATIVE_CAPTURE_EVENTS.has(eventPart) && eventPart.endsWith('capture') && eventPart.length > 'capture'.length) {
    return `${eventPart.slice(0, -'capture'.length)}|capture`;
  }
  return eventPart;
}

/**
 * Checks whether an enclosing SvelteElement is a DOM target (HTML/SVG tag or window/document/body special element).
 * Child components, `<svelte:self>`, `<svelte:component>`, and custom elements (containing `-`) are excluded.
 * @param {any} element
 * @returns {boolean}
 */
function isDomTargetElement(element) {
  if (!element || element.type !== 'SvelteElement') return false;
  const tagName = element.name?.name;
  if (typeof tagName !== 'string') return false;

  if (element.kind === 'html') {
    return !tagName.includes('-');
  }
  if (element.kind === 'special') {
    return SPECIAL_DOM_ELEMENTS.has(tagName);
  }
  return false;
}

/** @type {import('eslint').Rule.RuleModule} */
const preferOnDirective = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require on:event directives instead of onclick-style attributes on DOM elements in Svelte templates',
    },
    schema: [],
    messages: {
      preferDirective:
        "Use the 'on:{{directive}}' directive instead of the '{{attr}}' attribute on DOM elements (AGENTS.md: Svelte 5 without runes).",
    },
  },
  create(context) {
    /**
     * @param {any} node
     */
    function checkAttribute(node) {
      const startTag = node.parent;
      if (!startTag || startTag.type !== 'SvelteStartTag') return;
      if (!isDomTargetElement(startTag.parent)) return;

      const attrName = node.key?.name;
      if (typeof attrName !== 'string' || !DOM_EVENT_ATTR_RE.test(attrName)) return;

      // Ignore boolean attributes without a value (e.g. `<div online>`).
      if (node.type === 'SvelteAttribute' && (!Array.isArray(node.value) || node.value.length === 0)) {
        return;
      }

      context.report({
        node,
        messageId: 'preferDirective',
        data: {
          attr: attrName,
          directive: toDirectiveName(attrName),
        },
      });
    }

    return {
      SvelteAttribute: checkAttribute,
      SvelteShorthandAttribute: checkAttribute,
    };
  },
};

export default preferOnDirective;
