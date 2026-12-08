import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blockLabel, renderKey, renderTileDetails, renderTreemap} from '../src/fingerprint.js';

test('dairy and eggs give the same clue until the ingredient is revealed', () => {
  const eggs = {id: 'egg', name: 'Eggs', family: 'eggs', proportion: 1, revealed: false};
  const dairy = {id: 'milk', name: 'Milk', family: 'dairy', proportion: 1, revealed: false};
  const hiddenLabel = 'Hidden ingredient, 100% (Dairy & eggs)';

  assert.equal(blockLabel(eggs), hiddenLabel);
  assert.equal(blockLabel(dairy), hiddenLabel);
  assert.equal(renderTileDetails(eggs), renderTileDetails(dairy));
  assert.match(renderTileDetails(eggs), /<span>Dairy &amp; eggs<\/span>/);
  assert.equal(renderTreemap([eggs], {interactive: false}), renderTreemap([dairy], {interactive: false}));

  const key = renderKey();
  assert.equal(key.match(/>Dairy &amp; eggs<\/li>/g)?.length, 1);
  assert.doesNotMatch(key, />(Dairy|Eggs)<\/li>/);

  assert.equal(blockLabel({...eggs, revealed: true}), 'Eggs, 100% (Dairy & eggs)');
  assert.equal(blockLabel({...dairy, revealed: true}), 'Milk, 100% (Dairy & eggs)');
});
