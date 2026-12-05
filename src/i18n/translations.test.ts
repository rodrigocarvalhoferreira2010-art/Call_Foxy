import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSLATIONS, translate, type TranslationKey } from './translations.ts';
import { ALLOWED_LANGUAGES } from '../utils/validation.ts';

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{[a-zA-Z0-9_]+\}/g) || [];
  return Array.from(new Set(matches)).sort();
}

test('all supported languages define identical translation keys with matching placeholders', () => {
  const baseKeys = Object.keys(TRANSLATIONS.en) as TranslationKey[];
  assert.ok(baseKeys.length > 50);

  for (const lang of ALLOWED_LANGUAGES) {
    const dict = TRANSLATIONS[lang];
    assert.ok(dict, `Missing dictionary for ${lang}`);
    const langKeys = Object.keys(dict);
    assert.equal(langKeys.length, baseKeys.length, `Key count mismatch for ${lang}`);

    for (const key of baseKeys) {
      const val = dict[key];
      assert.equal(typeof val, 'string', `Missing translation ${key} in ${lang}`);
      assert.ok(val.trim().length > 0, `Empty translation ${key} in ${lang}`);
      assert.deepEqual(
        extractPlaceholders(val),
        extractPlaceholders(TRANSLATIONS.en[key]),
        `Placeholder mismatch for ${key} in ${lang}`
      );
    }
  }
});

test('translate interpolates variables accurately across languages', () => {
  assert.equal(translate('en', 'room.screenTileTitle', { name: 'Alex' }), 'Alex - Screen');
  assert.equal(translate('pt-BR', 'room.screenTileTitle', { name: 'Alex' }), 'Alex - Ecrã');
  assert.equal(translate('fr', 'room.screenTileTitle', { name: 'Alex' }), 'Alex - Écran');
});
