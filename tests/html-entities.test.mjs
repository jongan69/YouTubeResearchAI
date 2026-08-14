import assert from 'node:assert/strict';
import test from 'node:test';

import {decodeHtmlEntities} from '../scripts/research/literature-search.mjs';

test('decodes decimal and hexadecimal entities in one pass', () => {
  assert.equal(decodeHtmlEntities('&#60; &#x3C; &#X1F642;'), '< < 🙂');
  assert.equal(decodeHtmlEntities('&amp;lt;'), '&lt;');
});

test('preserves invalid Unicode references', () => {
  assert.equal(decodeHtmlEntities('&#xD800; &#1114112;'), '&#xD800; &#1114112;');
});
