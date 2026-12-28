// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyFailure } from './diagnostics.mjs';

test('classifies simulator control timeout without claiming browser evidence', () => {
  assert.equal(classifyFailure({ target: 'ios-safari', error: 'spawnSync xcrun ETIMEDOUT' }), 'simulator-control-timeout');
  assert.equal(classifyFailure({ target: 'ios-safari', error: 'Appium POST /session: fetch failed · Headers Timeout Error' }), 'simulator-control-timeout');
  assert.equal(classifyFailure({ target: 'ios-safari', error: 'Appium POST /session: socket hang up' }), 'journey-failure');
  assert.equal(classifyFailure({ target: 'ios-safari', error: 'Appium POST /session: invalid argument' }), 'journey-failure');
  assert.equal(classifyFailure({ target: 'chromium-desktop', error: 'Timed out: workshop ready' }), 'timeout');
  assert.equal(classifyFailure({ target: 'ios-safari', error: 'Appium POST /session: invalid argument', engineLog: ['prior ETIMEDOUT'] }), 'journey-failure');
  assert.equal(classifyFailure({ target: 'ios-safari', error: 'Appium POST /session: HTTP response timeout' }), 'simulator-control-timeout');
  assert.equal(classifyFailure({ target: 'chromium-desktop', engineLog: ['ETIMEDOUT'] }), 'timeout');
});
test('classifies a WebKit shader startup failure before save journey', () => {
  assert.equal(classifyFailure({ target: 'webkit-desktop', error: 'Timed out: engine startup',
    uiError: "shaderSource must be an instance of WebGLShader" }), 'webgl-engine-startup');
  assert.equal(classifyFailure({ target: 'ios-safari', error: 'Timed out: engine startup · Appium POST /session/abc/element/x/click: invalid session ID',
    uiError: "shaderSource must be an instance of WebGLShader", engineLog: ['prior ETIMEDOUT'] }), 'webgl-engine-startup');
});
test('keeps native save and other timeouts distinct', () => {
  assert.equal(classifyFailure({ target: 'chromium-desktop', error: 'Timed out: native save' }), 'native-save');
  assert.equal(classifyFailure({ target: 'ios-safari', error: 'Timed out: native save · Appium POST /session/abc/element/x/click: invalid session ID',
    engineLog: ['prior ETIMEDOUT'] }), 'native-save');
  assert.equal(classifyFailure({ target: 'webkit-desktop', error: 'Timed out: engine startup' }), 'engine-startup');
});
