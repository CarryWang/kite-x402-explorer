import assert from 'node:assert/strict';
import test from 'node:test';
import React, { useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ManifestBuilderView } from '../src/components/builder/ManifestBuilderView.tsx';

type Element = React.ReactElement<Record<string, any>>;

function findElement(node: React.ReactNode, match: (element: Element) => boolean): Element | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, match);
      if (found) return found;
    }
    return undefined;
  }
  if (!React.isValidElement(node)) return undefined;
  const element = node as Element;
  return match(element) ? element : findElement(element.props.children, match);
}

const props = { onTestInPlayground: () => {} };

/** Mounts the builder, lets `edit` use its controls once, then throws the mount away. */
function mountAndEdit(edit: (tree: React.ReactNode) => void) {
  const Harness = () => {
    const tree = (ManifestBuilderView as (p: typeof props) => React.ReactElement)(props);
    const [edited, setEdited] = useState(false);
    if (!edited) {
      edit(tree);
      setEdited(true);
    }
    return tree;
  };
  renderToStaticMarkup(React.createElement(Harness));
}

const remount = () => renderToStaticMarkup(React.createElement(ManifestBuilderView, props));

test('the builder keeps the draft after it is unmounted and opened again', () => {
  // "Simulate in Playground" switches views, which unmounts the builder. Coming
  // back used to show the default template and lose everything typed.
  mountAndEdit((tree) => {
    const name = findElement(tree, (e) => e.type === 'input' && e.props.value === 'agent-reasoning-engine');
    assert.ok(name, 'the service name input');
    name.props.onChange({ target: { value: 'my-review-service' } });
  });

  const html = remount();
  assert.match(html, /value="my-review-service"/);
  assert.doesNotMatch(html, /value="agent-reasoning-engine"/);
});
