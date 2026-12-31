import { assertEquals, assertStringIncludes } from '@std/assert';
import { Linter } from 'eslint';
import svelte from 'eslint-plugin-svelte';
import ts from 'typescript-eslint';
import preferOnDirective from '../../../../../scripts/eslint/prefer-on-directive.js';

function lintSvelte(code: string) {
  const linter = new Linter({ configType: 'flat' });
  const config: Linter.Config[] = [
    ...svelte.configs.base,
    {
      files: ['**/*.svelte'],
      plugins: {
        praxrr: {
          rules: {
            'prefer-on-directive': preferOnDirective,
          },
        },
      },
      rules: {
        'praxrr/prefer-on-directive': 'error',
      },
      languageOptions: {
        parserOptions: {
          parser: ts.parser,
        },
      },
    },
  ];
  return linter.verify(code, config, 'TestComponent.svelte');
}

Deno.test('praxrr/prefer-on-directive: flags DOM onclick-style attributes', () => {
  const messages = lintSvelte(`
    <script lang="ts">
      function handleClick() {}
      function handleInput() {}
    </script>
    <button type="button" onclick={handleClick}>Click</button>
    <input oninput={handleInput} />
  `);

  assertEquals(messages.length, 2);
  assertEquals(messages[0].ruleId, 'praxrr/prefer-on-directive');
  assertStringIncludes(messages[0].message, 'on:click');
  assertEquals(messages[1].ruleId, 'praxrr/prefer-on-directive');
  assertStringIncludes(messages[1].message, 'on:input');
});

Deno.test('praxrr/prefer-on-directive: flags shorthand and capture DOM event attributes', () => {
  const messages = lintSvelte(`
    <script lang="ts">
      function onclick() {}
      function handleCapture() {}
    </script>
    <button type="button" {onclick}>Click</button>
    <div onclickcapture={handleCapture}></div>
    <div ongotpointercapture={handleCapture} onlostpointercapture={handleCapture}></div>
    <div ongotpointercapturecapture={handleCapture}></div>
  `);

  assertEquals(messages.length, 5);
  assertStringIncludes(messages[0].message, "'on:click'");
  assertStringIncludes(messages[1].message, "'on:click|capture'");
  assertStringIncludes(messages[2].message, "'on:gotpointercapture'");
  assertStringIncludes(messages[3].message, "'on:lostpointercapture'");
  assertStringIncludes(messages[4].message, "'on:gotpointercapture|capture'");
});

Deno.test('praxrr/prefer-on-directive: flags svelte:window, svelte:document, and svelte:body event attributes', () => {
  const messages = lintSvelte(`
    <script lang="ts">
      function handleKey() {}
      function handleClick() {}
      function handleEnter() {}
    </script>
    <svelte:window onkeydown={handleKey} />
    <svelte:document onclick={handleClick} />
    <svelte:body onmouseenter={handleEnter} />
  `);

  assertEquals(messages.length, 3);
  assertStringIncludes(messages[0].message, 'on:keydown');
  assertStringIncludes(messages[1].message, 'on:click');
  assertStringIncludes(messages[2].message, 'on:mouseenter');
});

Deno.test('praxrr/prefer-on-directive: allows on: directives and child component callback props', () => {
  const messages = lintSvelte(`
    <script lang="ts">
      import Button from './Button.svelte';
      import NumberInput from './NumberInput.svelte';
      const Comp = Button;
      function handleClick() {}
      function handleChange() {}
      function handleKey() {}
    </script>
    <svelte:window on:keydown={handleKey} />
    <button type="button" on:click={handleClick}>Click</button>
    <Button onclick={handleClick} />
    <NumberInput onchange={handleChange} onMinBlocked={handleClick} />
    <svelte:self onRemove={handleClick} />
    <svelte:component this={Comp} onclick={handleClick} />
    <my-widget onclick={handleClick}></my-widget>
    <input type="text" name="online" />
  `);

  assertEquals(messages.length, 0);
});
