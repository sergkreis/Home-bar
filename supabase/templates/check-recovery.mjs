import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const html = readFileSync(new URL('./recovery.html', import.meta.url), 'utf8');
assert.deepEqual(html.match(/{{[^}]*}}/g), ['{{ .Token }}']);
assert.equal(html.match(/href=/gi)?.length ?? 0, 0);
assert.ok(!html.includes("ConfirmationURL"));
assert.doesNotMatch(html, /<script|<img|<form|<iframe|\son\w+=|https?:|\.TokenHash/i);
assert.match(html, /Никому не сообщай/);
console.log('PASS recovery template: one OTP, no consumable link, no remote assets');

{
  const html = readFileSync(new URL('./recovery-transition.html', import.meta.url), 'utf8');
  assert.deepEqual(html.match(/{{[^}]*}}/g), ['{{ .Token }}', '{{ .ConfirmationURL }}']);
  assert.equal(html.match(/href=/gi)?.length, 1);
  assert.ok(html.includes('href="{{ .ConfirmationURL }}"'));
  assert.doesNotMatch(html, /<script|<img|<form|<iframe|\son\w+=|https?:|\.TokenHash/i);
  assert.match(html, /Никому не сообщай/);
  console.log('PASS recovery template: one OTP, one legacy link, no remote assets');
}
